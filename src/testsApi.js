/**
 * TESTS DE L'API (phase 4) — à lancer depuis l'éditeur Apps Script.
 * Chaque test appelle les fonctions api* exactement comme le front.
 *
 * Les données de test sont préfixées « [TEST] » : elles sont exclues de l'Accueil, des Stats, des relances
 * et des rappels. En fin de test, elles passent en ABANDON / IGNOREE ; test_nettoyerDonneesTest les efface.
 */

const JT_PREFIXE_TEST = "[TEST] "; // = JT_MARQUE_TEST + espace (littéral : aucun code au chargement ne dépend d'un autre fichier)

/** Affiche un résultat d'API et renvoie data (ou null en cas d'échec). */
function afficherApi_(nom, res) {
    if (!res || !res.ok) {
        console.error(`❌ ${nom} : ${res ? res.code + " — " + res.erreur : "pas de réponse"}`);
        return null;
    }
    console.log(`✓ ${nom}`);
    return res.data;
}

function verifier_(condition, message) {
    console.log((condition ? "  ✅ " : "  ❌ ") + message);
    return condition;
}

function test_api_accueil() {
    const d = afficherApi_("apiAccueil", apiAccueil());
    if (d) console.log(JSON.stringify(d, null, 2));
}

/** Création, modification, statut, relance, détail, recherche, « suppression » (ABANDON). */
function test_api_candidatures() {
    const c = afficherApi_("apiEnregistrerCandidature (création)", apiEnregistrerCandidature({
        entreprise: JT_PREFIXE_TEST + "Acme", poste: "Stage marketing", type_contrat: "STAGE", statut: "A_POSTULER"
    }));
    if (!c) return;
    verifier_(c.statut === "A_POSTULER" && c.source === "MANUEL", "créée en À postuler, source MANUEL");
    const m = afficherApi_("apiEnregistrerCandidature (modification)", apiEnregistrerCandidature({id: c.id, lieu: "Lyon"}));
    verifier_(m && m.lieu === "Lyon", "lieu modifié");
    const s = afficherApi_("apiChangerStatut", apiChangerStatut(c.id, "ENVOYEE", "Envoyée par mail"));
    verifier_(s && s.statut === "ENVOYEE" && !!s.date_envoi, "statut ENVOYEE + date d'envoi");
    afficherApi_("apiNoterRelance", apiNoterRelance(c.id));
    const det = afficherApi_("apiCandidature", apiCandidature(c.id));
    verifier_(det && det.historique.length >= 3 && det.historique[0].type === "RELANCE", "historique : relance en premier (plus récent)");
    const liste = afficherApi_("apiListerCandidatures", apiListerCandidatures({recherche: "[TEST] Acme"}));
    verifier_(liste && liste.some(x => x.id === c.id) && liste.every(x => x.historique === undefined), "trouvée par la recherche, sans historique dans la liste");
    const err = apiChangerStatut(c.id, "INCONNU");
    verifier_(!err.ok && /Statut inconnu/.test(err.erreur), "statut invalide refusé : « " + err.erreur + " »");
    const sup = afficherApi_("apiSupprimerCandidature", apiSupprimerCandidature(c.id));
    verifier_(sup && sup.statut === "ABANDON", "« supprimée » = ABANDON (ligne conservée dans le Sheet)");
}

/** Crée une proposition de test dans A_valider (comme le ferait le pipeline) et renvoie son id. */
function propositionTest_(champs) {
    const p = creerPropositions_([Object.assign({
        type: "MISE_A_JOUR", categorie: "REFUS", confiance: 0.9, entreprise: JT_PREFIXE_TEST + "Northwind", poste: "Stage communication",
        preuve: "nous ne donnerons pas suite à votre candidature", resume: "Réponse négative (test)",
        expediteur: "Talents Northwind <rh@northwind-test.example>", sujet: "Votre candidature",
        thread_id: "test-" + Utilities.getUuid().substring(0, 8), recu_le: new Date(), candidats: []
    }, champs || {})]);
    invaliderTable_("A_valider");
    return p[0].id;
}

