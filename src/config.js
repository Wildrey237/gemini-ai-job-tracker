/**
 * CONFIG — Réglages (onglet "Reglages" du Sheet utilisateur) et secrets (UserProperties).
 *
 * Rien de secret dans le Sheet. La clé Gemini vit uniquement dans
 * les UserProperties de l'utilisateur et n'est JAMAIS renvoyée au navigateur.
 */

/**
 * Valeurs par défaut et types des réglages.
 * Types : texte, bool, entier, liste (séparée par des virgules dans le Sheet), json.
 */
const JT_REGLAGES_DEFAUT = {
    PRENOM: ["texte", ""],
    EMAIL_RAPPEL: ["texte", ""],
    GUIDE_VISITE_FAITE: ["bool", false],
    ASTUCES_VUES: ["liste", []],
    CHECKLIST: ["json", {}],
    CHECKLIST_MASQUEE: ["bool", false],
    THEME: ["texte", "CLASSIQUE"],
    MODE_SOMBRE: ["bool", false],
    RAPPEL_ACTIF: ["bool", false],
    RAPPEL_HEURE: ["entier", 18],
    RAPPEL_WEEKEND: ["bool", false],
    OBJECTIF_JOUR: ["entier", 2],
    RELANCE_JOURS: ["entier", 14],
    // Candidature « Envoyée » ou « Entretien » sans aucune nouvelle depuis ce nombre de jours : classée en « Sans réponse » (0 = jamais).
    SANS_REPONSE_JOURS: ["entier", 60],
    // Offres non gardées (nouvelles ou ignorées) supprimées après ce nombre de jours (0 = jamais). Les gardées restent.
    OFFRES_PURGE_JOURS: ["entier", 90],
    SCAN_PAR_JOUR: ["entier", 2],
    TYPES_CONTRAT: ["liste", []],
    DOMAINES: ["liste", []],
    VILLES: ["liste", []],
    SOURCES_NEWSLETTERS: ["liste", []],
    DOMAINES_IGNORES: ["liste", []],
    ARCHIVER_NEWSLETTERS: ["bool", false],
    // Défauts = premier choix de JT_PREFERENCES_MODELES (ia/modeles.js). Jamais un modèle 2.5 ni 3.1-flash-lite.
    MODELE_SUIVI: ["texte", "gemini-3.5-flash-lite"],
    MODELE_SOURCING: ["texte", "gemini-3.8-flash"],
    RPM_MAX: ["entier", 8],
    APPELS_IA_MAX_JOUR: ["entier", 40],
    DRY_RUN: ["bool", false],
    LOT_ATTENTE_MAX_H: ["entier", 12],
    // Offres dont le contrat n'est pas précisé (ni dans le titre, ni par l'IA) : AFFICHER (en MOYENNE) ou MASQUER.
    OFFRES_SANS_CONTRAT: ["texte", "AFFICHER"],
    RODAGE_DEBUT: ["texte", ""],
    // Version du prompt Suivi : 2 (défaut) ou 1 (historique, pour comparer).
    PROMPT_VERSION: ["entier", 2]
};

/** Durée de la période de rodage d'un nouvel utilisateur (DRY_RUN + échantillons). */
const JT_RODAGE_JOURS = 7;

const JT_CACHE_REGLAGES = "JT_REGLAGES_V1";

/** Convertit une valeur brute du Sheet selon le type du réglage. */
function convertirReglage_(type, brut, defaut) {
    if (brut === null || brut === undefined || brut === "") {
        return Array.isArray(defaut) ? defaut.slice() : (typeof defaut === "object" && defaut !== null ? JSON.parse(JSON.stringify(defaut)) : defaut);
    }
    switch (type) {
        case "bool":
            return brut === true || String(brut).toLowerCase() === "true" || String(brut).toLowerCase() === "oui";
        case "entier": {
            const n = parseInt(brut, 10);
            return isNaN(n) ? defaut : n;
        }
        case "liste":
            return decouperListe_(brut);
        case "json":
            return jsonSur_(brut, defaut);
        default:
            return String(brut);
    }
}

