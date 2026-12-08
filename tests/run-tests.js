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

/* --------------------------------------------------------------------------
 * 5. Nettoyage
 * ------------------------------------------------------------------------ */
section("pipeline/nettoyage.js");
const nettoyerCorps_ = g("nettoyerCorps_");

test("coupe la citation « Le … a écrit : » (même sur deux lignes)", () => {
    const r = nettoyerCorps_("Merci, c'est noté.\n\nLe lun. 8 déc. 2026 à 10:00, RH Acme <rh@acme.fr>\na écrit :\n> Bonjour, votre candidature…", "");
    assert.strictEqual(r.texte, "Merci, c'est noté.");
});
test("coupe « On … wrote: », « De : … Envoyé : » et les lignes « > »", () => {
    assert.strictEqual(nettoyerCorps_("Thanks!\nOn Mon, Dec 8, 2026 at 10:00 AM HR <hr@x.io> wrote:\n> old", "").texte, "Thanks!");
    assert.strictEqual(nettoyerCorps_("Ok merci.\nDe : RH <rh@x.fr>\nEnvoyé : lundi\nObjet : test", "").texte, "Ok merci.");
    assert.strictEqual(nettoyerCorps_("Texte\n> cité\nSuite", "").texte, "Texte\nSuite");
});
test("signature : garde 2 lignes après « Cordialement », coupe le pied de mail", () => {
    const r = nettoyerCorps_("Bonjour,\nVotre candidature est refusée.\n\nCordialement,\nL'équipe RH\nAcme\n12 rue X\nParis\n\nSe désinscrire : https://x", "");
    assert.strictEqual(r.texte, "Bonjour,\nVotre candidature est refusée.\n\nCordialement,\nL'équipe RH\nAcme");
});
test("URL remplacées par [L1], [L2], même URL = même identifiant, ponctuation conservée", () => {
    const r = nettoyerCorps_("Voir https://a.fr/1, puis <https://b.fr/2> et encore https://a.fr/1.", "");
    assert.strictEqual(r.texte, "Voir [L1], puis [L2] et encore [L1].");
    assert.strictEqual(r.liens.L1, "https://a.fr/1");
    assert.strictEqual(r.liens.L2, "https://b.fr/2");
});
test("HTML utilisé si le texte brut fait moins de 100 caractères (style supprimé, entités décodées, liens gardés)", () => {
    const r = nettoyerCorps_("", "<style>p{color:red}</style><p>Bonjour&nbsp;Camille,</p><p>Voir <a href=\"https://x.fr/o\">l&apos;offre</a> &eacute;t&eacute;</p>");
    assert.strictEqual(r.texte, "Bonjour Camille,\n\nVoir l'offre [L1] été");
    assert.strictEqual(r.liens.L1, "https://x.fr/o");
});
test("tronque à 1 200 caractères en gardant le début", () => {
    const long = "mot ".repeat(600);
    const r = nettoyerCorps_(long, "");
    assert.ok(r.texte.length <= 1202, "longueur " + r.texte.length);
    assert.ok(r.texte.startsWith("mot mot"));
});
test("anonymiser_ : e-mails, téléphones, noms connus, salutation, signature", () => {
    const t = g("anonymiser_")("Bonjour Camille,\nAppelez le 06 12 34 56 78 ou +33 6 12 34 56 78, écrivez à julie.moreau@acme.fr.\nCordialement,\nJulie Moreau\nAcme", ["camille"]);
    assert.ok(!/Camille|Julie|Moreau|06 12|julie\.moreau/.test(t), t);
    assert.ok(/Acme/.test(t), "le nom d'entreprise doit rester");
    assert.ok(/Bonjour \[nom\]/.test(t), t);
});
test("anonymiser_ ne touche pas « Bonjour Madame » ni « Hello team »", () => {
    assert.strictEqual(g("anonymiser_")("Bonjour Madame,", []), "Bonjour Madame,");
    assert.strictEqual(g("anonymiser_")("Hello team", []), "Hello team");
});
test("anonymiserExpediteur_ : personne masquée, domaine gardé, adresse générique gardée", () => {
    const a = g("anonymiserExpediteur_");
    assert.strictEqual(a("Julie Moreau <julie.moreau@acme.fr>"), "[nom] <***@acme.fr>");
    assert.strictEqual(a("Talents Decathlon <no-reply@decathlon.teamtailor-mail.com>"), "Talents Decathlon <no-reply@decathlon.teamtailor-mail.com>");
    assert.strictEqual(a("Julie Moreau via LinkedIn <hit-reply@linkedin.com>"), "[nom] via LinkedIn <hit-reply@linkedin.com>");
});

