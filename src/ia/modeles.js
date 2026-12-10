/**
 * MODÈLES GEMINI — détection des modèles réellement disponibles pour la clé de l'utilisateur.
 *
 * GET v1beta/models (en-tête x-goog-api-key) : liste gratuite, aucun quota de génération consommé.
 * Appelée à l'enregistrement de la clé et quand un appel répond « modèle introuvable ».
 * Le choix suit une liste de préférence par rôle ; il est journalisé.
 *
 *  - les modèles 2.5 ne sont JAMAIS choisis automatiquement (réservés aux comptes qui les utilisaient déjà) ;
 *  - gemini-3.1-flash-lite n'est qu'un dernier recours (jamais une valeur par défaut, jamais en tête du menu).
 */

const JT_MODELES_URL = "https://generativelanguage.googleapis.com/v1beta/models";

/** Ordre de préférence par rôle (le premier disponible est choisi). */
const JT_PREFERENCES_MODELES = {
    MODELE_SUIVI: ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.1-flash-lite"],
    MODELE_SOURCING: ["gemini-3.8-flash", "gemini-3.5-flash-lite"]
};

/** Modèles jamais proposés par défaut : ni choisis automatiquement (2.5), ni placés en tête du menu (2.5, 3.1-flash-lite). */
const JT_MODELES_JAMAIS_AUTO = /^gemini-2\./;
const JT_MODELES_EN_FIN_DE_MENU = /^(gemini-2\.|gemini-3\.1-flash-lite)/;

/** Modèles Gemini spécialisés, inutiles pour du texte → JSON. */
const JT_MODELES_SPECIALISES = /(tts|image|imagen|embedding|live|audio|native|robotics|computer-use|veo|learnlm|banana|transcribe|customtools)/i;

const JT_PROP_MODELES = "MODELES_DISPONIBLES";

/* ---------------------------------------------------------------------------
 * PARTIE PURE (testée dans Node)
 * ------------------------------------------------------------------------- */

