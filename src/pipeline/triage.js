/**
 * TRIAGE — niveaux N1 (métadonnées) et N2 (score texte), sans IA. Fonctions pures.
 *
 * Les motifs s'appliquent à un texte normalisé (minuscules, sans accents, apostrophes droites)
 * de MÊME LONGUEUR que l'original : un indice trouvé dans le texte normalisé
 * pointe au même endroit dans l'original (utile pour citer la « preuve »).
 *
 * Toutes les listes et tous les poids sont des DONNÉES : on les ajuste à partir
 * de l'onglet Echantillons sans toucher à la logique.
 */

/* ---------------------------------------------------------------------------
 * DONNÉES
 * ------------------------------------------------------------------------- */

/**
 * Outils de recrutement (ATS) : domaines COMPLETS d'envoi, groupés par outil.
 * Un sous-domaine est couvert (« hire.lever.co » par « lever.co »). Ajouter un domaine ici suffit :
 * la requête Gmail A, le score N1 et l'extraction de l'entreprise l'utilisent.
 */
const JT_ATS_DOMAINES = {
    workday: ["myworkday.com", "myworkdayjobs.com", "workday.com"],
    greenhouse: ["greenhouse.io", "greenhouse-mail.io"],
    lever: ["lever.co"],
    smartrecruiters: ["smartrecruiters.com", "smartrecruitersmail.com"],
    oracle: ["cloud.oracle.com", "oraclecloud.com"],
    makipeople: ["makipeople.com"],
    recruitmail: ["recruitmail.com"],
    welcomekit: ["welcomekit.co"],
    taleez: ["taleez.com"],
    profils: ["profils.org"],
    teamtailor: ["teamtailor.com", "teamtailor-mail.com"],
    recruitee: ["recruitee.com"],
    workable: ["workable.com", "workablemail.com"],
    ashby: ["ashbyhq.com"],
    icims: ["icims.com", "icims.eu"],
    taleo: ["taleo.net"],
    successfactors: ["successfactors.com", "successfactors.eu"],
    jobvite: ["jobvite.com"],
    jazzhr: ["jazzhr.com", "applytojob.com"],
    personio: ["personio.de", "personio.com", "personio.fr"],
    flatchr: ["flatchr.io"],
    beetween: ["beetween.com"],
    digitalrecruiters: ["digitalrecruiters.com"],
    talentsoft: ["talentsoft.com"],
    cornerstone: ["cornerstoneondemand.com", "csod.com"],
    breezy: ["breezy.hr"],
    bamboohr: ["bamboohr.com"],
    join: ["join.com"],
    jobteaser: ["jobteaser.com"],
    welcometothejungle: ["welcometothejungle.com", "wttj.co"],
    hellowork: ["hellowork.com"],
    indeed: ["indeedemail.com"]
};

/** Liste à plat des domaines ATS. */
const JT_ATS = Object.keys(JT_ATS_DOMAINES).reduce((acc, k) => acc.concat(JT_ATS_DOMAINES[k]), []);

/** Adresses LinkedIn liées aux candidatures (le reste de LinkedIn n'est pas un ATS). */
const JT_ATS_ADRESSES = ["jobs-noreply@linkedin.com", "hit-reply@linkedin.com"];

/** Sujets qui ne sont jamais une réponse de recruteur (sauf expéditeur ATS : simple malus). */
const JT_SUJETS_NEGATIFS = /\b(facture|commande|livraison|promo|soldes|webinar|webinaire|newsletter|security alert|alerte de securite|nouvelle connexion|code de verification|verification code|verify your email|verifiez votre (adresse|e-?mail)|mot de passe|password|sondage|survey|feedback on your|votre avis|logement|residence|colocation|admission|frais de (?:candidature|scolarite|dossier)|application fee|tuition)\b/;

/**
 * Hors emploi (dans le texte) : logement, école, programme payant. Expéditeur non ATS => IGNORE.
 * (« candidature » est aussi utilisé pour un logement ou une admission.)
 */