/* --------------------------------------------------------------------------
 * 6. Triage
 * ------------------------------------------------------------------------ */
section("pipeline/triage.js");
test("normaliserPourMotifs_ garde la même longueur", () => {
    const s = "Écrit à l’équipe : « Déjà reçu » 😀";
    assert.strictEqual(g("normaliserPourMotifs_")(s).length, s.length);
    assert.strictEqual(g("normaliserPourMotifs_")("Été’"), "ete'");
});
test("estAts_ : segments de domaine, adresses LinkedIn précises", () => {
    const a = g("estAts_");
    assert.ok(a("X <no-reply@decathlon.teamtailor-mail.com>"));
    assert.ok(a("no-reply@hire.lever.co"));
    assert.ok(a("LinkedIn <jobs-noreply@linkedin.com>"));
    assert.ok(!a("LinkedIn <notifications-noreply@linkedin.com>"));
    assert.ok(!a("rh@clever-cloud.com"), "« clever » ne doit pas être pris pour « lever »");
});
test("correspondListe_ : adresse exacte, domaine et sous-domaine", () => {
    const c = g("correspondListe_");
    assert.ok(c("Alerte <alert@indeed.com>", ["alert@indeed.com"]));
    assert.ok(c("x@e.linkedin.com", ["linkedin.com"]));
    assert.ok(!c("x@notlinkedin.com", ["linkedin.com"]));
    assert.ok(!c("x@a.fr", []));
});
test("N1 : expéditeur ignoré / newsletter / sujet négatif hors ATS", () => {
    const t = g("trierMetadonnees_");
    assert.strictEqual(t("a@spam.fr", "Bonjour", {domainesIgnores: ["spam.fr"]}).decision, "IGNORE");
    assert.strictEqual(t("Indeed <alert@indeed.com>", "Offres", {sourcesNewsletters: ["indeed.com"]}).decision, "OFFRES");
    assert.strictEqual(t("shop@x.fr", "Votre facture", {}).decision, "IGNORE");
    const ats = t("no-reply@greenhouse-mail.io", "Survey about your application", {});
    assert.strictEqual(ats.decision, "CONTINUER");
    assert.strictEqual(ats.score, 1);
    assert.strictEqual(t("rh@acme.fr", "Bonjour", {domainesConnus: ["acme.fr"]}).score, 3);
});
test("N2 : phrase conditionnelle « sans réponse sous 3 semaines… pas retenue » ≠ refus", () => {
    const r = g("scorerTexte_")("Nous avons bien reçu votre candidature. Sans réponse de notre part sous 3 semaines, considérez que votre candidature n'a pas été retenue.");
    assert.deepStrictEqual(Array.from(r.familles), ["ACCUSE_RECEPTION"]);
});
test("N2 : « suite à votre entretien » dans un refus ≠ entretien", () => {
    const r = g("scorerTexte_")("Suite à votre entretien, nous ne donnerons pas suite à votre candidature.");
    assert.deepStrictEqual(Array.from(r.familles), ["REFUS"]);
});
test("N2 : « nous allons donner suite » n'est pas un refus", () => {
    const r = g("scorerTexte_")("Bonne nouvelle, nous allons donner suite à votre candidature.");
    assert.ok(Array.from(r.familles).indexOf("REFUS") === -1, JSON.stringify(r.motifs));
});
test("N2 : contexte RH plafonné à +2, notification -4", () => {
    assert.strictEqual(g("scorerTexte_")("candidature poste stage alternance recrutement").score, 2);
    assert.strictEqual(g("scorerTexte_")("Un recruteur a consulté votre profil").score, -4);
});

/* --------------------------------------------------------------------------
 * 7. Extracteurs
 * ------------------------------------------------------------------------ */