/** Valeur à écrire dans le Sheet pour un réglage. */
function reglageVersCellule_(type, valeur) {
    if (type === "liste") return decouperListe_(valeur).join(", ");
    if (type === "json") return typeof valeur === "string" ? valeur : JSON.stringify(valeur || {});
    if (type === "bool") return valeur === true || String(valeur).toLowerCase() === "true";
    if (type === "entier") return parseInt(valeur, 10) || 0;
    return valeur === null || valeur === undefined ? "" : String(valeur);
}

/** Lit l'onglet Reglages brut ({cle: valeurBrute}), via le cache utilisateur (5 min). */
function reglagesBruts_() {
    const cache = CacheService.getUserCache();
    const enCache = cache.get(JT_CACHE_REGLAGES);
    if (enCache) {
        const obj = jsonSur_(enCache, null);
        if (obj) return obj;
    }
    const brut = {};
    lireTable_("Reglages").lignes.forEach(l => {
        if (l.cle) brut[String(l.cle)] = estDate_(l.valeur) ? l.valeur.toISOString() : l.valeur;
    });
    try {
        // 30 min : effacé à chaque écriture par l'app ; une modification faite à la main dans l'onglet
        // Reglages est prise en compte au plus tard 30 min après.
        cache.put(JT_CACHE_REGLAGES, JSON.stringify(brut), 1800);
    } catch (e) {
        // Cache plein ou valeur trop grosse : on s'en passe.
    }
    return brut;
}

/** Tous les réglages typés (valeurs par défaut pour les clés absentes). */
function reglages_() {
    const brut = reglagesBruts_();
    const res = {};
    Object.keys(JT_REGLAGES_DEFAUT).forEach(cle => {
        const def = JT_REGLAGES_DEFAUT[cle];
        res[cle] = convertirReglage_(def[0], brut[cle], def[1]);
    });
    return res;
}

/** Un réglage typé. */
function reglage_(cle) {
    const def = JT_REGLAGES_DEFAUT[cle];
    if (!def) throw new Error(`Réglage inconnu : ${cle}`);
    return convertirReglage_(def[0], reglagesBruts_()[cle], def[1]);
}

/**
 * Écrit plusieurs réglages d'un coup ({cle: valeur}). Les clés inconnues sont refusées.
 * Une seule lecture de l'onglet, puis écriture des lignes modifiées et ajout des nouvelles en bloc.
 */
function setReglages_(valeurs) {
    const cles = Object.keys(valeurs || {});
    if (cles.length === 0) return;
    cles.forEach(cle => {
        if (!JT_REGLAGES_DEFAUT[cle]) throw new Error(`Réglage inconnu : ${cle}`);
    });
    const table = lireTable_("Reglages");
    const parCle = {};
    table.lignes.forEach(l => { parCle[String(l.cle)] = l; });
    const aModifier = [];
    const aAjouter = [];
    cles.forEach(cle => {
        const cellule = reglageVersCellule_(JT_REGLAGES_DEFAUT[cle][0], valeurs[cle]);
        if (parCle[cle]) {
            parCle[cle].valeur = cellule;
            aModifier.push(parCle[cle]);
        } else {
            aAjouter.push({cle: cle, valeur: cellule});
        }
    });
    majObjets_("Reglages", aModifier);
    ajouterObjets_("Reglages", aAjouter);
    CacheService.getUserCache().remove(JT_CACHE_REGLAGES);
    invaliderCachesLecture_();
}

function setReglage_(cle, valeur) {
    const o = {};
    o[cle] = valeur;
    setReglages_(o);
}

/* ---------------------------------------------------------------------------
 * SECRETS (UserProperties)
 * ------------------------------------------------------------------------- */

/** Clé Gemini de l'utilisateur courant (usage serveur uniquement). */
function cleGemini_() {
    return propUtilisateur_("GEMINI_KEY") || "";
}

/** Indique au front si une clé est enregistrée, sans jamais la renvoyer. */
function aCleGemini_() {
    return !!cleGemini_();
}

/**
 * Vérifie une clé Gemini SANS consommer de quota de génération : GET v1beta/models (liste des modèles).
 * Renvoie {ok, code, message, modeles} avec un message compréhensible pour l'utilisatrice.
 */