const JT_HORS_EMPLOI = [
    /\b(pour une|dossier de|demande de) (location|logement)\b/,
    /\bresidence\b.{0,60}\b(complete|disponib)/,
    /\bdemande de logement\b/,
    /\bfrais de (scolarite|candidature|dossier|programme)\b/,
    /\b(tuition|application) fee/,
    /\bcout de l.accompagnement\b/,
    /\b(programme?|program|ecole|school|master|bachelor|mba) .{0,40}\b(admission|candidat(ure)? a l.ecole|inscription)\b/
];

/**
 * Familles « décision » : une seule famille dominante => catégorie connue sans IA.
 * Poids appliqué une fois par famille touchée.
 */
const JT_FAMILLES = {
    ACCUSE_RECEPTION: {
        poids: 4,
        motifs: [
            /bien recu (votre|ta) candidature/,
            /candidature (a |a bien |a ete |est |a bien ete |vient d.etre )?(bien )?(enregistree|recue|transmise|envoyee|prise en compte)/,
            /nous accusons (bonne )?reception/,
            /accuse de reception/,
            /merci (pour|de) (votre|ta) candidature/,
            /merci d.avoir postule/,
            /thank(s| you) for (your )?appl(ying|ication)/,
            /we (have |ve )?received your application/,
            /application (was |has been )?(successfully )?(submitted|received)/,
            /your application (was|has been) sent/,
            /remercions? (vivement |sincerement )?(pour|de) (votre|ta) candidature/,
            /nous vous (re)?contacterons (prochainement |rapidement )?pour vous (indiquer|informer)/,
            /(actively )?reviewing (your |all |the )?applications?/,
            /(candidature|dossier) (est )?en cours d.(examen|etude|analyse|traitement)/
        ]
    },
    REFUS: {
        poids: 4,
        motifs: [
            /\bpas (pu |pouvoir )?(y )?donner (de |une )?suite/,
            /\bne (pouvons|pourrons|sommes en mesure de) (\w+ )?(y )?donner (une )?suite/,
            /\bne donnerons pas (de )?suite/,
            /\bpas (ete )?retenue?s?\b/,
            /\bne pas retenir\b/,
            /\bne correspond(ait)? pas\b/,
            /\bautres? (profils?|candidat)/,
            /\b(avons le|au) regret\b/,
            /\bregrettons de\b/,
            /\bmalheureusement\b/,
            /\bunfortunately\b/,
            /not (to )?(move|moving|proceed|proceeding) forward/,
            /move forward with (other|another)/,
            /regret to inform/,
            /(won.t|will not|not) be (progressing|moving forward|proceeding|taking .{0,20} further)/,
            /(not been|were not|was not|not) selected/,
            /decided (not to|to pursue other)/,
            /(poste|position|role|offre|mission)\b.{0,60}\b(a ete|est( deja)?|has been|is now|was) (tres rapidement )?(pourvue?|filled|closed)/,
            /\bdeja pourvue?\b/,
            /(trouve|found) (notre|our) (futur|future|new)/,
            /pas (pu |pouvoir )?avancer (sur|avec)/
        ]
    },
    ENTRETIEN: {
        poids: 4,
        motifs: [
            /\bentretien/,
            /\binterview/,
            /(prendre|fixer|convenir d.|planifier) (un )?rendez.vous/,
            /\b(vos|tes|quelles sont vos|your) disponibilites\b|\bdisponibilites pour (un|une|echanger)/,
            /(votre|ton) (profil|candidature) nous interesse/,
            /(impatients?|ravis?|heureux) d.echanger avec (vous|toi)/,
            /nous (re)?contacter (rapidement |directement )?(au|par telephone)/,
            /\bcalendly\b/,
            /schedule (a |an )?(call|time|meeting|interview)/,
            /etude de cas/,
            /(echange|appel) telephonique/,
            /phone screen/
        ]
    },
    ACTION_REQUISE: {
        poids: 4,
        motifs: [
            /necessite (obligatoirement )?le passage d.un test/,
            /un test (en ligne )?est necessaire/,
            /(realiser|passer|completer) (ce|le|votre|un) test/,
            /(please )?complete (the|this|your|a) .{0,30}assessment/,
            /\b(hirevue|codingame|assessfirst|pymetrics|maki(people)?|talentoday)\b/,
            /continuer a postuler/,
            /version provisoire de (votre|ta) candidature/,
            /(completez|finalisez|completer|finaliser) (votre|ta) candidature/,
            /(complete|finish) your application/,
            /(documents?|pieces?) (justificatives? )?manquant/,
            /merci de nous (faire parvenir|transmettre|envoyer)/
        ]
    },
    OFFRE: {
        poids: 4,
        motifs: [
            /promesse d.embauche/,
            /offer letter/,
            /(heureux|heureuse|ravis?|ravies?) de vous (proposer|annoncer)/,
            /convention de stage/,
            /(pleased|happy|delighted) to (offer|extend)/,
            /offer you the (position|role)/
        ]
    }
};

