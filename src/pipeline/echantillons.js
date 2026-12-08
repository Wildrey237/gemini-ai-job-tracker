/**
 * ÉCHANTILLONS — export DRY_RUN pour ajuster les poids et enrichir les fixtures.
 *
 * exporterEchantillonsDryRun() lit les mails des N derniers jours (requêtes A et B du Suivi),
 * les fait passer dans l'entonnoir SANS IA et écrit une ligne par mail dans l'onglet « Echantillons » :
 * expéditeur, sujet et 600 premiers caractères nettoyés ET anonymisés, niveau de sortie, score,
 * motifs touchés, catégorie. Tu complètes ensuite la colonne « attendu ».
 *
 * Aucun label posé, aucun curseur avancé, aucune écriture dans les onglets métier.
 */

const JT_ONGLET_ECHANTILLONS = "Echantillons";
const JT_COLONNES_ECHANTILLONS = [
    "message_id", "recu_le", "expediteur", "sujet", "extrait", "niveau", "decision", "score",
    "motifs", "categorie", "entreprise", "poste", "attendu", "commentaire"
];

/**
 * À lancer depuis l'éditeur (DRY_RUN=true requis dans Réglages).
 * jours : profondeur de recherche (défaut 30), max : conversations par requête (défaut 60).
 * Relancer ne duplique pas les lignes (message_id déjà présent ignoré).
 */
function exporterEchantillonsDryRun(jours, max) {
    verifierAcces_();
    sheetUtilisateur_();
    migrerSiBesoin_();
    const nom = "exporterEchantillonsDryRun";
    if (!reglage_("DRY_RUN")) {
        const msg = "DRY_RUN est désactivé : passe DRY_RUN à TRUE dans l'onglet Reglages, puis relance.";
        writeLog_(nom, msg, "Oui", "");
        console.error(msg);
        return {ok: false, erreur: msg};
    }
    const res = avecVerrouUtilisateur_(nom, () => exporterEchantillons_(jours || 30, max || 60), 5000);
    console.log(JSON.stringify(res, null, 2));
    return res;
}

function exporterEchantillons_(jours, max) {
    const budget = creerBudget_(JT_BUDGET_MS);
    const ctx = contexteTri_();
    const requetes = requetesSuivi_(ctx, "newer_than:" + jours + "d", false);
    const collectes = collecterMessages_(requetes, {max: max, budget: budget});

    const f = feuilleEchantillons_();
    const deja = {};
    if (f.getLastRow() > 1) {
        f.getRange(2, 1, f.getLastRow() - 1, 1).getValues().forEach(r => { deja[String(r[0])] = true; });
    }
    const noms = nomsAAnonymiser_();
    const lignes = [];
    const stats = {vus: 0, deja: 0, N1: 0, N2: 0, N3: 0, N4: 0, arretBudget: false};

    for (let i = 0; i < collectes.length; i++) {
        if (budget.epuise()) {
            stats.arretBudget = true;
            break;
        }
        const id = collectes[i].message.getId();
        if (deja[id]) {
            stats.deja++;
            continue;
        }
        const mail = messageVersMail_(collectes[i].message, collectes[i].thread);
        const r = analyserMessage_(mail, ctx);
        stats.vus++;
        stats[r.niveau]++;
        const nomsMail = noms.concat(nomExpediteurPersonne_(mail.de));
        const texte = r.texte || nettoyerCorps_(mail.corps, mail.html, JT_TAILLE_MAX_TEXTE).texte;
        lignes.push([
            id, mail.date, anonymiserExpediteur_(mail.de), anonymiser_(mail.sujet, nomsMail),
            anonymiser_(texte.substring(0, JT_TAILLE_TEXTE_SCORE), nomsMail),
            r.niveau, r.decision, r.score, r.motifs.join(" ; "), r.categorie || "",
            anonymiser_(r.entreprise || "", nomsMail), anonymiser_(r.poste || "", nomsMail), "", ""
        ]);
    }
    if (lignes.length > 0) {
        f.getRange(f.getLastRow() + 1, 1, lignes.length, JT_COLONNES_ECHANTILLONS.length).setValues(lignes);
    }
    const sansIA = stats.N1 + stats.N2 + stats.N3;
    stats.pctSansIA = stats.vus ? Math.round(100 * sansIA / stats.vus) : 0;
    writeLog_("exporterEchantillonsDryRun",
        `${stats.vus} mail(s) ajoutés (${stats.deja} déjà présents) | N1 ${stats.N1} · N2 ${stats.N2} · N3 ${stats.N3} · N4 ${stats.N4} | ` +
        `${stats.pctSansIA} % sans IA${stats.arretBudget ? " | arrêt budget temps : relancer pour continuer" : ""}`, "Non", "");
    return stats;
}

