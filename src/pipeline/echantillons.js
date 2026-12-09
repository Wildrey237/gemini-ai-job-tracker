/**
 * ÉCHANTILLONS — export DRY_RUN pour ajuster les poids et enrichir les fixtures.
 *
 * exporterEchantillonsDryRun() lit les mails des N derniers jours (requêtes A et B du Suivi),
 * les fait passer dans l'entonnoir SANS IA et écrit une ligne par mail dans l'onglet « Echantillons » :
 * expéditeur, sujet et 600 premiers caractères nettoyés ET anonymisés, niveau de sortie, score,
 * motifs touchés, catégorie. Tu complètes ensuite la colonne « attendu ».
 *
 * Aucun label posé, aucun curseur avancé, aucune écriture dans les onglets métier.
 *
 * Le pipeline Suivi en DRY_RUN (période de rodage) écrit AUSSI ici, avec le résultat de l'IA
 * pour les mails N4 (colonnes categorie / confiance / preuve, origine = « suivi »).
 */

const JT_ONGLET_ECHANTILLONS = "Echantillons";
const JT_COLONNES_ECHANTILLONS = [
    "message_id", "recu_le", "expediteur", "sujet", "extrait", "niveau", "decision", "score",
    "motifs", "categorie", "entreprise", "poste", "attendu", "commentaire", "confiance", "preuve", "origine", "ia_brut", "prompt_version", "entreprise_attendue"
];

/**
 * Colonne technique MASQUÉE : réponse brute de Gemini pour le mail (JSON, NON anonymisée), afin que les vrais
 * scans d'après rodage la réutilisent au lieu de rappeler l'IA. Jamais exportée par test_exporterFixturesEchantillons.
 */
const JT_COLONNE_IA_BRUT = "ia_brut";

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
        writeLog_(nom, msg, "Non", "");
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

    const deja = idsEchantillons_();
    const noms = nomsAAnonymiser_();
    const objets = [];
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
        mail.analyse = analyserMessage_(mail, ctx);
        stats.vus++;
        stats[mail.analyse.niveau]++;
        objets.push(objetEchantillon_(mail, null, noms, "export"));
    }
    ecrireEchantillons_(objets);
    const sansIA = stats.N1 + stats.N2 + stats.N3;
    stats.pctSansIA = stats.vus ? Math.round(100 * sansIA / stats.vus) : 0;
    writeLog_("exporterEchantillonsDryRun",
        `${stats.vus} mail(s) ajoutés (${stats.deja} déjà présents) | N1 ${stats.N1} · N2 ${stats.N2} · N3 ${stats.N3} · N4 ${stats.N4} | ` +
        `${stats.pctSansIA} % sans IA${stats.arretBudget ? " | arrêt budget temps : relancer pour continuer" : ""}`, "Non", "");
    return stats;
}

/**
 * Ligne d'échantillon (objet par nom de colonne) pour un mail analysé.
 * info : résultat IA normalisé (pipeline Suivi en DRY_RUN), sinon null.
 * Tout ce qui vient du mail est anonymisé.
 */
function objetEchantillon_(mail, info, noms, origine, brut, version) {
    const r = mail.analyse;
    const nomsMail = noms.concat(nomExpediteurPersonne_(mail.de));
    const texte = r.texte || nettoyerCorps_(mail.corps, mail.html, JT_TAILLE_MAX_TEXTE).texte;
    const source = info || r;
    return {
        message_id: mail.id,
        recu_le: mail.date,
        expediteur: anonymiserExpediteur_(mail.de),
        sujet: anonymiser_(mail.sujet, nomsMail),
        extrait: anonymiser_(texte.substring(0, JT_TAILLE_TEXTE_SCORE), nomsMail),
        niveau: r.niveau,
        decision: r.decision,
        score: r.score,
        motifs: r.motifs.join(" ; "),
        categorie: source.categorie || "",
        entreprise: anonymiser_(source.entreprise || "", nomsMail),
        poste: anonymiser_(source.poste || "", nomsMail),
        attendu: "",
        commentaire: "",
        confiance: source.confiance === null || source.confiance === undefined ? "" : source.confiance,
        preuve: anonymiser_(source.preuve || "", nomsMail),
        origine: origine,
        // Version du prompt Suivi qui a classé ce mail (vide : trié sans IA). Sert à test_comparerPrompts.
        prompt_version: brut && version ? version : "",
        entreprise_attendue: "",
        ia_brut: brut ? JSON.stringify(brut).substring(0, 5000) : ""
    };
}