/** Contexte RH faible : +1 par motif touché, plafonné à +2. */
const JT_CONTEXTE_RH = {
    poids: 1,
    plafond: 2,
    motifs: [/\bcandidature/, /\bposte\b/, /\bstage\b/, /\balternance\b/, /\brecrutement/, /\bposition\b/, /\brole\b/, /\binternship/, /\bhiring\b/]
};

/** Notifications de plateforme sans décision, sondages, alertes : -4 (une fois). */
const JT_NOTIFICATIONS = {
    poids: -4,
    motifs: [
        /a consulte (votre|ton) profil/,
        /viewed your profile/,
        /offres? (d.emploi )?(similaires|recommandees)/,
        /jobs you may be interested/,
        /completez (votre|ton) profil/,
        /\bsondage\b/,
        /\bsurvey\b/,
        /questionnaire de satisfaction/,
        /(votre|ton) avis sur (votre|ton) experience/,
        /feedback on your/,
        /rate your (experience|application)/,
        /(nouvelles?|new) (offres?|jobs?) (pour|for|qui|that|matching)/,
        /alerte(s)? (emploi|e-?mail)/,
        /job alert/,
        /\bwebinai?re?\b/,
        /\b(inscris.toi|inscrivez.vous|register now|save your seat)\b/,
        // Recommandations d'offres (« NTT DATA recrute au poste de AI Engineer », « Acme is hiring »)
        /\brecrute (au|pour le) poste\b/,
        /\bis hiring\b/,
        /\b(pourrai(en)?t vous interesser|you might be interested|recommended for you|recommandee?s? pour (vous|toi))\b/,
        /\b(pool|bassin|vivier) de talents\b/,
        /\btalent (pool|community)\b/
    ]
};

/**
 * Phrases conditionnelles ou de politesse : elles ne comptent pas pour REFUS / ENTRETIEN / OFFRE.
 * Ex. « Sans réponse de notre part sous 3 semaines, considérez que votre candidature n'a pas été retenue. »
 */
const JT_CONDITIONNEL = [
    /\bsans (reponse|nouvelles?|retour)\b/,
    /\bfaute de (reponse|retour)/,
    /\bsi (vous ne recevez|vous n.avez|nous ne (revenons|reviendrons)|votre (profil|candidature)|ton (profil|candidature)|tel est le cas|c.est le cas)/,
    /\ben cas de (reponse positive|retour positif|preselection)/,
    /\bdans le cas ou\b/,
    /\bif (you (do not|don.t) hear|your (profile|application|background|experience)|we (feel|think|decide|believe)|selected|shortlisted)/,
    /\bshould (your|you|we)\b/,
    /\bnous (vous )?(re)?contacterons\b/,
    /\b(nous )?reviendrons vers vous\b/,
    /\bwe (will|ll) (be in touch|contact you|reach out)/
];

/** Évocation d'un entretien PASSÉ (ne vaut pas invitation). */
const JT_ENTRETIEN_PASSE = /\b(suite a|apres|merci pour|lors de|pendant|durant) (votre|notre|nos|ton|l.)(\s\w+)? (entretien|echange|interview|rencontre)|\bmerci pour le temps\b|\bafter (your|our) (interview|conversation|call)|\bthank you for (your time|interviewing|taking the time)/;

/* ---------------------------------------------------------------------------
 * OUTILS
 * ------------------------------------------------------------------------- */

/** Minuscules, sans accents, apostrophes droites — longueur IDENTIQUE à l'original. */
function normaliserPourMotifs_(t) {
    const s = String(t || "");
    let out = "";
    for (let i = 0; i < s.length; i++) {
        const c = s.charAt(i);
        if (c === "’" || c === "‘" || c === "`") {
            out += "'";
            continue;
        }
        const n = c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
        out += n.length === 1 ? n : (n.charAt(0) || " ");
    }
    return out;
}