/** Onglet Echantillons (créé au besoin, avec en-têtes et liste déroulante sur « attendu »). */
function feuilleEchantillons_() {
    const ss = sheetUtilisateur_();
    let f = ss.getSheetByName(JT_ONGLET_ECHANTILLONS);
    if (!f) {
        f = ss.insertSheet(JT_ONGLET_ECHANTILLONS);
        f.getRange(1, 1, 1, JT_COLONNES_ECHANTILLONS.length).setValues([JT_COLONNES_ECHANTILLONS])
            .setFontWeight("bold").setBackground("#f3f3f3");
        f.setFrozenRows(1);
        f.getRange(2, 2, f.getMaxRows() - 1, 1).setNumberFormat("dd/MM/yyyy HH:mm");
        const colAttendu = JT_COLONNES_ECHANTILLONS.indexOf("attendu") + 1;
        f.getRange(2, colAttendu, f.getMaxRows() - 1, 1).setDataValidation(
            SpreadsheetApp.newDataValidation().requireValueInList(JT_ENUMS.CATEGORIE, true).setAllowInvalid(true).build()
        );
        f.setColumnWidth(5, 420);
    }
    return f;
}

/** Noms à masquer : prénom de l'utilisatrice + morceaux de son adresse e-mail. */
function nomsAAnonymiser_() {
    const noms = [];
    const prenom = reglage_("PRENOM");
    if (prenom) noms.push(prenom);
    utilisateurCourant_().split("@")[0].split(/[._\-+0-9]+/).forEach(p => {
        if (p.length >= 3) noms.push(p);
    });
    return noms;
}

/** Morceaux du nom de l'expéditeur s'il ressemble à une personne (« Marie Dupont » -> ["Marie", "Dupont"]). */
function nomExpediteurPersonne_(de) {
    const nom = nomAffichage_(de).replace(/\s+via\s+.+$/i, "");
    return ressembleNomPersonne_(nom) ? nom.split(/\s+/).filter(p => p.length >= 3) : [];
}

/**
 * Affiche dans le journal les lignes dont « attendu » est rempli, au format fixture JSON.
 * Copie le résultat et envoie-le : il servira à enrichir tests/fixtures.
 */
function test_exporterFixturesEchantillons() {
    verifierAcces_();
    const f = sheetUtilisateur_().getSheetByName(JT_ONGLET_ECHANTILLONS);
    if (!f || f.getLastRow() < 2) return console.log("Onglet Echantillons vide.");
    const v = f.getDataRange().getValues();
    const idx = {};
    v[0].forEach((h, i) => { idx[h] = i; });
    const fixtures = v.slice(1).filter(r => r[idx.attendu]).map((r, i) => ({
        id: "echantillon-" + (i + 1),
        de: r[idx.expediteur],
        sujet: r[idx.sujet],
        corps: r[idx.extrait],
        attendu: {categorie: r[idx.attendu]},
        obtenu: {niveau: r[idx.niveau], categorie: r[idx.categorie] || null, score: r[idx.score]},
        commentaire: r[idx.commentaire] || undefined
    }));
    console.log(`${fixtures.length} échantillon(s) annoté(s) :`);
    console.log(JSON.stringify(fixtures, null, 2));
}
