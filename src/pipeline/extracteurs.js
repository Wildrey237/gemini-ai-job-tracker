/**
 * EXTRACTEURS — niveau N3 : entreprise / poste sans IA (fonctions pures).
 *
 * Ordre : sujet type > nom d'affichage de l'expéditeur > domaine de l'expéditeur.
 * Si la catégorie est sûre (N2) ET l'entreprise est trouvée, la proposition est créée sans appel IA.
 */

/** Noms de plateformes : jamais un employeur. */
const JT_PLATEFORMES = [
    "workday", "linkedin", "indeed", "indeed apply", "welcome to the jungle", "wttj", "hellowork", "greenhouse", "lever",
    "smartrecruiters", "teamtailor", "jobteaser", "recruitee", "workable", "ashby", "icims", "taleo", "successfactors",
    "jobvite", "jazzhr", "personio", "flatchr", "beetween", "digitalrecruiters", "talentsoft", "cornerstone", "glassdoor",
    "monster", "apec", "recruitmail", "side", "sidetemp", "staffmatch", "maki", "makipeople", "medallia", "hirevue", "codingame", "assessfirst", "france travail", "pole emploi", "meteojob", "cadremploi", "jobijoba", "staffme", "studentjob",
    "google", "gmail", "outlook", "no reply", "noreply", "ne pas repondre"
];

/** Webmails : le domaine ne dit rien de l'employeur. */
const JT_WEBMAILS = ["gmail.com", "googlemail.com", "outlook.com", "outlook.fr", "hotmail.com", "hotmail.fr", "live.com", "live.fr",
    "yahoo.com", "yahoo.fr", "icloud.com", "me.com", "orange.fr", "wanadoo.fr", "free.fr", "laposte.net", "sfr.fr", "protonmail.com", "proton.me", "gmx.fr", "gmx.com"];

