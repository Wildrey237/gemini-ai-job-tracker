/**
 * CODE — point d'entrée de la web app et API publique appelée par le front (google.script.run).
 *
 * SÉCURITÉ : toute fonction globale SANS "_" final est appelable depuis le navigateur.
 * Seules doGet, include, les fonctions api*, les déclencheurs et les test_* sont donc publiques,
 * et toutes vérifient l'accès. Tout le reste se termine par "_".
 */

/**
 * Page servie à l'ouverture du lien.
 * ?page=debug n'est servi qu'aux utilisateurs ayant DEBUG=true dans LEURS UserProperties ;
 * pour tous les autres, le paramètre est ignoré et l'app normale s'affiche.
 */
function doGet(e) {
    if (!estAutorise_()) {
        // Aucun appel au Sheet ni à Gmail pour un compte non autorisé.
        return pageAccesRefuse_();
    }
    const demandeDebug = e && e.parameter && e.parameter.page === "debug";
    const t = HtmlService.createTemplateFromFile(demandeDebug && debugActif_() ? "ui/debug" : "ui/index");
    const page = t.evaluate()
        .setTitle("Mes candidatures")
        .addMetaTag("viewport", "width=device-width, initial-scale=1, viewport-fit=cover")
        .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
    // Ajout à l'écran d'accueil : balises facultatives. HtmlService en refuse certaines
    // (« apple-mobile-web-app-title » lève une exception) : une balise refusée ne doit jamais casser la page.
    [["apple-mobile-web-app-capable", "yes"], ["mobile-web-app-capable", "yes"]].forEach(b => {
        try {
            page.addMetaTag(b[0], b[1]);
        } catch (err) {
            console.warn("Balise meta refusée par HtmlService : " + b[0]);
        }
    });
    return page;
}

/** Inclusion de fichiers HTML dans un template : <?!= include('ui/styles') ?> */
function include(nom) {
    return HtmlService.createHtmlOutputFromFile(nom).getContent();
}

