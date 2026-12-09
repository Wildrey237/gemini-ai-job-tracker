/**
 * NETTOYAGE — transforme un corps de mail en texte court et utile (fonctions pures).
 * Appliqué avant le score (N2) et avant tout envoi à Gemini (N4).
 *
 *  1. HTML -> texte si le texte brut est absent ou trop court
 *  2. coupe les citations (« Le ... a écrit : », « On ... wrote: », lignes « > »)
 *  3. coupe signatures et pieds de mail (garde 2 lignes après « Cordialement » : souvent le nom de l'entreprise)
 *  4. remplace chaque URL par [L1], [L2]... (table de correspondance gardée côté code)
 *  5. compacte les espaces puis tronque (1 200 caractères par défaut, début conservé)
 */

const JT_TAILLE_MAX_TEXTE = 1200;

const JT_ENTITES_HTML = {
    nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
    laquo: "«", raquo: "»", hellip: "…", ndash: "–", mdash: "—", euro: "€", copy: "©", reg: "®", middot: "·", bull: "•",
    eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", auml: "ä", ccedil: "ç",
    icirc: "î", iuml: "ï", ocirc: "ô", ouml: "ö", ugrave: "ù", ucirc: "û", uuml: "ü", oelig: "œ",
    Eacute: "É", Egrave: "È", Agrave: "À", Ccedil: "Ç"
};

/** Décode les entités HTML courantes (&eacute; &#233; &#xE9;). */
function decoderEntites_(t) {
    return String(t)
        .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(parseInt(n, 10)))
        .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCharCode(parseInt(n, 16)))
        .replace(/&([a-z]+);/gi, (m, n) => (JT_ENTITES_HTML[n] !== undefined ? JT_ENTITES_HTML[n] : m));
}

/** HTML -> texte. Les liens deviennent « texte url » pour que l'URL survive. */
function htmlVersTexte_(html) {
    if (!html) return "";
    return decoderEntites_(String(html)
        .replace(/<(style|script|head|title)[^>]*>[\s\S]*?<\/\1>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<a\s[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, url, txt) => {
            const t = txt.replace(/<[^>]+>/g, " ").trim();
            return /^https?:/i.test(url) ? ` ${t} ${url} ` : ` ${t} `;
        })
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|tr|li|h[1-6]|table|section|article|blockquote)>/gi, "\n")
        .replace(/<(p|div|tr|li|h[1-6]|table)[\s>]/gi, m => "\n" + m)
        .replace(/<[^>]+>/g, " "));
}

