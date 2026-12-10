/**
 * DÉCLENCHEURS — points d'entrée appelés par les déclencheurs horaires de chaque utilisateur.
 * Ils s'exécutent avec le compte de l'utilisateur qui les a créés.
 *
 * Chaque déclencheur : contrôle d'accès, espace présent, migration, verrou utilisateur.
 * Les pipelines sont ajoutés phase par phase ; tant qu'un pipeline n'existe pas,
 * le déclencheur se contente de le noter dans les logs.
 */

function declencheurSuivi() {
    executerDeclencheur_("declencheurSuivi", () => pipelineSuivi_(), {scan: true});
}

function declencheurOffres() {
    executerDeclencheur_("declencheurOffres", () => pipelineOffres_(), {scan: true});
}

function declencheurDetectionSources() {
    executerDeclencheur_("declencheurDetectionSources", () => detecterSources_(), {scan: true});
}

function declencheurRappel() {
    executerDeclencheur_("declencheurRappel", () => {
        // Classement « Sans réponse » des candidatures sans nouvelle (une fois par jour), puis rappel du soir.
        try {
            appliquerSansReponseAuto_();
        } catch (e) {
            writeLog_("sansReponse", "Classement « Sans réponse » non appliqué.", "Oui", e && e.stack ? e.stack : String(e));
        }
        // Offres non gardées trop anciennes (une fois par jour).
        try {
            purgerOffres_();
        } catch (e) {
            writeLog_("purgeOffres", "Purge des offres non appliquée.", "Oui", e && e.stack ? e.stack : String(e));
        }
        return verifierRappel_();
    });
}

function declencheurNettoyageLogs() {
    executerDeclencheur_("declencheurNettoyageLogs", () => nettoyerLogs_());
}

/** Appelle une fonction globale par son nom si elle existe déjà dans le projet. */
function appelerSiDisponible_(nom) {
    const fn = globalThis[nom];
    if (typeof fn !== "function") {
        writeLog_(nom, "Pas encore disponible dans cette version de l'app.", "Non", "");
        return null;
    }
    return fn();
}

/**
 * Enveloppe commune à tous les déclencheurs.
 * options.scan : analyse de mails -> refus propre (log) si clé Gemini ou critères manquants.
 */
function executerDeclencheur_(nom, fn, options) {
    if (!estAutorise_()) {
        // L'utilisateur a été retiré de la liste : on arrête proprement ses déclencheurs.
        console.warn(`[${nom}] Utilisateur non autorisé (${utilisateurCourant_()}) : suppression de ses déclencheurs.`);
        try {
            mesDeclencheurs_().forEach(t => ScriptApp.deleteTrigger(t));
            setPropUtilisateur_("AUTOMATISATION_ACTIVE", "false");
        } catch (e) {
            console.error(e);
        }
        return;
    }
    try {
        sheetUtilisateur_();
        migrerSiBesoin_();
    } catch (e) {
        console.error(`[${nom}] Espace indisponible : ${e.message}`);
        return;
    }
    if (options && options.scan) {
        try {
            verifierPrerequisScan_();
        } catch (e) {
            writeLog_(nom, "Analyse automatique non lancée : " + e.message, "Non", "");
            return;
        }
    }
    try {
        avecVerrouUtilisateur_(nom, fn, 30000);
    } catch (e) {
        if (e && e.attendue) writeLog_(nom, e.message, "Non", "");
        else writeLog_(nom, "Erreur pendant l'exécution automatique.", "Oui", e && e.stack ? e.stack : String(e));
    }
}