/** Adresse e-mail seule, en minuscules. */
function adresseSeule_(de) {
    const m = String(de || "").match(/<([^>]+)>/);
    return (m ? m[1] : String(de || "")).trim().toLowerCase();
}

/** L'expéditeur est-il un outil de recrutement ? */
function estAts_(de) {
    const adresse = adresseSeule_(de);
    if (JT_ATS_ADRESSES.indexOf(adresse) !== -1) return true;
    return correspondListe_(adresse, JT_ATS);
}

/**
 * L'adresse correspond-elle à une entrée de liste ?
 * Entrée avec @ : adresse exacte. Sinon : domaine égal ou sous-domaine (« linkedin.com » couvre « e.linkedin.com »).
 */
function correspondListe_(de, liste) {
    const adresse = adresseSeule_(de);
    const domaine = extraireDomaine_(adresse);
    return (liste || []).some(entree => {
        const e = String(entree || "").trim().toLowerCase().replace(/^@/, "");
        if (!e) return false;
        if (e.indexOf("@") !== -1) return adresse === e;
        return domaine === e || domaine.slice(-(e.length + 1)) === "." + e;
    });
}

/** Découpe un texte en phrases {debut, fin} (indices dans le texte). */
function phrases_(t) {
    const res = [];
    const re = /[^.!?\n]+[.!?]*/g;
    let m;
    while ((m = re.exec(t))) {
        if (m[0].trim()) res.push({debut: m.index, fin: m.index + m[0].length});
    }
    return res;
}

/* ---------------------------------------------------------------------------
 * N1 — MÉTADONNÉES
 * ------------------------------------------------------------------------- */

/**
 * Tri sur l'expéditeur et le sujet, sans lire le corps.
 * ctx : {domainesIgnores, sourcesNewsletters, domainesConnus}
 * Renvoie {decision: "IGNORE"|"OFFRES"|"CONTINUER", score, motifs}
 */
function trierMetadonnees_(de, sujet, ctx) {
    const c = ctx || {};
    if (correspondListe_(de, c.domainesIgnores)) return {decision: "IGNORE", score: 0, motifs: ["expediteur_ignore"]};
    // Une source déclarée par domaine (« linkedin.com ») ne doit pas avaler les adresses de candidature
    // (jobs-noreply@linkedin.com : « votre candidature a été envoyée »).
    const adresseCandidature = JT_ATS_ADRESSES.indexOf(adresseSeule_(de)) !== -1;
    if (!adresseCandidature && correspondListe_(de, c.sourcesNewsletters)) return {decision: "OFFRES", score: 0, motifs: ["source_newsletter"]};
    // Mail transféré par un proche (« Fwd: … » depuis un webmail) : il concerne quelqu'un d'autre.
    if (/^\s*(fwd?|tr|wg)\s*:/i.test(String(sujet || "")) && JT_WEBMAILS.indexOf(extraireDomaine_(adresseSeule_(de))) !== -1) {
        return {decision: "IGNORE", score: 0, motifs: ["transfert_proche"]};
    }
    const ats = estAts_(de);
    // domainesConnus : domaines OU adresses appris sur les candidatures actives (voir cleExpediteur_)
    const connu = correspondListe_(de, c.domainesConnus);
    const negatif = JT_SUJETS_NEGATIFS.exec(normaliserPourMotifs_(sujet));
    const motifs = [];
    let score = 0;
    if (ats) motifs.push("expediteur_ats");
    if (connu) motifs.push("domaine_connu");
    if (ats || connu) score += 3;
    // Message écrit par une personne depuis un domaine d'entreprise (recruteuse) : jamais écarté sur un score faible.
    const domaineExp = extraireDomaine_(adresseSeule_(de));
    if (!ats && !connu && domaineExp && JT_WEBMAILS.indexOf(domaineExp) === -1 && ressembleNomPersonne_(nomAffichage_(de))) {
        motifs.push("expediteur_personne");
        score += 2;
    }
    if (negatif) {
        motifs.push("sujet_negatif:" + negatif[0]);
        if (!ats && !connu) return {decision: "IGNORE", score: 0, motifs: motifs};
        score -= 2;
    }
    return {decision: "CONTINUER", score: score, motifs: motifs};
}