/** Position de la première citation (réponse précédente) dans le texte, ou -1. */
function debutCitation_(t) {
    const motifs = [
        /^[ \t]*Le [^\n]{3,200}(?:\n[^\n]{0,200})?a [ée]crit ?:/m,
        /^[ \t]*On [^\n]{3,200}(?:\n[^\n]{0,200})?wrote ?:/m,
        /^[ \t]*-{2,}[ \t]*(?:Original Message|Message d'origine|Message original)[ \t]*-{2,}/mi,
        /^[ \t]*De ?:[^\n]*\n(?:[^\n]*\n){0,3}?[ \t]*Envoy[ée] ?:/m,
        /^[ \t]*From ?:[^\n]*\n(?:[^\n]*\n){0,3}?[ \t]*Sent ?:/m
    ];
    let min = -1;
    motifs.forEach(re => {
        const m = re.exec(t);
        if (m && (min === -1 || m.index < min)) min = m.index;
    });
    return min;
}

function couperCitations_(t) {
    const i = debutCitation_(t);
    const coupe = i === -1 ? t : t.substring(0, i);
    return coupe.split("\n").filter(l => !/^\s*>/.test(l)).join("\n");
}

/**
 * Coupe signatures et pieds de mail.
 * Formule de politesse : on garde la ligne + les 2 lignes non vides suivantes (nom, entreprise).
 */
function couperSignature_(t) {
    let fin = t.length;
    const pieds = [
        /^[ \t]*--[ \t]*$/m,
        /^[^\n]*(?:se d[ée]sinscrire|d[ée]sabonner|d[ée]sinscription|unsubscribe|ce (?:message|courriel|mail|e-mail)(?: \(?et ses pi[èe]ces jointes\)?)? (?:est|sont|peut)|this (?:e-?mail|message) was sent|confidentiality notice|politique de confidentialit[ée]|privacy policy|you are receiving this|vous recevez ce (?:message|mail|courriel))/im
    ];
    pieds.forEach(re => {
        const m = re.exec(t);
        if (m && m.index < fin) fin = m.index;
    });
    const politesse = /^[ \t]*(?:bien )?(?:cordialement|bien [àa] (?:vous|toi)|sinc[èe]res salutations|best regards|kind regards|warm regards|regards|best wishes|sincerely)\b[^\n]*$/im.exec(t);
    if (politesse && politesse.index < fin) {
        let pos = politesse.index + politesse[0].length;
        let gardees = 0;
        const reste = t.substring(pos).split("\n");
        let consomme = 0;
        for (let i = 0; i < reste.length && gardees < 2; i++) {
            consomme += reste[i].length + 1;
            if (i > 0 && reste[i].trim()) gardees++;
        }
        fin = Math.min(fin, pos + consomme);
    }
    return t.substring(0, fin);
}

/**
 * Remplace les URL par [L1], [L2]... Une même URL garde le même identifiant.
 * Renvoie {texte, liens: {L1: "https://..."}}.
 */
/** Mots révélateurs dans une URL (ex. LinkedIn « …application_rejected… ») : indice pour le tri et l'IA. */
const JT_INDICES_LIENS = /(rejected|reject|interview|offer|assessment)/i;

function remplacerUrls_(t) {
    const liens = {};
    const parUrl = {};
    const indices = [];
    let n = 0;
    const texte = t
        .replace(/<(https?:\/\/[^>\s]+)>/gi, " $1 ")
        .replace(/https?:\/\/[^\s<>"'()\[\]]+/gi, url => {
            let propre = url;
            let suffixe = "";
            const fin = propre.match(/[.,;:!?]+$/);
            if (fin) {
                suffixe = fin[0];
                propre = propre.substring(0, propre.length - suffixe.length);
            }
            if (!parUrl[propre]) {
                n++;
                parUrl[propre] = "L" + n;
                liens["L" + n] = propre;
                const ind = JT_INDICES_LIENS.exec(propre);
                if (ind) indices.push({lien: "L" + n, mot: /^reject/i.test(ind[1]) ? "rejected" : ind[1].toLowerCase()});
            }
            return "[" + parUrl[propre] + "]" + suffixe;
        });
    return {texte: texte, liens: liens, indices: indices};
}

/** « [indice lien L2 : rejected] » (3 au maximum), ajoutés en fin de texte. */
function texteIndicesLiens_(indices) {
    return (indices || []).slice(0, 3).map(i => "[indice lien " + i.lien + " : " + i.mot + "]").join(" ");
}

/** Espaces et lignes vides compactés. */
function compacter_(t) {
    return t.replace(/\r\n?/g, "\n")
        .replace(/[   \t ]+/g, " ")
        .replace(/[​-‍﻿]/g, "")
        .split("\n").map(l => l.trim()).join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** Tronque au dernier espace avant max (début conservé). */
function tronquer_(t, max) {
    if (t.length <= max) return t;
    const coupe = t.substring(0, max);
    const dernierEspace = coupe.lastIndexOf(" ");
    return (dernierEspace > max * 0.8 ? coupe.substring(0, dernierEspace) : coupe).trim() + " …";
}

/**
 * Nettoyage complet d'un corps de mail.
 * plain : getPlainBody(), html : getBody() (utilisé seulement si plain < 100 caractères).
 * Renvoie {texte, liens}.
 */
function nettoyerCorps_(plain, html, max) {
    let t = plain || "";
    if (t.trim().length < 100 && html) t = htmlVersTexte_(html);
    // Certains outils (SmartRecruiters, Sia…) laissent des entités HTML dans le texte brut (« au&nbsp;regret »).
    else if (/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(t)) t = decoderEntites_(t);
    t = compacter_(t);
    t = couperCitations_(t);
    t = couperSignature_(t);
    const u = remplacerUrls_(t);
    // Indices tirés des liens, ajoutés à la fin SANS dépasser la taille maximale (place réservée).
    const indices = texteIndicesLiens_(u.indices);
    const taille = (max || JT_TAILLE_MAX_TEXTE) - (indices ? indices.length + 1 : 0);
    const texte = tronquer_(compacter_(u.texte), taille) + (indices ? "\n" + indices : "");
    return {texte: texte, liens: u.liens, indices: u.indices};
}

/* ---------------------------------------------------------------------------
 * ANONYMISATION (onglet Echantillons)
 * Heuristique : à relire avant tout partage.
 * ------------------------------------------------------------------------- */

const JT_MOTS_NON_NOMS = ["madame", "monsieur", "mme", "mlle", "mr", "ms", "mrs", "m", "a", "à", "tous", "toutes", "all", "team",
    "equipe", "équipe", "there", "everyone", "candidat", "candidate", "et", "the"];

const JT_MOTS_ORGANISATION = /(?<![\p{L}\p{N}])(talents?|recrutement|recruitment|recruiting|careers?|carri[èe]res?|jobs?|emplois?|rh|hr|team|[ée]quipe|service|people|hiring|noreply|no-reply|notifications?|group|groupe|sas|inc|ltd|gmbh|via)(?![\p{L}\p{N}])/iu;

/** "Marie Dupont" -> true ; "Talents Decathlon" -> false. */
function ressembleNomPersonne_(nom) {
    const n = String(nom || "").trim();
    if (!n || JT_MOTS_ORGANISATION.test(n)) return false;
    return /^[A-ZÀ-Ý][a-zà-ÿ'’-]+(?:\s+(?:[A-ZÀ-Ý][a-zà-ÿ'’-]+|[A-ZÀ-Ý]{2,}|[A-Z]\.)){1,2}$/.test(n);
}

