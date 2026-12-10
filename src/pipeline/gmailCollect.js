/**
 * GMAIL COLLECT — niveau N0 : requêtes Gmail ciblées, labels JT/, curseur, budget temps.
 *
 * Les constructeurs de requêtes sont purs (testés dans Node) ; le reste utilise GmailApp.
 * Aucun mail n'est jamais relu : tout mail examiné reçoit JT/vu et les requêtes excluent -label:JT/vu.
 */

const JT_LABELS = {VU: "JT/vu", CANDIDATURE: "JT/candidature", REPONSE: "JT/reponse", OFFRES: "JT/offres"};

/** Plafond de conversations lues par requête et par exécution (le reste au passage suivant). */
const JT_MAX_THREADS_REQUETE = 40;

/** Budget d'une exécution : arrêt propre à 4 min 30 (limite Apps Script : 6 min). */
const JT_BUDGET_MS = 270000;

/** Recouvrement du curseur (évite de rater un mail arrivé pendant le scan précédent). */
const JT_RECOUVREMENT_CURSEUR_S = 15 * 60;

/** Nombre max d'expéditeurs dans un même from:(…) (au-delà : requête A découpée en A, A2, A3…). */
const JT_MAX_FROM_PAR_REQUETE = 40;

/** Requête B : mots-clés (accolades = OU dans Gmail). */
const JT_MOTS_CLES_SUIVI = '{candidature application postuler "votre profil" entretien interview "your application"}';

/* ---------------------------------------------------------------------------
 * REQUÊTES (pures)
 * ------------------------------------------------------------------------- */

