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
    return listeEmails_(PropertiesService.getScriptProperties().getProperty("UTILISATEURS_AUTORISES"));
}

/** true si l'utilisateur courant est autorisé. */
function estAutorise_() {
    const email = utilisateurCourant_();
    return !!email && utilisateursAutorises_().indexOf(email) !== -1;
}

/* ---------------------------------------------------------------------------
 * ADMINISTRATION DES ACCÈS
 * Administrateurs : ScriptProperties.ADMINS (e-mails séparés par des virgules) ; à défaut, la PREMIÈRE adresse de
 * UTILISATEURS_AUTORISES (le développeur). Les adresses vivent dans les propriétés du script, jamais dans le code.
 * ------------------------------------------------------------------------- */

/** Liste d'e-mails depuis un texte libre (virgules, points-virgules, espaces), en minuscules, sans doublon. */
function listeEmails_(brut) {
    return String(brut || "").split(/[,;\s]+/).map(e => e.toLowerCase().trim()).filter((e, i, t) => e && t.indexOf(e) === i);
}

/** Adresse e-mail plausible ? */
function emailValide_(e) {
    return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(String(e || "").trim());
}

/** Administrateurs (pure) : ADMINS s'il est rempli, sinon la première adresse autorisée. */
function adminsDepuis_(adminsBrut, autorises) {
    const admins = listeEmails_(adminsBrut);
    return admins.length ? admins : (autorises || []).slice(0, 1);
}

/** true si l'utilisateur courant peut gérer les accès. */
function estAdmin_() {
    const email = utilisateurCourant_();
    const admins = adminsDepuis_(PropertiesService.getScriptProperties().getProperty("ADMINS"), utilisateursAutorises_());
    return !!email && admins.indexOf(email) !== -1;
}

/** Ajoute (ajouter = true) ou retire une adresse de UTILISATEURS_AUTORISES, sous verrou du script. Renvoie la liste. */
function modifierUtilisateursAutorises_(email, ajouter) {
    if (!estAdmin_()) throw erreurUtilisateur_("Seul l'administrateur peut gérer les accès.", "ACCES_REFUSE");
    const e = String(email || "").toLowerCase().trim();
    if (!emailValide_(e)) throw erreurUtilisateur_("Adresse e-mail invalide.");
    if (!ajouter && e === utilisateurCourant_()) throw erreurUtilisateur_("Tu ne peux pas retirer ton propre accès.");
    const verrou = LockService.getScriptLock();
    verrou.waitLock(10000);
    try {
        const props = PropertiesService.getScriptProperties();
        const liste = listeEmails_(props.getProperty("UTILISATEURS_AUTORISES"));
        const i = liste.indexOf(e);
        if (ajouter && i === -1) liste.push(e);
        if (!ajouter && i !== -1) liste.splice(i, 1);
        props.setProperty("UTILISATEURS_AUTORISES", liste.join(","));
        // Journal sans l'adresse complète (le journal est dans le Sheet de l'administrateur).
        writeLog_("acces", `Accès ${ajouter ? "ajouté" : "retiré"} : ${e.replace(/^(.).*(@.*)$/, "$1…$2")} (${liste.length} personne(s) autorisée(s)).`, "Non", "");
        return liste;
    } finally {
        verrou.releaseLock();
    }
}

/** Lève une erreur ACCES_REFUSE si l'utilisateur n'est pas autorisé. */
function verifierAcces_() {
    if (!estAutorise_()) {
        throw erreurUtilisateur_("Accès non autorisé.", "ACCES_REFUSE");
    }
}

/** Propriétés privées de l'utilisateur courant. */
function propsUtilisateur_() {
    return PropertiesService.getUserProperties();
}

/**
 * Propriétés utilisateur lues UNE fois par exécution (getProperties), puis servies depuis la mémoire :
 * chaque getProperty est un aller-retour vers Google, et une requête de l'app en fait des dizaines.
 * Les écritures passent par setPropUtilisateur_ / oublierPropUtilisateur_, qui tiennent la copie à jour.
 */
let _jtProps = null;

function toutesPropsUtilisateur_() {
    if (!_jtProps) _jtProps = propsUtilisateur_().getProperties() || {};
    return _jtProps;
}

function propUtilisateur_(cle) {
    const v = toutesPropsUtilisateur_()[cle];
    return v === undefined ? null : v;
}

function setPropUtilisateur_(cle, valeur) {
    if (valeur === null || valeur === undefined || valeur === "") {
        propsUtilisateur_().deleteProperty(cle);
        if (_jtProps) delete _jtProps[cle];
    } else {
        propsUtilisateur_().setProperty(cle, String(valeur));
        if (_jtProps) _jtProps[cle] = String(valeur);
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
        throw erreurUtilisateur_("Ton espace n'est pas encore créé.", "ESPACE_ABSENT");
    }
    try {
        _jtSheetCache = SpreadsheetApp.openById(id);
        return _jtSheetCache;
    } catch (e) {
        throw erreurUtilisateur_("Ton fichier de données est introuvable (supprimé ou plus accessible).", "SHEET_INTROUVABLE");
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

if (typeof module !== "undefined") {
    module.exports = {listeEmails_, emailValide_, adminsDepuis_};
}