function pageAccesRefuse_() {
    const email = utilisateurCourant_();
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<style>body{font-family:-apple-system,system-ui,sans-serif;background:#F6F5F1;color:#1C1B22;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;box-sizing:border-box}
.c{background:#fff;border:1px solid #E7E5DF;border-radius:16px;padding:28px;max-width:420px;font-size:16px;line-height:1.5}
h1{font-size:20px;margin:0 0 12px}p{color:#5E5C66;margin:0 0 8px}</style></head>
<body><div class="c"><h1>Accès non autorisé</h1>
<p>Le compte ${email ? "<b>" + echapperHtml_(email) + "</b>" : "utilisé"} n'a pas accès à cette application.</p>
<p>Si tu penses que c'est une erreur, demande à la personne qui t'a envoyé le lien de t'ajouter.</p></div></body></html>`;
    return HtmlService.createHtmlOutput(html)
        .setTitle("Accès non autorisé")
        .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

function echapperHtml_(s) {
    return String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
}

/** Erreurs prévisibles qui laissent tout de même une ligne dans logs (Erreur = Non). */
const JT_CODES_A_TRACER = ["PREREQUIS_MANQUANTS", "OCCUPE", "SHEET_INTROUVABLE"];

/**
 * Enveloppe commune de toutes les fonctions api*.
 * options.espace : true (défaut) = l'espace doit exister ; false = utilisable pendant l'onboarding.
 * Renvoie toujours {ok:true, data} ou {ok:false, code, erreur} (message lisible par l'utilisatrice).
 */
function api_(nom, fn, options) {
    const o = options || {};
    try {
        verifierAcces_();
        if (o.espace !== false) {
            // Pas d'ouverture du Sheet ici (0,5 à 1 s) : la fonction l'ouvre si elle en a besoin.
            if (!propUtilisateur_("SHEET_ID")) throw erreurUtilisateur_("Ton espace n'est pas encore créé.", "ESPACE_ABSENT");
            // Migration seulement si la version mémorisée (UserProperty) est en retard.
            if (parseInt(propUtilisateur_("SCHEMA_VERSION") || "0", 10) < JT_SCHEMA_VERSION) migrerSiBesoin_();
        }
        return {ok: true, data: fn()};
    } catch (e) {
        const code = e && e.code ? e.code : "ERREUR";
        if (e && e.attendue) {
            // Erreur prévisible (saisie, état, prérequis) : pas une erreur technique.
            // Seuls quelques cas utiles au suivi laissent une trace, avec Erreur = Non.
            if (JT_CODES_A_TRACER.indexOf(code) !== -1) writeLog_(nom, e.message, "Non", "");
        } else {
            writeLog_(nom, "Erreur renvoyée à l'app.", "Oui", e && e.stack ? e.stack : String(e));
        }
        return {ok: false, code: code, erreur: (e && e.message) || "Une erreur est survenue."};
    }
}

/* ---------------------------------------------------------------------------
 * ONBOARDING
 * ------------------------------------------------------------------------- */

/** État général : autorisé ? espace ? étape d'onboarding ? */
/** État général de l'app pour l'utilisateur courant (onboarding, espace, thème, IA, rodage). */
function etatApp_() {
    const etat = {
        autorise: true,
        email: utilisateurCourant_(),
        etape: etapeOnboarding_(),
        espace: {existe: false, introuvable: false, url: ""},
        aCleGemini: aCleGemini_(),
        automatisationActive: false,
        // Lien vers la page de debug, uniquement pour les utilisateurs en mode debug (Réglages > Avancé).
        lienDebug: debugActif_() ? ScriptApp.getService().getUrl() + "?page=debug" : ""
    };
    if (propUtilisateur_("SHEET_ID")) {
        try {
            // Le fichier n'est ouvert que s'il faut migrer ; sinon les réglages viennent du cache.
            if (parseInt(propUtilisateur_("SCHEMA_VERSION") || "0", 10) < JT_SCHEMA_VERSION) migrerSiBesoin_();
            etat.espace = {existe: true, introuvable: false, url: "https://docs.google.com/spreadsheets/d/" + propUtilisateur_("SHEET_ID") + "/edit"};
            const r = reglages_();
            etat.prenom = r.PRENOM;
            // Thème appliqué dès le démarrage (la copie localStorage évite le flash, le Sheet fait foi).
            etat.theme = r.THEME;
            etat.sombre = r.MODE_SOMBRE;
            etat.typesContrat = r.TYPES_CONTRAT;
            etat.automatisationActive = automatisationActive_();
            // Quota du jour, pause IA, erreur durable (modèle introuvable, clé refusée) : affichés par l'app.
            etat.ia = etatIA_();
            // Période de rodage : bandeau d'information, puis rappel pour désactiver le mode test.
            etat.rodage = etatRodage_();
        } catch (e) {
            if (e.code !== "SHEET_INTROUVABLE") throw e;
            etat.espace.introuvable = true;
        }
    }
    return etat;
}

function apiEtat() {
    return api_("apiEtat", () => etatApp_(), {espace: false});
}

/** Étapes 1-2 : crée l'espace (ou le retrouve) et enregistre le prénom. */
function apiCreerEspace(prenom) {
    return api_("apiCreerEspace", () => {
        const res = creerEspace_(prenom);
        return {url: res.url, cree: res.cree, etape: etapeOnboarding_()};
    }, {espace: false});
}

/** Étape 2 (variante) : crée un espace neuf et y importe un ancien Sheet (lu sans modification). */
function apiImporterSheet(url, prenom) {
    return api_("apiImporterSheet", () => {
        const bilan = importerSheet_(url, prenom);
        bilan.etape = etapeOnboarding_();
        return bilan;
    }, {espace: false});
}

/** Reprend la clé Gemini de l'ancien Sheet, sur demande explicite. Ne renvoie jamais la clé. */
function apiReprendreCleImport(url) {
    return api_("apiReprendreCleImport", () => {
        const res = reprendreCleAncienSheet_(url);
        if (res.ok) avancerOnboarding_("CRITERES");
        res.etape = etapeOnboarding_();
        return res;
    });
}

/** Fichier de données disparu : en recréer un neuf. */
function apiRecreerEspace(prenom) {
    return api_("apiRecreerEspace", () => recreerEspace_(prenom).url, {espace: false});
}

/** Fichier de données disparu : rattacher un autre fichier créé par l'app. */
function apiUtiliserSheetExistant(url) {
    return api_("apiUtiliserSheetExistant", () => utiliserSheetExistant_(url).url, {espace: false});
}

/** Étape 3 : teste puis enregistre la clé Gemini (UserProperties). */
function apiEnregistrerCleGemini(cle) {
    return api_("apiEnregistrerCleGemini", () => {
        const res = enregistrerCleGemini_(String(cle || ""));
        if (res.ok && propUtilisateur_("SHEET_ID")) avancerOnboarding_("CRITERES");
        return {ok: res.ok, code: res.code, message: res.message, modeles: res.modeles || null,
            avertissement: res.avertissement || "", etape: etapeOnboarding_()};
    }, {espace: false});
}

/** Étape 4 : critères de recherche. */
function apiEnregistrerCriteres(criteres) {
    return api_("apiEnregistrerCriteres", () => {
        const c = criteres || {};
        const maj = {};
        if (c.TYPES_CONTRAT !== undefined) {
            const types = decouperListe_(c.TYPES_CONTRAT).map(t => t.toUpperCase());
            types.forEach(t => {
                if (JT_ENUMS.TYPE_CONTRAT.indexOf(t) === -1) throw erreurUtilisateur_(`Type de contrat inconnu : ${t}`);
            });
            maj.TYPES_CONTRAT = types;
        }
        ["DOMAINES", "VILLES", "SOURCES_NEWSLETTERS"].forEach(k => {
            if (c[k] !== undefined) maj[k] = decouperListe_(c[k]).map(s => s.substring(0, 100)).slice(0, 50);
        });
        setReglages_(maj);
        avancerOnboarding_("AUTOMATISATION");
        return {etape: etapeOnboarding_()};
    });
}

/** Étape 5 (et Réglages) : active ou désactive la détection automatique. */
function apiActiverAutomatisation(actif) {
    return api_("apiActiverAutomatisation", () => {
        const res = activerAutomatisation_(!!actif);
        avancerOnboarding_("TERMINE");
        res.etape = etapeOnboarding_();
        return res;
    });
}

/* ---------------------------------------------------------------------------
 * RÉGLAGES > AVANCÉ : MODE TEST / RODAGE
 * ------------------------------------------------------------------------- */

/** Désactive le mode test (fin de la période de rodage). */
function apiTerminerRodage() {
    return api_("apiTerminerRodage", () => terminerRodage_());
}

/** Relance une période de rodage de 7 jours (mode test + échantillons), par ex. après un changement de critères. */
function apiDemarrerRodage() {
    return api_("apiDemarrerRodage", () => demarrerRodage_());
}