/* ---------------------------------------------------------------------------
 * N2 — SCORE TEXTE
 * ------------------------------------------------------------------------- */

/**
 * Score du texte (sujet + début du corps nettoyé).
 * Renvoie {score, familles: [noms], motifs: [...], preuves: {FAMILLE: {debut, fin}}}
 * preuves = phrase où la famille a été trouvée (indices dans le texte fourni).
 */
function scorerTexte_(texte) {
    const n = normaliserPourMotifs_(texte);
    const ph = phrases_(n);
    const phraseDe = i => ph.find(p => i >= p.debut && i < p.fin) || {debut: i, fin: i};
    const conditionnelle = p => JT_CONDITIONNEL.some(re => re.test(n.substring(p.debut, p.fin)));

    let score = 0;
    const familles = [];
    const motifs = [];
    const preuves = {};

    // Repère les phrases contenant un refus (pour neutraliser un « entretien » cité dans un refus)
    const phrasesRefus = [];

    ["REFUS", "OFFRE", "ACTION_REQUISE", "ACCUSE_RECEPTION", "ENTRETIEN"].forEach(fam => {
        const def = JT_FAMILLES[fam];
        for (let k = 0; k < def.motifs.length; k++) {
            const re = new RegExp(def.motifs[k].source, "g");
            let m;
            let trouve = null;
            while ((m = re.exec(n))) {
                const p = phraseDe(m.index);
                const decision = fam !== "ACCUSE_RECEPTION";
                if (decision && conditionnelle(p)) continue;
                const texteP = n.substring(p.debut, p.fin);
                if (fam === "ENTRETIEN" && (JT_ENTRETIEN_PASSE.test(texteP) || phrasesRefus.some(r => r.debut === p.debut))) continue;
                trouve = {m: m, p: p};
                break;
            }
            if (trouve) {
                if (familles.indexOf(fam) === -1) {
                    familles.push(fam);
                    score += def.poids;
                    preuves[fam] = trouve.p;
                }
                motifs.push(fam + ":" + trouve.m[0].trim());
                if (fam === "REFUS") phrasesRefus.push(trouve.p);
            }
        }
    });

    // Indice de lien « rejected » (ex. LinkedIn …application_rejected…) : refus, preuve = l'indice.
    const indiceRefus = /\[indice lien l\d+ : rejected\]/.exec(n);
    if (indiceRefus && familles.indexOf("REFUS") === -1) {
        familles.push("REFUS");
        score += JT_FAMILLES.REFUS.poids;
        preuves.REFUS = phraseDe(indiceRefus.index);
        motifs.push("REFUS:indice lien rejected");
    }

    // Priorités : un refus ou une action demandée commence presque toujours par « merci pour votre candidature ».
    if (familles.indexOf("ACCUSE_RECEPTION") !== -1 && (familles.indexOf("REFUS") !== -1 || familles.indexOf("ACTION_REQUISE") !== -1)) {
        familles.splice(familles.indexOf("ACCUSE_RECEPTION"), 1);
        score -= JT_FAMILLES.ACCUSE_RECEPTION.poids;
        delete preuves.ACCUSE_RECEPTION;
        motifs.push("priorite:accuse_ignore");
    }
    // Un test en ligne n'est pas un entretien (l'invitation humaine reste ENTRETIEN si elle est seule).
    if (familles.indexOf("ACTION_REQUISE") !== -1 && familles.indexOf("ENTRETIEN") !== -1 && !/\b(teams|zoom|google meet|visio|rendez.vous)\b/.test(n)) {
        familles.splice(familles.indexOf("ENTRETIEN"), 1);
        score -= JT_FAMILLES.ENTRETIEN.poids;
        delete preuves.ENTRETIEN;
        motifs.push("priorite:entretien_ignore");
    }

    let faible = 0;
    JT_CONTEXTE_RH.motifs.forEach(re => {
        const m = re.exec(n);
        if (m) {
            faible++;
            motifs.push("contexte:" + m[0].trim());
        }
    });
    score += Math.min(faible, JT_CONTEXTE_RH.plafond) * JT_CONTEXTE_RH.poids;

    // Le malus ne s'applique pas à un mail qui contient une décision (les refus finissent souvent par
    // « d'autres offres pourraient vous intéresser » ou « rejoignez notre talent community »).
    const decision = familles.some(f => f !== "ACCUSE_RECEPTION");
    const notif = JT_NOTIFICATIONS.motifs.map(re => re.exec(n)).find(Boolean);
    if (notif) {
        if (!decision) score += JT_NOTIFICATIONS.poids;
        motifs.push("notification:" + notif[0].trim());
    }
    const horsEmploi = JT_HORS_EMPLOI.map(re => re.exec(n)).find(Boolean);
    if (horsEmploi) motifs.push("hors_emploi:" + horsEmploi[0].trim());
    return {score: score, familles: familles, motifs: motifs, preuves: preuves, horsEmploi: !!horsEmploi};
}

