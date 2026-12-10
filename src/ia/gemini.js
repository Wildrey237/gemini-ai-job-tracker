/**
 * GEMINI — unique point d'appel au modèle (remplace callGeminiCentral).
 *
 *  - clé lue dans les UserProperties de l'utilisateur courant, envoyée en en-tête x-goog-api-key
 *  - systemInstruction + responseSchema (JSON imposé), temperature 0
 *  - quota journalier (COMPTEUR_IA_<yyyyMMdd>) : au-delà de APPELS_IA_MAX_JOUR, plus aucun appel
 *  - cadence : ceil(60 / RPM_MAX) s ENTRE deux appels (pas entre deux mails)
 *  - 429 / 503 : nouvel essai après 20 s puis 40 s (3 tentatives), seulement si le budget temps le permet
 *  - modèle introuvable, clé refusée… : erreur avec code + message clair, mémorisé pour l'app (IA_ERREUR)
 *
 * Aucun appel « de vérification » avant les pipelines : l'indisponibilité se voit au premier vrai appel.
 */

const JT_GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/";
const JT_GEMINI_ATTENTES_MS = [20000, 40000];
const JT_PREFIXE_COMPTEUR_IA = "COMPTEUR_IA_";

/** Heure (ms) du dernier appel de CETTE exécution, pour la cadence. */
let _jtDernierAppelIA = 0;

/** Modèles remplacés pendant CETTE exécution après un « modèle introuvable » ({ancien: nouveau}). */
let _jtModelesRemplaces = {};
let _jtDetectionModelesFaite = false;

/* ---------------------------------------------------------------------------
 * PARTIE PURE (testée dans Node)
 * ------------------------------------------------------------------------- */

/** Les modèles 2.5 Flash / Flash-Lite acceptent thinkingBudget 0 (pas de « réflexion » facturée). */
function sansReflexionPossible_(modele) {
    return /^gemini-2\.5-flash/.test(String(modele || ""));
}

/** Les modèles 3.x se règlent par niveau de réflexion : « low » suffit pour classer des mails. */
function reflexionReglable_(modele) {
    return /^gemini-3/.test(String(modele || ""));
}

/**
 * Corps de la requête generateContent.
 * o : {modele, systemInstruction, contenu, schema, maxTokens, reflexion (true = configuration par défaut du modèle)}
 * Si le modèle refuse le réglage de réflexion (400), appelerGemini_ réessaie avec reflexion = true.
 */
function requeteGemini_(o) {
    const sansReflexion = sansReflexionPossible_(o.modele) && !o.reflexion;
    const generationConfig = {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: o.schema,
        // Les modèles qui « réfléchissent » consomment des jetons de sortie : marge supplémentaire.
        maxOutputTokens: (o.maxTokens || 1024) + (sansReflexion ? 0 : 4096)
    };
    if (sansReflexion) generationConfig.thinkingConfig = {thinkingBudget: 0};
    else if (reflexionReglable_(o.modele) && !o.reflexion) generationConfig.thinkingConfig = {thinkingLevel: "low"};
    return {
        systemInstruction: {parts: [{text: o.systemInstruction}]},
        contents: [{role: "user", parts: [{text: o.contenu}]}],
        generationConfig: generationConfig
    };
}

/**
 * Message lisible pour un code d'erreur IA.
 * MODELE_INTROUVABLE : detail = liste de modèles réellement disponibles (jamais le modèle qui vient d'échouer).
 */
