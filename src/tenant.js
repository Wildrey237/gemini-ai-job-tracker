/**
 * TENANT — tout ce qui concerne l'utilisateur courant.
 *
 * Chaque appel s'exécute avec le compte de la personne connectée
 * (webapp executeAs USER_ACCESSING). Rien de propre à un utilisateur
 * n'est stocké dans le projet : soit dans SON Sheet, soit dans SES UserProperties.
 *
 * Seule donnée partagée : ScriptProperties.UTILISATEURS_AUTORISES
 * (e-mails séparés par des virgules, saisis par le développeur dans
 * Paramètres du projet > Propriétés du script).
 */

/** Cache le temps d'une exécution (réinitialisé à chaque exécution par Apps Script). */
let _jtSheetCache = null;

/** E-mail de l'utilisateur courant (minuscules). Vide si inconnu. */
function utilisateurCourant_() {
    let email = "";
    try {
        email = Session.getActiveUser().getEmail();
    } catch (e) {
        email = "";
    }
    if (!email) {
        // Dans un déclencheur, getActiveUser() peut être vide : l'utilisateur effectif est le propriétaire du déclencheur.
        try {
            email = Session.getEffectiveUser().getEmail();
        } catch (e) {
            email = "";
        }
    }
    return (email || "").toLowerCase().trim();
}

/** Liste des e-mails autorisés (ScriptProperties, gérée par le développeur). */
function utilisateursAutorises_() {
    const brut = PropertiesService.getScriptProperties().getProperty("UTILISATEURS_AUTORISES") || "";
    return brut.split(/[,;\s]+/).map(e => e.toLowerCase().trim()).filter(Boolean);
}

/** true si l'utilisateur courant est autorisé. */
function estAutorise_() {
    const email = utilisateurCourant_();
    return !!email && utilisateursAutorises_().indexOf(email) !== -1;
}

/** Lève une erreur ACCES_REFUSE si l'utilisateur n'est pas autorisé. */
function verifierAcces_() {
    if (!estAutorise_()) {
        const err = new Error("Accès non autorisé.");
        err.code = "ACCES_REFUSE";
        throw err;
    }
}

/** Propriétés privées de l'utilisateur courant. */
function propsUtilisateur_() {
    return PropertiesService.getUserProperties();
}

function propUtilisateur_(cle) {
    return propsUtilisateur_().getProperty(cle);
}

function setPropUtilisateur_(cle, valeur) {
    if (valeur === null || valeur === undefined || valeur === "") {
        propsUtilisateur_().deleteProperty(cle);
    } else {
        propsUtilisateur_().setProperty(cle, String(valeur));
    }
}

/**
 * Ouvre le Sheet de l'utilisateur (mis en cache le temps de l'exécution).
 * Erreurs possibles (err.code) :
 *   ESPACE_ABSENT     -> pas encore créé : onboarding
 *   SHEET_INTROUVABLE -> supprimé ou plus accessible : proposer de recréer / choisir un autre Sheet
 */
function sheetUtilisateur_() {
    if (_jtSheetCache) return _jtSheetCache;
    const id = propUtilisateur_("SHEET_ID");
    if (!id) {
        const err = new Error("Ton espace n'est pas encore créé.");
        err.code = "ESPACE_ABSENT";
        throw err;
    }
    try {
        _jtSheetCache = SpreadsheetApp.openById(id);
        return _jtSheetCache;
    } catch (e) {
        const err = new Error("Ton fichier de données est introuvable (supprimé ou plus accessible).");
        err.code = "SHEET_INTROUVABLE";
        throw err;
    }
}

/** Vide le cache du Sheet (après création ou changement de Sheet). */
function oublierSheetCache_() {
    _jtSheetCache = null;
}

/**
 * Exécute fn() sous verrou utilisateur (LockService.getUserLock).
 * Remplace l'ancien sémaphore IS_RUNNING : un verrou bloqué ne survit pas à l'exécution.
 * Renvoie {ok:false, code:"OCCUPE"} si une autre exécution du même utilisateur est en cours.
 */
function avecVerrouUtilisateur_(nom, fn, attenteMs) {
    const verrou = LockService.getUserLock();
    if (!verrou.tryLock(attenteMs || 2000)) {
        writeLog_(nom, "Exécution ignorée : une autre exécution est déjà en cours.", "Non", "");
        return {ok: false, code: "OCCUPE", erreur: "Une analyse est déjà en cours. Réessaie dans quelques minutes."};
    }
    try {
        return {ok: true, data: fn()};
    } finally {
        verrou.releaseLock();
    }
}