/** Écrit des lignes d'échantillons en une fois, colonne par colonne selon l'en-tête réel de l'onglet. */
function ecrireEchantillons_(objets) {
    if (!objets || objets.length === 0) return;
    const f = feuilleEchantillons_();
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const lignes = objets.map(o => entetes.map(h => (o[h] === undefined || o[h] === null ? "" : o[h])));
    f.getRange(f.getLastRow() + 1, 1, lignes.length, entetes.length).setValues(lignes);
}

/** Pipeline Suivi en DRY_RUN : une ligne par mail terminé (IA comprise). */
function ecrireEchantillonsSuivi_(termines) {
    if (!termines || termines.length === 0) return;
    const noms = nomsAAnonymiser_();
    ecrireEchantillons_(termines.map(t => objetEchantillon_(t.mail, t.info, noms, "suivi", t.brut, t.version)));
}

/**
 * Réponses IA mémorisées pendant le rodage : {message_id: résultat brut de Gemini}.
 * Le résultat est re-normalisé avec le mail réel (liens L1… retrouvés dans le mail, pas dans l'onglet).
 */
function resultatsIAEchantillons_() {
    const res = {};
    const f = sheetUtilisateur_().getSheetByName(JT_ONGLET_ECHANTILLONS);
    if (!f || f.getLastRow() < 2) return res;
    const entetes = f.getRange(1, 1, 1, f.getLastColumn()).getValues()[0].map(h => String(h).trim());
    const iId = entetes.indexOf("message_id");
    const iBrut = entetes.indexOf(JT_COLONNE_IA_BRUT);
    if (iId === -1 || iBrut === -1) return res;
    f.getRange(2, 1, f.getLastRow() - 1, entetes.length).getValues().forEach(r => {
        const brut = r[iBrut] ? jsonSur_(String(r[iBrut]), null) : null;
        if (brut && brut.categorie) res[String(r[iId])] = brut;
    });
    return res;
}

/** Ensemble des message_id déjà présents dans l'onglet Echantillons. */
function idsEchantillons_() {
    const deja = {};
    const f = sheetUtilisateur_().getSheetByName(JT_ONGLET_ECHANTILLONS);
    if (f && f.getLastRow() > 1) {
        f.getRange(2, 1, f.getLastRow() - 1, 1).getValues().forEach(r => { deja[String(r[0])] = true; });
    }
    return deja;
}

/**
 * Onglet Echantillons (créé au besoin, avec en-têtes et liste déroulante sur « attendu »).
 * Les colonnes ajoutées depuis sont créées en fin d'onglet (la lecture se fait par en-tête).
 */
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
        f.hideColumns(JT_COLONNES_ECHANTILLONS.indexOf(JT_COLONNE_IA_BRUT) + 1);
        return f;
    }
    const actuelles = f.getRange(1, 1, 1, Math.max(1, f.getLastColumn())).getValues()[0].map(h => String(h).trim());
    const manquantes = JT_COLONNES_ECHANTILLONS.filter(c => actuelles.indexOf(c) === -1);
    if (manquantes.length > 0) {
        const debut = f.getLastColumn() + 1;
        if (f.getMaxColumns() < debut + manquantes.length - 1) f.insertColumnsAfter(f.getMaxColumns(), manquantes.length);
        f.getRange(1, debut, 1, manquantes.length).setValues([manquantes]).setFontWeight("bold").setBackground("#f3f3f3");
        const iBrut = manquantes.indexOf(JT_COLONNE_IA_BRUT);
        if (iBrut !== -1) f.hideColumns(debut + iBrut);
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
        attendu: {categorie: r[idx.attendu], entreprise: idx.entreprise_attendue !== undefined && r[idx.entreprise_attendue] ? r[idx.entreprise_attendue] : undefined},
        obtenu: {
            niveau: r[idx.niveau], categorie: r[idx.categorie] || null, score: r[idx.score],
            confiance: idx.confiance !== undefined && r[idx.confiance] !== "" ? r[idx.confiance] : undefined,
            origine: idx.origine !== undefined ? r[idx.origine] || undefined : undefined,
            entreprise: r[idx.entreprise] || undefined,
            prompt_version: idx.prompt_version !== undefined && r[idx.prompt_version] !== "" ? r[idx.prompt_version] : undefined
        },
        commentaire: r[idx.commentaire] || undefined
    }));
    console.log(`${fixtures.length} échantillon(s) annoté(s) :`);
    console.log(JSON.stringify(fixtures, null, 2));
}