function messageErreurIA_(code, modele, detail) {
    switch (code) {
        case "MODELE_INTROUVABLE": {
            const autres = (Array.isArray(detail) ? detail : []).filter(m => m && m !== modele);
            return `Le modèle d'IA « ${modele} » n'est pas disponible avec ta clé. ` + (autres.length
                ? `Modèles disponibles : ${autres.join(", ")}. Choisis-en un dans Réglages > Avancé.`
                : "Choisis un modèle dans la liste de Réglages > Avancé.");
        }
        case "CLE_INVALIDE":
            return "Ta clé Gemini n'est pas valide. Enregistre une nouvelle clé dans Réglages.";
        case "CLE_REFUSEE":
            return "Ta clé Gemini est refusée (désactivée ou sans accès à ce modèle). Crée une nouvelle clé dans Google AI Studio.";
        case "QUOTA":
            return "Google limite temporairement les appels à l'IA (quota). L'analyse reprendra au prochain passage.";
        case "QUOTA_JOUR":
            return "Analyse IA en pause jusqu'à demain : le nombre maximum d'appels du jour est atteint.";
        case "INDISPONIBLE":
            return "Le service Gemini est momentanément indisponible. L'analyse reprendra au prochain passage.";
        case "BUDGET":
            return "Plus assez de temps dans cette exécution pour appeler l'IA : la suite au prochain passage.";
        case "REPONSE_INVALIDE":
            return "La réponse de l'IA était incomplète ou illisible. Ces mails seront réessayés.";
        case "BLOQUE":
            return "L'IA a refusé de traiter ce contenu (filtre de sécurité).";
        case "RESEAU":
            return "Impossible de joindre Gemini (réseau). L'analyse reprendra au prochain passage.";
        default:
            return "Erreur lors de l'appel à l'IA" + (detail ? " : " + detail : ".");
    }
}

/**
 * Interprète une réponse HTTP de generateContent.
 * Renvoie {ok:true, data, jetons} ou {ok:false, code, message, reessayer}.
 */
function analyserReponseGemini_(codeHttp, texte, modele) {
    const echec = (code, reessayer, detail) => ({ok: false, code: code, message: messageErreurIA_(code, modele, detail), reessayer: !!reessayer});
    if (codeHttp === 429) return echec("QUOTA", true);
    if (codeHttp === 503 || codeHttp === 500 || codeHttp === 504) return echec("INDISPONIBLE", true);
    if (codeHttp === 404) return {ok: false, code: "MODELE_INTROUVABLE", message: messageErreurIA_("MODELE_INTROUVABLE", modele, []), reessayer: false};
    if (codeHttp === 403) return echec("CLE_REFUSEE", false);
    if (codeHttp === 400 && /API_KEY_INVALID|API key not valid/i.test(texte || "")) return echec("CLE_INVALIDE", false);
    if (codeHttp !== 200) {
        const msg = (jsonSur_(texte, {}) || {}).error;
        return echec("HTTP_" + codeHttp, false, msg && msg.message ? String(msg.message).substring(0, 200) : "code " + codeHttp);
    }
    const rep = jsonSur_(texte, null);
    if (!rep) return echec("REPONSE_INVALIDE", false);
    if (rep.promptFeedback && rep.promptFeedback.blockReason) return echec("BLOQUE", false);
    const cand = (rep.candidates || [])[0];
    if (!cand) return echec("REPONSE_INVALIDE", false);
    if (cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT") return echec("BLOQUE", false);
    const parts = (cand.content && cand.content.parts) || [];
    const brut = parts.filter(p => p.text && !p.thought).map(p => p.text).join("");
    const json = jsonSur_(brut.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, ""), null);
    if (!json || typeof json !== "object") return echec("REPONSE_INVALIDE", false);
    const u = rep.usageMetadata || {};
    return {ok: true, data: json, jetons: {entree: u.promptTokenCount || 0, sortie: u.candidatesTokenCount || 0}};
}

/**
 * L'erreur demande-t-elle une action de l'utilisatrice (modèle, clé, requête refusée) ?
 * Oui -> Erreur = Oui dans logs. Les erreurs passagères (quota, indisponibilité, budget, réseau,
 * réponse illisible) sont réessayées au passage suivant et notées avec Erreur = Non.
 */
function erreurIAGrave_(code) {
    return ["MODELE_INTROUVABLE", "CLE_ABSENTE", "CLE_INVALIDE", "CLE_REFUSEE"].indexOf(code) !== -1 || /^HTTP_/.test(String(code || ""));
}

/** Attente avant le prochain appel pour respecter RPM_MAX (0 si inutile). */
function attenteCadence_(dernierAppelMs, maintenantMs, rpmMax) {
    if (!dernierAppelMs) return 0;
    const intervalle = Math.ceil(60 / Math.max(1, rpmMax || 8)) * 1000;
    return Math.max(0, intervalle - (maintenantMs - dernierAppelMs));
}