function echapperRegex_(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Anonymise un texte : e-mails, téléphones, noms connus (prénom de l'utilisatrice, parties de son e-mail,
 * nom de l'expéditeur), nom après une salutation, lignes « Prénom Nom » après une formule de politesse.
 */
function anonymiser_(texte, nomsConnus) {
    let t = String(texte || "");
    t = t.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, "[email]");
    t = t.replace(/(?:\+|00)\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}/g, "[tel]");
    t = t.replace(/\b0[1-9](?:[\s.-]?\d{2}){4}\b/g, "[tel]");
    (nomsConnus || []).forEach(nom => {
        const n = String(nom || "").trim();
        if (n.length < 3) return;
        t = t.replace(new RegExp("(^|[^\\p{L}])" + echapperRegex_(n) + "(?![\\p{L}])", "giu"), "$1[nom]");
    });
    // Salutation suivie d'un ou deux mots en majuscule : « Bonjour Marie », « Dear John Smith »
    t = t.replace(/\b(Bonjour|Bonsoir|Hello|Hi|Hey|Dear|Cher|Chère|Salut|Madame|Monsieur)(\s+)([A-ZÀ-Ý][\p{L}'’-]+)(\s+[A-ZÀ-Ý][\p{L}'’-]+)?/gu,
        (m, salut, esp, nom1, nom2) => (JT_MOTS_NON_NOMS.indexOf(nom1.toLowerCase()) !== -1 ? m : salut + esp + "[nom]"));
    // Lignes « Prénom Nom » isolées (signatures)
    t = t.split("\n").map(l => (ressembleNomPersonne_(l.trim()) ? "[nom]" : l)).join("\n");
    return t;
}

/** Expéditeur anonymisé : nom de personne -> [nom], partie locale -> ***, domaine conservé (utile au tri). */
function anonymiserExpediteur_(de) {
    const adresse = (String(de || "").match(/<([^>]+)>/) || [null, String(de || "")])[1].trim();
    const domaine = extraireDomaine_(adresse);
    let nom = nomAffichage_(de);
    const via = nom.match(/\s+via\s+(.+)$/i);
    const base = via ? nom.substring(0, via.index) : nom;
    if (ressembleNomPersonne_(base)) nom = "[nom]" + (via ? " via " + via[1] : "");
    const local = adresse.split("@")[0] || "";
    const localGenerique = /(reply|repondre|notification|alert)/i.test(local) ||
        /^(jobs?|careers?|recrutement|recruiting|rh|hr|talents?|candidates?|hello|contact|info|team|apply|hire|people)\b/i.test(local);
    const adresseAnon = domaine ? (localGenerique ? local : "***") + "@" + domaine : "";
    return nom ? `${nom} <${adresseAnon}>` : adresseAnon;
}

if (typeof module !== "undefined") {
    module.exports = {
        decoderEntites_, htmlVersTexte_, couperCitations_, couperSignature_, remplacerUrls_,
        compacter_, tronquer_, nettoyerCorps_, anonymiser_, anonymiserExpediteur_, ressembleNomPersonne_
    };
}
