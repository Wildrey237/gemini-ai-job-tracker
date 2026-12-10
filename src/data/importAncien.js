/**
 * IMPORT DE L'ANCIEN SHEET — règles de conversion (fonctions pures, testées dans Node).
 * L'orchestration (ouverture du Sheet source en lecture seule, écriture) est dans setup.js.
 *
 * Ancien onglet Applications (ordre historique, utilisé seulement si l'en-tête est introuvable) :
 *   Entreprise | Date | Poste | Statut | Lieu | Remarque | Postulé ? | Lien | Date de mise à jour
 * Ancien onglet Newsletter : Entreprise | Poste | Lieu | Stack | Lien | Date | Etat
 * Ancien onglet Parametres : Cibles | Contrats | Compétences | Emails | Flexibilité
 */

const JT_ALIAS_APPLICATIONS = {
    entreprise: [["entreprise", "societe", "company"], 0],
    date: [["date", "date envoi", "date candidature", "date de candidature"], 1],
    poste: [["poste", "intitule", "titre", "role"], 2],
    statut: [["statut", "status", "etat"], 3],
    lieu: [["lieu", "ville", "localisation", "location"], 4],
    remarque: [["remarque", "remaque", "remarques", "notes", "note", "commentaire"], 5],
    postule: [["postule", "postule ?", "candidature envoyee", "envoye"], 6],
    lien: [["lien", "url", "lien offre"], 7],
    maj: [["date maj", "date de mise a jour", "mise a jour", "derniere maj", "maj"], 8]
};

const JT_ALIAS_NEWSLETTER = {
    entreprise: [["entreprise", "societe", "company"], 0],
    poste: [["poste", "intitule", "titre"], 1],
    lieu: [["lieu", "ville", "localisation"], 2],
    stack: [["stack", "competences", "technos"], 3],
    lien: [["lien", "url"], 4],
    date: [["date", "recu le"], 5],
    etat: [["etat", "statut"], 6]
};

/**
 * Associe chaque champ logique à un index de colonne d'après les en-têtes.
 * Si aucun en-tête ne correspond, on reprend la position historique.
 */
function indexColonnes_(entetes, alias) {
    const norm = (entetes || []).map(h => normaliserTexte_(h));
    const res = {};
    Object.keys(alias).forEach(champ => {
        const noms = alias[champ][0];
        let i = norm.findIndex(h => noms.indexOf(h) !== -1);
        if (i === -1) i = norm.findIndex(h => noms.some(n => n.length >= 4 && h.indexOf(n) === 0));
        res[champ] = i !== -1 ? i : (alias[champ][1] < norm.length ? alias[champ][1] : -1);
    });
    return res;
}

/** "8/12/2026", "08/12/2026 14:00", Date -> Date (ou null). */
function dateDepuisAncien_(v) {
    if (estDate_(v)) return v;
    if (v === null || v === undefined || v === "") return null;
    const m = String(v).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (!m) return null;
    let annee = Number(m[3]);
    if (annee < 100) annee += 2000;
    const d = new Date(annee, Number(m[2]) - 1, Number(m[1]));
    return isNaN(d.getTime()) ? null : d;
}

/**
 * Extrait l'URL d'une formule =HYPERLINK("url"; "texte") ou =HYPERLINK("url", "texte"),
 * sinon de la valeur si c'est déjà une URL. "#" (lien vide de l'ancien S3) -> "".
 */