/* ---------------------------------------------------------------------------
 * QUOTA JOURNALIER ET ÉTAT (UserProperties)
 * ------------------------------------------------------------------------- */

function cleCompteurIA_() {
    return JT_PREFIXE_COMPTEUR_IA + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd");
}

function appelsIAAujourdhui_() {
    return parseInt(propUtilisateur_(cleCompteurIA_()) || "0", 10) || 0;
}

/** +1 sur le compteur du jour ; supprime les compteurs des jours précédents. */
function incrementerCompteurIA_() {
    const cle = cleCompteurIA_();
    Object.keys(toutesPropsUtilisateur_()).forEach(k => {
        if (k.indexOf(JT_PREFIXE_COMPTEUR_IA) === 0 && k !== cle) setPropUtilisateur_(k, "");
    });
    const n = appelsIAAujourdhui_() + 1;
    setPropUtilisateur_(cle, String(n));
    return n;
}

/** Erreur durable (modèle introuvable, clé refusée) affichée par l'app jusqu'au prochain appel réussi. */
function memoriserErreurIA_(code, message) {
    if (!code) return setPropUtilisateur_("IA_ERREUR", "");
    setPropUtilisateur_("IA_ERREUR", JSON.stringify({code: code, message: message, le: new Date().toISOString()}));
}

/**
 * Dernière interruption d'un scan par l'IA (quota, service indisponible, réseau, modèle…), affichée sur l'accueil
 * même quand le scan tournait en arrière-plan. Effacée au premier scan qui se termine sans interruption.
 * BUDGET (manque de temps) et QUOTA_JOUR (pause affichée à part) ne sont pas des erreurs à signaler.
 */
function noterArretIA_(arret) {
    if (arret && (arret.code === "BUDGET" || arret.code === "QUOTA_JOUR")) return;
    if (!arret) {
        if (propUtilisateur_("IA_ARRET")) setPropUtilisateur_("IA_ARRET", "");
        return;
    }
    setPropUtilisateur_("IA_ARRET", JSON.stringify({code: arret.code, message: arret.message || messageErreurIA_(arret.code), le: new Date().toISOString()}));
}

/** État IA pour l'app : appels du jour, plafond, pause, dernière erreur durable, dernière interruption. */
function etatIA_() {
    const max = reglage_("APPELS_IA_MAX_JOUR");
    const n = appelsIAAujourdhui_();
    return {
        appelsAujourdhui: n,
        max: max,
        enPause: n >= max,
        messagePause: n >= max ? messageErreurIA_("QUOTA_JOUR") : "",
        erreur: jsonSur_(propUtilisateur_("IA_ERREUR"), null),
        arret: jsonSur_(propUtilisateur_("IA_ARRET"), null)
    };
}

/* ---------------------------------------------------------------------------
 * APPEL
 * ------------------------------------------------------------------------- */

/** Erreur IA levée vers les pipelines (e.code, e.message lisible). */
function erreurIA_(code, message) {
    const e = new Error(message);
    e.code = code;
    e.ia = true;
    return e;
}

/**
 * Appelle Gemini et renvoie l'objet JSON produit (conforme au schéma).
 * o : {modele, role ("MODELE_SUIVI" | "MODELE_SOURCING"), systemInstruction, contenu, schema, maxTokens, budget}
 * Lève une erreur {code, message} : QUOTA_JOUR, BUDGET, MODELE_INTROUVABLE, CLE_INVALIDE, CLE_REFUSEE,
 * QUOTA, INDISPONIBLE, REPONSE_INVALIDE, BLOQUE, RESEAU, HTTP_xxx.
 *
 * Modèle introuvable : détection des modèles disponibles (une fois par exécution, sans quota de génération),
 * choix automatique selon la liste de préférence du rôle, puis nouvel essai avec ce modèle.
 */
