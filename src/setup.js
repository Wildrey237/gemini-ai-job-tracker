/**
 * SETUP — onboarding, création de l'espace, migrations, import, déclencheurs.
 * Toutes les opérations sont idempotentes : les relancer ne crée pas de doublon.
 */

/** Étapes de l'onboarding, dans l'ordre. */
const JT_ETAPES_ONBOARDING = ["BIENVENUE", "ESPACE", "CLE", "CRITERES", "AUTOMATISATION", "TERMINE"];

/** Fonctions appelées par les déclencheurs de l'utilisateur (voir declencheurs.js). */
const JT_DECLENCHEURS = [
    "declencheurSuivi", "declencheurOffres", "declencheurDetectionSources",
    "declencheurRappel", "declencheurNettoyageLogs"
];

/* ---------------------------------------------------------------------------
 * ONBOARDING
 * ------------------------------------------------------------------------- */

function etapeOnboarding_() {
    const e = propUtilisateur_("ONBOARDING_ETAPE");
    return JT_ETAPES_ONBOARDING.indexOf(e) !== -1 ? e : "BIENVENUE";
}

/** Avance l'onboarding (ne recule jamais). */
function avancerOnboarding_(etape) {
    const actuelle = JT_ETAPES_ONBOARDING.indexOf(etapeOnboarding_());
    const cible = JT_ETAPES_ONBOARDING.indexOf(etape);
    if (cible > actuelle) setPropUtilisateur_("ONBOARDING_ETAPE", etape);
    return etapeOnboarding_();
}

/* ---------------------------------------------------------------------------
 * ESPACE (Sheet de l'utilisateur)
 * ------------------------------------------------------------------------- */

/**
 * Crée le Sheet de l'utilisateur dans SON Drive, ou réutilise celui qui existe déjà.
 * Idempotent : relancé, il ne crée ni second fichier ni onglet en double.
 */
function creerEspace_(prenom) {
    // Si le fichier a disparu, sheetUtilisateur_() lève SHEET_INTROUVABLE :
    // on n'en recrée pas un en silence, c'est à l'utilisatrice de choisir (recreerEspace_).
    let ss = propUtilisateur_("SHEET_ID") ? sheetUtilisateur_() : null;
    let cree = false;
    if (!ss) {
        ss = SpreadsheetApp.create("Mes candidatures - données");
        setPropUtilisateur_("SHEET_ID", ss.getId());
        oublierSheetCache_();
        cree = true;
    }
    assurerSchema_(ss);
    setPropUtilisateur_("SCHEMA_VERSION", JT_SCHEMA_VERSION);
    if (prenom) setReglage_("PRENOM", String(prenom).trim().substring(0, 60));
    // Nouvel utilisateur : période de rodage de 7 jours (mode test + échantillons).
    if (cree) demarrerRodage_();
    avancerOnboarding_("CLE");
    writeLog_("creerEspace", cree ? "Espace créé." : "Espace déjà existant : vérifié.", "Non", "");
    return {id: ss.getId(), url: ss.getUrl(), cree: cree};
}

/** Recrée un espace neuf quand l'ancien fichier a disparu. */
function recreerEspace_(prenom) {
    setPropUtilisateur_("SHEET_ID", "");
    oublierSheetCache_();
    invaliderTable_();
    CacheService.getUserCache().remove(JT_CACHE_REGLAGES);
    return creerEspace_(prenom);
}

/**
 * Rattache un Sheet existant de l'utilisateur (ex. après une réinstallation).
 * Le fichier doit déjà avoir l'onglet Candidatures (créé par l'app).
 */
function utiliserSheetExistant_(url) {
    let ss;
    try {
        ss = SpreadsheetApp.openByUrl(String(url).trim());
    } catch (e) {
        throw erreurUtilisateur_("Impossible d'ouvrir ce fichier. Vérifie le lien et que tu y as accès.");
    }
    if (!ss.getSheetByName("Candidatures")) {
        throw erreurUtilisateur_("Ce fichier n'a pas été créé par l'app (onglet Candidatures absent). Utilise plutôt « Importer ».");
    }
    setPropUtilisateur_("SHEET_ID", ss.getId());
    oublierSheetCache_();
    invaliderTable_();
    CacheService.getUserCache().remove(JT_CACHE_REGLAGES);
    assurerSchema_(ss);
    setPropUtilisateur_("SCHEMA_VERSION", JT_SCHEMA_VERSION);
    return {id: ss.getId(), url: ss.getUrl()};
}