function lienDepuisAncien_(formule, valeur) {
    const f = String(formule || "");
    const m = f.match(/HYPERLINK\(\s*"([^"]*)"/i);
    let url = m ? m[1] : "";
    if (!url) {
        const v = String(valeur || "").trim();
        if (/^https?:\/\//i.test(v)) url = v;
    }
    return /^https?:\/\//i.test(url) ? url : "";
}

/**
 * Convertit l'ancien statut.
 * statutEstFormule : la cellule contenait la formule automatique « Refusé après 60 jours » ;
 * son résultat n'est pas une vraie réponse, on l'ignore (correction n°2 du cahier des charges).
 */
function statutDepuisAncien_(statut, statutEstFormule, postule, aUneDate) {
    const s = statutEstFormule ? "" : normaliserTexte_(statut);
    if (s.indexOf("refus") === 0) return "REFUS";
    if (s.indexOf("entretien") === 0 || s.indexOf("interview") === 0) return "ENTRETIEN";
    if (s.indexOf("accept") === 0 || s.indexOf("offre") === 0) return "OFFRE";
    if (s.indexOf("abandon") === 0) return "ABANDON";
    const p = normaliserTexte_(postule);
    if (p === "non") return "A_POSTULER";
    if (p === "oui" || s.indexOf("en attente") === 0) return "ENVOYEE";
    return aUneDate ? "ENVOYEE" : "A_POSTULER";
}

/**
 * Découpe la remarque "[08/12/2026] Refus poli | RDV : 2026-12-10 à 14:00" en événements d'historique.
 * Un morceau sans date prend la date du précédent (ou dateDefaut).
 */
function historiqueDepuisRemarque_(remarque, dateDefaut) {
    const texte = String(remarque || "").trim();
    if (!texte) return [];
    let dateCourante = dateDefaut || null;
    const evts = [];
    texte.split(" | ").forEach(morceau => {
        let t = morceau.trim();
        if (!t) return;
        const m = t.match(/^\[(\d{1,2}\/\d{1,2}\/\d{2,4})\]\s*/);
        if (m) {
            dateCourante = dateDepuisAncien_(m[1]) || dateCourante;
            t = t.substring(m[0].length).trim();
        }
        // Morceau vide, « ****** » ou séparateur seul : pas un événement.
        if (!/[0-9A-Za-zÀ-ÖØ-öø-ÿ]/.test(t) || t === "IA Auto-Détection") return;
        evts.push({date: dateCourante ? dateCourante.toISOString() : null, type: "NOTE_IMPORT", texte: t});
    });
    return evts;
}

/** "Stage", "alternance / apprentissage", "CDI"... -> enum TYPE_CONTRAT ou "". */
function contratDepuisTexte_(t) {
    const s = normaliserTexte_(t);
    if (!s) return "";
    if (/\b(stage|stagiaire|internship|intern)\b/.test(s)) return "STAGE";
    if (/\b(alternance|apprentissage|apprenti|work study|contrat pro)\b/.test(s)) return "ALTERNANCE";
    if (/\bcdi\b|\bpermanent\b|full time/.test(s)) return "CDI";
    if (/\bcdd\b|\btemporaire\b|\binterim\b|fixed term/.test(s)) return "CDD";
    if (/\bjob\b|etudiant|saisonnier|part time/.test(s)) return "JOB";
    return "AUTRE";
}

/**
 * Ligne de l'ancien tableau sans poste dont l'« entreprise » n'est sans doute pas un employeur : un nom de domaine
 * (ex. base44.com) ou un expéditeur non employeur (plateforme, messagerie, « noreply »…). Elle n'est pas gardée
 * dans Candidatures : elle part dans « À valider » avec la mention « À vérifier (import) ».
 */
function ligneAncienneAVerifier_(entreprise, poste) {
    const p = String(poste || "").trim();
    if (p && p !== "Inconnu") return false;
    const e = String(entreprise || "").trim();
    if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(e)) return true;
    const n = normaliserTexte_(e);
    if (!n) return false;
    if (/\b(no ?reply|ne pas repondre|notifications?|newsletter|mailer daemon|postmaster)\b/.test(n)) return true;
    return JT_PLATEFORMES.some(x => normaliserTexte_(x) === n);
}

/** Clé d'un import de candidature (pour ne pas importer deux fois la même ligne). */
function cleImportCandidature_(entreprise, poste, date) {
    const d = estDate_(date) ? `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}` : "";
    return normaliserTexte_(entreprise) + "|" + normaliserTexte_(poste) + "|" + d;
}

/**
 * Convertit une ligne de l'ancien onglet Applications.
 * row : valeurs, formules : formules de la même ligne, idx : indexColonnes_().
 * Renvoie un objet candidature SANS id (ajouté par l'appelant), ou null si la ligne est vide.
 */
function candidatureDepuisAncien_(row, formules, idx, maintenant) {
    const val = champ => (idx[champ] >= 0 ? row[idx[champ]] : "");
    const form = champ => (idx[champ] >= 0 && formules ? formules[idx[champ]] : "");
    const entreprise = String(val("entreprise") || "").trim();
    if (!entreprise || entreprise === "Inconnu") return null;

    const dateEnvoi = dateDepuisAncien_(val("date"));
    const statutFormule = /^=/.test(String(form("statut") || ""));
    const statut = statutDepuisAncien_(val("statut"), statutFormule, val("postule"), !!dateEnvoi);
    const poste = String(val("poste") || "").trim();
    const remarques = historiqueDepuisRemarque_(val("remarque"), dateEnvoi);
    // L'événement d'import est daté du jour réel de l'import ; l'envoi garde sa propre date (date_envoi).
    const historique = [{date: maintenant.toISOString(), type: "CREATION", texte: "Importée depuis l'ancien tableau"}].concat(remarques);
    const dateMaj = dateDepuisAncien_(val("maj"));
    const dernierEvt = remarques.reduce((max, e) => {
        const d = e.date ? new Date(e.date) : null;
        return d && (!max || d > max) ? d : max;
    }, null);
    const lieu = String(val("lieu") || "").trim();

    return {
        entreprise: entreprise,
        poste: poste === "Inconnu" ? "" : poste,
        lieu: lieu === "Inconnu" ? "" : lieu,
        type_contrat: contratDepuisTexte_(poste),
        statut: statut,
        date_envoi: statut === "A_POSTULER" ? null : dateEnvoi,
        date_derniere_activite: dateMaj || dernierEvt || dateEnvoi || maintenant,
        prochaine_etape: "",
        lien_offre: lienDepuisAncien_(form("lien"), val("lien")),
        source: "IMPORT",
        notes: "",
        historique: historique,
        thread_ids: "",
        domaine_expediteur: "",
        cree_le: maintenant,
        maj_le: maintenant,
        // Sans poste, une « entreprise » qui est un domaine ou un expéditeur non employeur : à vérifier (À valider).
        aVerifier: ligneAncienneAVerifier_(entreprise, poste)
    };
}