section("pipeline/extracteurs.js");
const sujet = (s, de) => {
    const r = g("extraireDepuisSujet_")(s, de || "rh@x.fr");
    return r ? {entreprise: r.entreprise, poste: r.poste, categorie: r.categorie || null} : null;
};
test("sujets types FR", () => {
    assert.deepStrictEqual(sujet("Votre candidature au poste de Chargée de com chez Acme"), {entreprise: "Acme", poste: "Chargée de com", categorie: null});
    assert.deepStrictEqual(sujet("Candidature Stage RH - Decathlon"), {entreprise: "Decathlon", poste: "Stage RH", categorie: null});
    assert.deepStrictEqual(sujet("Acme : votre candidature"), {entreprise: "Acme", poste: null, categorie: null});
    assert.deepStrictEqual(sujet("RE: Votre candidature chez Verdi Conseil"), {entreprise: "Verdi Conseil", poste: null, categorie: null});
    assert.deepStrictEqual(sujet("Votre candidature au poste de Comptable"), {entreprise: null, poste: "Comptable", categorie: null});
    assert.deepStrictEqual(sujet("Stage marketing : votre candidature"), {entreprise: null, poste: "Stage marketing", categorie: null});
});
test("sujets types EN", () => {
    assert.deepStrictEqual(sujet("Your application to Data Analyst at Northwind"), {entreprise: "Northwind", poste: "Data Analyst", categorie: null});
    assert.deepStrictEqual(sujet("Thank you for applying to Orbital Labs!"), {entreprise: "Orbital Labs", poste: null, categorie: null});
});
test("« Votre candidature pour le poste de … » : jamais pris pour une entreprise", () => {
    const r = sujet("Votre candidature pour le poste de Chef de projet");
    assert.strictEqual(r.entreprise, null);
    assert.strictEqual(r.poste, "Chef de projet");
});
test("LinkedIn : accusé de réception sans IA, prénom retiré", () => {
    assert.deepStrictEqual(sujet("Camille, your application was sent to Acme", "LinkedIn <jobs-noreply@linkedin.com>"), {entreprise: "Acme", poste: null, categorie: "ACCUSE_RECEPTION"});
    assert.deepStrictEqual(sujet("Votre candidature a été envoyée à Beta", "LinkedIn <jobs-noreply@linkedin.com>"), {entreprise: "Beta", poste: null, categorie: "ACCUSE_RECEPTION"});
});
test("une plateforme n'est jamais une entreprise", () => {
    assert.strictEqual(sujet("Thank you for applying to Workday").entreprise, null);
    assert.strictEqual(g("nettoyerEntreprise_")("Welcome to the Jungle"), null);
    assert.strictEqual(g("nettoyerEntreprise_")("LinkedIn"), null);
});
test("entreprise depuis l'expéditeur : nom d'affichage, sous-domaine ATS, partie locale, domaine", () => {
    const e = de => (g("entrepriseDepuisExpediteur_")(de) || {}).entreprise || null;
    assert.strictEqual(e("Talents Decathlon <no-reply@decathlon.teamtailor-mail.com>"), "Decathlon");
    assert.strictEqual(e("Équipe Recrutement Kalia <rh@kalia.fr>"), "Kalia");
    assert.strictEqual(e("Hexa Robotics <no-reply@hire.lever.co>"), "Hexa Robotics");
    assert.strictEqual(e("Notifications <no-reply@decathlon.teamtailor-mail.com>"), "Decathlon");
    assert.strictEqual(e("Workday <kalia@myworkday.com>"), "Kalia");
    assert.strictEqual(e("Workday <noreply@myworkday.com>"), null);
    assert.strictEqual(e("Julie Moreau <julie@maison-corail.fr>"), "Maison Corail");
    assert.strictEqual(e("Julie Moreau <julie.moreau@gmail.com>"), null);
    assert.strictEqual(e("Acme via LinkedIn <hit-reply@linkedin.com>"), "Acme");
});

/* --------------------------------------------------------------------------
 * 8. Matching
 * ------------------------------------------------------------------------ */