/* ---------------------------------------------------------------------------
 * COMPARAISON DES PROMPTS (v1 / v2)
 * ------------------------------------------------------------------------- */

/**
 * Taux de bonne catégorie et de bonne entreprise par version de prompt (pure).
 * lignes : [{prompt_version, attendu, categorie, entreprise, entreprise_attendue}] — seules les lignes
 * dont « attendu » est rempli comptent ; l'entreprise n'est évaluée que si « entreprise_attendue » est remplie.
 * Clé de regroupement : "v1", "v2"… ou "sans IA" (prompt_version vide).
 */
function comparerPrompts_(lignes) {
    const res = {};
    const memeEntreprise = (a, b) => {
        const x = normaliserTexte_(a);
        const y = normaliserTexte_(b);
        return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.indexOf(y) !== -1 || y.indexOf(x) !== -1)));
    };
    (lignes || []).filter(l => l && l.attendu).forEach(l => {
        const cle = l.prompt_version !== "" && l.prompt_version !== null && l.prompt_version !== undefined ? "v" + l.prompt_version : "sans IA";
        const g = res[cle] || (res[cle] = {n: 0, bonnesCategories: 0, nEntreprise: 0, bonnesEntreprises: 0});
        g.n++;
        if (String(l.categorie) === String(l.attendu)) g.bonnesCategories++;
        if (l.entreprise_attendue) {
            g.nEntreprise++;
            if (memeEntreprise(l.entreprise, l.entreprise_attendue)) g.bonnesEntreprises++;
        }
    });
    Object.keys(res).forEach(k => {
        const g = res[k];
        g.tauxCategorie = g.n ? Math.round(100 * g.bonnesCategories / g.n) : null;
        g.tauxEntreprise = g.nEntreprise ? Math.round(100 * g.bonnesEntreprises / g.nEntreprise) : null;
    });
    return res;
}

/**
 * Relit les lignes annotées de l'onglet Echantillons (« attendu », et « entreprise_attendue » si remplie)
 * et affiche, pour chaque version du prompt, le taux de bonne catégorie et de bonne entreprise.
 * Pour comparer sur des mails comparables : faire tourner le rodage quelques jours en PROMPT_VERSION = 1,
 * puis quelques jours en PROMPT_VERSION = 2 (Reglages), en annotant au fur et à mesure.
 */
function test_comparerPrompts() {
    verifierAcces_();
    const f = sheetUtilisateur_().getSheetByName(JT_ONGLET_ECHANTILLONS);
    if (!f || f.getLastRow() < 2) return console.log("Onglet Echantillons vide.");
    const v = f.getDataRange().getValues();
    const entetes = v[0].map(h => String(h).trim());
    const lignes = v.slice(1).map(r => {
        const o = {};
        entetes.forEach((h, i) => { o[h] = r[i]; });
        return o;
    });
    const res = comparerPrompts_(lignes);
    const cles = Object.keys(res).sort();
    if (!cles.length) return console.log("Aucune ligne annotée : remplis la colonne « attendu » (et « entreprise_attendue » si tu veux évaluer l'entreprise).");
    cles.forEach(k => {
        const g = res[k];
        console.log(`${k.padEnd(8)} | ${g.n} mail(s) annoté(s) | bonne catégorie : ${g.bonnesCategories}/${g.n} (${g.tauxCategorie} %)` +
            ` | bonne entreprise : ${g.nEntreprise ? g.bonnesEntreprises + "/" + g.nEntreprise + " (" + g.tauxEntreprise + " %)" : "non évaluée (entreprise_attendue vide)"}`);
    });
}

if (typeof module !== "undefined") {
    module.exports = {comparerPrompts_};
}
