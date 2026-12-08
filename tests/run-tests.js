#!/usr/bin/env node
/**
 * Tests Node des fonctions pures + contrôles du scope global Apps Script.
 * Lancer : node tests/run-tests.js
 *
 * Apps Script charge tous les fichiers .js dans UN SEUL scope global, dans un ordre non garanti.
 * On reproduit ça avec un contexte vm partagé.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const SRC = path.join(__dirname, "..", "src");

function fichiersJs(dir) {
    return fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) return fichiersJs(p);
        return e.name.endsWith(".js") ? [p] : [];
    }).sort();
}

let echecs = 0;
let reussis = 0;
function test(nom, fn) {
    try {
        fn();
        reussis++;
        console.log("  ✓ " + nom);
    } catch (e) {
        echecs++;
        console.log("  ✗ " + nom + "\n      " + (e && e.message ? e.message.split("\n").join("\n      ") : e));
    }
}
function section(titre) {
    console.log("\n" + titre);
}

const fichiers = fichiersJs(SRC);

/* --------------------------------------------------------------------------
 * 1. Scope global : noms en double, code exécuté au chargement
 * ------------------------------------------------------------------------ */
section("Scope global Apps Script");

test("aucun nom global en double entre fichiers", () => {
    const vus = {};
    const doublons = [];
    fichiers.forEach(f => {
        const code = fs.readFileSync(f, "utf8");
        const re = /^(?:async\s+)?function\s+([A-Za-z0-9_$]+)|^(?:const|let|var)\s+([A-Za-z0-9_$]+)/gm;
        let m;
        while ((m = re.exec(code))) {
            const nom = m[1] || m[2];
            const rel = path.relative(SRC, f);
            if (vus[nom]) doublons.push(`${nom} (${vus[nom]} et ${rel})`);
            else vus[nom] = rel;
        }
    });
    assert.deepStrictEqual(doublons, [], "Doublons : " + doublons.join(", "));
});

test("chaque fichier se charge seul (aucun code au chargement ne dépend d'un autre fichier)", () => {
    fichiers.forEach(f => {
        const ctx = vm.createContext({console});
        try {
            vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f});
        } catch (e) {
            throw new Error(`${path.relative(SRC, f)} : ${e.message}`);
        }
    });
});

test("seules les fonctions prévues sont publiques (sans '_' final)", () => {
    const autorisees = /^(doGet|include|api[A-Z]\w*|declencheur[A-Z]\w*|test_\w+|exporterEchantillonsDryRun)$/;
    const publiques = [];
    fichiers.forEach(f => {
        const code = fs.readFileSync(f, "utf8");
        const re = /^function\s+([A-Za-z0-9_$]+)/gm;
        let m;
        while ((m = re.exec(code))) {
            if (!m[1].endsWith("_") && !autorisees.test(m[1])) publiques.push(`${m[1]} (${path.relative(SRC, f)})`);
        }
    });
    assert.deepStrictEqual(publiques, [], "Fonctions publiques non prévues : " + publiques.join(", "));
});

// Contexte partagé avec tous les fichiers chargés (ordre alphabétique, comme un ordre quelconque)
const G = vm.createContext({console});
fichiers.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), G, {filename: f}));
const g = nom => vm.runInContext(nom, G);

/* --------------------------------------------------------------------------
 * 2. Outils
 * ------------------------------------------------------------------------ */
section("outils.js");
const normaliserTexte_ = g("normaliserTexte_");