section("pipeline/matching.js");
const maintenant = new Date(2026, 11, 8);
const candA = {id: "A", entreprise: "Decathlon", poste: "Stage Assistant RH", statut: "ENVOYEE", thread_ids: "", domaine_expediteur: ""};
const candB = {id: "B", entreprise: "Decathlon", poste: "Alternance Vendeur", statut: "ENVOYEE", thread_ids: "", domaine_expediteur: ""};
test("même conversation : rattachement sûr", () => {
    const r = g("rapprocher_")({thread_id: "t1", entreprise: "Decathlon"}, [Object.assign({}, candA, {thread_ids: "t0,t1"}), candB], maintenant);
    assert.strictEqual(r.candidature_id, "A");
});
test("deux candidatures chez la même entreprise sans autre indice : pas de choix arbitraire", () => {
    const r = g("rapprocher_")({entreprise: "Decathlon"}, [candA, candB], maintenant);
    assert.strictEqual(r.candidature_id, null);
    assert.strictEqual(r.candidats.length, 2);
});
test("entreprise + poste proche : rattachement sûr (3 + 2 = 5, écart 2)", () => {
    const r = g("rapprocher_")({entreprise: "DECATHLON SAS", poste: "Assistant RH (stage)"}, [candA, candB], maintenant);
    assert.strictEqual(r.candidature_id, "A");
});
test("domaine appris : rattachement sûr", () => {
    const r = g("rapprocher_")({domaine: "decathlon.teamtailor-mail.com", entreprise: "Decathlon"},
        [Object.assign({}, candA, {domaine_expediteur: "decathlon.teamtailor-mail.com"}), candB], maintenant);
    assert.strictEqual(r.candidature_id, "A");
});
test("inclusion courte (< 4 caractères) ignorée ; candidature close depuis > 30 jours pénalisée", () => {
    const s = g("scoreRapprochement_");
    assert.strictEqual(s({entreprise: "Axa"}, {entreprise: "Axa Banque"}, maintenant).score, 0);
    assert.strictEqual(s({entreprise: "Kalia"}, {entreprise: "Kalia Santé"}, maintenant).score, 1);
    const close = {entreprise: "Acme", statut: "REFUS", date_derniere_activite: new Date(2026, 9, 1)};
    assert.strictEqual(s({entreprise: "Acme"}, close, maintenant).score, 0);
});
test("aucun candidat : null et liste vide", () => {
    const r = g("rapprocher_")({entreprise: "Inconnue"}, [candA], maintenant);
    assert.strictEqual(r.candidature_id, null);
    assert.strictEqual(r.candidats.length, 0);
});

/* --------------------------------------------------------------------------
 * 9. Requêtes Gmail
 * ------------------------------------------------------------------------ */
section("pipeline/gmailCollect.js (requêtes)");
test("requêtes Suivi : A sans exclusion de catégorie, B avec exclusions ; JT/vu exclu", () => {
    const r = g("requetesSuivi_")({domainesConnus: ["acme.fr"], sourcesNewsletters: ["alert@indeed.com"], domainesIgnores: ["spam.fr"]}, "after:1700000000");
    assert.ok(r.A.indexOf("after:1700000000") === 0);
    assert.ok(/from:\(workday OR .*acme\.fr\)/.test(r.A), r.A);
    assert.ok(r.A.indexOf("category") === -1);
    assert.ok(r.A.indexOf("-label:JT/vu") !== -1);
    assert.ok(r.B.indexOf("-category:promotions -category:social") !== -1);
    assert.ok(r.B.indexOf("-from:(alert@indeed.com OR spam.fr)") !== -1, r.B);
    assert.ok(r.B.indexOf("-from:me") !== -1);
});
test("requêtes en mode échantillons : sans exclusion JT/vu", () => {
    const r = g("requetesSuivi_")({}, "newer_than:30d", false);
    assert.ok(r.A.indexOf("JT/vu") === -1 && r.B.indexOf("JT/vu") === -1);
    assert.ok(r.B.indexOf("-from:(") === -1, "pas d'exclusion vide");
});
test("requête Offres vide sans source", () => {
    assert.strictEqual(g("requeteOffres_")({sourcesNewsletters: []}, "after:1"), "");
    assert.strictEqual(g("requeteOffres_")({sourcesNewsletters: ["a@b.fr"]}, "after:1"), "after:1 from:(a@b.fr) -label:JT/vu");
});