/**
 * Crée les onglets et colonnes manquants, sans jamais rien supprimer ni réordonner.
 * Une colonne ajoutée au schéma est placée en fin d'onglet (la lecture se fait par en-tête).
 */
function assurerSchema_(ss) {
    invaliderTable_();
    ss.setSpreadsheetTimeZone(Session.getScriptTimeZone());
    Object.keys(JT_ONGLETS).forEach(nom => {
        const def = JT_ONGLETS[nom];
        let f = ss.getSheetByName(nom);
        if (!f) f = ss.insertSheet(nom);
        const attendues = def.colonnes.map(c => c[0]);
        const derniereCol = f.getLastColumn();
        const actuelles = derniereCol > 0 ? f.getRange(1, 1, 1, derniereCol).getValues()[0].map(h => String(h).trim()) : [];
        const manquantes = attendues.filter(c => actuelles.indexOf(c) === -1);
        if (manquantes.length > 0) {
            const debut = actuelles.filter(Boolean).length === 0 ? 1 : derniereCol + 1;
            if (f.getMaxColumns() < debut + manquantes.length - 1) {
                f.insertColumnsAfter(f.getMaxColumns(), debut + manquantes.length - 1 - f.getMaxColumns());
            }
            f.getRange(1, debut, 1, manquantes.length).setValues([manquantes]);
        }
        const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(h => String(h).trim());
        f.getRange(1, 1, 1, entetes.length).setFontWeight("bold").setBackground("#f3f3f3");
        f.setFrozenRows(1);
        appliquerFormatsColonnes_(f, def, entetes);
    });
    // Supprime uniquement l'onglet par défaut de Google s'il est resté vide.
    ["Feuille 1", "Feuille1", "Sheet1"].forEach(nom => {
        const f = ss.getSheetByName(nom);
        if (f && f.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(f);
    });
    completerReglagesParDefaut_();
}

/** Formats de date et listes déroulantes (enums) sur les colonnes concernées. */
function appliquerFormatsColonnes_(f, def, entetes) {
    const nbLignes = Math.max(f.getMaxRows() - 1, 1);
    def.colonnes.forEach(c => {
        const i = entetes.indexOf(c[0]);
        if (i === -1) return;
        const plage = f.getRange(2, i + 1, nbLignes, 1);
        // Réglages en texte brut : Sheets ne doit pas transformer "1/2" en date ni "08" en 8.
        if (f.getName() === "Reglages" && c[0] === "valeur") plage.setNumberFormat("@");
        if (c[1] === "date") {
            plage.setNumberFormat(["cree_le", "maj_le", "traite_le", "recu_le"].indexOf(c[0]) !== -1 ? "dd/MM/yyyy HH:mm" : "dd/MM/yyyy");
        }
        const enumNom = def.validations[c[0]];
        if (enumNom) {
            const regle = SpreadsheetApp.newDataValidation()
                .requireValueInList(JT_ENUMS[enumNom], true)
                .setAllowInvalid(true) // une valeur vide reste possible (ex. type_contrat inconnu)
                .build();
            plage.setDataValidation(regle);
        }
    });
}

/** Ajoute dans Reglages les clés absentes, avec leur valeur par défaut. */
function completerReglagesParDefaut_() {
    invaliderTable_("Reglages");
    CacheService.getUserCache().remove(JT_CACHE_REGLAGES);
    const existantes = {};
    lireTable_("Reglages").lignes.forEach(l => { existantes[String(l.cle)] = true; });
    const aAjouter = {};
    Object.keys(JT_REGLAGES_DEFAUT).forEach(cle => {
        if (existantes[cle]) return;
        aAjouter[cle] = cle === "EMAIL_RAPPEL" ? utilisateurCourant_() : JT_REGLAGES_DEFAUT[cle][1];
    });
    setReglages_(aAjouter);
}

/* ---------------------------------------------------------------------------
 * MIGRATIONS DE SCHÉMA
 * ------------------------------------------------------------------------- */

/**
 * Migrations indexées par version cible. Chacune doit être idempotente.
 * Exemple futur : 2: function (ss) { ... }
 */
const JT_MIGRATIONS = {
    2: migrerModelesV2_,
    3: migrerReferenceV3_,
    // 4 : remplacée par 5 (même correction, idempotente) : un compte en v3 ou en v4 passe par migrerStatutsV5_.
    5: migrerStatutsV5_
};

/** Propositions « À vérifier (import) » déjà en attente, par entreprise normalisée (pas de doublon). */
function importsAVerifierExistants_() {
    const deja = {};
    lireTable_("A_valider").lignes.forEach(p => {
        if (p.etat === "EN_ATTENTE" && /^À vérifier \(import\)/.test(String(p.resume || ""))) deja[normaliserTexte_(p.entreprise)] = true;
    });
    return deja;
}

/**
 * v5 — Idempotente :
 *  - statut posé automatiquement (« Classée en refus automatiquement », ou « Sans réponse » après un entretien) :
 *    Entretien / Offre remis si c'était le statut d'avant, sinon « Sans réponse » ; une ligne
 *    « Statut corrigé (migration) » est ajoutée à l'historique (migrerCandidatureStatuts_) ;
 *  - vrais refus (mail, ancien tableau) intacts ;
 *  - événements vides ou « ****** » retirés, « Importée depuis l'ancien tableau » datée du jour de l'import ;
 *  - lignes importées sans poste dont l'entreprise est un domaine ou un expéditeur : déplacées dans À valider
 *    (« À vérifier (import) »), rien n'est perdu ;
 *  - réglage REFUS_AUTO_JOURS recopié dans SANS_REPONSE_JOURS.
 * La liste déroulante du statut (nouvelle valeur) est remise par assurerSchema_, appelé juste après.
 */
function migrerStatutsV5_() {
    const brut = reglagesBruts_();
    if (brut.REFUS_AUTO_JOURS !== undefined && brut.REFUS_AUTO_JOURS !== "" && brut.SANS_REPONSE_JOURS === undefined) {
        setReglage_("SANS_REPONSE_JOURS", convertirReglage_("entier", brut.REFUS_AUTO_JOURS, JT_REGLAGES_DEFAUT.SANS_REPONSE_JOURS[1]));
    }
    const table = lireTable_("Candidatures");
    const maintenant = new Date();
    const aDeplacer = table.lignes.filter(c => candidatureImportAVerifier_(c));
    const corrections = [];
    const modifiees = table.lignes.filter(c => {
        if (aDeplacer.indexOf(c) !== -1) return false;
        const r = migrerCandidatureStatuts_(c, maintenant);
        if (r && r.apres) corrections.push(`${c.entreprise} : ${libelleStatut_(r.avant)} → ${libelleStatut_(r.apres)}`);
        return !!r;
    });
    if (modifiees.length) majObjets_("Candidatures", modifiees);
    if (aDeplacer.length) {
        const deja = importsAVerifierExistants_();
        creerPropositions_(aDeplacer.filter(c => !deja[normaliserTexte_(c.entreprise)]).map(propositionImportAVerifier_));
        // Suppression demandée explicitement (cahier des charges) : la ligne vit désormais dans À valider.
        blocsLignes_(aDeplacer.map(c => c._ligne)).forEach(b => table.feuille.deleteRows(b[0], b[1]));
        invaliderTable_("Candidatures");
    }
    writeLog_("migration", `Statuts automatiques corrigés : ${corrections.length} (${corrections.join(" ; ") || "aucun"}) ; ` +
        `${modifiees.length - corrections.length} historique(s) nettoyé(s) ; ${aDeplacer.length} ligne(s) importée(s) déplacée(s) dans À valider.`, "Non", "");
}

/**
 * Aperçu de la migration v5 sur le compte courant, sans rien écrire. À lancer depuis l'éditeur Apps Script :
 * le résultat est dans le journal d'exécution.
 */
function test_migrationStatuts_dryRun() {
    verifierAcces_();
    sheetUtilisateur_();
    const lignes = lireTable_("Candidatures").lignes;
    const plan = planMigrationStatuts_(lignes, new Date());
    const compte = {};
    lignes.forEach(c => { compte[c.statut] = (compte[c.statut] || 0) + 1; });
    plan.statuts.forEach(x => { compte[x.avant]--; compte[x.apres] = (compte[x.apres] || 0) + 1; });
    plan.aVerifier.forEach(x => { compte[x.statut]--; });
    console.log("Statuts corrigés (" + plan.statuts.length + ") :\n" +
        plan.statuts.map(x => `${x.entreprise} | ${x.poste} | ${libelleStatut_(x.avant)} -> ${libelleStatut_(x.apres)}`).join("\n"));
    console.log("Déplacées dans À valider (" + plan.aVerifier.length + ") :\n" + plan.aVerifier.map(x => `${x.entreprise} | ${libelleStatut_(x.statut)}`).join("\n"));
    console.log("Historiques nettoyés seulement : " + plan.historiques);
    console.log("Compteurs après migration : " + JSON.stringify(compte));
    return plan;
}

/**
 * v3 — Colonne « reference » (code de l'offre) dans Candidatures et A_valider.
 * Rien à transformer : assurerSchema_ (appelé juste après les migrations) ajoute les colonnes manquantes
 * en fin d'onglet. Idempotent.
 */
function migrerReferenceV3_() {
    writeLog_("migration", "Colonne « reference » (code de l'offre) ajoutée à Candidatures et A_valider.", "Non", "");
}

/**
 * v2 — Les modèles 2.5 sont réservés aux comptes qui les utilisaient déjà : un utilisateur réglé sur un modèle 2.5
 * passe aux nouveaux défauts (gemini-3.5-flash-lite / gemini-3.8-flash). Les autres choix sont conservés.
 * La disponibilité réelle est vérifiée au premier appel (détection automatique si « modèle introuvable »).
 */
function migrerModelesV2_() {
    const brut = reglagesBruts_();
    const maj = {};
    ["MODELE_SUIVI", "MODELE_SOURCING"].forEach(role => {
        const actuel = String(brut[role] || "");
        if (!actuel || /^gemini-2\./.test(actuel)) maj[role] = JT_REGLAGES_DEFAUT[role][1];
    });
    if (Object.keys(maj).length) {
        setReglages_(maj);
        writeLog_("migration", "Modèles IA mis à jour : " + Object.keys(maj).map(k => `${k} = ${maj[k]}`).join(", ") + ".", "Non", "");
    }
}

/** Applique les migrations manquantes au Sheet de l'utilisateur courant. Peu coûteux si à jour. */
function migrerSiBesoin_() {
    const version = parseInt(propUtilisateur_("SCHEMA_VERSION") || "0", 10);
    if (version >= JT_SCHEMA_VERSION) return false;
    const ss = sheetUtilisateur_();
    for (let v = version + 1; v <= JT_SCHEMA_VERSION; v++) {
        if (JT_MIGRATIONS[v]) JT_MIGRATIONS[v](ss);
    }
    assurerSchema_(ss);
    setPropUtilisateur_("SCHEMA_VERSION", JT_SCHEMA_VERSION);
    writeLog_("migration", `Schéma migré de la version ${version} à ${JT_SCHEMA_VERSION}.`, "Non", "");
    return true;
}

/* ---------------------------------------------------------------------------
 * IMPORT D'UN ANCIEN SHEET (lecture seule)
 * ------------------------------------------------------------------------- */

/** Ouvre l'ancien Sheet en lecture. Aucune méthode d'écriture n'est appelée dessus. */
function ouvrirAncienSheet_(url) {
    try {
        return SpreadsheetApp.openByUrl(String(url || "").trim());
    } catch (e) {
        throw erreurUtilisateur_("Impossible d'ouvrir ce fichier. Vérifie le lien et que tu y as accès.");
    }
}

/** Lit la table clé/valeur de l'onglet "config" de l'ancien Sheet. */
function lireAncienneConfig_(source) {
    const f = source.getSheetByName("config");
    const conf = {};
    if (!f || f.getLastRow() < 1) return conf;
    f.getDataRange().getValues().forEach(r => {
        if (r[0]) conf[String(r[0]).trim()] = r[1];
    });
    return conf;
}

/** Valeurs + formules d'un onglet (null si absent ou vide). */
function lireOngletAncien_(source, nom) {
    const f = nom ? source.getSheetByName(nom) : null;
    if (!f || f.getLastRow() < 1) return null;
    const plage = f.getDataRange();
    return {valeurs: plage.getValues(), formules: plage.getFormulas()};
}

/**
 * Importe l'ancien Sheet dans l'espace de l'utilisateur (créé si besoin).
 * Idempotent : une ligne déjà importée n'est pas réimportée.
 * La clé Gemini éventuelle n'est PAS reprise ici : on signale seulement qu'elle existe
 * (reprise explicite via reprendreCleAncienSheet_).
 */
function importerSheet_(url, prenom) {
    const source = ouvrirAncienSheet_(url);
    if (source.getId() === propUtilisateur_("SHEET_ID")) {
        throw erreurUtilisateur_("C'est déjà ton fichier de données actuel : rien à importer.");
    }
    creerEspace_(prenom);
    const conf = lireAncienneConfig_(source);
    const maintenant = new Date();
    const bilan = {candidatures: {importees: 0, deja: 0, aVerifier: 0}, offres: {importees: 0, deja: 0}, reglages: [], cleDisponible: !!conf.GEMINI_KEY};

    // 1. Applications -> Candidatures
    const apps = lireOngletAncien_(source, conf.SHEET_NAME || "Applications");
    if (apps) {
        const idx = indexColonnes_(apps.valeurs[0], JT_ALIAS_APPLICATIONS);
        const dejaLa = {};
        lireTable_("Candidatures").lignes.forEach(c => {
            dejaLa[cleImportCandidature_(c.entreprise, c.poste, c.date_envoi)] = true;
        });
        const nouvelles = [];
        const aVerifier = [];
        const dejaAVerifier = importsAVerifierExistants_();
        for (let r = 1; r < apps.valeurs.length; r++) {
            const c = candidatureDepuisAncien_(apps.valeurs[r], apps.formules[r], idx, maintenant);
            if (!c) continue;
            const cle = cleImportCandidature_(c.entreprise, c.poste, c.date_envoi);
            if (dejaLa[cle]) {
                bilan.candidatures.deja++;
                continue;
            }
            dejaLa[cle] = true;
            if (c.aVerifier) { // sans poste et « entreprise » = un domaine ou un expéditeur : à vérifier dans À valider
                if (!dejaAVerifier[normaliserTexte_(c.entreprise)]) aVerifier.push(propositionImportAVerifier_(c));
                dejaAVerifier[normaliserTexte_(c.entreprise)] = true;
                continue;
            }
            delete c.aVerifier;
            c.id = Utilities.getUuid();
            nouvelles.push(c);
        }
        ajouterCandidaturesBrutes_(nouvelles);
        creerPropositions_(aVerifier);
        bilan.candidatures.aVerifier = aVerifier.length;
        bilan.candidatures.importees = nouvelles.length;
    }

    // 2. Newsletter -> Offres (dédoublonnage par clé sur toute la colonne)
    const news = lireOngletAncien_(source, conf.SHEET_NEWSLETTER || "Newsletter");
    if (news) {
        const idx = indexColonnes_(news.valeurs[0], JT_ALIAS_NEWSLETTER);
        const offres = [];
        for (let r = 1; r < news.valeurs.length; r++) {
            const o = offreDepuisAncien_(news.valeurs[r], news.formules[r], idx, maintenant);
            if (!o) continue;
            // Les offres de plus de 30 jours (ou sans date) sont périmées : pas importées.
            if (!offreImportable_(o, maintenant)) {
                bilan.offres.perimees = (bilan.offres.perimees || 0) + 1;
                continue;
            }
            offres.push(o);
        }
        const res = ajouterOffres_(offres);
        bilan.offres.importees = res.ajoutees;
        bilan.offres.deja = res.doublons;
    }

    // 3. Parametres -> Reglages (fusion sans doublon avec l'existant)
    const params = lireOngletAncien_(source, conf.SHEET_NEWSLETTER_CONFIG || "Parametres");
    if (params) {
        const anciens = reglagesDepuisParametres_(params.valeurs);
        const actuels = reglages_();
        const maj = {};
        Object.keys(anciens).forEach(cle => {
            const fusion = decouperListe_(actuels[cle].concat(anciens[cle]));
            if (fusion.length !== actuels[cle].length) {
                maj[cle] = fusion;
                bilan.reglages.push(cle);
            }
        });
        setReglages_(maj);
    }

    writeLog_("importerSheet",
        `Import : ${bilan.candidatures.importees} candidature(s) (+${bilan.candidatures.deja} déjà présentes, ${bilan.candidatures.aVerifier} à vérifier dans À valider), ` +
        `${bilan.offres.importees} offre(s) (+${bilan.offres.deja} doublons), réglages : ${bilan.reglages.join(", ") || "aucun"}.`,
        "Non", "");
    return bilan;
}

/**
 * Reprend la clé Gemini de l'ancien onglet "config" (sur demande explicite de l'utilisateur).
 * La clé est testée puis stockée dans les UserProperties. Elle ne transite jamais par le navigateur.
 */
function reprendreCleAncienSheet_(url) {
    const conf = lireAncienneConfig_(ouvrirAncienSheet_(url));
    if (!conf.GEMINI_KEY) return {ok: false, code: "ABSENTE", message: "Aucune clé trouvée dans l'ancien fichier."};
    const res = enregistrerCleGemini_(String(conf.GEMINI_KEY));
    if (res.ok) {
        res.conseil = "Ta clé a été reprise. Elle était visible dans l'ancien fichier : efface-la de l'onglet « config » " +
            "et crée-en une nouvelle dans Google AI Studio dès que possible, puis enregistre-la dans Réglages.";
    }
    return res;
}

/* ---------------------------------------------------------------------------
 * DÉCLENCHEURS DE L'UTILISATEUR
 * ------------------------------------------------------------------------- */

/** Déclencheurs de l'app appartenant à l'utilisateur courant (getProjectTriggers ne renvoie que les siens). */
function mesDeclencheurs_() {
    return ScriptApp.getProjectTriggers().filter(t => JT_DECLENCHEURS.indexOf(t.getHandlerFunction()) !== -1);
}

/**
 * Automatisation active ? Indicateur AUTOMATISATION_ACTIVE (UserProperties), tenu à jour par
 * activerAutomatisation_ : plus d'appel à ScriptApp.getProjectTriggers() à chaque requête.
 * S'il manque (compte installé avant cet indicateur), il est calculé une fois puis mémorisé.
 */
function automatisationActive_() {
    const v = propUtilisateur_("AUTOMATISATION_ACTIVE");
    if (v === "true" || v === "false") return v === "true";
    const actif = mesDeclencheurs_().length > 0;
    setPropUtilisateur_("AUTOMATISATION_ACTIVE", String(actif));
    return actif;
}

/**
 * Active (ou désactive) la détection automatique pour l'utilisateur courant.
 * Supprime d'abord SES anciens déclencheurs, puis recrée la planification.
 * Les heures sont décalées selon un hash de l'e-mail pour ne pas lancer tout le monde en même temps.
 */
function activerAutomatisation_(actif) {
    mesDeclencheurs_().forEach(t => ScriptApp.deleteTrigger(t));
    setPropUtilisateur_("AUTOMATISATION_ACTIVE", String(!!actif));
    invaliderCachesLecture_();
    if (!actif) {
        writeLog_("automatisation", "Détection automatique désactivée.", "Non", "");
        return {actif: false, planning: []};
    }
    const h = hashTexte_(utilisateurCourant_());
    const n = Math.min(Math.max(reglage_("SCAN_PAR_JOUR"), 1), 4);
    const pas = Math.floor(24 / n);
    const base = 6 + (h % 4);          // premier scan entre 6 h et 9 h
    const minute = h % 60;
    const planning = [];

    for (let k = 0; k < n; k++) {
        const heureSuivi = (base + k * pas) % 24;
        const heureOffres = (heureSuivi + 1) % 24;
        ScriptApp.newTrigger("declencheurSuivi").timeBased().everyDays(1).atHour(heureSuivi).nearMinute(minute).create();
        ScriptApp.newTrigger("declencheurOffres").timeBased().everyDays(1).atHour(heureOffres).nearMinute(minute).create();
        planning.push(`Suivi ~${heureSuivi}h${String(minute).padStart(2, "0")}`, `Offres ~${heureOffres}h${String(minute).padStart(2, "0")}`);
    }
    const heureDimanche = 20 + (h % 3);
    ScriptApp.newTrigger("declencheurDetectionSources").timeBased().onWeekDay(ScriptApp.WeekDay.SUNDAY).atHour(heureDimanche).create();
    ScriptApp.newTrigger("declencheurRappel").timeBased().everyHours(1).create();
    ScriptApp.newTrigger("declencheurNettoyageLogs").timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8 + (h % 2)).create();
    planning.push(`Détection de sources le dimanche ~${heureDimanche}h`, "Rappel : vérification toutes les heures", "Nettoyage des logs le lundi matin");

    writeLog_("automatisation", "Détection automatique activée : " + planning.join(" | "), "Non", "");
    return {actif: true, planning: planning};
}