/** Accusé « nouvelle » validé, refus sans choix (refusé), refus avec choix, proposition ignorée. */
function test_api_propositions() {
    const id1 = propositionTest_({type: "NOUVELLE", categorie: "ACCUSE_RECEPTION", resume: "Candidature reçue (test)"});
    const liste = afficherApi_("apiListerPropositions", apiListerPropositions());
    verifier_(liste && liste.some(p => p.id === id1), "proposition visible dans « À valider »");
    const v1 = afficherApi_("apiValiderProposition (nouvelle)", apiValiderProposition(id1, {}, ""));
    if (!v1) return;
    const cand = v1.candidature;
    verifier_(cand.statut === "ENVOYEE" && cand.source === "IA_MAIL" && cand.domaine_expediteur === "northwind-test.example",
        "candidature créée ENVOYEE, expéditeur appris (" + cand.domaine_expediteur + ")");

    const id2 = propositionTest_({categorie: "REFUS"});
    const sansChoix = apiValiderProposition(id2, {}, "");
    verifier_(!sansChoix.ok && sansChoix.code === "CHOIX_REQUIS", "sans choix de candidature : refusé (« " + sansChoix.erreur + " »)");
    const v2 = afficherApi_("apiValiderProposition (rattachée)", apiValiderProposition(id2, {}, cand.id));
    verifier_(v2 && v2.candidature.statut === "REFUS" && v2.candidature.thread_ids.split(",").length === 2, "statut REFUS, 2e conversation apprise");
    const deux = apiValiderProposition(id2, {}, cand.id);
    verifier_(!deux.ok, "une proposition ne se valide qu'une fois");

    const id3 = propositionTest_({categorie: "OFFRE"});
    const ign = afficherApi_("apiIgnorerProposition", apiIgnorerProposition(id3));
    verifier_(ign && ign.etat === "IGNOREE", "proposition ignorée");
    apiSupprimerCandidature(cand.id);
    console.log("Candidature de test passée en ABANDON.");
}

/**
 * Entretien validé avec date -> événement dans TON agenda (demain 10 h, titre « Entretien – [TEST] … »).
 * Supprime l'événement à la main après le test.
 */
function test_api_entretienAgenda() {
    const c = afficherApi_("création candidature", apiEnregistrerCandidature({entreprise: JT_PREFIXE_TEST + "Atelier Nova", poste: "Alternance communication", statut: "ENVOYEE"}));
    if (!c) return;
    const demain = Utilities.formatDate(new Date(Date.now() + 86400000), Session.getScriptTimeZone(), "yyyy-MM-dd");
    const id = propositionTest_({categorie: "ENTRETIEN", entreprise: JT_PREFIXE_TEST + "Atelier Nova", date_evenement: demain, heure_evenement: "10:00", resume: "Entretien proposé (test)"});
    const v = afficherApi_("apiValiderProposition (entretien)", apiValiderProposition(id, {}, c.id));
    if (!v) return;
    verifier_(v.candidature.statut === "ENTRETIEN", "statut ENTRETIEN, prochaine étape : " + v.candidature.prochaine_etape);
    verifier_(v.agenda && v.agenda.ok, "événement créé dans l'agenda : " + (v.agenda && (v.agenda.lien || v.agenda.message)));
    apiSupprimerCandidature(c.id);
    console.log("Pense à supprimer l'événement « Entretien – [TEST] Atelier Nova » de ton agenda.");
}

/** Offre gardée -> candidature À postuler (une seule fois), puis offre ignorée. */
function test_api_offres() {
    ajouterOffres_([{entreprise: JT_PREFIXE_TEST + "Maison Corail", poste: "Stage chargé(e) de communication " + Utilities.getUuid().substring(0, 4),
        lieu: "Paris", contrat: "STAGE", pertinence: "FORTE", raison: "Contrat et domaine (test)", lien: "https://exemple.fr/offre-test", source: "Test"}]);
    invaliderTable_("Offres");
    const page = afficherApi_("apiListerOffres", apiListerOffres("NOUVELLE", 0));
    const liste = page && page.offres;
    verifier_(page && page.offres.length <= 50 && typeof page.suivante === "boolean", "page de 50 offres au plus (" + (page ? page.total : 0) + " au total)");
    const o = liste && liste.find(x => x.entreprise === JT_PREFIXE_TEST + "Maison Corail");
    if (!verifier_(!!o, "offre de test listée")) return;
    const g1 = afficherApi_("apiChangerEtatOffre GARDEE", apiChangerEtatOffre(o.id, "GARDEE"));
    const g2 = afficherApi_("apiChangerEtatOffre GARDEE (2e fois)", apiChangerEtatOffre(o.id, "GARDEE"));
    verifier_(g1 && g2 && g1.candidature.id === g2.candidature.id && g1.candidature.statut === "A_POSTULER", "une seule candidature À postuler créée");
    afficherApi_("apiChangerEtatOffre IGNOREE", apiChangerEtatOffre(o.id, "IGNOREE"));
    apiSupprimerCandidature(g1.candidature.id);
}