/* --------------------------------------------------------------------------
 * 10. Fixtures : entonnoir complet sans IA + critères d'acceptation phase 2
 * ------------------------------------------------------------------------ */
section("Fixtures (entonnoir N1 → N3)");
const DIR_FIXTURES = path.join(__dirname, "fixtures");
const fixtures = fs.readdirSync(DIR_FIXTURES).filter(f => f.endsWith(".json")).sort()
    .flatMap(f => JSON.parse(fs.readFileSync(path.join(DIR_FIXTURES, f), "utf8")).map(x => Object.assign({fichier: f}, x)));
const analyser = g("analyserMessage_");
const compact = s => g("normaliserTexte_")(s).replace(/\s/g, "");
const bilan = {pertinents: 0, resolusSansIA: 0, evidents: 0, evidentsEcartes: 0, n4: 0};
const tableau = [];

fixtures.forEach(fx => {
    const r = analyser({de: fx.de, sujet: fx.sujet, corps: fx.corps || "", html: fx.html || ""}, fx.ctx || {});
    const a = fx.attendu;
    const pertinent = a.categorie !== "NON_PERTINENT";
    if (r.niveau === "N4") bilan.n4++;
    tableau.push(`${fx.id.padEnd(30)} ${r.niveau} ${r.decision.padEnd(11)} score ${String(r.score).padStart(3)}  ${(r.categorie || "-").padEnd(16)} ${r.entreprise || ""}`);
    test(`${fx.id} (${a.categorie})`, () => {
        if (pertinent) {
            bilan.pertinents++;
            assert.notStrictEqual(r.decision, "IGNORE", "mail pertinent écarté sans IA : " + r.motifs.join(" ; "));
            if (r.niveau === "N3") {
                assert.strictEqual(r.categorie, a.categorie, "mauvaise catégorie sans IA : " + r.motifs.join(" ; "));
                if (a.entreprise) assert.strictEqual(compact(r.entreprise), compact(a.entreprise), "entreprise");
                if (a.poste) assert.strictEqual(r.poste, a.poste, "poste");
                assert.strictEqual(r.confiance, 0.8);
                assert.ok(r.preuve && r.preuve.split(" ").length <= 21, "preuve courte attendue");
                bilan.resolusSansIA++;
            }
        } else if (a.evident) {
            bilan.evidents++;
            assert.strictEqual(r.decision, "IGNORE", `non pertinent évident non écarté (${r.niveau}, score ${r.score}) : ${r.motifs.join(" ; ")}`);
            assert.ok(r.niveau === "N1" || r.niveau === "N2");
            bilan.evidentsEcartes++;
        }
        if (a.niveau) assert.strictEqual(r.niveau, a.niveau, "niveau de sortie : " + r.motifs.join(" ; "));
        assert.ok(r.texte.length <= 1202 || r.decision === "IGNORE", "texte pour l'IA ≤ 1 200 caractères");
    });
});

test(`critère : ≥ 40 % des mails pertinents résolus sans IA`, () => {
    const pct = Math.round(100 * bilan.resolusSansIA / bilan.pertinents);
    console.log(`      → ${bilan.resolusSansIA}/${bilan.pertinents} = ${pct} %`);
    assert.ok(pct >= 40);
});
test(`critère : 100 % des non pertinents évidents écartés sans IA`, () => {
    console.log(`      → ${bilan.evidentsEcartes}/${bilan.evidents}`);
    assert.strictEqual(bilan.evidentsEcartes, bilan.evidents);
});
test("au moins 25 fixtures (5 AR, 5 refus, 4 entretiens, 2 offres, 2 actions, 7 non pertinents)", () => {
    const n = c => fixtures.filter(f => f.attendu.categorie === c).length;
    assert.ok(fixtures.length >= 25);
    assert.ok(n("ACCUSE_RECEPTION") >= 5 && n("REFUS") >= 5 && n("ENTRETIEN") >= 4 && n("OFFRE") >= 2 && n("ACTION_REQUISE") >= 2 && n("NON_PERTINENT") >= 7);
});
console.log("\n  Sortie de l'entonnoir par fixture :\n  " + tableau.join("\n  "));

console.log(`\n${reussis} réussi(s), ${echecs} échec(s)`);
process.exit(echecs ? 1 : 0);