function appelerGemini_(o) {
    const r = reglages_();
    let modele = _jtModelesRemplaces[o.modele] || o.modele;
    const cle = cleGemini_();
    if (!cle) throw erreurIA_("CLE_ABSENTE", "Aucune clé Gemini enregistrée. Ajoute-la dans Réglages.");

    let tentative = 0;
    let reflexion = false;
    for (;;) {
        if (appelsIAAujourdhui_() >= r.APPELS_IA_MAX_JOUR) throw erreurIA_("QUOTA_JOUR", messageErreurIA_("QUOTA_JOUR"));
        const attente = attenteCadence_(_jtDernierAppelIA, Date.now(), r.RPM_MAX);
        if (o.budget && o.budget.restant() < attente + 30000) throw erreurIA_("BUDGET", messageErreurIA_("BUDGET"));
        if (attente > 0) Utilities.sleep(attente);

        incrementerCompteurIA_();
        _jtDernierAppelIA = Date.now();
        tentative++;
        let rep;
        try {
            rep = UrlFetchApp.fetch(JT_GEMINI_URL + encodeURIComponent(modele) + ":generateContent", {
                method: "post",
                contentType: "application/json",
                headers: {"x-goog-api-key": cle},
                payload: JSON.stringify(requeteGemini_({
                    modele: modele, systemInstruction: o.systemInstruction, contenu: o.contenu,
                    schema: o.schema, maxTokens: o.maxTokens, reflexion: reflexion
                })),
                muteHttpExceptions: true
            });
        } catch (e) {
            throw erreurIA_("RESEAU", messageErreurIA_("RESEAU"));
        }
        const codeHttp = rep.getResponseCode();
        const texte = rep.getContentText() || "";
        const res = analyserReponseGemini_(codeHttp, texte, modele);
        if (res.ok) {
            memoriserErreurIA_(null);
            return res.data;
        }
        // Un modèle qui refuse thinkingBudget 0 : on réessaie une fois avec sa configuration par défaut.
        if (codeHttp === 400 && !reflexion && /thinking/i.test(texte)) {
            reflexion = true;
            continue;
        }
        if (res.reessayer && tentative <= JT_GEMINI_ATTENTES_MS.length) {
            const pause = JT_GEMINI_ATTENTES_MS[tentative - 1];
            if (!o.budget || o.budget.restant() > pause + 40000) {
                console.warn(`[gemini] ${res.code} : nouvel essai dans ${pause / 1000} s.`);
                Utilities.sleep(pause);
                continue;
            }
        }
        if (res.code === "MODELE_INTROUVABLE") {
            const reparation = reparerModele_(cle, o.role, modele);
            if (reparation.modele) {
                _jtModelesRemplaces[o.modele] = reparation.modele;
                _jtModelesRemplaces[modele] = reparation.modele;
                modele = reparation.modele;
                tentative = 0;
                reflexion = false;
                continue;
            }
            res.message = messageErreurIA_("MODELE_INTROUVABLE", modele, reparation.suggestions);
        }
        if (["MODELE_INTROUVABLE", "CLE_INVALIDE", "CLE_REFUSEE"].indexOf(res.code) !== -1) {
            memoriserErreurIA_(res.code, res.message);
        }
        throw erreurIA_(res.code, res.message);
    }
}

/**
 * Après un « modèle introuvable » : détecte les modèles disponibles (une seule fois par exécution)
 * et renvoie {modele} à utiliser pour ce rôle (différent de celui qui a échoué), ou {modele: null, suggestions}.
 */
function reparerModele_(cle, role, modeleEnEchec) {
    if (_jtDetectionModelesFaite) {
        const m = modelesMemorises_();
        return {modele: null, suggestions: m ? suggestionsModeles_(m.liste, role, modeleEnEchec) : []};
    }
    _jtDetectionModelesFaite = true;
    const conf = configurerModelesAuto_(cle, `modèle introuvable : ${modeleEnEchec}`);
    if (!conf.ok) return {modele: null, suggestions: []};
    const nouveau = role ? conf[role] : null;
    if (nouveau && nouveau !== modeleEnEchec) return {modele: nouveau};
    return {modele: null, suggestions: suggestionsModeles_(conf.disponibles, role, modeleEnEchec)};
}

if (typeof module !== "undefined") {
    module.exports = {requeteGemini_, analyserReponseGemini_, messageErreurIA_, attenteCadence_, erreurIAGrave_};
}