/** Réponse de GET /models -> identifiants des modèles Gemini texte qui supportent generateContent. */
function modelesDepuisListe_(json) {
    return ((json && json.models) || [])
        .filter(m => m && (m.supportedGenerationMethods || []).indexOf("generateContent") !== -1)
        .map(m => String(m.name || "").replace(/^models\//, ""))
        .filter(id => /^gemini-/.test(id) && !JT_MODELES_SPECIALISES.test(id));
}

/**
 * Modèle à utiliser pour un rôle.
 *  - le modèle actuel est conservé s'il est disponible ET choisi par l'utilisatrice (hors liste de préférence, hors 2.5) ;
 *  - sinon : premier modèle disponible de la liste de préférence (ce qui « remonte » un dernier recours
 *    dès qu'un meilleur modèle devient disponible) ;
 *  - sinon : null (aucun modèle acceptable).
 * Renvoie {modele, raison: "conserve" | "preference" | "aucun"}.
 */
function choisirModele_(disponibles, role, actuel) {
    const dispo = {};
    (disponibles || []).forEach(m => { dispo[m] = true; });
    const prefs = JT_PREFERENCES_MODELES[role] || [];
    if (actuel && dispo[actuel] && prefs.indexOf(actuel) === -1 && !JT_MODELES_JAMAIS_AUTO.test(actuel)) {
        return {modele: actuel, raison: "conserve"};
    }
    const p = prefs.find(m => dispo[m]);
    return p ? {modele: p, raison: "preference"} : {modele: null, raison: "aucun"};
}

/**
 * Liste du menu déroulant (Réglages > Avancé) pour un rôle :
 * préférences d'abord (sauf dernier recours), puis les autres modèles, puis 3.1-flash-lite et 2.5 en fin de liste.
 * Renvoie [{id, recommande}] (recommande = premier choix disponible).
 */
function menuModeles_(disponibles, role) {
    const prefs = JT_PREFERENCES_MODELES[role] || [];
    const rang = id => {
        if (JT_MODELES_EN_FIN_DE_MENU.test(id)) return 3;
        return prefs.indexOf(id) !== -1 ? 0 : 1;
    };
    const tries = (disponibles || []).slice().sort((a, b) => {
        const ra = rang(a);
        const rb = rang(b);
        if (ra !== rb) return ra - rb;
        if (ra === 0) return prefs.indexOf(a) - prefs.indexOf(b);
        return a.localeCompare(b);
    });
    const choix = choisirModele_(disponibles, role, null).modele;
    return tries.map(id => ({id: id, recommande: id === choix}));
}

/** Suggestions pour le message « modèle introuvable » : jamais le modèle qui vient d'échouer. */
function suggestionsModeles_(disponibles, role, modeleEnEchec) {
    return menuModeles_(disponibles, role || "MODELE_SUIVI")
        .map(m => m.id)
        .filter(id => id !== modeleEnEchec && !JT_MODELES_EN_FIN_DE_MENU.test(id))
        .slice(0, 3);
}

/* ---------------------------------------------------------------------------
 * SERVICES GOOGLE
 * ------------------------------------------------------------------------- */

/**
 * Liste des modèles disponibles pour une clé (toutes les pages). Ne consomme aucun quota de génération.
 * Renvoie {ok, modeles, code, message}. Mémorise la liste (UserProperties) pour le menu de Réglages.
 */
function listerModelesGemini_(cle) {
    const modeles = [];
    let page = "";
    for (let i = 0; i < 5; i++) {
        let rep;
        try {
            rep = UrlFetchApp.fetch(JT_MODELES_URL + "?pageSize=1000" + (page ? "&pageToken=" + encodeURIComponent(page) : ""), {
                method: "get", headers: {"x-goog-api-key": String(cle || "").trim()}, muteHttpExceptions: true
            });
        } catch (e) {
            return {ok: false, code: "RESEAU", message: messageErreurIA_("RESEAU")};
        }
        const code = rep.getResponseCode();
        const texte = rep.getContentText() || "";
        if (code !== 200) {
            const err = analyserReponseGemini_(code, texte, "");
            return {ok: false, code: err.code, message: err.message, http: code};
        }
        const json = jsonSur_(texte, {}) || {};
        modelesDepuisListe_(json).forEach(m => { if (modeles.indexOf(m) === -1) modeles.push(m); });
        page = json.nextPageToken || "";
        if (!page) break;
    }
    setPropUtilisateur_(JT_PROP_MODELES, JSON.stringify({liste: modeles, le: new Date().toISOString()}));
    return {ok: true, modeles: modeles};
}

/** Dernière liste connue des modèles disponibles ({liste, le} ou null). */
function modelesMemorises_() {
    return jsonSur_(propUtilisateur_(JT_PROP_MODELES), null);
}

/** Menus déroulants des deux rôles à partir de la liste mémorisée (pour apiReglages). */
function menusModeles_() {
    const m = modelesMemorises_();
    if (!m || !Array.isArray(m.liste)) return {connus: false, le: null, MODELE_SUIVI: [], MODELE_SOURCING: []};
    return {connus: true, le: m.le, MODELE_SUIVI: menuModeles_(m.liste, "MODELE_SUIVI"), MODELE_SOURCING: menuModeles_(m.liste, "MODELE_SOURCING")};
}

/**
 * Choisit automatiquement les modèles des deux rôles d'après la liste réelle, et les enregistre si besoin.
 * motif : texte du log (« clé enregistrée », « modèle introuvable »…). modeles : liste déjà obtenue (facultatif).
 * Renvoie {ok, MODELE_SUIVI, MODELE_SOURCING, disponibles, changements} ou {ok:false, code, message}.
 */
function configurerModelesAuto_(cle, motif, modeles) {
    const liste = modeles ? {ok: true, modeles: modeles} : listerModelesGemini_(cle);
    if (!liste.ok) {
        writeLog_("modelesIA", `Détection des modèles impossible (${motif}).`, erreurIAGrave_(liste.code) ? "Oui" : "Non", liste.message);
        return liste;
    }
    const r = reglages_();
    const res = {ok: true, disponibles: liste.modeles, changements: {}};
    const details = [];
    ["MODELE_SUIVI", "MODELE_SOURCING"].forEach(role => {
        const c = choisirModele_(liste.modeles, role, r[role]);
        if (!c.modele) {
            res[role] = null;
            details.push(`${role} : aucun modèle de la liste [${JT_PREFERENCES_MODELES[role].join(", ")}] n'est disponible`);
            return;
        }
        res[role] = c.modele;
        if (c.modele !== r[role]) res.changements[role] = c.modele;
        details.push(`${role} = ${c.modele} (${c.raison === "conserve" ? "conservé" : c.modele === r[role] ? "inchangé" : "remplace " + (r[role] || "—")})`);
    });
    if (Object.keys(res.changements).length) {
        setReglages_(res.changements);
        memoriserErreurIA_(null);
    }
    const aucun = !res.MODELE_SUIVI || !res.MODELE_SOURCING;
    writeLog_("modelesIA", `Modèles IA (${motif}) : ${details.join(" | ")}. Disponibles avec ta clé : ${liste.modeles.join(", ") || "aucun"}.`,
        aucun ? "Oui" : "Non", "");
    return res;
}

if (typeof module !== "undefined") {
    module.exports = {modelesDepuisListe_, choisirModele_, menuModeles_, suggestionsModeles_, JT_PREFERENCES_MODELES};
}