/** Extrait une citation courte (20 mots max) de l'original autour d'une phrase. */
function citation_(texteOriginal, p) {
    if (!p) return "";
    const mots = texteOriginal.substring(p.debut, p.fin).replace(/\s+/g, " ").trim().split(" ");
    return mots.slice(0, 20).join(" ") + (mots.length > 20 ? " …" : "");
}

/* ---------------------------------------------------------------------------
 * ENTONNOIR N1 -> N3 (un mail)
 * ------------------------------------------------------------------------- */

/** Taille du début de texte utilisé pour le score N2. */
const JT_TAILLE_TEXTE_SCORE = 600;

/**
 * Fait passer un mail dans l'entonnoir sans IA.
 * mail : {de, sujet, corps (texte brut), html}
 * ctx  : {domainesIgnores, sourcesNewsletters, domainesConnus}
 *
 * Renvoie :
 *  niveau     N1 | N2 | N3 | N4  (niveau où le mail sort de l'entonnoir ; N4 = doit aller à l'IA)
 *  decision   IGNORE | OFFRES | PROPOSITION | IA
 *  score, motifs, familles
 *  categorie  catégorie connue sans IA (N3), ou indice pour l'IA (N4), sinon null
 *  entreprise, poste, preuve, confiance
 *  texte, liens  texte nettoyé (1 200 car. max) et table [Ln] -> URL, prêts pour l'IA
 */
/* ---------------------------------------------------------------------------
 * HORS EMPLOI : logement (et école). Le mot « candidature » sert aussi pour un logement
 * (CROUS, Studélites, Fac-Habitat, CLJT, FJT…). Ces mails ne doivent JAMAIS devenir des
 * candidatures de stage : ils sont classés à part (domaine LOGEMENT) avec leur propre statut.
 * ------------------------------------------------------------------------- */

/** Expéditeurs de logement connus (suffixes de domaine). */
const JT_LOGEMENT_DOMAINES = [
    "lescrous.fr", "crous-creteil.fr", "crous-lyon.fr", "crous-paris.fr", "crous-versailles.fr", "crous-grenoble.fr",
    "studelites.com", "infofachabitat.net", "fac-habitat.com", "gdc-logement.fr", "alfi-asso.org",
    "habitat-humanisme.fr", "habitat-humanisme.org", "habitatjeunes.org", "visale.fr",
    "studapart.com", "lokaviz.fr", "residetape.fr", "nockee.fr", "estudines.fr", "nexity-studea.com", "twenty-campus.com", "kley.fr"
];

/**
 * Vocabulaire du logement (texte normalisé). FORT : suffit seul. FAIBLE : seulement s'il n'y a
 * aucun signal d'emploi (une candidature chez un bailleur ou chez Action Logement reste un emploi).
 */
