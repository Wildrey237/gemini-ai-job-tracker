/**
 * MATCHING — rapprochement mail ↔ candidature existante (déterministe, fonctions pures).
 *
 *  +5  thread_id déjà connu dans la candidature
 *  +4  domaine de l'expéditeur identique au domaine appris
 *  +3  entreprise normalisée identique
 *  +1  sinon, inclusion de l'une dans l'autre (longueur min ≥ 4)
 *  +2  postes similaires (Jaccard sur les mots ≥ 0,5)
 *  -3  candidature en REFUS ou ABANDON depuis plus de 30 jours
 *
 * Meilleur score ≥ 5 ET écart ≥ 2 avec le second : rattachement automatique proposé.
 * Sinon : l'utilisatrice choisit parmi les 3 meilleurs candidats. Jamais de « première ligne trouvée ».
 */

const JT_MATCHING = {
    THREAD: 5, DOMAINE: 4, ENTREPRISE: 3, INCLUSION: 1, POSTE: 2, ANCIEN_CLOS: -3,
    SEUIL: 5, ECART: 2, JACCARD_MIN: 0.5, INCLUSION_MIN: 4, JOURS_CLOS: 30, NB_CANDIDATS: 3
};

/** Mots non significatifs d'un intitulé de poste. */
const JT_MOTS_VIDES_POSTE = ["de", "du", "des", "la", "le", "les", "en", "et", "a", "au", "aux", "d", "l", "h", "f", "hf", "fh", "m",
    "the", "of", "and", "for", "in", "to", "an", "stage", "stagiaire", "alternance", "alternant", "internship", "intern", "cdi", "cdd"];

/** Mots significatifs d'un poste (normalisés). */
function motsPoste_(poste) {
    return normaliserTexte_(poste).split(" ").filter(m => m.length > 1 && JT_MOTS_VIDES_POSTE.indexOf(m) === -1);
}

/** Similarité de Jaccard entre deux intitulés de poste (0 si l'un est vide). */
function jaccardPostes_(a, b) {
    const A = motsPoste_(a);
    const B = motsPoste_(b);
    if (A.length === 0 || B.length === 0) return 0;
    const setB = {};
    B.forEach(m => { setB[m] = true; });
    const union = {};
    A.concat(B).forEach(m => { union[m] = true; });
    const inter = A.filter((m, i) => setB[m] && A.indexOf(m) === i).length;
    return inter / Object.keys(union).length;
}

/**
 * Score d'une candidature pour un mail.
 * info : {thread_id, domaine, entreprise, poste}
 * Renvoie {score, raisons: [...]}
 */
function scoreRapprochement_(info, cand, maintenant) {
    let score = 0;
    const raisons = [];
    const threads = String(cand.thread_ids || "").split(",").map(s => s.trim()).filter(Boolean);
    if (info.thread_id && threads.indexOf(info.thread_id) !== -1) {
        score += JT_MATCHING.THREAD;
        raisons.push("meme_conversation");
    }
    if (info.domaine && cand.domaine_expediteur && info.domaine === String(cand.domaine_expediteur).toLowerCase()) {
        score += JT_MATCHING.DOMAINE;
        raisons.push("meme_domaine");
    }
    const eMail = normaliserTexte_(info.entreprise);
    const eCand = normaliserTexte_(cand.entreprise);
    if (eMail && eCand) {
        if (eMail === eCand) {
            score += JT_MATCHING.ENTREPRISE;
            raisons.push("meme_entreprise");
        } else if (Math.min(eMail.length, eCand.length) >= JT_MATCHING.INCLUSION_MIN && (eMail.indexOf(eCand) !== -1 || eCand.indexOf(eMail) !== -1)) {
            score += JT_MATCHING.INCLUSION;
            raisons.push("entreprise_proche");
        }
    }
    if (info.poste && cand.poste && jaccardPostes_(info.poste, cand.poste) >= JT_MATCHING.JACCARD_MIN) {
        score += JT_MATCHING.POSTE;
        raisons.push("poste_proche");
    }
    if (cand.statut === "REFUS" || cand.statut === "ABANDON") {
        const derniere = estDate_(cand.date_derniere_activite) ? cand.date_derniere_activite : null;
        const jours = derniere ? (maintenant.getTime() - derniere.getTime()) / 86400000 : Infinity;
        if (jours > JT_MATCHING.JOURS_CLOS) {
            score += JT_MATCHING.ANCIEN_CLOS;
            raisons.push("close_depuis_longtemps");
        }
    }
    return {score: score, raisons: raisons};
}

/**
 * Rapproche un mail de la liste des candidatures.
 * Renvoie {candidature_id | null, candidats: [{id, entreprise, poste, statut, score, raisons}] (3 max, score > 0)}
 */
function rapprocher_(info, candidatures, maintenant) {
    const now = maintenant || new Date();
    const classes = (candidatures || [])
        .map(c => {
            const s = scoreRapprochement_(info, c, now);
            return {id: c.id, entreprise: c.entreprise, poste: c.poste, statut: c.statut, score: s.score, raisons: s.raisons};
        })
        .filter(c => c.score > 0)
        .sort((a, b) => b.score - a.score);
    const premier = classes[0];
    const second = classes[1];
    const sur = premier && premier.score >= JT_MATCHING.SEUIL && (!second || premier.score - second.score >= JT_MATCHING.ECART);
    return {candidature_id: sur ? premier.id : null, candidats: classes.slice(0, JT_MATCHING.NB_CANDIDATS)};
}

if (typeof module !== "undefined") {
    module.exports = {jaccardPostes_, scoreRapprochement_, rapprocher_};
}