test("normaliserTexte_ retire accents, ponctuation et formes juridiques", () => {
    assert.strictEqual(normaliserTexte_("Société Générale SAS"), "societe generale");
    assert.strictEqual(normaliserTexte_("RE: Décathlon Group"), "decathlon");
    assert.strictEqual(normaliserTexte_("L'Oréal"), "l oreal");
});
test("normaliserTexte_ ne coupe pas les mots qui contiennent team/group", () => {
    assert.strictEqual(normaliserTexte_("Teamtailor"), "teamtailor");
    assert.strictEqual(normaliserTexte_("Groupama"), "groupama");
});
test("normaliserTexte_ gère null/undefined/nombres", () => {
    assert.strictEqual(normaliserTexte_(null), "");
    assert.strictEqual(normaliserTexte_(undefined), "");
    assert.strictEqual(normaliserTexte_(42), "42");
});
test("extraireDomaine_ / domaineRacine_ / nomAffichage_", () => {
    const de = "Talents Decathlon <no-reply@decathlon.teamtailor-mail.com>";
    assert.strictEqual(g("extraireDomaine_")(de), "decathlon.teamtailor-mail.com");
    assert.strictEqual(g("domaineRacine_")("decathlon.teamtailor-mail.com"), "teamtailor-mail.com");
    assert.strictEqual(g("domaineRacine_")("mail.bbc.co.uk"), "bbc.co.uk");
    assert.strictEqual(g("nomAffichage_")(de), "Talents Decathlon");
    assert.strictEqual(g("nomAffichage_")('"Équipe RH" <rh@x.fr>'), "Équipe RH");
    assert.strictEqual(g("nomAffichage_")("rh@x.fr"), "");
});
test("decouperListe_ : séparateurs multiples, doublons insensibles à la casse", () => {
    assert.deepStrictEqual(Array.from(g("decouperListe_")("marketing, Communication;marketing\n RH ,")), ["marketing", "Communication", "RH"]);
    assert.deepStrictEqual(Array.from(g("decouperListe_")("")), []);
});
test("cleOffre_ identique malgré casse/accents/forme juridique", () => {
    const cleOffre_ = g("cleOffre_");
    assert.strictEqual(cleOffre_("Décathlon SAS", "Stage Marketing"), cleOffre_("decathlon", "stage  marketing"));
});
test("hashTexte_ stable et positif", () => {
    const h = g("hashTexte_");
    assert.strictEqual(h("a@b.fr"), h("a@b.fr"));
    assert.ok(h("a@b.fr") >= 0);
    assert.notStrictEqual(h("a@b.fr"), h("c@d.fr"));
});

/* --------------------------------------------------------------------------
 * 3. Import de l'ancien Sheet
 * ------------------------------------------------------------------------ */
section("data/importAncien.js");
const dateDepuisAncien_ = g("dateDepuisAncien_");
const statutDepuisAncien_ = g("statutDepuisAncien_");

