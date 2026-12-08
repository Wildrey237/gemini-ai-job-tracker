/**
 * TESTS MANUELS — à lancer depuis l'éditeur Apps Script (menu déroulant + Exécuter).
 * Les résultats s'affichent dans le "Journal d'exécution".
 * Chaque test vérifie l'accès comme le ferait l'app.
 */

/** Colle ici le lien de ton ancien Google Sheet pour tester l'import. */
const JT_TEST_URL_ANCIEN_SHEET = "";

function test_phase1_etat() {
    console.log("Utilisateur : " + utilisateurCourant_());
    console.log("Autorisés : " + JSON.stringify(utilisateursAutorises_()));
    console.log(JSON.stringify(apiEtat(), null, 2));
}

/** Lance la création deux fois : le même fichier doit être renvoyé, sans onglet en double. */
function test_phase1_creerEspace() {
    const r1 = apiCreerEspace("Test");
    const r2 = apiCreerEspace("Test");
    console.log("1er appel : " + JSON.stringify(r1));
    console.log("2e appel  : " + JSON.stringify(r2));
    if (!r1.ok || !r2.ok) return console.error("ÉCHEC : voir les erreurs ci-dessus.");
    const ss = sheetUtilisateur_();
    const noms = ss.getSheets().map(f => f.getName());
    console.log("Onglets : " + noms.join(", "));
    const memeFichier = r1.data.url === r2.data.url;
    const sansDoublon = noms.length === new Set(noms).size;
    const nbReglages = lireTable_("Reglages").lignes.length;
    console.log(`Même fichier : ${memeFichier} | Onglets sans doublon : ${sansDoublon} | Lignes Reglages : ${nbReglages} (attendu ${Object.keys(JT_REGLAGES_DEFAUT).length})`);
    console.log(memeFichier && sansDoublon && nbReglages === Object.keys(JT_REGLAGES_DEFAUT).length ? "✅ OK" : "❌ ÉCHEC");
}

/** Lance l'import deux fois : le 2e passage ne doit rien ajouter. */
function test_phase1_import() {
    if (!JT_TEST_URL_ANCIEN_SHEET) return console.error("Renseigne JT_TEST_URL_ANCIEN_SHEET en haut de testsManuels.js.");
    const r1 = apiImporterSheet(JT_TEST_URL_ANCIEN_SHEET, "");
    console.log("1er import : " + JSON.stringify(r1));
    invaliderTable_();
    const r2 = apiImporterSheet(JT_TEST_URL_ANCIEN_SHEET, "");
    console.log("2e import  : " + JSON.stringify(r2));
    if (!r1.ok || !r2.ok) return console.error("ÉCHEC : voir les erreurs ci-dessus.");
    const ok = r2.data.candidatures.importees === 0 && r2.data.offres.importees === 0;
    console.log(ok ? "✅ OK : aucun doublon au 2e import." : "❌ ÉCHEC : le 2e import a ajouté des lignes.");
    // Aperçu des 5 premières candidatures importées
    lireTable_("Candidatures").lignes.slice(0, 5).forEach(c => {
        console.log(`- ${c.entreprise} | ${c.poste} | ${c.statut} | envoi ${c.date_envoi} | lien ${c.lien_offre ? "oui" : "non"} | ${c.historique.length} évt`);
    });
}

/** Aller-retour sur les réglages (types respectés, cache invalidé). */
function test_phase1_reglages() {
    verifierAcces_();
    const avant = reglage_("DOMAINES");
    setReglages_({DOMAINES: "marketing, communication, Marketing", RPM_MAX: "6", DRY_RUN: true});
    const apres = reglages_();
    console.log("DOMAINES : " + JSON.stringify(apres.DOMAINES) + " (attendu [\"marketing\",\"communication\"])");
    console.log("RPM_MAX : " + apres.RPM_MAX + " (" + typeof apres.RPM_MAX + ")");
    console.log("DRY_RUN : " + apres.DRY_RUN + " (" + typeof apres.DRY_RUN + ")");
    setReglages_({DOMAINES: avant, RPM_MAX: 8, DRY_RUN: false});
    console.log("Valeurs remises comme avant.");
}

/** Vérifie que la clé Gemini n'apparaît dans aucun onglet du Sheet de l'utilisateur. */
function test_phase1_cleAbsenteDuSheet() {
    verifierAcces_();
    const cle = cleGemini_();
    console.log("Clé enregistrée (UserProperties) : " + (cle ? "oui" : "non"));
    if (!cle) return;
    const trouvee = sheetUtilisateur_().getSheets().some(f => {
        if (f.getLastRow() === 0) return false;
        return f.getDataRange().getValues().some(r => r.some(c => String(c).indexOf(cle) !== -1));
    });
    console.log(trouvee ? "❌ ÉCHEC : la clé est présente dans un onglet !" : "✅ OK : la clé n'apparaît dans aucun onglet.");
    console.log("Réponse apiEtat (ne doit contenir que aCleGemini) : " + JSON.stringify(apiEtat().data));
}

/** Active le mode debug pour TON compte uniquement (UserProperties) : page ?page=debug accessible. */
function test_activerDebug() {
    verifierAcces_();
    setPropUtilisateur_("DEBUG", "true");
    console.log("Mode debug activé pour " + utilisateurCourant_() + ". Page : " + ScriptApp.getService().getUrl() + "?page=debug");
}

function test_desactiverDebug() {
    verifierAcces_();
    setPropUtilisateur_("DEBUG", "");
    console.log("Mode debug désactivé.");
}

/**
 * Remet l'onboarding à zéro pour l'utilisateur courant SANS supprimer de fichier
 * (le Sheet reste dans le Drive). La clé Gemini est conservée.
 */
function test_phase1_oublierEspace() {
    verifierAcces_();
    activerAutomatisation_(false);
    ["SHEET_ID", "ONBOARDING_ETAPE", "SCHEMA_VERSION"].forEach(k => setPropUtilisateur_(k, ""));
    CacheService.getUserCache().remove(JT_CACHE_REGLAGES);
    console.log("Onboarding remis à zéro (le fichier existe toujours dans ton Drive).");
}