const JT_LOGEMENT_FORTS = [
    /\b(demande de (reservation|logement|chambre)|dossier de location|pour une location|demande d.hebergement)\b/,
    /\b(fjt|foyer de jeunes travailleurs|residence (etudiante|universitaire|sociale))\b/,
    /\b(colocation|colocataire|garantie visale)\b/,
    // « état des lieux » seulement avec un mot de logement : « faisons un état des lieux de votre parcours » est un recruteur.
    /\betat des lieux\b.{0,80}\b(logement|appartement|chambre|studio|bail|locataire|residence|cles)\b|\b(logement|appartement|chambre|studio|bail|locataire|residence)\b.{0,80}\betat des lieux\b/
];
const JT_LOGEMENT_FAIBLES = [
    /\blogements?\b/,
    /\b(crous|visale|loyers?|bail|chambre (etudiante|en residence))\b/
];
const JT_SIGNAUX_EMPLOI = /\b(au poste|le poste|pour le poste|offre d.emploi|recrutement|entretien|cdi|cdd|alternance|stagiaire|your application|job)\b/;

/** Statut d'une demande de logement, sans IA. */
const JT_LOGEMENT_STATUTS = [
    ["ACCEPTEE", /\b(logement|chambre|studio) (vous )?(est|a ete) attribue|votre (demande|dossier) (a ete )?accepte|proposition de (logement|chambre)|attribution de (logement|chambre)\b/],
    ["REFUSEE", /\b(refusee?|classe sans suite|pas (pu |pouvoir )?(donner|etre donne) (une )?suite favorable|ne pouvons pas donner (une )?suite|tous les logements .{0,30}attribues|residence (est )?complete|absence de disponibilites|a ete annule|manque de places)\b/],
    ["DOSSIER_A_COMPLETER", /\b((pieces|documents)( justificatives)? manquant|dossier (est )?incomplet|completez? (votre|le) dossier|deposer .{0,40}(pieces|documents)|connecter a votre espace)\b/],
    ["EN_ATTENTE", /\b(bien recu|a bien ete prise en compte|confirmation de votre (demande|inscription)|en attente de traitement|liste d.attente|sera traite)\b/]
];

/**
 * Détecte un mail de logement. Renvoie {domaine: "LOGEMENT", statut, motif} ou null.
 * Jamais pour un expéditeur de recrutement (ATS) : un ATS ne parle pas de logement.
 */
function domaineHorsEmploi_(de, sujet, corps) {
    if (estAts_(de)) return null;
    const dom = extraireDomaine_(adresseSeule_(de));
    const n = normaliserPourMotifs_(String(sujet || "") + "\n" + String(corps || "").substring(0, 3000));
    let motif = null;
    if (dom && JT_LOGEMENT_DOMAINES.some(d => dom === d || dom.slice(-(d.length + 1)) === "." + d)) motif = "logement:expediteur";
    if (!motif) {
        const fort = JT_LOGEMENT_FORTS.map(re => re.exec(n)).find(Boolean);
        if (fort) motif = "logement:" + fort[0].trim();
    }
    if (!motif && !JT_SIGNAUX_EMPLOI.test(n)) {
        const faible = JT_LOGEMENT_FAIBLES.map(re => re.exec(n)).find(Boolean);
        if (faible) motif = "logement_faible:" + faible[0].trim();
    }
    if (!motif) return null;
    const statut = (JT_LOGEMENT_STATUTS.find(([, re]) => re.test(n)) || ["INFO"])[0];
    return {domaine: "LOGEMENT", statut: statut, motif: motif};
}

