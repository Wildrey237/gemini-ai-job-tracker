/**
 * OUTILS — fonctions pures, sans aucun service Google.
 * Testables dans Node (voir tests/run-tests.js).
 *
 * Convention du projet : toute fonction qui ne doit PAS être appelable
 * depuis le navigateur (google.script.run) se termine par "_".
 */

/**
 * Normalise un texte pour comparaison : minuscules, sans accents,
 * sans formes juridiques ni préfixes de réponse, sans ponctuation.
 * Les mots retirés le sont uniquement en mots entiers
 * ("Groupama" reste "groupama", "Teamtailor" reste "teamtailor").
 */
function normaliserTexte_(t) {
    if (t === null || t === undefined) return "";
    return t.toString().toLowerCase()
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/\b(re|fwd|tr|fw)\s*:/g, " ")
        .replace(/[^a-z0-9\s]/g, " ")
        .replace(/\b(hiring team|team|group|groupe|sas|sasu|sa|inc|corp|ltd|llc|gmbh|sarl|eurl)\b/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Extrait le domaine d'une adresse ("Talents X <no-reply@x.teamtailor-mail.com>" -> "x.teamtailor-mail.com").
 */
function extraireDomaine_(adresse) {
    if (!adresse) return "";
    const m = adresse.toString().toLowerCase().match(/@([a-z0-9.-]+)/);
    return m ? m[1].replace(/\.$/, "") : "";
}

/**
 * Domaine "racine" : les deux derniers segments (gère .co.uk / .com.fr simplement).
 */
function domaineRacine_(domaine) {
    if (!domaine) return "";
    const p = domaine.split(".");
    if (p.length <= 2) return domaine;
    const avantDernier = p[p.length - 2];
    if (["co", "com", "gouv", "org", "ac"].indexOf(avantDernier) !== -1 && p.length >= 3) {
        return p.slice(-3).join(".");
    }
    return p.slice(-2).join(".");
}

/** Nom d'affichage d'un expéditeur ("Talents Decathlon <no-reply@...>" -> "Talents Decathlon"). */
function nomAffichage_(adresse) {
    if (!adresse) return "";
    const m = adresse.toString().match(/^\s*"?([^"<]*?)"?\s*</);
    return m ? m[1].trim() : "";
}

/** Découpe une liste saisie librement ("a, b; c\nd") en tableau propre et sans doublon. */
function decouperListe_(valeur) {
    if (Array.isArray(valeur)) return valeur.map(v => String(v).trim()).filter(Boolean);
    if (valeur === null || valeur === undefined) return [];
    const vus = {};
    return String(valeur).split(/[,;\n]/).map(s => s.trim()).filter(s => {
        if (!s) return false;
        const k = s.toLowerCase();
        if (vus[k]) return false;
        vus[k] = true;
        return true;
    });
}

/** Clé de dédoublonnage d'une offre : entreprise|poste normalisés. */
function cleOffre_(entreprise, poste) {
    return normaliserTexte_(entreprise) + "|" + normaliserTexte_(poste);
}

/** Petit hash entier stable (djb2) — sert à décaler les horaires des déclencheurs. */
function hashTexte_(texte) {
    let h = 5381;
    const s = String(texte || "");
    for (let i = 0; i < s.length; i++) {
        h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    }
    return Math.abs(h);
}

/** true pour un objet Date valide (fonctionne aussi pour une Date venant d'un autre contexte). */
function estDate_(v) {
    return Object.prototype.toString.call(v) === "[object Date]" && !isNaN(v.getTime());
}

/**
 * Erreur PRÉVISIBLE (saisie invalide, état incompatible, prérequis manquant…) : message affiché tel quel
 * à l'utilisatrice, jamais journalisée comme une erreur (Erreur = Oui est réservé aux vraies exceptions).
 */
function erreurUtilisateur_(message, code) {
    const e = new Error(message);
    e.code = code || "SAISIE";
    e.attendue = true;
    return e;
}

/** Préfixe des données créées par les tests depuis l'éditeur (test_api_*). */
const JT_MARQUE_TEST = "[TEST]";

/** Ligne de test ? (entreprise commençant par « [TEST] ») */
function estDonneeTest_(o) {
    return !!o && String(o.entreprise || "").trim().indexOf(JT_MARQUE_TEST) === 0;
}

/** Liste sans les données de test : Accueil, Stats, relances et rappels ne les comptent jamais. */
function sansDonneesTest_(liste) {
    return (liste || []).filter(o => !estDonneeTest_(o));
}

/**
 * Chronomètre par étape : c.etape("gmail") clôt l'étape en cours sous ce nom ; c.texte() -> « Gmail 2,1 s · IA 3 s ».
 */
function creerChrono_() {
    let t = Date.now();
    const durees = {};
    return {
        etape: nom => {
            const n = Date.now();
            durees[nom] = (durees[nom] || 0) + (n - t);
            t = n;
        },
        durees: () => {
            const res = {};
            Object.keys(durees).forEach(k => { res[k] = Math.round(durees[k] / 100) / 10; });
            return res;
        },
        texte: () => Object.keys(durees).map(k => `${k} ${String(Math.round(durees[k] / 100) / 10).replace(".", ",")} s`).join(" · ")
    };
}

/** Lit un JSON sans planter. */
function jsonSur_(texte, defaut) {
    if (texte === null || texte === undefined || texte === "") return defaut;
    if (typeof texte !== "string") return texte;
    try {
        return JSON.parse(texte);
    } catch (e) {
        return defaut;
    }
}

if (typeof module !== "undefined") {
    module.exports = {creerChrono_, erreurUtilisateur_, estDonneeTest_, sansDonneesTest_, normaliserTexte_, extraireDomaine_, domaineRacine_, nomAffichage_, decouperListe_, cleOffre_, hashTexte_, estDate_, jsonSur_};
}