function test_api_stats() {
    const d = afficherApi_("apiStats", apiStats());
    if (d) console.log(JSON.stringify(d, null, 2));
}

/** Lecture (aucune trace de la clé), écriture valide (valeur inchangée), écriture invalide (message clair). */
function test_api_reglages() {
    const d = afficherApi_("apiReglages", apiReglages());
    if (!d) return;
    const cle = cleGemini_();
    verifier_(!cle || JSON.stringify(d).indexOf(cle) === -1, "la clé Gemini n'apparaît pas dans la réponse (aCleGemini = " + d.aCleGemini + ")");
    const e = afficherApi_("apiEnregistrerReglages (même valeur)", apiEnregistrerReglages({OBJECTIF_JOUR: d.reglages.OBJECTIF_JOUR}));
    verifier_(!!e, "écriture valide acceptée");
    const mauvais = apiEnregistrerReglages({RAPPEL_HEURE: 30});
    verifier_(!mauvais.ok, "valeur invalide refusée : « " + mauvais.erreur + " »");
    const interdit = apiEnregistrerReglages({RODAGE_DEBUT: "2020-01-01"});
    verifier_(!interdit.ok, "réglage interne refusé : « " + interdit.erreur + " »");
}

function test_api_guide() {
    const avant = afficherApi_("apiGuide", apiGuide());
    if (!avant) return;
    afficherApi_("apiEnregistrerGuide", apiEnregistrerGuide({astucesVues: ["test_api"]}));
    const apres = afficherApi_("apiGuide", apiGuide());
    verifier_(apres.astucesVues.indexOf("test_api") !== -1, "astuce mémorisée (les précédentes sont gardées)");
    const mauvais = apiEnregistrerGuide({checklist: {INCONNUE: true}});
    verifier_(!mauvais.ok, "étape de checklist inconnue refusée");
}

/** Scan manuel du Suivi (respecte DRY_RUN). */
function test_api_scan() {
    console.log("DRY_RUN = " + reglage_("DRY_RUN"));
    const d = afficherApi_("apiLancerScan(SUIVI)", apiLancerScan("SUIVI"));
    if (d) console.log(d.message + "\n" + JSON.stringify(d.suivi, null, 2));
}

/**
 * Supprime PHYSIQUEMENT les lignes de test (entreprise commençant par « [TEST] ») dans Candidatures,
 * A_valider et Offres.
 *
 * SEULE EXCEPTION à la règle « aucune suppression physique » de l'app : ces lignes ont été créées par les
 * fonctions test_api_* et ne sont pas des données de l'utilisatrice. Aucune autre ligne n'est touchée.
 * Exécuté sous verrou utilisateur pour ne pas décaler les lignes pendant une analyse.
 */
function test_nettoyerDonneesTest() {
    verifierAcces_();
    sheetUtilisateur_();
    const res = avecVerrouUtilisateur_("test_nettoyerDonneesTest", () => {
        const bilan = {};
        ["Candidatures", "A_valider", "Offres"].forEach(nom => {
            invaliderTable_(nom);
            const table = lireTable_(nom);
            const lignes = table.lignes.filter(estDonneeTest_).map(o => o._ligne).sort((a, b) => b - a);
            // Google refuse de supprimer toutes les lignes non figées : on garde au moins une ligne vide.
            const f = table.feuille;
            if (lignes.length && f.getMaxRows() - lignes.length <= Math.max(1, f.getFrozenRows())) f.insertRowAfter(f.getMaxRows());
            // Du bas vers le haut : les numéros de ligne restants ne bougent pas.
            lignes.forEach(n => table.feuille.deleteRow(n));
            bilan[nom] = lignes.length;
            invaliderTable_(nom);
        });
        return bilan;
    }, 10000);
    if (!res.ok) return console.error("Une analyse est en cours : relance dans quelques minutes.");
    const msg = `Données de test supprimées : ${res.data.Candidatures} candidature(s), ${res.data.A_valider} proposition(s), ${res.data.Offres} offre(s).`;
    writeLog_("test_nettoyerDonneesTest", msg, "Non", "");
    console.log("✅ " + msg);
}