function testerCleGemini_(cle) {
    if (!cle || !/^[A-Za-z0-9_\-]{20,}$/.test(cle.trim())) {
        return {ok: false, code: "FORMAT", message: "Cette clé ne ressemble pas à une clé Google AI Studio. Copie-la à nouveau."};
    }
    const liste = listerModelesGemini_(cle.trim());
    if (liste.ok) return {ok: true, code: "OK", message: "Clé valide.", modeles: liste.modeles};
    if (liste.code === "RESEAU") return {ok: false, code: "RESEAU", message: "Impossible de joindre Google pour vérifier la clé. Réessaie dans un instant."};
    if (liste.code === "CLE_INVALIDE") return {ok: false, code: "CLE_INVALIDE", message: "Google indique que cette clé n'est pas valide. Vérifie que tu l'as copiée en entier."};
    if (liste.code === "CLE_REFUSEE") return {ok: false, code: "CLE_REFUSEE", message: "Cette clé est refusée (désactivée ou sans accès à Gemini). Crée une nouvelle clé dans Google AI Studio."};
    // La clé est reconnue, seul le quota est atteint : on l'accepte.
    if (liste.code === "QUOTA") return {ok: true, code: "QUOTA", message: "Clé valide (quota momentanément atteint).", modeles: null};
    return {ok: false, code: liste.code, message: "La vérification de la clé a échoué. Réessaie plus tard."};
}

/**
 * Prérequis d'une analyse de mails (scan manuel ou automatique) :
 * clé Gemini enregistrée ET critères renseignés (types de contrat ou domaines).
 * Lève PREREQUIS_MANQUANTS avec un message lisible par l'utilisatrice.
 */
function verifierPrerequisScan_() {
    const manques = [];
    if (!aCleGemini_()) manques.push("ta clé Gemini");
    const r = reglages_();
    if (r.TYPES_CONTRAT.length === 0 && r.DOMAINES.length === 0) {
        manques.push("tes critères de recherche (types de contrat ou domaines)");
    }
    if (manques.length > 0) {
        throw erreurUtilisateur_(`Analyse impossible : il manque ${manques.join(" et ")}. Tu peux les compléter dans Réglages.`, "PREREQUIS_MANQUANTS");
    }
}

/* ---------------------------------------------------------------------------
 * RÉGLAGES MODIFIABLES DEPUIS L'APP
 * ------------------------------------------------------------------------- */

/**
 * Réglages que l'écran Réglages peut modifier, avec leurs contraintes.
 * Absents ici (donc refusés) : RODAGE_DEBUT (géré par l'app) et les clés du guide (apiEnregistrerGuide).
 */
const JT_REGLAGES_EDITABLES = {
    PRENOM: {libelle: "Prénom", max: 60},
    EMAIL_RAPPEL: {libelle: "Adresse des rappels", email: true},
    THEME: {libelle: "Thème", valeurs: ["CLASSIQUE", "ROSE", "LAVANDE"]},
    MODE_SOMBRE: {libelle: "Mode sombre"},
    RAPPEL_ACTIF: {libelle: "Rappel quotidien"},
    RAPPEL_HEURE: {libelle: "Heure du rappel", min: 0, max: 23},
    RAPPEL_WEEKEND: {libelle: "Rappel le week-end"},
    OBJECTIF_JOUR: {libelle: "Objectif du jour", min: 0, max: 20},
    RELANCE_JOURS: {libelle: "Délai avant relance", min: 3, max: 60},
    SANS_REPONSE_JOURS: {libelle: "Sans réponse : classer en « Sans réponse » après (jours)", min: 0, max: 365},
    OFFRES_PURGE_JOURS: {libelle: "Suppression des offres non gardées (jours)", min: 0, max: 365},
    SCAN_PAR_JOUR: {libelle: "Analyses par jour", min: 1, max: 4},
    TYPES_CONTRAT: {libelle: "Types de contrat", valeurs: ["STAGE", "ALTERNANCE", "CDI", "CDD", "JOB", "AUTRE"]}, // = JT_ENUMS.TYPE_CONTRAT
    DOMAINES: {libelle: "Domaines", max: 100},
    VILLES: {libelle: "Villes", max: 100},
    SOURCES_NEWSLETTERS: {libelle: "Alertes emploi suivies", max: 200},
    DOMAINES_IGNORES: {libelle: "Expéditeurs ignorés", max: 200},
    ARCHIVER_NEWSLETTERS: {libelle: "Archiver les alertes lues"},
    MODELE_SUIVI: {libelle: "Modèle IA (suivi)", modele: true},
    MODELE_SOURCING: {libelle: "Modèle IA (offres)", modele: true},
    RPM_MAX: {libelle: "Appels IA par minute", min: 1, max: 30},
    APPELS_IA_MAX_JOUR: {libelle: "Appels IA par jour", min: 1, max: 500},
    LOT_ATTENTE_MAX_H: {libelle: "Attente max d'un petit lot (h)", min: 0, max: 48},
    OFFRES_SANS_CONTRAT: {libelle: "Offres sans contrat précisé", valeurs: ["AFFICHER", "MASQUER"]},
    DRY_RUN: {libelle: "Mode test"}
};