/** Convertit une ligne de l'ancien onglet Newsletter en offre (sans id), ou null. */
/** Offre de l'ancien tableau à importer ? Seulement si sa date est connue et de moins de `jours` jours (30). */
function offreImportable_(o, maintenant, jours) {
    const d = o && o.date_origine;
    if (!d || !estDate_(d)) return false;
    return (maintenant.getTime() - d.getTime()) / 86400000 <= (jours || 30);
}

/** « Non spécifié », « N/A », « - »… : pas une vraie valeur. */
function valeurNonSpecifiee_(v) {
    const s = normaliserTexte_(v);
    return !s || /^(non specifiee?s?|non precisee?s?|n a|na|aucune?|inconnue?)$/.test(s); // ponctuation déjà retirée
}

function offreDepuisAncien_(row, formules, idx, maintenant) {
    const val = champ => (idx[champ] >= 0 ? row[idx[champ]] : "");
    const form = champ => (idx[champ] >= 0 && formules ? formules[idx[champ]] : "");
    const propre = v => {
        const s = String(v || "").trim();
        return s === "Inconnu" ? "" : s;
    };
    const entreprise = propre(val("entreprise"));
    const poste = propre(val("poste"));
    if (!entreprise && !poste) return null;
    const stack = propre(val("stack"));
    return {
        entreprise: entreprise,
        poste: poste,
        lieu: propre(val("lieu")),
        contrat: contratDepuisTexte_(poste) === "AUTRE" ? "" : contratDepuisTexte_(poste),
        pertinence: "MOYENNE",
        raison: stack && !valeurNonSpecifiee_(stack) ? `Compétences : ${stack}`.substring(0, 200) : "",
        lien: lienDepuisAncien_(form("lien"), val("lien")),
        source: "Import ancien tableau",
        recu_le: dateDepuisAncien_(val("date")) || maintenant,
        date_origine: dateDepuisAncien_(val("date")),
        cle: cleOffre_(entreprise, poste),
        etat: "NOUVELLE",
        candidature_id: ""
    };
}

/**
 * Lit l'ancien onglet Parametres (colonnes A..E, ligne 1 = en-têtes).
 * Renvoie {DOMAINES, TYPES_CONTRAT, SOURCES_NEWSLETTERS}.
 */
function reglagesDepuisParametres_(valeurs) {
    const res = {DOMAINES: [], TYPES_CONTRAT: [], SOURCES_NEWSLETTERS: []};
    for (let i = 1; i < (valeurs || []).length; i++) {
        const r = valeurs[i];
        if (r[0]) res.DOMAINES.push(String(r[0]).trim());
        if (r[1]) {
            const c = contratDepuisTexte_(r[1]);
            if (c && c !== "AUTRE" && res.TYPES_CONTRAT.indexOf(c) === -1) res.TYPES_CONTRAT.push(c);
        }
        // Adresse complète ou domaine seul (l'ancien S3 acceptait les deux dans from:)
        if (r[3] && /[@.]/.test(String(r[3]))) res.SOURCES_NEWSLETTERS.push(String(r[3]).trim().toLowerCase());
    }
    res.DOMAINES = decouperListe_(res.DOMAINES);
    res.SOURCES_NEWSLETTERS = decouperListe_(res.SOURCES_NEWSLETTERS);
    return res;
}

if (typeof module !== "undefined") {
    module.exports = {offreImportable_, 
        indexColonnes_, dateDepuisAncien_, lienDepuisAncien_, statutDepuisAncien_,
        historiqueDepuisRemarque_, contratDepuisTexte_, cleImportCandidature_, ligneAncienneAVerifier_, valeurNonSpecifiee_,
        candidatureDepuisAncien_, offreDepuisAncien_, reglagesDepuisParametres_
    };
}