function analyserMessage_(mail, ctx) {
    const res = {
        niveau: "N1", decision: "IGNORE", score: 0, motifs: [], familles: [], categorie: null,
        entreprise: null, poste: null, preuve: "", confiance: null, texte: "", liens: {}
    };
    // Logement : classé à part avant toute autre règle (jamais une candidature de stage).
    const horsEmploi = domaineHorsEmploi_(mail.de, mail.sujet, mail.corps || htmlVersTexte_(mail.html || ""));
    if (horsEmploi) {
        res.domaine = horsEmploi.domaine;
        res.statutDomaine = horsEmploi.statut;
        res.motifs = [horsEmploi.motif, "statut:" + horsEmploi.statut];
        return res;
    }
    const n1 = trierMetadonnees_(mail.de, mail.sujet, ctx);
    res.score = n1.score;
    res.motifs = n1.motifs.slice();
    if (n1.decision !== "CONTINUER") {
        res.decision = n1.decision;
        return res;
    }

    const propre = nettoyerCorps_(mail.corps, mail.html, JT_TAILLE_MAX_TEXTE);
    res.texte = propre.texte;
    res.liens = propre.liens;

    // N3 prioritaire : notification sans ambiguïté (LinkedIn « candidature envoyée »)
    const sujetExtrait = extraireDepuisSujet_(mail.sujet, mail.de);
    if (sujetExtrait && sujetExtrait.categorie && sujetExtrait.entreprise) {
        return completerN3_(res, sujetExtrait.categorie, sujetExtrait, null, mail.sujet, [sujetExtrait.motif]);
    }

    // N2 : score sur sujet + début du texte nettoyé
    // Les URL deviennent [L1]… : on ajoute leurs domaines pour garder des signaux comme calendly.com ou hirevue.com.
    const domainesLiens = Object.keys(propre.liens).map(k => extraireDomaine_("x@" + String(propre.liens[k]).replace(/^https?:\/\//i, "").split(/[/?#]/)[0]));
    // Les indices de liens (« [indice lien L2 : rejected] ») sont en fin de texte, parfois après 600 caractères.
    const indicesLiens = texteIndicesLiens_(propre.indices);
    const texteScore = String(mail.sujet || "") + "\n" + propre.texte.substring(0, JT_TAILLE_TEXTE_SCORE) +
        (domainesLiens.length ? "\n" + domainesLiens.join(" ") : "") +
        (indicesLiens && propre.texte.substring(0, JT_TAILLE_TEXTE_SCORE).indexOf(indicesLiens) === -1 ? "\n" + indicesLiens : "");
    const n2 = scorerTexte_(texteScore);
    res.niveau = "N2";
    res.score += n2.score;
    res.motifs = res.motifs.concat(n2.motifs);
    res.familles = n2.familles;
    // Deux signaux négatifs indépendants (sujet de type webinar/sondage ET notification dans le texte) : ignoré,
    // même si l'expéditeur est un outil de recrutement.
    const sujetNegatif = n1.motifs.some(m => m.indexOf("sujet_negatif") === 0);
    const notification = n2.motifs.some(m => m.indexOf("notification:") === 0);
    if (n2.horsEmploi && !estAts_(mail.de)) {
        res.decision = "IGNORE";
        return res;
    }
    if (res.score <= 1 || (sujetNegatif && notification)) {
        res.decision = "IGNORE";
        return res;
    }

    // Une seule famille dominante : catégorie connue, on tente l'extraction sans IA
    if (n2.familles.length === 1 && res.score >= 4) {
        const categorie = n2.familles[0];
        const preuve = citation_(texteScore, n2.preuves[categorie]);
        let infos = sujetExtrait ? {entreprise: sujetExtrait.entreprise, poste: sujetExtrait.poste} : {entreprise: null, poste: null};
        const motifsN3 = sujetExtrait ? [sujetExtrait.motif] : [];
        if (!infos.entreprise) {
            const exp = entrepriseDepuisExpediteur_(mail.de);
            if (exp) {
                infos.entreprise = exp.entreprise;
                motifsN3.push("expediteur:" + exp.source);
            }
        }
        if (infos.entreprise) return completerN3_(res, categorie, infos, preuve, mail.sujet, motifsN3);
        res.categorie = categorie; // indice pour l'IA
    }

    res.niveau = "N4";
    res.decision = "IA";
    if (sujetExtrait) {
        res.entreprise = sujetExtrait.entreprise;
        res.poste = sujetExtrait.poste;
    }
    return res;
}

/** Remplit le résultat d'une sortie N3 (proposition sans IA, confiance 0.8). */
function completerN3_(res, categorie, infos, preuve, sujet, motifs) {
    res.niveau = "N3";
    res.decision = "PROPOSITION";
    res.categorie = categorie;
    res.entreprise = infos.entreprise;
    res.poste = infos.poste || null;
    res.preuve = preuve || String(sujet || "").substring(0, 150);
    res.confiance = 0.8;
    res.motifs = res.motifs.concat(motifs.filter(Boolean));
    return res;
}

if (typeof module !== "undefined") {
    module.exports = {
        JT_ATS, JT_ATS_DOMAINES, JT_FAMILLES, normaliserPourMotifs_, adresseSeule_, estAts_, correspondListe_,
        trierMetadonnees_, domaineHorsEmploi_, scorerTexte_, citation_, analyserMessage_
    };
}