/** « from:(a OR b) » ; préfixe "-" pour exclure. Vide si la liste est vide. */
function filtreFrom_(liste, exclure) {
    const propres = decouperListe_(liste).map(e => e.replace(/[()"\s]/g, "")).filter(Boolean);
    if (propres.length === 0) return "";
    return (exclure ? "-" : "") + "from:(" + propres.join(" OR ") + ")";
}

/**
 * Les deux requêtes du pipeline Suivi.
 * ctx : {domainesConnus, sourcesNewsletters, domainesIgnores}
 * periode : "after:1733650000" (curseur) ou "newer_than:14d" (échantillons)
 * exclureVus : true en fonctionnement normal
 *  A (sources sûres) : domaines complets des outils de recrutement + domaines des candidatures actives,
 *    sans exclusion de catégorie (les mails d'ATS finissent souvent dans « Promotions »).
 *    Découpée en A, A2, A3… au-delà de JT_MAX_FROM_PAR_REQUETE expéditeurs.
 *  B (mots-clés) : hors Promotions / Réseaux sociaux, hors newsletters et expéditeurs ignorés.
 * Renvoie {A, A2?, …, B} (ordre d'exécution = ordre des clés).
 */
function requetesSuivi_(ctx, periode, exclureVus) {
    const c = ctx || {};
    const vu = exclureVus === false ? "" : "-label:" + JT_LABELS.VU;
    const communs = [periode, "-from:me", "-in:chats", vu].filter(Boolean).join(" ");
    const vus = {};
    const sures = JT_ATS.concat(JT_ATS_ADRESSES, c.domainesConnus || []).filter(d => {
        const k = String(d).toLowerCase();
        if (vus[k]) return false;
        vus[k] = true;
        return true;
    });
    const res = {};
    for (let i = 0; i < sures.length; i += JT_MAX_FROM_PAR_REQUETE) {
        const n = i / JT_MAX_FROM_PAR_REQUETE;
        res[n === 0 ? "A" : "A" + (n + 1)] = [communs, filtreFrom_(sures.slice(i, i + JT_MAX_FROM_PAR_REQUETE))].join(" ");
    }
    res.B = [
        communs, JT_MOTS_CLES_SUIVI, "-category:promotions", "-category:social",
        filtreFrom_((c.sourcesNewsletters || []).concat(c.domainesIgnores || []), true)
    ].filter(Boolean).join(" ");
    return res;
}

/** Requête du pipeline Offres (newsletters suivies). Vide si aucune source. */
function requeteOffres_(ctx, periode, exclureVus) {
    const sources = filtreFrom_((ctx || {}).sourcesNewsletters);
    if (!sources) return "";
    return [periode, sources, exclureVus === false ? "" : "-label:" + JT_LABELS.VU].filter(Boolean).join(" ");
}

/* ---------------------------------------------------------------------------
 * GMAIL (services Google)
 * ------------------------------------------------------------------------- */

let _jtLabelsCache = {};

/** Label JT/… (créé au besoin, avec son parent JT). */
function labelJT_(nom) {
    if (_jtLabelsCache[nom]) return _jtLabelsCache[nom];
    if (!GmailApp.getUserLabelByName("JT")) GmailApp.createLabel("JT");
    const l = GmailApp.getUserLabelByName(nom) || GmailApp.createLabel(nom);
    _jtLabelsCache[nom] = l;
    return l;
}

/** Contexte de tri de l'utilisateur courant (réglages + domaines appris des candidatures actives). */
function contexteTri_() {
    const r = reglages_();
    const domaines = {};
    lireTable_("Candidatures").lignes.forEach(c => {
        if (c.domaine_expediteur && c.statut !== "REFUS" && c.statut !== "ABANDON") {
            domaines[String(c.domaine_expediteur).toLowerCase()] = true;
        }
    });
    return {
        domainesIgnores: r.DOMAINES_IGNORES,
        // Les adresses de candidature (jobs-noreply@linkedin.com…) ne sont jamais traitées comme des alertes,
        // même si elles figurent dans les sources : sinon le pipeline Offres les marquerait JT/vu avant le Suivi.
        sourcesNewsletters: r.SOURCES_NEWSLETTERS.filter(s => JT_ATS_ADRESSES.indexOf(String(s).trim().toLowerCase()) === -1),
        domainesConnus: Object.keys(domaines)
    };
}

/** Curseur temporel (epoch secondes). Premier passage : 3 jours en arrière. */
function lireCurseur_(cle) {
    const v = parseInt(propUtilisateur_(cle) || "0", 10);
    return v > 0 ? v : Math.floor(Date.now() / 1000) - 3 * 86400;
}

/** Période Gmail à partir du curseur, avec recouvrement de 15 min. */
function periodeDepuisCurseur_(cle) {
    return "after:" + (lireCurseur_(cle) - JT_RECOUVREMENT_CURSEUR_S);
}

/** Avance le curseur (à n'appeler que si l'exécution s'est terminée sans erreur). */
function avancerCurseur_(cle, epochSecondes) {
    setPropUtilisateur_(cle, String(epochSecondes));
}

/** Budget temps d'une exécution. */
function creerBudget_(ms) {
    const debut = Date.now();
    const limite = ms || JT_BUDGET_MS;
    return {
        ecoule: () => Date.now() - debut,
        restant: () => limite - (Date.now() - debut),
        epuise: () => Date.now() - debut >= limite
    };
}

/**
 * Exécute les requêtes et renvoie, par conversation, le DERNIER message reçu (pas envoyé par l'utilisateur).
 * options : {max (par requête), apresEpoch (ignore les messages plus anciens), budget, stats}
 * Renvoie [{message, thread, requete}] sans doublon de conversation.
 * options.stats.plafond = true si une requête a renvoyé le maximum de conversations (il en reste peut-être).
 */
function collecterMessages_(requetes, options) {
    const o = options || {};
    const max = o.max || JT_MAX_THREADS_REQUETE;
    const moi = utilisateurCourant_();
    const vus = {};
    const res = [];
    Object.keys(requetes).forEach(nom => {
        const q = requetes[nom];
        if (!q || (o.budget && o.budget.epuise())) return;
        const threads = GmailApp.search(q, 0, max);
        if (threads.length >= max && o.stats) o.stats.plafond = true;
        threads.forEach(thread => {
            if (vus[thread.getId()]) return;
            vus[thread.getId()] = true;
            const messages = thread.getMessages();
            for (let i = messages.length - 1; i >= 0; i--) {
                const m = messages[i];
                if (adresseSeule_(m.getFrom()) === moi) continue;
                if (o.apresEpoch && m.getDate().getTime() / 1000 < o.apresEpoch) break;
                res.push({message: m, thread: thread, requete: nom});
                break;
            }
        });
    });
    return res;
}

/** Message Gmail -> objet mail utilisé par l'entonnoir. Le HTML n'est lu que si le texte brut est trop court. */
function messageVersMail_(message, thread) {
    const plain = message.getPlainBody() || "";
    return {
        id: message.getId(),
        threadId: thread ? thread.getId() : message.getThread().getId(),
        de: message.getFrom(),
        sujet: message.getSubject() || "",
        date: message.getDate(),
        corps: plain,
        html: plain.trim().length < 100 ? message.getBody() : "",
        permalink: thread ? thread.getPermalink() : ""
    };
}

if (typeof module !== "undefined") {
    module.exports = {filtreFrom_, requetesSuivi_, requeteOffres_};
}