test("dateDepuisAncien_ : d/M/yyyy, dd/MM/yyyy, Date, vide", () => {
    const d = dateDepuisAncien_("8/2/2026");
    assert.strictEqual(d.getFullYear(), 2026);
    assert.strictEqual(d.getMonth(), 1);
    assert.strictEqual(d.getDate(), 8);
    assert.strictEqual(dateDepuisAncien_("08/12/2026 14:00").getMonth(), 11);
    const vraie = new Date(2026, 0, 3);
    assert.strictEqual(dateDepuisAncien_(vraie), vraie);
    assert.strictEqual(dateDepuisAncien_(""), null);
    assert.strictEqual(dateDepuisAncien_("pas une date"), null);
});
test("statutDepuisAncien_ : correspondances du cahier des charges", () => {
    assert.strictEqual(statutDepuisAncien_("Refusé", false, "oui", true), "REFUS");
    assert.strictEqual(statutDepuisAncien_("Entretien", false, "oui", true), "ENTRETIEN");
    assert.strictEqual(statutDepuisAncien_("Accepté", false, "oui", true), "OFFRE");
    assert.strictEqual(statutDepuisAncien_("En attente", false, "oui", true), "ENVOYEE");
    assert.strictEqual(statutDepuisAncien_("", false, "oui", true), "ENVOYEE");
    assert.strictEqual(statutDepuisAncien_("", false, "non", false), "A_POSTULER");
});
test("statutDepuisAncien_ : « Refusé » produit par l'ancienne formule des 60 jours est ignoré", () => {
    assert.strictEqual(statutDepuisAncien_("Refusé", true, "oui", true), "ENVOYEE");
});
test("lienDepuisAncien_ : HYPERLINK FR/EN, URL brute, « # »", () => {
    const l = g("lienDepuisAncien_");
    assert.strictEqual(l('=HYPERLINK("https://x.fr/offre/1"; "🔗 Accéder")', "🔗 Accéder"), "https://x.fr/offre/1");
    assert.strictEqual(l('=HYPERLINK("https://x.fr/2", "go")', ""), "https://x.fr/2");
    assert.strictEqual(l("", "https://x.fr/3"), "https://x.fr/3");
    assert.strictEqual(l('=HYPERLINK("#"; "Accéder au lien")', ""), "");
});
test("historiqueDepuisRemarque_ découpe sur « | » et lit les dates", () => {
    const evts = g("historiqueDepuisRemarque_")("IA Auto-Détection | [10/12/2026] Refus poli | RDV : 2026-12-15 à 14:00", new Date(2026, 11, 1));
    assert.strictEqual(evts.length, 2);
    assert.strictEqual(evts[0].texte, "Refus poli");
    assert.strictEqual(new Date(evts[0].date).getDate(), 10);
    assert.strictEqual(evts[1].texte, "RDV : 2026-12-15 à 14:00");
    assert.strictEqual(new Date(evts[1].date).getDate(), 10);
});
test("contratDepuisTexte_", () => {
    const c = g("contratDepuisTexte_");
    assert.strictEqual(c("Stage Assistant RH"), "STAGE");
    assert.strictEqual(c("Alternance - Chargé de com"), "ALTERNANCE");
    assert.strictEqual(c("Apprentissage marketing"), "ALTERNANCE");
    assert.strictEqual(c("CDI Comptable"), "CDI");
    assert.strictEqual(c("Data Analyst"), "AUTRE");
    assert.strictEqual(c(""), "");
});
test("indexColonnes_ : par en-tête, faute « Remaque » comprise, repli sur la position", () => {
    const idx = g("indexColonnes_")(["Entreprise", "Date", "Poste", "Statut", "Lieu", "Remaque", "Postulé ?", "Lien"], g("JT_ALIAS_APPLICATIONS"));
    assert.strictEqual(idx.remarque, 5);
    assert.strictEqual(idx.postule, 6);
    assert.strictEqual(idx.lien, 7);
    assert.strictEqual(idx.maj, -1);
    const melange = g("indexColonnes_")(["Poste", "Entreprise"], g("JT_ALIAS_APPLICATIONS"));
    assert.strictEqual(melange.poste, 0);
    assert.strictEqual(melange.entreprise, 1);
});
test("candidatureDepuisAncien_ : ligne complète", () => {
    const idx = g("indexColonnes_")(["Entreprise", "Date", "Poste", "Statut", "Lieu", "Remaque", "Postulé ?", "Lien"], g("JT_ALIAS_APPLICATIONS"));
    const row = ["Decathlon", "2/12/2026", "Stage Assistant RH", "Refusé", "Lille", "IA Auto-Détection | [5/12/2026] Refus", "oui", "🔗 Accéder"];
    const formules = ["", "", "", '=IF(G2="oui"; IF(TODAY()-B2>60; "Refusé"; "En attente"); "")', "", "", "", '=HYPERLINK("https://jobs.x/1"; "🔗 Accéder")'];
    const c = g("candidatureDepuisAncien_")(row, formules, idx, new Date(2026, 11, 8));
    assert.strictEqual(c.entreprise, "Decathlon");
    assert.strictEqual(c.statut, "ENVOYEE", "le « Refusé » de la formule auto ne doit pas être repris");
    assert.strictEqual(c.type_contrat, "STAGE");
    assert.strictEqual(c.lien_offre, "https://jobs.x/1");
    assert.strictEqual(c.source, "IMPORT");
    assert.strictEqual(c.historique.length, 2);
    assert.strictEqual(c.date_derniere_activite.getDate(), 5);
    assert.strictEqual(c.date_envoi.getDate(), 2);
});
test("candidatureDepuisAncien_ : ligne vide ou « Inconnu » ignorée", () => {
    const idx = g("indexColonnes_")(["Entreprise"], g("JT_ALIAS_APPLICATIONS"));
    assert.strictEqual(g("candidatureDepuisAncien_")(["", "", ""], null, idx, new Date()), null);
    assert.strictEqual(g("candidatureDepuisAncien_")(["Inconnu"], null, idx, new Date()), null);
});
test("cleImportCandidature_ identique pour une même ligne importée deux fois", () => {
    const k = g("cleImportCandidature_");
    assert.strictEqual(k("Decathlon", "Stage RH", new Date(2026, 11, 2)), k("DECATHLON SAS", "stage rh", new Date(2026, 11, 2, 15)));
    assert.notStrictEqual(k("Decathlon", "Stage RH", new Date(2026, 11, 2)), k("Decathlon", "Stage RH", new Date(2026, 11, 3)));
});
test("offreDepuisAncien_ : lien de formule, « Inconnu » vidé, clé calculée", () => {
    const idx = g("indexColonnes_")(["Entreprise", "Poste", "Lieu", "Stack", "Lien", "Date", "Etat"], g("JT_ALIAS_NEWSLETTER"));
    const o = g("offreDepuisAncien_")(["Acme", "Alternance Marketing", "Inconnu", "SEO", "Accéder au lien", "3/12/2026", "À analyser"],
        ["", "", "", "", '=HYPERLINK("https://acme.jobs/9"; "Accéder au lien")', "", ""], idx, new Date());
    assert.strictEqual(o.lien, "https://acme.jobs/9");
    assert.strictEqual(o.lieu, "");
    assert.strictEqual(o.contrat, "ALTERNANCE");
    assert.strictEqual(o.cle, g("cleOffre_")("Acme", "Alternance Marketing"));
    assert.strictEqual(o.etat, "NOUVELLE");
});
test("reglagesDepuisParametres_ : cibles, contrats normalisés, e-mails", () => {
    const r = g("reglagesDepuisParametres_")([
        ["Cibles", "Contrats", "Compétences", "Emails", "Flexibilité"],
        ["Marketing", "Stage", "SEO", "jobs-noreply@linkedin.com", "Flexible"],
        ["Communication", "Alternance", "", "alert@indeed.com", ""],
        ["", "stage", "", "pas un email", ""]
    ]);
    assert.deepStrictEqual(Array.from(r.DOMAINES), ["Marketing", "Communication"]);
    assert.deepStrictEqual(Array.from(r.TYPES_CONTRAT), ["STAGE", "ALTERNANCE"]);
    assert.deepStrictEqual(Array.from(r.SOURCES_NEWSLETTERS), ["jobs-noreply@linkedin.com", "alert@indeed.com"]);
});

/* --------------------------------------------------------------------------
 * 4. Réglages (conversion de types)
 * ------------------------------------------------------------------------ */
section("config.js (conversion des réglages)");
test("convertirReglage_ : bool, entier, liste, json, défauts", () => {
    const c = g("convertirReglage_");
    assert.strictEqual(c("bool", "TRUE", false), true);
    assert.strictEqual(c("bool", false, true), false);
    assert.strictEqual(c("entier", "12", 0), 12);
    assert.strictEqual(c("entier", "abc", 8), 8);
    assert.deepStrictEqual(Array.from(c("liste", "a, b", [])), ["a", "b"]);
    assert.strictEqual(JSON.stringify(c("json", '{"x":1}', {})), '{"x":1}');
    const defaut = [];
    const v = c("liste", "", defaut);
    v.push("x");
    assert.strictEqual(defaut.length, 0, "la valeur par défaut ne doit pas être partagée");
});
test("chaque réglage par défaut a un type connu", () => {
    const D = g("JT_REGLAGES_DEFAUT");
    Object.keys(D).forEach(k => assert.ok(["texte", "bool", "entier", "liste", "json"].indexOf(D[k][0]) !== -1, k));
});

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