/**
 * Valide des réglages saisis dans l'app (pure). Lève une erreur lisible au premier champ invalide.
 * Renvoie {cle: valeur propre} prêt pour setReglages_.
 */
function validerReglagesSaisis_(obj) {
    const res = {};
    Object.keys(obj || {}).forEach(cle => {
        const regle = JT_REGLAGES_EDITABLES[cle];
        if (!regle) throw erreurUtilisateur_(`Ce réglage ne peut pas être modifié ici : ${cle}`);
        const type = JT_REGLAGES_DEFAUT[cle][0];
        let v = obj[cle];
        const err = m => erreurUtilisateur_(`${regle.libelle} : ${m}`);
        if (type === "bool") {
            v = v === true || String(v).toLowerCase() === "true";
        } else if (type === "entier") {
            const n = Number(v);
            if (!Number.isInteger(n)) throw err("nombre entier attendu.");
            if (n < regle.min || n > regle.max) throw err(`entre ${regle.min} et ${regle.max}.`);
            v = n;
        } else if (type === "liste") {
            v = decouperListe_(v).map(x => x.substring(0, regle.max || 100)).slice(0, 50);
            if (regle.valeurs) {
                v = v.map(x => x.toUpperCase());
                const inconnue = v.find(x => regle.valeurs.indexOf(x) === -1);
                if (inconnue) throw err(`valeur inconnue « ${inconnue} ».`);
            }
        } else {
            v = v === null || v === undefined ? "" : String(v).trim();
            if (regle.max && v.length > regle.max) throw err(`${regle.max} caractères maximum.`);
            if (regle.valeurs && regle.valeurs.indexOf(v) === -1) throw err(`valeur inconnue « ${v} ».`);
            if (regle.email && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw err("adresse e-mail invalide.");
            if (regle.modele && !/^[a-z0-9][a-z0-9.\-]{2,60}$/i.test(v)) throw err("nom de modèle invalide (ex. gemini-3.5-flash-lite).");
        }
        res[cle] = v;
    });
    return res;
}

/* ---------------------------------------------------------------------------
 * PÉRIODE DE RODAGE
 * Les 7 premiers jours d'un nouvel utilisateur : DRY_RUN actif, chaque scan remplit l'onglet
 * Echantillons (rien dans Candidatures / A_valider, aucun label). À la fin, l'app rappelle
 * de relire les échantillons puis de désactiver le mode test. Jamais désactivé en silence.
 * ------------------------------------------------------------------------- */

/**
 * État de la période de rodage (pure).
 * debut : "yyyy-MM-dd" ou "" ; renvoie {enCours, termine, jour, joursRestants, debut, fin}
 *  enCours : DRY_RUN actif et moins de 7 jours écoulés
 *  termine : DRY_RUN TOUJOURS actif alors que les 7 jours sont passés -> rappel à afficher
 */
function calculerRodage_(dryRun, debut, maintenant, jours) {
    const duree = jours || JT_RODAGE_JOURS;
    const res = {enCours: false, termine: false, jour: 0, joursRestants: 0, debut: debut || "", fin: ""};
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(debut || ""));
    if (!m) return res;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    const fin = new Date(d.getTime() + duree * 86400000);
    res.fin = `${fin.getFullYear()}-${String(fin.getMonth() + 1).padStart(2, "0")}-${String(fin.getDate()).padStart(2, "0")}`;
    if (!dryRun) return res;
    const ecoules = Math.floor((maintenant.getTime() - d.getTime()) / 86400000);
    res.jour = Math.max(1, ecoules + 1);
    res.joursRestants = Math.max(0, duree - ecoules);
    res.enCours = ecoules < duree;
    res.termine = ecoules >= duree;
    return res;
}

