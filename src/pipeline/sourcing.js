/**
 * SOURCING — pipeline Offres (ex S3) : alertes emploi des sources suivies -> onglet Offres.
 *
 *  1. HTML/texte -> blocs : un bloc = un lien d'offre + ses 2-3 lignes autour
 *  2. LinkedIn, Indeed, Welcome to the Jungle, HelloWork : parseur dédié (poste, entreprise, lieu) -> PAS d'IA
 *  3. pré-filtre mots-clés : au moins un terme de TYPES_CONTRAT (synonymes inclus) ou de DOMAINES
 *  4. dédoublonnage AVANT l'IA : lien canonique + clé entreprise|poste sur TOUT l'onglet Offres
 *  5. l'IA ne fait que noter la pertinence des blocs restants (15 par appel) et compléter les champs
 *  6. le lien vient TOUJOURS du bloc, jamais de l'IA
 *
 * DRY_RUN : rien dans Offres, aucun label ; offres trouvées détaillées dans les logs.
 */

const JT_CURSEUR_OFFRES = "DERNIER_SCAN_OFFRES";
const JT_PROP_TEST_OFFRES_VUS = "TEST_OFFRES_VUS";
const JT_MAX_BLOCS_PAR_MAIL = 40;
const JT_TAILLE_BLOC = 300;

/** Synonymes des types de contrat (texte normalisé : minuscules, sans accents). */
const JT_SYNONYMES_CONTRAT = {
    STAGE: ["stage", "stages", "stagiaire", "internship", "intern", "interns", "stage de fin d'etudes"],
    ALTERNANCE: ["alternance", "alternant", "alternante", "apprentissage", "apprenti", "apprentie", "apprenticeship",
        "work-study", "work study", "contrat pro", "contrat de professionnalisation"],
    CDI: ["cdi", "full-time", "full time", "permanent", "temps plein"],
    CDD: ["cdd", "fixed-term", "fixed term", "contrat a duree determinee", "mission temporaire"],
    JOB: ["job etudiant", "job d'ete", "student job", "part-time", "temps partiel", "saisonnier"],
    AUTRE: ["freelance", "independant", "v.i.e", "vie"]
};

/**
 * Équivalences de domaines (FR / EN, formes courantes), ajoutées automatiquement aux DOMAINES saisis.
 * Clés et valeurs en minuscules sans accents. Ajouter ici une équivalence suffit.
 */
const JT_EQUIVALENCES_DOMAINES = {
    "ia": ["ai", "intelligence artificielle", "artificial intelligence", "genai", "generative ai", "ia generative"],
    "ai": ["ia", "intelligence artificielle", "artificial intelligence", "genai", "generative ai"],
    "intelligence artificielle": ["ia", "ai", "artificial intelligence"],
    "machine learning": ["ml", "apprentissage automatique", "deep learning"],
    "data science": ["data scientist", "sciences des donnees", "science des donnees", "data scientists"],
    "computer vision": ["vision par ordinateur"],
    "quant": ["quantitative", "quantitatif", "quantitative analyst", "quant researcher"],
    "marketing": ["marketing digital", "digital marketing", "growth", "brand", "marque"],
    "communication": ["communications", "comms", "relations presse", "rp", "community manager"],
    "ressources humaines": ["rh", "hr", "human resources", "recrutement", "talent acquisition"],
    "finance": ["financial", "financier", "financiere", "controle de gestion"]
};