/** Mots génériques retirés d'un nom d'affichage (« Talents Decathlon » -> « Decathlon »). */
const JT_MOTS_GENERIQUES_EXPEDITEUR = /(?<![\p{L}\p{N}])(talent acquisition|acquisition de talents|talents?|recrutement|recruitment|recruiting|recruiter|careers?|carri[èe]res?|jobs?|emplois?|rh|hr|human resources|ressources humaines|team|l'[ée]quipe|[ée]quipe|service|people|hiring|ne pas r[ée]pondre|do not reply|no[- ]?reply|noreply|notifications?|candidatures?|applications?|the)(?![\p{L}\p{N}])/giu;

/** Premiers segments de sous-domaine sans valeur (mail.acme.com -> on prend acme). */
const JT_SEGMENTS_GENERIQUES = ["mail", "email", "e", "em", "mg", "jobs", "job", "careers", "career", "hire", "app", "apps", "notifications",
    "notification", "no-reply", "noreply", "news", "info", "rh", "hr", "recrutement", "talent", "talents", "www", "eu", "us", "fr", "send", "bounce", "reply"];

/** Le nom correspond-il à une plateforme (exact ou préfixe) ? */
function estPlateforme_(nom) {
    const n = normaliserTexte_(nom);
    if (!n) return true;
    return JT_PLATEFORMES.some(p => n === p || n.indexOf(p + " ") === 0);
}

/** Met une majuscule au début de chaque segment (« decathlon » -> « Decathlon »), sans toucher au reste. */
function capitaliser_(s) {
    return String(s).replace(/(^|[\s-])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
}

/** Nettoie une entreprise extraite ; null si vide, trop longue ou plateforme. */
function nettoyerEntreprise_(s) {
    if (!s) return null;
    let e = String(s).replace(/^["'«“\s]+|["'»”\s!.,:;|–-]+$/g, "").replace(/\s+/g, " ").trim();
    e = e.replace(/\s*\((?:via|par) [^)]*\)$/i, "").trim();
    e = e.replace(/\s*\([A-Z0-9_-]{3,}\)$/, "").trim();          // « MH HERBLAY (MH8942) »
    e = e.replace(/^(?:du |le )?groupe\s+/i, "").trim();            // « groupe Société Générale »
    if (e.length < 2 || e.length > 60) return null;
    if (estPlateforme_(e)) return null;
    return e;
}

/** Nettoie un intitulé de poste extrait. */
function nettoyerPoste_(s) {
    if (!s) return null;
    const p = String(s).replace(/^["'«“\s:–-]+|["'»”\s!.,:;|–-]+$/g, "").replace(/\s+/g, " ").trim();
    if (p.length < 2 || p.length > 120) return null;
    return p;
}

/** Retire « Re: », « Fwd: », « TR: » et un prénom en tête (« Wilfried, your application… »). */
function sujetSansPrefixe_(sujet) {
    let s = String(sujet || "").trim();
    let avant;
    do {
        avant = s;
        s = s.replace(/^(re|fwd?|tr|aw|wg)\s*:\s*/i, "").trim();
    } while (s !== avant);
    return s.replace(/^[A-ZÀ-Ý][\p{L}'’-]+,\s+(?=[a-zà-ÿ])/u, "");
}

/** « le poste de… », « l'offre… » : ce n'est pas une entreprise. */
function commenceParArticlePoste_(s) {
    return /^(le |la |les |l['’]|un |une |votre |the |a |an )/i.test(String(s || "").trim());
}

/**
 * Sujets types. Renvoie {entreprise, poste, categorie?, motif} (champs null si absents) ou null.
 * categorie n'est fixée que pour les notifications sans ambiguïté (LinkedIn « candidature envoyée »).
 */
function extraireDepuisSujet_(sujet, de) {
    const s = sujetSansPrefixe_(sujet);
    let m;
    const linkedin = /@linkedin\.com>?$/i.test(String(de || "").trim()) || /linkedin/i.test(String(de || ""));

    // Notifications LinkedIn : « Your application was sent to Acme » / « Votre candidature a été envoyée à Acme »
    if (linkedin) {
        m = s.match(/your application was sent to\s+(.+?)\s*$/i) || s.match(/votre candidature a (?:bien )?[ée]t[ée] envoy[ée]e (?:à|a|chez)\s+(.+?)\s*$/i);
        if (m) return {entreprise: nettoyerEntreprise_(m[1]), poste: null, categorie: "ACCUSE_RECEPTION", motif: "sujet:linkedin_envoyee"};
    }

    // « Votre candidature au poste de {poste} chez {entreprise} »
    m = s.match(/votre candidature (?:au poste|pour le poste|pour l['’]offre|[àa] l['’]offre|pour l['’]emploi|pour)\s+(?:de |d['’]|:\s*)?(.+?)\s+(?:chez|au sein (?:de|du|des)|at|@)\s+(.+?)\s*$/i);
    if (m) return {poste: nettoyerPoste_(m[1]), entreprise: nettoyerEntreprise_(m[2]), motif: "sujet:votre_candidature_poste_chez"};

    // « Your application to/for {poste} at {entreprise} »
    m = s.match(/your application (?:to|for) (?:the )?(.+?)\s+(?:position\s+|role\s+|job\s+)?at\s+(.+?)\s*$/i);
    if (m) return {poste: nettoyerPoste_(m[1]), entreprise: nettoyerEntreprise_(m[2]), motif: "sujet:your_application_at"};

    // « Votre candidature chez {entreprise} »
    m = s.match(/votre candidature (?:chez|au sein (?:de|du|des)|à|a(?= l['’])|pour)\s+(.+?)\s*$/i);
    if (m && !commenceParArticlePoste_(m[1])) {
        const ent = nettoyerEntreprise_(m[1]);
        if (ent && contratDepuisTexte_(ent) === "AUTRE") return {entreprise: ent, poste: null, motif: "sujet:votre_candidature_chez"};
    }

    // « Votre candidature au poste de {poste} » (poste seul)
    m = s.match(/votre candidature (?:au poste|pour le poste|pour l['’]offre|[àa] l['’]offre)\s+(?:de |d['’]|:\s*)?(.+?)\s*$/i);
    if (m) return {poste: nettoyerPoste_(m[1]), entreprise: null, motif: "sujet:votre_candidature_poste"};

    // « Votre candidature - {poste} »
    m = s.match(/^votre candidature\s*[:\-–|]\s*(.+?)\s*$/i);
    if (m) return {poste: nettoyerPoste_(m[1]), entreprise: null, motif: "sujet:votre_candidature_tiret_poste"};

    // « Candidature {poste} - {entreprise} »
    m = s.match(/^candidature\s*[:\-–]?\s*(.+?)\s+[-–|]\s+(.+?)\s*$/i);
    if (m) return {poste: nettoyerPoste_(m[1]), entreprise: nettoyerEntreprise_(m[2]), motif: "sujet:candidature_poste_entreprise"};

    // « {entreprise} : votre candidature » (si le morceau ressemble à un poste, c'est un poste)
    m = s.match(/^(.+?)\s*[:\-–|]\s*(?:votre candidature|your application)\b/i);
    if (m) {
        if (contratDepuisTexte_(m[1]) !== "AUTRE") return {poste: nettoyerPoste_(m[1]), entreprise: null, motif: "sujet:poste_votre_candidature"};
        return {entreprise: nettoyerEntreprise_(m[1]), poste: null, motif: "sujet:entreprise_votre_candidature"};
    }

    // « Thank you for applying to {entreprise} »
    m = s.match(/thank(?:s| you) for (?:your )?(?:applying|application|interest)\s+(?:to|at|with|in)\s+(.+?)(?:,\s*[A-ZÀ-Ý][\p{L}'’-]+)?\s*[!.]?\s*$/iu);
    if (m && !commenceParArticlePoste_(m[1])) return {entreprise: nettoyerEntreprise_(m[1]), poste: null, motif: "sujet:thank_you_for_applying"};

    // « Merci pour votre candidature chez {entreprise} »
    m = s.match(/merci (?:pour votre candidature|d['’]avoir postul[ée]|pour votre int[ée]r[eê]t)\s+(?:chez|[àa]|au sein de|pour)\s+(.+?)\s*[!.]?\s*$/i);
    if (m && !commenceParArticlePoste_(m[1])) return {entreprise: nettoyerEntreprise_(m[1]), poste: null, motif: "sujet:merci_candidature_chez"};

    // « Votre candidature a été refusée, mission … chez MH HERBLAY (MH8942) »
    m = s.match(/\b(?:candidature|mission|poste|offre)\b.*?\bchez\s+(.+?)\s*$/i);
    if (m) {
        const ent = nettoyerEntreprise_(m[1]);
        if (ent) return {entreprise: ent, poste: null, motif: "sujet:chez_fin"};
    }

    return null;
}

/**
 * Référence d'offre dans un texte (sujet de préférence) : « 26000HPA », « !S_CIBITOIDF26_0073 »,
 * « ID 2026-23480 », « BPCE_ASS02050 », « 123456789010117377 ». Renvoie la référence ou null.
 */
function extraireReference_(t) {
    const s = String(t || "");
    const motifs = [
        /!S_[A-Z0-9_]+/,
        /\bID\s?:?\s?(\d{4}-\d{3,6})\b/i,
        /\b(\d{5}[A-Z]{2,4})\b/,
        /\b([A-Z]{2,}_[A-Z0-9]*\d{3,}[A-Z0-9_]*)\b/,
        /\b(\d{12,})\b/
    ];
    for (let i = 0; i < motifs.length; i++) {
        const m = s.match(motifs[i]);
        if (m) return (m[1] || m[0]).trim();
    }
    return null;
}

/** Retire une référence d'un intitulé de poste (« Data Scientist - 26000HPA » -> « Data Scientist »). */
function posteSansReference_(poste, ref) {
    if (!poste || !ref) return poste;
    const p = String(poste).replace(ref, " ").replace(/\s*[,–-]\s*$/, "").replace(/\s*[,–-]\s*[,–-]\s*/g, " - ").replace(/\s+/g, " ").trim();
    return p.replace(/^[,–-]\s*|\s*[,–-]$/g, "").trim() || poste;
}

/**
 * Entreprise depuis l'expéditeur.
 *  1. nom d'affichage contenant un mot de recrutement (« Talents Decathlon »), d'un seul mot (« Decathlon »)
 *     ou envoyé par un outil de recrutement ;
 *  2. sinon, pour un ATS : sous-domaine (decathlon.teamtailor-mail.com) ou partie locale (acme@myworkday.com) ;
 *  3. sinon, domaine non webmail (careers.decathlon.fr -> Decathlon).
 * Renvoie {entreprise, source} ou null.
 */
function entrepriseDepuisExpediteur_(de) {
    let nom = nomAffichage_(de);
    const via = nom.match(/^(.+?)\s+via\s+(.+)$/i);
    if (via && estPlateforme_(via[2])) nom = via[1];
    nom = nom.replace(/\s*[|–-]\s*(?:no[- ]?reply|ne pas r[ée]pondre)\s*$/i, "")
        .replace(/^\s*(?:no[- ]?reply|do not reply|ne pas r[ée]pondre)\s*[|:–-]\s*/i, "");
    // « Aurélien MONIER - AfterData » : personne puis entreprise
    const personneEntreprise = nom.match(/^(.+?)\s+[-–|]\s+(.+)$/);
    // La partie droite doit contenir un vrai nom une fois les mots génériques retirés :
    // « Kalia Santé - Recrutement » n'est pas « personne - entreprise ».
    const droiteUtile = personneEntreprise && personneEntreprise[2].replace(JT_MOTS_GENERIQUES_EXPEDITEUR, " ").replace(/[|:,–-]+/g, " ").trim();
    if (personneEntreprise && droiteUtile && ressembleNomPersonne_(personneEntreprise[1].trim()) && !ressembleNomPersonne_(personneEntreprise[2].trim())) {
        nom = personneEntreprise[2].trim();
    }
    if (nom) {
        const avaitGenerique = new RegExp(JT_MOTS_GENERIQUES_EXPEDITEUR.source, "iu").test(nom);
        const reste = nom.replace(JT_MOTS_GENERIQUES_EXPEDITEUR, " ")
            .replace(/\b(de|du|des|d'|chez|at|@|&|and|et)\s*$/i, "")
            .replace(/^(\s*(de|du|des|d'|chez|at|@|&|and|et)\b)+/i, "")
            .replace(/[|:,]+/g, " ").replace(/\s+/g, " ").trim();
        const unSeulMot = !/\s/.test(nom.trim());
        // Un outil de recrutement envoie presque toujours au nom de l'employeur (« Hexa Robotics <no-reply@hire.lever.co> »).
        // Sauf LinkedIn : hit-reply@linkedin.com porte souvent le nom d'un·e recruteur·se.
        const atsHorsLinkedin = estAts_(de) && !/@linkedin\.com$/i.test(adresseSeule_(de));
        // SuccessFactors « correspondence… » envoie au nom de la recruteuse, pas de l'employeur.
        const recruteuseAts = /^correspondence/i.test(adresseSeule_(de)) && ressembleNomPersonne_(reste);
        if (reste && !recruteuseAts && (atsHorsLinkedin || ((avaitGenerique || unSeulMot) && !ressembleNomPersonne_(reste)))) {
            const e = nettoyerEntreprise_(reste);
            if (e) return {entreprise: e, source: "nom_affichage"};
        }
    }
    const adresse = adresseSeule_(de);
    const domaine = extraireDomaine_(adresse);
    if (!domaine || JT_WEBMAILS.indexOf(domaine) !== -1) return null;
    // « Orbital Labs <talent@orbitallabs.com> » : le nom d'affichage EST le domaine, on garde sa forme lisible.
    const compacte = s => normaliserTexte_(s).replace(/\s/g, "");
    if (nom && compacte(nom) === compacte(domaineRacine_(domaine).split(".")[0])) {
        const e = nettoyerEntreprise_(nom);
        if (e) return {entreprise: e, source: "nom_affichage_domaine"};
    }
    if (estAts_(de)) {
        const segments = domaine.split(".");
        const premier = segments[0];
        if (segments.length > 2 && JT_SEGMENTS_GENERIQUES.indexOf(premier) === -1 && !/\d/.test(premier) && !Object.keys(JT_ATS_DOMAINES).some(a => premier.indexOf(a) !== -1)) {
            const e = nettoyerEntreprise_(capitaliser_(premier.replace(/-/g, " ")));
            if (e) return {entreprise: e, source: "sous_domaine_ats"};
        }
        const local = adresse.split("@")[0].split("+")[0];   // « axa+email+xyz@talent.icims.eu » -> « axa »
        if (local && !/^(no-?reply|noreply|ne-?pas-?repondre|notifications?|jobs?|careers?|apply|hire|support|info|hello|team|candidates?|talent|recruiting|messages?|mailer|bounce|reply|correspondence)/i.test(local) && /^[a-z][a-z0-9-]{1,30}$/.test(local)) {
            const e = nettoyerEntreprise_(capitaliser_(local.replace(/-/g, " ")));
            if (e) return {entreprise: e, source: "local_ats"};
        }
        return null;
    }
    const racine = domaineRacine_(domaine).split(".")[0];
    const e = nettoyerEntreprise_(capitaliser_(racine.replace(/-/g, " ")));
    return e ? {entreprise: e, source: "domaine"} : null;
}

if (typeof module !== "undefined") {
    module.exports = {
        estPlateforme_, nettoyerEntreprise_, sujetSansPrefixe_, extraireDepuisSujet_, entrepriseDepuisExpediteur_,
        extraireReference_, posteSansReference_
    };
}