/** État de rodage de l'utilisateur courant (avec le message de rappel à afficher). */
function etatRodage_() {
    const r = reglages_();
    const e = calculerRodage_(r.DRY_RUN, r.RODAGE_DEBUT, new Date());
    e.dryRun = r.DRY_RUN;
    if (e.termine) {
        e.message = "Ta période de rodage est terminée. Relis l'onglet « Echantillons » (et corrige la colonne « attendu » si besoin), " +
            "puis désactive le mode test dans Réglages > Avancé pour que les détections arrivent dans « À valider ».";
    } else if (e.enCours) {
        e.message = `Période de rodage : jour ${e.jour} sur ${JT_RODAGE_JOURS}. L'app observe tes mails sans rien modifier ` +
            "et remplit l'onglet « Echantillons ».";
    } else if (r.DRY_RUN) {
        e.message = "Mode test actif : aucune détection n'est enregistrée et aucun label n'est posé.";
    }
    return e;
}

/** Démarre (ou redémarre) une période de rodage : DRY_RUN actif à partir d'aujourd'hui. */
function demarrerRodage_() {
    const aujourdhui = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
    setReglages_({DRY_RUN: true, RODAGE_DEBUT: aujourdhui});
    writeLog_("rodage", `Période de rodage démarrée (${JT_RODAGE_JOURS} jours) : mode test actif, échantillons dans l'onglet Echantillons.`, "Non", "");
    return etatRodage_();
}

/**
 * Fin du rodage, à la demande de l'utilisatrice : DRY_RUN désactivé.
 * Le mode test n'a posé aucun label ni avancé de curseur : si aucun curseur n'existe encore,
 * on le place au début du rodage pour que le premier vrai scan reprenne TOUS les mails de la période.
 */
function terminerRodage_() {
    const debut = /^(\d{4})-(\d{2})-(\d{2})/.exec(reglage_("RODAGE_DEBUT") || "");
    if (debut) {
        const epoch = String(Math.floor(new Date(+debut[1], +debut[2] - 1, +debut[3]).getTime() / 1000));
        ["DERNIER_SCAN_SUIVI", "DERNIER_SCAN_OFFRES"].forEach(k => {
            if (!propUtilisateur_(k)) setPropUtilisateur_(k, epoch);
        });
    }
    setReglage_("DRY_RUN", false);
    writeLog_("rodage", "Mode test désactivé : les détections arrivent désormais dans « À valider ».", "Non", "");
    return etatRodage_();
}

/** Mode debug : réservé aux utilisateurs ayant DEBUG=true dans leurs UserProperties. */
function debugActif_() {
    return propUtilisateur_("DEBUG") === "true";
}

/** Teste puis enregistre la clé dans les UserProperties. Ne renvoie jamais la clé. */
function enregistrerCleGemini_(cle) {
    const test = testerCleGemini_(cle);
    if (!test.ok) return test;
    setPropUtilisateur_("GEMINI_KEY", cle.trim());
    memoriserErreurIA_(null);
    const res = {ok: true, code: test.code, message: test.message};
    // Choix automatique des modèles d'après ceux que la clé peut réellement utiliser (si l'espace existe déjà).
    if (test.modeles && propUtilisateur_("SHEET_ID")) {
        const conf = configurerModelesAuto_(cle.trim(), "clé enregistrée", test.modeles);
        res.modeles = {MODELE_SUIVI: conf.MODELE_SUIVI, MODELE_SOURCING: conf.MODELE_SOURCING};
        if (!conf.MODELE_SUIVI || !conf.MODELE_SOURCING) {
            res.avertissement = "Ta clé est enregistrée, mais aucun des modèles d'IA prévus n'est disponible avec elle. " +
                "Choisis un modèle dans Réglages > Avancé.";
        }
    }
    return res;
}