/** Libellés de liens sans contenu (« Voir l'offre », « Apply »). */
/** Libellés de liens sans contenu (« Voir l'offre d'emploi : », « Apply »). Testés après normalisation des apostrophes. */
const JT_LIBELLES_LIEN = /^(voir (l'|cette |les )?offres?( d'emplois?)?|voir le poste|voir (plus d'offres|toutes les offres).*|view (job|details|all jobs)|see (job|more|all jobs)( jobs)?|see more jobs|apply( now)?|postuler( maintenant)?|candidater|en savoir plus|learn more|decouvrir|découvrir|details?|détails?|ici|here|>+|→|»)[\s:.!]*$/i;

/** Ligne de séparation entre deux offres (« ------- », « _____ »). */
const JT_SEPARATEUR = /^[\s\-_=–—*·•.~]{5,}$/;

/** Blocs qui ne sont pas des offres (création d'alerte, « offres similaires », « voir plus »). */
const JT_BLOCS_SANS_OFFRE = /(create (a )?job alerts?|cr[ée]er une alerte|similar jobs|see more jobs|voir plus d'offres|voir toutes les offres|offres similaires|jobs you may (also )?like)/i;

/** Lignes sans information dans un bloc d'alerte (badges, ancienneté, salaire estimé…). */
const JT_LIGNES_BRUIT = /^(nouveau|nouvelle|new|promu\(?e?\)?|promoted|sponsoris[ée]e?|actively recruiting|recrutement actif|recrute activement|candidature simplifi[ée]e|easy apply|il y a .*|\d+ ?(h|j|d|jours?|heures?|days?|hours?)( ago)?\+?|\d+ (jours?|heures?|days?|hours?) ago|publi[ée] .*|be an early applicant|.*candidats?|.*applicants?|.*anciens? [ée]l[èe]ves?.*|.*alumni.*|.*relations? travaillent.*|\d[\d\s\u00a0\u202f]* ?(relations?|anciens? coll[èe]gues?|connections?|former colleagues?)|(cette entreprise )?recrute activement|postulez avec .*|apply with .*|just posted|\[image:[^\]]*\]|.*\((employer|glassdoor) est\.?\).*|.*\(glassdoor est\.?\).*|[£€$]\s?\d.*|\d[\d\s.,]*\s?k?\s?[£€$].*)$/i;

/** Liens qui ne sont jamais une offre. */
const JT_LIENS_EXCLUS = /(unsubscribe|desinscri|désinscri|desabonn|désabonn|opt-?out|preferences|préférences|privacy|confidentialit|mentions-legales|\/legal|\/cgu|\/terms|\/help|\/aide|\/support|settings|parametres|srch_|rjtredirect|facebook\.com|twitter\.com|\/\/x\.com|instagram\.com|youtube\.com|tiktok\.com|apps\.apple\.com|play\.google\.com|\.(png|jpe?g|gif|svg|webp)(\?|$)|^mailto:|^tel:|\/(feed|blog|login|signin|sign-in|account|mynetwork|notifications|messaging|search|recherche)(\/|\?|$)|linkedin\.com\/(comm\/)?in\/)/i;

/** Sources avec parseur dédié (domaine d'envoi -> nom). */
const JT_SOURCES_STRUCTUREES = {
    "linkedin.com": "LinkedIn", "indeed.com": "Indeed", "indeedemail.com": "Indeed",
    "welcometothejungle.com": "Welcome to the Jungle", "wttj.co": "Welcome to the Jungle", "hellowork.com": "HelloWork",
    "glassdoor.com": "Glassdoor"
};

/** Libellé générique (« Voir l’offre d’emploi : ») ? Apostrophes typographiques normalisées. */
function libelleGenerique_(t) {
    return JT_LIBELLES_LIEN.test(String(t || "").replace(/[’‘`]/g, "'").trim());
}

/* ---------------------------------------------------------------------------
 * PARTIE PURE (testée dans Node)
 * ------------------------------------------------------------------------- */

/** Nom de la source structurée de l'expéditeur, ou null. */
function sourceStructuree_(de) {
    const domaine = extraireDomaine_(adresseSeule_(de));
    const cle = Object.keys(JT_SOURCES_STRUCTUREES).find(d => domaine === d || domaine.slice(-(d.length + 1)) === "." + d);
    return cle ? JT_SOURCES_STRUCTUREES[cle] : null;
}

/** Paramètres d'URL de suivi (ignorés pour reconnaître une même offre). */
const JT_PARAMS_SUIVI = /^(utm_.*|trk.*|tracking.*|ref|refid|refId|src|source|campaign|cmp|mc_.*|e|eid|lipi|midtoken|midsig|otptoken|from|ao|s|t)$/i;

/** Lien canonique pour le dédoublonnage : hôte + chemin + paramètres hors suivi (triés). */
function canonLien_(url) {
    const m = /^https?:\/\/([^/?#]+)([^?#]*)(\?[^#]*)?/i.exec(String(url || "").trim());
    if (!m) return String(url || "").trim().toLowerCase();
    const hote = m[1].toLowerCase().replace(/^www\./, "");
    const chemin = m[2].replace(/\/+$/, "");
    const params = (m[3] || "").replace(/^\?/, "").split("&").filter(Boolean)
        .filter(p => !JT_PARAMS_SUIVI.test(decodeURIComponent(p.split("=")[0] || "")))
        .sort();
    return hote + chemin + (params.length ? "?" + params.join("&") : "");
}

/** Le lien peut-il être une offre ? */
function lienOffrePlausible_(url) {
    if (!/^https?:\/\//i.test(url) || JT_LIENS_EXCLUS.test(url)) return false;
    const u = url.toLowerCase();
    // Sources connues : on exige la forme d'un lien d'offre quand elle est lisible.
    if (/\/\/([a-z]+\.)?linkedin\.com\//.test(u)) return /\/jobs\/view\//.test(u);
    if (/\/\/([a-z]+\.)?indeed\.[a-z.]+\//.test(u)) return /(\/rc\/clk|\/viewjob|\/pagead\/clk|[?&]jk=)/.test(u);
    return true;
}

/** Coupe le pied de mail d'une alerte (désinscription, « vous recevez cet e-mail… »). */
function couperPiedAlerte_(t) {
    const m = /\n[^\n]*(se desinscrire|se désinscrire|unsubscribe|vous recevez cet e-?mail|you are receiving|you received this|this email was (intended|sent)|g[ée]r(er|ez) (vos|mes|tes) alertes|manage (your )?alerts|voir toutes les offres d.emploi sur linkedin)/i.exec(t);
    return m ? t.substring(0, m.index) : t;
}

/**
 * Découpe le texte d'une alerte en blocs d'offres.
 * texte : texte brut AVEC les URL (texte du mail ou HTML converti par htmlVersTexte_).
 * Renvoie [{lien, lignes: [...], texte}] (texte sans URL, 300 caractères max).
 *  - lien porté par un libellé vide ou générique (« Voir l'offre ») : le bloc prend les lignes AVANT
 *  - lien porté par un titre (« Chargée de communication https://… ») : le bloc prend les lignes APRÈS
 *  - plusieurs liens vers la même offre à la suite : un seul bloc
 */
function decouperBlocs_(texte) {
    // Les lignes vides sont gardées : elles séparent souvent l'en-tête de l'alerte de la première offre.
    const lignes = compacter_(couperPiedAlerte_(String(texte || ""))).split("\n").map(l => l.trim());
    const reUrl = /https?:\/\/[^\s<>"'()\[\]]+/gi;
    const infos = lignes.map(l => {
        const urls = (l.match(reUrl) || []).map(u => u.replace(/[.,;:!?]+$/, ""));
        const offre = urls.find(lienOffrePlausible_) || null;
        const sansUrl = l.replace(reUrl, " ").replace(/\[\s*\]|\(\s*\)|<\s*>/g, " ").replace(/\s+/g, " ").trim();
        return {texte: sansUrl, lien: offre, separateur: !offre && JT_SEPARATEUR.test(l), vide: !l};
    });
    // Une ligne de séparation n'appartient à aucun bloc et arrête la recherche des lignes d'une offre.
    const consommee = infos.map(x => x.separateur);
    const blocs = [];
    const ajouterLigne = (bloc, t) => {
        // Doublon seulement s'il suit immédiatement la même ligne (une ville peut aussi figurer dans l'en-tête).
        if (t && !libelleGenerique_(t) && bloc.lignes[bloc.lignes.length - 1] !== t) bloc.lignes.push(t);
    };
    for (let i = 0; i < infos.length; i++) {
        const info = infos[i];
        if (!info.lien) continue;
        const canon = canonLien_(info.lien);
        const precedent = blocs[blocs.length - 1];
        if (precedent && precedent.canon === canon) {
            // Même offre : on rattache les lignes intermédiaires et le libellé.
            for (let k = precedent.fin + 1; k <= i; k++) {
                if (!consommee[k] && !infos[k].vide) ajouterLigne(precedent, infos[k].texte);
                consommee[k] = true;
            }
            precedent.fin = i;
            continue;
        }
        const bloc = {lien: info.lien, canon: canon, lignes: [], fin: i, sens: "avant"};
        consommee[i] = true;
        const libelle = info.texte;
        if (!libelle || libelleGenerique_(libelle) || libelle.length < 4) {
            // Lien « Voir l'offre » : l'offre est dans les lignes AVANT (jusqu'au séparateur ou à l'offre précédente).
            const avant = [];
            for (let k = i - 1; k >= 0 && avant.length < 7 && !consommee[k] && !infos[k].lien; k--) {
                // Les lignes vides ne sont pas des frontières ici (Glassdoor en met entre chaque champ) :
                // les limites sont le séparateur, le lien de l'offre précédente et 7 lignes au maximum.
                if (infos[k].vide) continue;
                avant.unshift(infos[k].texte);
                consommee[k] = true;
            }
            avant.forEach(t => ajouterLigne(bloc, t));
        } else {
            bloc.sens = "apres";
            ajouterLigne(bloc, libelle);
            for (let k = i + 1; k < infos.length && bloc.lignes.length < 4 && !infos[k].lien && !infos[k].separateur; k++) {
                if (infos[k].vide) {
                    if (bloc.lignes.length >= 2) break;
                    continue;
                }
                // Ligne suivie d'un lien générique vers la même offre : elle sera prise par la fusion.
                ajouterLigne(bloc, infos[k].texte);
                consommee[k] = true;
                bloc.fin = k;
            }
        }
        blocs.push(bloc);
    }
    return blocs
        .map(b => ({lien: b.lien, lignes: b.lignes, sens: b.sens, texte: b.lignes.join("\n").substring(0, JT_TAILLE_BLOC)}))
        .filter(b => b.texte.replace(/\s/g, "").length >= 8 && !JT_BLOCS_SANS_OFFRE.test(b.texte))
        .slice(0, JT_MAX_BLOCS_PAR_MAIL);
}

/** La ligne ressemble-t-elle à un lieu ? */
function ressembleLieu_(l) {
    return /,|\(\d{2,3}\)|\b\d{5}\b|france|paris|lyon|lille|marseille|toulouse|bordeaux|nantes|rennes|strasbourg|montpellier|nice|remote|t[ée]l[ée]travail|hybride|hybrid|on-?site|sur site|[îi]le-de-france/i.test(l);
}

/**
 * Parseur des alertes structurées -> {poste, entreprise, lieu}, sinon null.
 *  LinkedIn / Indeed / WTTJ / HelloWork : « Titre » / « Entreprise » / « Lieu » (ou « Entreprise - Lieu »)
 *  Glassdoor : « Entreprise 4,1 ★ » / « Titre » / « Lieu » (l'étoile repère l'entreprise ; sans note : même ordre)
 * Les lignes de bruit (badges, ancienneté, salaire estimé) sont ignorées. Pour un bloc construit à partir
 * des lignes AVANT le lien, seules les 3 dernières comptent (les plus proches du lien).
 */
function parserBlocStructure_(bloc, source) {
    let l = bloc.lignes.filter(x => !JT_LIGNES_BRUIT.test(String(x).trim()));
    const iEtoile = l.findIndex(x => /\d([.,]\d)?\s*★\s*$/.test(x));
    let poste;
    let entreprise;
    let lieu = "";
    if (iEtoile !== -1) {
        entreprise = l[iEtoile].replace(/\s*\d([.,]\d)?\s*★\s*$/, "");
        poste = l[iEtoile + 1];
        // Après le titre vient le lieu (« White City » ne ressemble à aucune ville connue mais reste un lieu).
        lieu = l[iEtoile + 2] && l[iEtoile + 2].length <= 50 ? l[iEtoile + 2] : "";
    } else {
        if (bloc.sens === "avant" && l.length > 3) l = l.slice(-3);
        if (l.length < 2 || l.length > 4) return null;
        if (source === "Glassdoor" && l.length === 3) {
            // Glassdoor : entreprise (parfois sans note) / titre / lieu
            entreprise = l[0];
            poste = l[1];
            lieu = l[2];
        } else {
            poste = l[0];
            entreprise = l[1];
            lieu = l[2] || "";
        }
        const sep = /\s+[-–·|•]\s+/.exec(l[1]);
        if (sep) {
            entreprise = l[1].substring(0, sep.index);
            lieu = l[1].substring(sep.index + sep[0].length);
        }
    }
    if (!poste || !entreprise || poste.length > 90 || entreprise.length > 90) return null;
    lieu = String(lieu || "").replace(/\s*\|\s*(\d+ ?[hdj]|just posted|nouveau|new)\s*$/i, "").trim();
    poste = nettoyerPoste_(poste);
    if (!poste || poste.split(" ").length > 14) return null;
    entreprise = nettoyerEntreprise_(entreprise);
    if (!entreprise || ressembleLieu_(entreprise)) return null;
    if (lieu && !ressembleLieu_(lieu) && lieu.length > 50) lieu = "";
    return {poste: poste, entreprise: entreprise, lieu: lieu || null};
}

/** Critères de recherche prêts pour la comparaison. */
function criteresDepuisReglages_(r) {
    const norm = s => normaliserPourMotifs_(String(s || "")).trim();
    const motsContrat = [];
    (r.TYPES_CONTRAT || []).forEach(t => {
        const code = String(t).toUpperCase();
        (JT_SYNONYMES_CONTRAT[code] || [String(t)]).forEach(s => motsContrat.push({code: code, terme: norm(s)}));
    });
    return {
        typesContrat: r.TYPES_CONTRAT || [],
        domaines: r.DOMAINES || [],
        villes: r.VILLES || [],
        motsContrat: motsContrat,
        motsDomaine: domainesAvecEquivalences_((r.DOMAINES || []).map(norm).filter(Boolean))
    };
}

/** Domaines saisis + leurs équivalences (sans doublon). */
function domainesAvecEquivalences_(domaines) {
    const res = [];
    domaines.forEach(d => {
        [d].concat(JT_EQUIVALENCES_DOMAINES[d] || []).forEach(x => { if (res.indexOf(x) === -1) res.push(x); });
    });
    return res;
}

/** Terme présent en mot entier dans un texte normalisé ? */
function contientTerme_(n, terme) {
    if (!terme) return false;
    return new RegExp("(?<![a-z0-9])" + echapperRegex_(terme) + "(?![a-z0-9])").test(n);
}

/**
 * Le bloc correspond-il aux critères ?
 * Renvoie {contrat: code|null, domaine: bool, garde: bool}
 * garde = au moins un terme de contrat OU de domaine (un critère vide ne filtre pas).
 */
function correspondanceCriteres_(texte, crit) {
    const n = normaliserPourMotifs_(texte);
    const c = crit.motsContrat.find(m => contientTerme_(n, m.terme));
    // Domaine « marketing digital » : expression entière, ou tous ses mots significatifs présents.
    const domaine = crit.motsDomaine.some(d => contientTerme_(n, d) ||
        (d.indexOf(" ") !== -1 && d.split(" ").filter(w => w.length >= 4).every(w => contientTerme_(n, w))));
    const contrat = c ? c.code : null;
    const filtreContrat = crit.motsContrat.length > 0;
    const filtreDomaine = crit.motsDomaine.length > 0;
    const garde = (!filtreContrat && !filtreDomaine) || !!contrat || domaine;
    return {contrat: contrat, domaine: domaine, garde: garde};
}

/** Pertinence SANS IA d'un bloc structuré (contrat et domaine -> FORTE ; un seul -> MOYENNE). */
function pertinenceSansIA_(corr, crit) {
    const okContrat = !!corr.contrat || crit.motsContrat.length === 0;
    const okDomaine = corr.domaine || crit.motsDomaine.length === 0;
    if (okContrat && okDomaine) return {pertinence: "FORTE", raison: "Contrat et domaine correspondent à tes critères"};
    if (okContrat) return {pertinence: "MOYENNE", raison: "Contrat correspondant, domaine à vérifier"};
    return {pertinence: "MOYENNE", raison: "Domaine correspondant, contrat non précisé"};
}

/* ---------------------------------------------------------------------------
 * NIVEAU D'EXPÉRIENCE (sans IA)
 * Appliqué seulement si TYPES_CONTRAT ne contient que des contrats débutants (STAGE, ALTERNANCE).
 * Testé sur le titre du poste (texte normalisé : minuscules, sans accents).
 * ------------------------------------------------------------------------- */

/** Contrats « débutants » : si l'utilisatrice ne cherche que ceux-là, le filtre d'expérience s'applique. */
const JT_CONTRATS_DEBUTANTS = ["STAGE", "ALTERNANCE"];

/** Marqueurs de poste débutant (prioritaires sur les marqueurs expérimentés : « Product Manager Intern »). */
const JT_MARQUEURS_DEBUTANT = [
    "stage", "stages", "stagiaire", "intern", "interns", "internship", "alternance", "alternant", "alternante",
    "apprenti", "apprentie", "apprentissage", "apprenticeship", "work-study", "work study", "junior", "jr",
    "graduate", "fin d'etudes", "fin d etudes", "v.i.e", "volontariat international"
];

/** « VIE » en majuscules seulement (« assurance vie » n'est pas un VIE). Testé sur le titre ORIGINAL. */
const JT_MARQUEUR_VIE = /(?<![A-Za-z])V\.?I\.?E(?![A-Za-z])/;

/** Marqueurs de poste expérimenté. */
const JT_MARQUEURS_EXPERIMENTE = [
    "senior", "sr", "lead", "principal", "staff", "head of", "director", "directeur", "directrice",
    "manager", "confirme", "confirmee", "experimente", "experimentee"
];

/** « 5+ ans », « 3+ years », « 5 ans d'expérience », « 3 years of experience ». */
const JT_EXPERIENCE_ANNEES = /(?<![a-z0-9])\d+\s*\+\s*(ans|years?|yrs)(?![a-z])|(?<![a-z0-9])\d+\s*(ans|years?)\s*(d'|de |of )\s*(experience|exp)/;

/** Exceptions : « manager » qui n'en est pas un. */
const JT_EXCEPTIONS_EXPERIMENTE = /(assistante? manager|chef de projet junior|manager trainee|management trainee)/;

/**
 * Niveau d'un intitulé de poste : "DEBUTANT", "EXPERIMENTE" ou null (rien d'explicite).
 * Débutant prioritaire ; les exceptions (« assistant manager »…) ne comptent pas comme expérimentées.
 */
function niveauPoste_(titre) {
    const brut = String(titre || "");
    const n = normaliserPourMotifs_(brut).replace(/[’‘]/g, "'");
    if (JT_MARQUEURS_DEBUTANT.some(m => contientTerme_(n, m)) || JT_MARQUEUR_VIE.test(brut)) return "DEBUTANT";
    const sansExceptions = n.replace(new RegExp(JT_EXCEPTIONS_EXPERIMENTE.source, "g"), " ");
    if (JT_MARQUEURS_EXPERIMENTE.some(m => contientTerme_(sansExceptions, m)) || JT_EXPERIENCE_ANNEES.test(sansExceptions)) return "EXPERIMENTE";
    return null;
}

/** Le filtre d'expérience s'applique-t-il ? (uniquement des contrats débutants) */
function filtreExperienceActif_(typesContrat) {
    const t = (typesContrat || []).map(x => String(x).toUpperCase());
    return t.length > 0 && t.every(x => JT_CONTRATS_DEBUTANTS.indexOf(x) !== -1);
}

/**
 * Décision finale pour une offre (pure), après le pré-filtre mots-clés.
 *  o : {titre, corr, crit, pertinence (proposée par l'IA ou null), raison, contrat (code ou texte), modeSansContrat,
 *       niveauIA (prompt Offres v2 : DEBUTANT | EXPERIMENTE | INCONNU, utilisé si le titre ne dit rien)}
 * Renvoie {garder: bool, pertinence, raison, motif: "experimente" | "masquee" | "hors_cible" | null}
 *  - contrats débutants seulement : titre expérimenté -> HORS_CIBLE ; titre débutant + domaine -> FORTE
 *  - aucun contrat précisé (ni dans le texte, ni par l'IA, ni marqueur débutant) + réglage MASQUER -> masquée
 */
function evaluerOffre_(o) {
    const filtre = filtreExperienceActif_(o.crit.typesContrat);
    const niveauTitre = filtre ? niveauPoste_(o.titre) : null;
    const niveau = niveauTitre || (filtre && (o.niveauIA === "DEBUTANT" || o.niveauIA === "EXPERIMENTE") ? o.niveauIA : null);
    if (niveau === "EXPERIMENTE") return {garder: false, motif: "experimente", pertinence: "HORS_CIBLE", raison: "Poste expérimenté"};
    let pertinence = o.pertinence;
    let raison = o.raison;
    if (!pertinence) {
        const p = pertinenceSansIA_(o.corr, o.crit);
        pertinence = p.pertinence;
        raison = p.raison;
    }
    if (pertinence === "HORS_CIBLE") return {garder: false, motif: "hors_cible", pertinence: pertinence, raison: raison};
    if (niveau === "DEBUTANT" && (o.corr.domaine || o.crit.motsDomaine.length === 0)) {
        pertinence = "FORTE";
        raison = "Poste débutant dans ton domaine";
    }
    const contratConnu = !!o.contrat || niveau === "DEBUTANT";
    if (!contratConnu && o.modeSansContrat === "MASQUER") return {garder: false, motif: "masquee", pertinence: pertinence, raison: raison};
    return {garder: true, motif: null, pertinence: pertinence, raison: raison};
}

/** Contrat renvoyé par l'IA -> code connu si possible. */
function contratNormalise_(texte, defaut) {
    if (!texte) return defaut || "";
    const n = normaliserPourMotifs_(texte);
    const code = Object.keys(JT_SYNONYMES_CONTRAT).find(k => k === String(texte).toUpperCase() ||
        JT_SYNONYMES_CONTRAT[k].some(s => contientTerme_(n, s)));
    return code || String(texte).substring(0, 40);
}

/* ---------------------------------------------------------------------------
 * PIPELINE
 * ------------------------------------------------------------------------- */

/** Texte d'une alerte : texte brut s'il contient des liens, sinon HTML converti. */
function texteAlerte_(message) {
    const plain = message.getPlainBody() || "";
    if ((plain.match(/https?:\/\//g) || []).length >= 3) return plain;
    return htmlVersTexte_(message.getBody() || "") || plain;
}

/** Liste d'ids (DRY_RUN) déjà analysés, pour ne pas rappeler l'IA sur la même alerte. */
function lireIdsTestOffres_() {
    const v = jsonSur_(propUtilisateur_(JT_PROP_TEST_OFFRES_VUS), []);
    return Array.isArray(v) ? v : [];
}

/**
 * Pipeline Offres. options : {budget} (budget temps partagé). Renvoie le bilan.
 */
function pipelineOffres_(options) {
    const opts = options || {};
    const nom = "pipelineOffres";
    const r = reglages_();
    const dryRun = r.DRY_RUN;
    const budget = opts.budget || creerBudget_(JT_BUDGET_MS);
    const debutEpoch = Math.floor(Date.now() / 1000);
    const ctx = contexteTri_();
    const apres = lireCurseur_(JT_CURSEUR_OFFRES) - JT_RECOUVREMENT_CURSEUR_S;
    const q = requeteOffres_(ctx, "after:" + apres, true);
    const stats = {
        dryRun: dryRun, alertes: 0, blocs: 0, ecartesMotsCles: 0, doublons: 0, sansIA: 0, envoyesIA: 0, appelsIA: 0,
        horsCible: 0, experimentes: 0, masquees: 0, ajoutees: 0, arretBudget: false, plafondGmail: false, arretIA: ""
    };
    if (!q) {
        writeLog_(nom, "Aucune source d'alertes emploi suivie : rien à analyser (ajoute-en dans Réglages).", "Non", "");
        return stats;
    }

    // N0 : tous les messages reçus après le curseur (une alerte quotidienne peut s'empiler dans la même conversation).
    // Parcours du plus récent au plus ancien, arrêt au premier message antérieur au curseur : une conversation
    // LinkedIn peut contenir des centaines d'alertes, et chaque getDate() / getFrom() est un appel Gmail.
    const chrono = creerChrono_();
    const moi = utilisateurCourant_();
    const vusTest = dryRun ? lireIdsTestOffres_() : [];
    const threads = GmailApp.search(q, 0, JT_MAX_THREADS_REQUETE);
    stats.plafondGmail = threads.length >= JT_MAX_THREADS_REQUETE;
    const mails = [];
    threads.forEach(t => {
        const messages = t.getMessages();
        for (let k = messages.length - 1; k >= 0; k--) {
            const m = messages[k];
            const date = m.getDate();
            if (date.getTime() / 1000 < apres) break;
            const de = m.getFrom();
            if (adresseSeule_(de) === moi || vusTest.indexOf(m.getId()) !== -1) continue;
            mails.push({message: m, thread: t, de: de, date: date, enAttente: 0, fini: false});
        }
    });
    chrono.etape("Gmail");

    const crit = criteresDepuisReglages_(r);
    const cles = clesOffresExistantes_();
    const liens = liensOffresExistants_();
    const offres = [];
    const aIA = [];

    for (let i = 0; i < mails.length; i++) {
        if (budget.epuise()) {
            stats.arretBudget = true;
            break;
        }
        const mail = mails[i];
        stats.alertes++;
        const structuree = sourceStructuree_(mail.de);
        const source = structuree || nomAffichage_(mail.de) || extraireDomaine_(adresseSeule_(mail.de));
        decouperBlocs_(texteAlerte_(mail.message)).forEach(bloc => {
            stats.blocs++;
            const corr = correspondanceCriteres_(bloc.texte, crit);
            if (!corr.garde) {
                stats.ecartesMotsCles++;
                return;
            }
            const canon = canonLien_(bloc.lien);
            if (liens[canon]) {
                stats.doublons++;
                return;
            }
            liens[canon] = true;
            const p = structuree ? parserBlocStructure_(bloc, structuree) : null;
            // Poste expérimenté alors qu'on ne cherche qu'un stage / une alternance : écarté sans IA.
            if (filtreExperienceActif_(crit.typesContrat) && niveauPoste_(p ? p.poste : bloc.lignes[0]) === "EXPERIMENTE") {
                stats.experimentes++;
                return;
            }
            if (p) {
                const cle = cleOffre_(p.entreprise, p.poste);
                if (cles[cle]) {
                    stats.doublons++;
                    return;
                }
                cles[cle] = true;
                const ev = evaluerOffre_({titre: p.poste, corr: corr, crit: crit, pertinence: null, contrat: corr.contrat, modeSansContrat: r.OFFRES_SANS_CONTRAT});
                stats.sansIA++;
                if (!ev.garder) {
                    stats[ev.motif === "masquee" ? "masquees" : "horsCible"]++;
                    return;
                }
                offres.push({
                    entreprise: p.entreprise, poste: p.poste, lieu: p.lieu || "", contrat: corr.contrat || "",
                    pertinence: ev.pertinence, raison: ev.raison, lien: bloc.lien, source: source, recu_le: mail.date, cle: cle
                });
                return;
            }
            mail.enAttente++;
            aIA.push({bloc: bloc, mail: mail, corr: corr, source: source});
        });
        mail.fini = true;
    }

    chrono.etape("découpage");
    // N4 : l'IA note les blocs restants, 15 par appel
    let arret = null;
    for (let i = 0; i < aIA.length; i += JT_TAILLE_LOT_OFFRES) {
        const lot = aIA.slice(i, i + JT_TAILLE_LOT_OFFRES);
        if (arret) break;
        lot.forEach((e, k) => { e.idIA = "b" + (k + 1); });
        let data;
        try {
            stats.appelsIA++;
            data = appelerGemini_({
                modele: r.MODELE_SOURCING,
                role: "MODELE_SOURCING",
                systemInstruction: promptOffresVersion_(r.PROMPT_VERSION, crit).instruction,
                contenu: contenuOffres_(lot.map(e => ({idIA: e.idIA, texte: e.bloc.texte}))),
                schema: promptOffresVersion_(r.PROMPT_VERSION, crit).schema,
                maxTokens: jetonsOffres_(lot.length),
                budget: budget
            });
        } catch (e) {
            if (!e.ia) throw e;
            if (JT_ERREURS_IA_BLOQUANTES.indexOf(e.code) !== -1) {
                arret = {code: e.code, message: e.message};
                break;
            }
            writeLog_(nom, `Lot de ${lot.length} bloc(s) non analysé.`, erreurIAGrave_(e.code) ? "Oui" : "Non", e.message);
            lot.forEach(x => { x.mail.enAttente--; });
            continue;
        }
        stats.envoyesIA += lot.length;
        const parId = {};
        ((data && data.offres) || []).forEach(o => { if (o && o.bloc_id) parId[String(o.bloc_id)] = o; });
        lot.forEach(e => {
            e.mail.enAttente--;
            const o = parId[e.idIA];
            if (!o || o.pertinence === "HORS_CIBLE" || JT_ENUMS.PERTINENCE.indexOf(o.pertinence) === -1) {
                stats.horsCible++;
                return;
            }
            const entreprise = nettoyerEntreprise_(o.entreprise);
            const poste = nettoyerPoste_(o.poste);
            const contrat = contratNormalise_(o.contrat, e.corr.contrat);
            const ev = evaluerOffre_({
                titre: poste || e.bloc.lignes[0], corr: e.corr, crit: crit, pertinence: o.pertinence,
                raison: couperMots_(o.raison, 12), contrat: contrat, modeSansContrat: r.OFFRES_SANS_CONTRAT, niveauIA: o.niveau
            });
            if (!ev.garder) {
                stats[ev.motif === "masquee" ? "masquees" : ev.motif === "experimente" ? "experimentes" : "horsCible"]++;
                return;
            }
            offres.push({
                entreprise: entreprise || "", poste: poste || "", lieu: o.lieu ? String(o.lieu).substring(0, 100) : "",
                contrat: contrat,
                pertinence: ev.pertinence, raison: ev.raison,
                lien: e.bloc.lien, source: e.source, recu_le: e.mail.date,
                cle: entreprise || poste ? cleOffre_(entreprise, poste) : "lien|" + canonLien_(e.bloc.lien)
            });
        });
    }
    if (arret) {
        stats.arretIA = arret.code;
        writeLog_(nom, "Analyse IA des offres interrompue : les alertes concernées seront reprises au prochain passage.",
            erreurIAGrave_(arret.code) ? "Oui" : "Non", arret.message);
    }
    if (arret) noterArretIA_(arret); // effacé seulement par le Suivi, pour ne pas masquer une erreur de l'autre analyse

    chrono.etape("IA");
    // Une alerte est terminée si tous ses blocs ont été traités.
    const finis = mails.filter(m => m.fini && m.enAttente <= 0);
    if (dryRun) {
        stats.ajoutees = offres.length;
        writeLogs_(offres.map(o => [nom + " [TEST]", `${o.pertinence} · ${o.poste || "?"} · ${o.entreprise || "?"} · ${o.lieu || "-"} · ${o.contrat || "-"} · ${o.raison} · ${o.source}`]));
        const ids = lireIdsTestOffres_().concat(finis.map(m => m.message.getId())).slice(-300);
        setPropUtilisateur_(JT_PROP_TEST_OFFRES_VUS, JSON.stringify(ids));
    } else {
        const res = ajouterOffres_(offres);
        stats.ajoutees = res.ajoutees;
        stats.doublons += res.doublons;
        poserLabelsOffres_(finis, mails, r.ARCHIVER_NEWSLETTERS);
        if (!stats.arretBudget && !stats.plafondGmail && !arret && finis.length === mails.length) avancerCurseur_(JT_CURSEUR_OFFRES, debutEpoch);
    }

    invaliderCachesLecture_();
    chrono.etape("écriture");
    stats.durees = chrono.durees();
    writeLog_(nom + (dryRun ? " [TEST]" : ""),
        `${stats.alertes} alerte(s) | ${stats.blocs} bloc(s) | ${stats.ecartesMotsCles} écarté(s) par mots-clés | ${stats.doublons} doublon(s) | ` +
        `${stats.sansIA} offre(s) lue(s) sans IA | ${stats.envoyesIA} bloc(s) notés par l'IA en ${stats.appelsIA} appel(s) | ` +
        `${stats.horsCible} hors cible | ${stats.experimentes} poste(s) expérimenté(s) écarté(s)` +
        (stats.masquees ? ` | ${stats.masquees} sans contrat précisé masquée(s)` : "") + ` | ${stats.ajoutees} offre(s) ${dryRun ? "trouvée(s) (non enregistrées)" : "ajoutée(s)"}` +
        (stats.arretBudget ? " | arrêt budget temps" : "") + (stats.plafondGmail ? " | plafond Gmail atteint" : "") +
        ` | durées : ${chrono.texte()}`,
        "Non", "");
    return stats;
}

/** JT/vu + JT/offres sur les conversations dont toutes les alertes lues sont terminées ; archivage en option. */
function poserLabelsOffres_(finis, tous, archiver) {
    const incomplets = {};
    tous.filter(m => finis.indexOf(m) === -1).forEach(m => { incomplets[m.thread.getId()] = true; });
    const threads = {};
    finis.forEach(m => {
        if (!incomplets[m.thread.getId()]) threads[m.thread.getId()] = m.thread;
    });
    const liste = Object.keys(threads).map(k => threads[k]);
    for (let i = 0; i < liste.length; i += 100) {
        const part = liste.slice(i, i + 100);
        labelJT_(JT_LABELS.VU).addToThreads(part);
        labelJT_(JT_LABELS.OFFRES).addToThreads(part);
        if (archiver) GmailApp.moveThreadsToArchive(part);
    }
}

if (typeof module !== "undefined") {
    module.exports = {
        canonLien_, lienOffrePlausible_, decouperBlocs_, parserBlocStructure_, criteresDepuisReglages_,
        correspondanceCriteres_, pertinenceSansIA_, contratNormalise_, sourceStructuree_, niveauPoste_, filtreExperienceActif_, evaluerOffre_
    };
}
