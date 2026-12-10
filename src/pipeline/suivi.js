/**
 * SUIVI — pipeline unique (ex S1 + S2) : chaque mail est classé UNE fois, en une passe.
 *
 *  N0 requêtes Gmail (curseur, JT/vu exclu)  ->  N1-N3 sans IA (triage.js)  ->  N4 Gemini en lots de 5 à 8
 *  -> matching (matching.js) -> propositions dans A_valider (jamais dans Candidatures).
 *
 * Budget : arrêt propre à 4 min 30 ; les mails non traités vont dans REPRISE_SUIVI.
 * Quota : au-delà de APPELS_IA_MAX_JOUR, seuls N0-N3 tournent ; les mails « IA » attendent (REPRISE_SUIVI).
 * DRY_RUN : aucune écriture dans A_valider, aucun label, curseur inchangé ; détail par mail dans les logs
 * et dans l'onglet Echantillons (ce qui sert aussi de mémoire pour ne pas rappeler l'IA sur le même mail).
 */

const JT_CURSEUR_SUIVI = "DERNIER_SCAN_SUIVI";
const JT_PROP_REPRISE_SUIVI = "REPRISE_SUIVI";
const JT_MAX_REPRISE = 250;
const JT_MAX_TENTATIVES_REPRISE = 3;


/** Codes d'erreur IA qui arrêtent l'IA pour toute l'exécution (les autres ne concernent qu'un lot). */
const JT_ERREURS_IA_BLOQUANTES = ["QUOTA_JOUR", "BUDGET", "MODELE_INTROUVABLE", "CLE_ABSENTE", "CLE_INVALIDE", "CLE_REFUSEE", "QUOTA", "INDISPONIBLE", "RESEAU"];

/* ---------------------------------------------------------------------------
 * PARTIE PURE (testée dans Node)
 * ------------------------------------------------------------------------- */

/**
 * Tailles des lots pour n mails : lots de 6 visés, 8 au maximum, répartis équitablement.
 * 8 -> [8] ; 10 -> [5,5] ; 14 -> [7,7] ; 3 -> [3]
 */
function tailleLots_(n, cible, max) {
    const c = cible || JT_TAILLE_LOT_SUIVI;
    const m = max || 8;
    if (n <= 0) return [];
    const k = Math.max(1, Math.round(n / c), Math.ceil(n / m));
    const base = Math.floor(n / k);
    const reste = n % k;
    const tailles = [];
    for (let i = 0; i < k; i++) tailles.push(base + (i < reste ? 1 : 0));
    return tailles;
}

/** Découpe une liste selon tailleLots_. */
function decouperLots_(liste, cible, max) {
    const lots = [];
    let i = 0;
    tailleLots_(liste.length, cible, max).forEach(t => {
        lots.push(liste.slice(i, i + t));
        i += t;
    });
    return lots;
}

/**
 * Un petit lot (moins de JT_LOT_MIN_SUIVI mails) peut-il attendre le passage suivant ?
 * Non s'il contient un mail plus vieux que attenteMaxH (réglage LOT_ATTENTE_MAX_H, 12 h par défaut)
 * ou un indice d'ENTRETIEN / OFFRE (un retard coûte trop cher).
 */
function lotPeutAttendre_(lot, maintenantMs, attenteMaxH) {
    if (lot.length >= JT_LOT_MIN_SUIVI) return false;
    const maxMs = (attenteMaxH === undefined || attenteMaxH === null ? 12 : attenteMaxH) * 3600 * 1000;
    return lot.every(m => {
        const age = maintenantMs - (estDate_(m.date) ? m.date.getTime() : 0);
        const indice = m.analyse && m.analyse.categorie;
        return age < maxMs && indice !== "ENTRETIEN" && indice !== "OFFRE";
    });
}

/** Citation tronquée à n mots. */
function couperMots_(t, n) {
    const mots = String(t || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    return mots.slice(0, n).join(" ") + (mots.length > n ? " …" : "");
}

/**
 * Contrôle et complète un résultat renvoyé par l'IA pour un mail.
 * mail : {de, liens, analyse: {entreprise, poste}}
 * Renvoie null si le résultat est inutilisable.
 * - entreprise = plateforme ou absente -> reprise depuis le sujet / l'expéditeur
 * - lien : uniquement un identifiant L1, L2… du mail, converti en URL par le code (jamais d'URL inventée)
 * - date / heure : formats stricts, sinon null
 */
function normaliserResultatIA_(r, mail) {
    if (!r || JT_ENUMS.CATEGORIE.indexOf(r.categorie) === -1) return null;
    let confiance = Number(r.confiance);
    if (isNaN(confiance)) confiance = 0.5;
    confiance = Math.max(0, Math.min(1, confiance));
    const analyse = mail.analyse || {};
    let entreprise = nettoyerEntreprise_(r.entreprise);
    if (!entreprise) entreprise = analyse.entreprise || (entrepriseDepuisExpediteur_(mail.de) || {}).entreprise || null;
    const poste = nettoyerPoste_(r.poste) || analyse.poste || null;

    let date = null;
    const md = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(r.date_evenement || "").trim());
    if (md && +md[2] >= 1 && +md[2] <= 12 && +md[3] >= 1 && +md[3] <= 31) date = md[0];
    let heure = null;
    const mh = /^([01]?\d|2[0-3])[:h]([0-5]\d)$/.exec(String(r.heure || "").trim());
    if (mh) heure = mh[1].padStart(2, "0") + ":" + mh[2];

    let lien = null;
    const ml = /^\[?\s*(L\d{1,3})\s*\]?$/i.exec(String(r.lien || "").trim());
    if (ml && mail.liens) lien = mail.liens[ml[1].toUpperCase()] || null;

    return {
        categorie: r.categorie,
        confiance: Math.round(confiance * 100) / 100,
        entreprise: entreprise,
        poste: poste,
        lieu: r.lieu ? String(r.lieu).substring(0, 100) : null,
        date_evenement: r.categorie === "ENTRETIEN" ? date : null,
        heure: r.categorie === "ENTRETIEN" ? heure : null,
        lien_offre: lien,
        preuve: couperMots_(r.preuve, 20),
        resume: couperMots_(r.resume, 15),
        // Code d'offre donné par l'IA (prompt v2) : court, avec au moins un chiffre, sinon ignoré.
        reference: /\d/.test(String(r.reference || "")) && String(r.reference).length <= 40 ? String(r.reference).trim() : null
    };
}

/**
 * Faut-il proposer ce résultat ? NON_PERTINENT : non.
 * Confiance < 0,5 : non, SAUF ENTRETIEN et OFFRE (un faux négatif coûte trop cher).
 */
function resultatAProposer_(info) {
    if (!info || info.categorie === "NON_PERTINENT") return false;
    return info.confiance >= 0.5 || info.categorie === "ENTRETIEN" || info.categorie === "OFFRE";
}

/**
 * Construit la proposition (ligne A_valider) d'un mail classé.
 * mail : {id, threadId, de, sujet, date, permalink} ; info : résultat normalisé (IA ou N3)
 *  - ACTION_REQUISE -> type ACTION_REQUISE, rattachée si le matching est sûr
 *  - ACCUSE_RECEPTION -> MISE_A_JOUR si une candidature A_POSTULER correspond avec certitude (à passer
 *    en ENVOYEE) ou si le mail est dans une conversation déjà rattachée ; sinon NOUVELLE (avec les candidats
 *    possibles : l'app peut proposer « c'est en fait celle-ci ? »)
 *  - REFUS / ENTRETIEN / OFFRE -> MISE_A_JOUR, rattachée si sûr, sinon candidature_id vide + 3 candidats
 */
function construireProposition_(mail, info, candidatures, maintenant) {
    // Référence de l'offre : sujet d'abord, puis texte nettoyé (sans URL), puis champ de l'IA.
    const reference = extraireReference_(mail.sujet) || extraireReference_(mail.analyse && mail.analyse.texte) || info.reference || null;
    const poste = posteSansReference_(info.poste, reference);
    const cible = {
        thread_id: mail.threadId,
        domaine: cleExpediteur_(mail.de),
        entreprise: info.entreprise,
        poste: poste,
        reference: reference
    };
    let rap = rapprocher_(cible, candidatures, maintenant);
    let type = "MISE_A_JOUR";
    if (info.categorie === "ACTION_REQUISE") {
        type = "ACTION_REQUISE";
    } else if (info.categorie === "ACCUSE_RECEPTION") {
        const aPostuler = rapprocher_(cible, candidatures.filter(c => c.statut === "A_POSTULER"), maintenant);
        const premier = rap.candidats[0];
        const memeConversation = rap.candidature_id && premier && premier.raisons.indexOf("meme_conversation") !== -1;
        if (aPostuler.candidature_id) {
            rap = {candidature_id: aPostuler.candidature_id, candidats: aPostuler.candidats};
        } else if (!memeConversation) {
            type = "NOUVELLE";
            rap = {candidature_id: null, candidats: rap.candidats};
        }
    }
    return {
        type: type,
        candidature_id: rap.candidature_id || "",
        categorie: info.categorie,
        confiance: info.confiance,
        entreprise: info.entreprise || "",
        poste: poste || "",
        reference: reference || "",
        lieu: info.lieu || "",
        date_evenement: info.date_evenement || "",
        heure_evenement: info.heure || "",
        lien_offre: info.lien_offre || "",
        preuve: info.preuve || "",
        resume: info.resume || "",
        expediteur: mail.de,
        sujet: mail.sujet,
        thread_id: mail.threadId,
        permalink: mail.permalink || "",
        recu_le: mail.date,
        candidats: rap.candidats
    };
}

/** Résultat N3 (sans IA) au même format qu'un résultat IA normalisé. */
function infoDepuisN3_(r) {
    return {
        categorie: r.categorie, confiance: r.confiance, entreprise: r.entreprise, poste: r.poste, lieu: null,
        date_evenement: null, heure: null, lien_offre: null, preuve: r.preuve, resume: "", reference: null
    };
}

/** Ligne de détail (logs DRY_RUN) pour un mail. */
function ligneDetailSuivi_(mail, info) {
    const a = mail.analyse;
    const ia = info && a.niveau === "N4" ? `IA:${info.categorie} (${info.confiance})` : (a.categorie || "-");
    return `${a.niveau} · ${a.decision} · score ${a.score} · ${ia}` +
        (info && info.entreprise ? ` · ${info.entreprise}` : "") +
        ` · « ${String(mail.sujet || "").substring(0, 70)} » · motifs : ${a.motifs.join(" ; ") || "-"}`;
}

/**
 * « 2026-12-09 (mercredi) » : date de réception envoyée à l'IA (ligne RECU_LE), pour compléter l'année
 * d'une date d'entretien. JS natif (sans Utilities / Session) : testable dans Node.
 */
function jourRecu_(d) {
    if (!estDate_(d)) return null;
    const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().substring(0, 10);
    const jours = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
    return iso + " (" + jours[d.getDay()] + ")";
}

/* ---------------------------------------------------------------------------
 * REPRISE (UserProperties)
 * ------------------------------------------------------------------------- */

/** [[messageId, tentatives], …] */
function lireReprise_() {
    const v = jsonSur_(propUtilisateur_(JT_PROP_REPRISE_SUIVI), []);
    return Array.isArray(v) ? v : [];
}

function ecrireReprise_(liste) {
    const vus = {};
    const propre = liste.filter(e => {
        if (!e || !e[0] || vus[e[0]] || e[1] > JT_MAX_TENTATIVES_REPRISE) return false;
        vus[e[0]] = true;
        return true;
    }).slice(-JT_MAX_REPRISE);
    setPropUtilisateur_(JT_PROP_REPRISE_SUIVI, propre.length ? JSON.stringify(propre) : "");
}

/** Messages Gmail de la reprise (ceux qui ont disparu sont oubliés). */
function messagesReprise_(reprise) {
    const res = [];
    reprise.forEach(e => {
        try {
            const m = GmailApp.getMessageById(e[0]);
            if (m) res.push({message: m, thread: m.getThread(), requete: "REPRISE", tentatives: e[1] || 0});
        } catch (err) {
            // Message supprimé ou inaccessible.
        }
    });
    return res;
}

/* ---------------------------------------------------------------------------
 * IA
 * ------------------------------------------------------------------------- */

/**
 * Envoie un lot de mails à Gemini. Renvoie {parId: {mailId: resultatBrut}, appels, arret}.
 * Un id absent de la réponse est retenté SEUL une fois ; s'il manque encore, il est absent du résultat.
 * Si une erreur bloquante survient pendant ces nouveaux essais, les résultats déjà obtenus sont gardés
 * et l'erreur est renvoyée dans "arret" (les mails sans résultat seront alors repris, pas abandonnés).
 * Une erreur sur le PREMIER appel est levée telle quelle.
 */
function appelerLotSuivi_(lot, modele, budget) {
    const parIdIA = {};
    lot.forEach((m, i) => {
        m.idIA = "m" + (i + 1);
        parIdIA[m.idIA] = m;
    });
    const res = {parId: {}, appels: 0, arret: null, version: null};
    const ranger = data => {
        ((data && data.resultats) || []).forEach(r => {
            const m = r && parIdIA[String(r.id)];
            if (m && !res.parId[m.id]) res.parId[m.id] = r;
        });
    };
    const envoyer = mails => {
        res.appels++;
        const p = promptSuivi_(reglage_("PROMPT_VERSION"), reglage_("PRENOM"));
        res.version = p.version;
        const jour = jourRecu_;
        return appelerGemini_({
            modele: modele,
            role: "MODELE_SUIVI",
            systemInstruction: p.instruction,
            contenu: contenuSuivi_(mails.map(m => ({idIA: m.idIA, de: m.de, sujet: m.sujet, texte: m.analyse.texte, recuLe: jour(m.date)}))),
            schema: p.schema,
            maxTokens: jetonsSuivi_(mails.length),
            budget: budget
        });
    };
    ranger(envoyer(lot));
    lot.filter(m => !res.parId[m.id]).forEach(m => {
        if (res.arret) return;
        try {
            ranger(envoyer([m]));
        } catch (e) {
            if (!e.ia) throw e;
            if (JT_ERREURS_IA_BLOQUANTES.indexOf(e.code) !== -1) res.arret = {code: e.code, message: e.message};
        }
    });
    return res;
}

/**
 * Proposition déjà faite à la main (pure) : réponse REFUS / ENTRETIEN / OFFRE rattachée avec certitude à une
 * candidature qui a déjà ce statut. Rien n'est proposé ; l'utilisatrice est prévenue que l'app n'a rien changé.
 * Exception : une invitation à un entretien avec une date pas encore notée reste proposée (nouvelle information).
 * Renvoie la candidature concernée, ou null.
 */
function propositionDejaAJour_(p, candidatures) {
    if (!p || p.type !== "MISE_A_JOUR" || !p.candidature_id || ["REFUS", "ENTRETIEN", "OFFRE"].indexOf(p.categorie) === -1) return null;
    const c = (candidatures || []).find(x => x.id === p.candidature_id);
    if (!c || c.statut !== p.categorie) return null;
    if (p.categorie === "ENTRETIEN" && p.date_evenement) {
        const dates = (Array.isArray(c.historique) ? c.historique : []).map(e => e && e.date_evenement).filter(Boolean);
        if (dates.indexOf(p.date_evenement) === -1) return null;
    }
    return c;
}

/** Libellé court d'une réponse, pour les messages. */
function libelleReponse_(categorie) {
    return {REFUS: "refus", ENTRETIEN: "entretien", OFFRE: "offre"}[categorie] || String(categorie || "").toLowerCase();
}

const JT_PROP_DEJA_A_JOUR = "DEJA_A_JOUR";

/** Mails déjà traités à la main, à signaler sur l'accueil (gardés jusqu'à ce que l'utilisatrice ferme le bandeau). */
function lireDejaAJour_() {
    try {
        const v = JSON.parse(propUtilisateur_(JT_PROP_DEJA_A_JOUR) || "[]");
        return Array.isArray(v) ? v : [];
    } catch (e) {
        return [];
    }
}

/**
 * Écarte les propositions déjà faites à la main : un événement « rien modifié » est noté dans l'historique de
 * la candidature (avec le lien vers le mail) et le mail est ajouté à la liste affichée sur l'accueil.
 * Renvoie les propositions à garder et la liste des mails écartés.
 */
function ecarterDejaAJour_(propositions, candidatures) {
    const garder = [];
    const ecartes = [];
    const modifiees = [];
    propositions.forEach(p => {
        const c = propositionDejaAJour_(p, candidatures);
        if (!c) {
            garder.push(p);
            return;
        }
        ajouterEvenementMemoire_(c, "INFO", `Mail reçu (${libelleReponse_(p.categorie)}) : statut déjà à jour, rien n'a été modifié`, p.thread_id,
            {date: enDate_(p.recu_le) ? enDate_(p.recu_le).toISOString() : undefined, permalink: p.permalink || undefined});
        if (modifiees.indexOf(c) === -1) modifiees.push(c);
        ecartes.push({candidature_id: c.id, entreprise: c.entreprise, poste: c.poste || "", categorie: p.categorie, recu_le: p.recu_le});
    });
    if (modifiees.length) majObjets_("Candidatures", modifiees);
    if (ecartes.length) {
        const liste = lireDejaAJour_().concat(ecartes.map(e => Object.assign({}, e, {recu_le: enDate_(e.recu_le) ? enDate_(e.recu_le).toISOString() : ""}))).slice(-20);
        setPropUtilisateur_(JT_PROP_DEJA_A_JOUR, JSON.stringify(liste));
    }
    return {garder: garder, ecartes: ecartes};
}

/* ---------------------------------------------------------------------------
 * PIPELINE
 * ------------------------------------------------------------------------- */

/**
 * Pipeline Suivi. options : {manuel: true} (scan lancé depuis l'app : pas d'attente pour remplir un lot),
 * {budget} (budget temps partagé, ex. scan « TOUT » depuis l'app).
 * Renvoie le bilan (stats).
 */
function pipelineSuivi_(options) {
    const o = options || {};
    const nom = "pipelineSuivi";
    const r = reglages_();
    const dryRun = r.DRY_RUN;
    const budget = o.budget || creerBudget_(JT_BUDGET_MS);
    const debutEpoch = Math.floor(Date.now() / 1000);
    const maintenant = new Date();
    const stats = {
        dryRun: dryRun, vus: 0, dejaVusTest: 0, N1: 0, N2: 0, N3: 0, N4: 0, versOffres: 0, envoyesIA: 0, appelsIA: 0,
        nonPertinentsIA: 0, logement: 0, reutilisesRodage: 0, propositions: 0, dejaAJour: [], reportes: 0, abandonnes: 0, arretBudget: false, plafondGmail: false, arretIA: ""
    };

    // N0 : reprise du passage précédent, puis requêtes Gmail depuis le curseur
    const chrono = creerChrono_();
    const ctx = contexteTri_();
    const apres = lireCurseur_(JT_CURSEUR_SUIVI) - JT_RECOUVREMENT_CURSEUR_S;
    const collecte = {};
    const reprise = dryRun ? [] : lireReprise_();
    const elements = messagesReprise_(reprise)
        .concat(collecterMessages_(requetesSuivi_(ctx, "after:" + apres, true), {apresEpoch: apres, budget: budget, stats: collecte}))
        .filter((e, i, tous) => tous.findIndex(x => x.message.getId() === e.message.getId()) === i);
    stats.plafondGmail = !!collecte.plafond;
    chrono.etape("Gmail");

    // DRY_RUN : les mails déjà présents dans Echantillons ne sont pas réanalysés (pas de second appel IA).
    const dejaTest = dryRun ? idsEchantillons_() : {};

    const candidatures = lireTable_("Candidatures").lignes;
    const aLabelliser = [];      // {thread, label}
    const propositions = [];
    const aIA = [];
    const aReprendre = [];       // [id, tentatives]
    const termines = [];         // {mail, info} pour logs / échantillons (DRY_RUN)

    for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (budget.epuise()) {
            stats.arretBudget = true;
            elements.slice(i).forEach(e => aReprendre.push([e.message.getId(), e.tentatives || 0]));
            break;
        }
        const id = el.message.getId();
        if (dejaTest[id]) {
            stats.dejaVusTest++;
            continue;
        }
        const mail = messageVersMail_(el.message, el.thread);
        mail.thread = el.thread;
        mail.tentatives = el.tentatives || 0;
        mail.analyse = analyserMessage_(mail, ctx);
        mail.liens = mail.analyse.liens;
        stats.vus++;
        stats[mail.analyse.niveau]++;
        if (mail.analyse.domaine === "LOGEMENT") stats.logement++; // écarté comme les autres (JT/vu), compté pour le bilan

        switch (mail.analyse.decision) {
            case "OFFRES":
                stats.versOffres++; // laissé au pipeline Offres (pas de JT/vu)
                break;
            case "IGNORE":
                aLabelliser.push({thread: el.thread, label: null});
                termines.push({mail: mail, info: null, brut: null});
                break;
            case "PROPOSITION": {
                const info = infoDepuisN3_(mail.analyse);
                propositions.push(construireProposition_(mail, info, candidatures, maintenant));
                aLabelliser.push({thread: el.thread, label: info.categorie});
                termines.push({mail: mail, info: info, brut: null});
                break;
            }
            default:
                aIA.push(mail);
        }
    }

    // Résultat IA d'un mail (réponse de Gemini, ou réponse mémorisée pendant le rodage).
    const appliquerResultat = (mail, brut, version) => {
        const info = normaliserResultatIA_(brut, mail);
        if (!info) {
            stats.abandonnes++;
            writeLog_(nom, `Mail abandonné : pas de réponse exploitable de l'IA (« ${String(mail.sujet).substring(0, 80)} »).`, "Non", "");
            aLabelliser.push({thread: mail.thread, label: null});
            termines.push({mail: mail, info: null, brut: null});
            return;
        }
        if (resultatAProposer_(info)) {
            propositions.push(construireProposition_(mail, info, candidatures, maintenant));
            aLabelliser.push({thread: mail.thread, label: info.categorie});
        } else {
            stats.nonPertinentsIA++;
            aLabelliser.push({thread: mail.thread, label: null});
        }
        termines.push({mail: mail, info: info, brut: brut, version: version || ""});
    };

    // Fin de rodage : les mails déjà classés par l'IA en mode test réutilisent ce résultat (pas de second appel).
    if (!dryRun && aIA.length > 0) {
        const memo = resultatsIAEchantillons_();
        const restants = [];
        aIA.forEach(mail => {
            if (memo[mail.id]) {
                stats.reutilisesRodage++;
                appliquerResultat(mail, memo[mail.id]);
            } else {
                restants.push(mail);
            }
        });
        aIA.length = 0;
        restants.forEach(m => aIA.push(m));
    }

    chrono.etape("tri");
    // N4 : Gemini en lots
    let arret = null;
    if (aIA.length > 0 && appelsIAAujourdhui_() >= r.APPELS_IA_MAX_JOUR) arret = {code: "QUOTA_JOUR", message: messageErreurIA_("QUOTA_JOUR")};
    const lots = decouperLots_(aIA);
    if (!o.manuel && lots.length === 1 && lotPeutAttendre_(lots[0], maintenant.getTime(), r.LOT_ATTENTE_MAX_H) && !dryRun) {
        // Trop peu de mails pour un appel rentable : on attend le passage suivant (sans compter de tentative).
        lots[0].forEach(m => aReprendre.push([m.id, m.tentatives]));
        stats.reportes += lots[0].length;
        lots.length = 0;
    }
    lots.forEach(lot => {
        if (arret) {
            lot.forEach(m => aReprendre.push([m.id, m.tentatives]));
            stats.reportes += lot.length;
            return;
        }
        let res;
        try {
            stats.envoyesIA += lot.length;
            res = appelerLotSuivi_(lot, r.MODELE_SUIVI, budget);
            stats.appelsIA += res.appels;
            if (res.arret) arret = res.arret;
        } catch (e) {
            if (!e.ia) throw e;
            stats.appelsIA += 1;
            stats.envoyesIA -= lot.length;
            if (JT_ERREURS_IA_BLOQUANTES.indexOf(e.code) !== -1) arret = {code: e.code, message: e.message};
            else writeLog_(nom, `Lot de ${lot.length} mail(s) non analysé : nouvel essai au prochain passage.`, erreurIAGrave_(e.code) ? "Oui" : "Non", e.message);
            lot.forEach(m => aReprendre.push([m.id, m.tentatives + (arret ? 0 : 1)]));
            stats.reportes += lot.length;
            return;
        }
        lot.forEach(mail => {
            if (!res.parId[mail.id] && res.arret) {
                // Pas de réponse à cause d'une interruption (quota, budget…) : repris au prochain passage.
                aReprendre.push([mail.id, mail.tentatives]);
                stats.reportes++;
                stats.envoyesIA--;
                return;
            }
            appliquerResultat(mail, res.parId[mail.id], res.version);
        });
    });
    if (arret) {
        stats.arretIA = arret.code;
        writeLog_(nom, "Analyse IA interrompue : les mails concernés seront repris au prochain passage.", erreurIAGrave_(arret.code) ? "Oui" : "Non", arret.message);
    }
    if (!dryRun || stats.appelsIA) noterArretIA_(arret); // message sur l'accueil, effacé au prochain scan sans souci

    chrono.etape("IA");
    // Écritures
    if (dryRun) {
        ecrireEchantillonsSuivi_(termines);
        writeLogs_(termines.map(t => [nom + " [TEST]", ligneDetailSuivi_(t.mail, t.info)]));
        const rodage = etatRodage_();
        if (rodage.termine) writeLog_("rodage", rodage.message, "Non", "");
    } else {
        // Déjà fait à la main (même statut) : rien n'est proposé, l'utilisatrice est prévenue.
        const tri = ecarterDejaAJour_(propositions, candidatures);
        stats.dejaAJour = tri.ecartes.map(e => ({entreprise: e.entreprise, categorie: e.categorie}));
        stats.propositions = creerPropositions_(tri.garder).length;
        poserLabelsSuivi_(aLabelliser);
        ecrireReprise_(aReprendre);
        // Le curseur n'avance que si tout ce que Gmail a renvoyé a été lu (sinon, JT/vu suffit à ne pas relire).
        if (!stats.arretBudget && !stats.plafondGmail) avancerCurseur_(JT_CURSEUR_SUIVI, debutEpoch);
    }
    if (dryRun) stats.propositions = propositions.length;

    invaliderCachesLecture_();
    chrono.etape("écriture");
    stats.durees = chrono.durees();
    const sansIA = stats.N1 + stats.N2 + stats.N3;
    const moyenne = stats.appelsIA ? Math.round(10 * stats.envoyesIA / stats.appelsIA) / 10 : 0;
    writeLog_(nom + (dryRun ? " [TEST]" : ""),
        `${stats.vus} mail(s) vus | ${sansIA} triés sans IA (N1 ${stats.N1} · N2 ${stats.N2} · N3 ${stats.N3}) | ` +
        `${stats.envoyesIA} envoyés à l'IA en ${stats.appelsIA} appel(s) (moy. ${moyenne}/appel) | ` +
        `${stats.propositions} proposition(s)${dryRun ? " (non enregistrées)" : ""}` +
        (stats.reutilisesRodage ? ` | ${stats.reutilisesRodage} résultat(s) IA repris du rodage` : "") +
        (stats.reportes ? ` | ${stats.reportes} reporté(s)` : "") +
        (stats.versOffres ? ` | ${stats.versOffres} laissé(s) au pipeline Offres` : "") +
        (stats.dejaAJour.length ? ` | ${stats.dejaAJour.length} déjà à jour (rien modifié)` : "") +
        (stats.logement ? ` | ${stats.logement} demande(s) de logement écartée(s)` : "") +
        (stats.dejaVusTest ? ` | ${stats.dejaVusTest} déjà analysé(s) en test` : "") +
        (stats.arretBudget ? " | arrêt budget temps" : "") + (stats.plafondGmail ? " | plafond Gmail atteint (suite au prochain passage)" : "") +
        ` | durées : ${chrono.texte()}`,
        "Non", "");
    return stats;
}

/** Labels JT/ : JT/vu pour tout mail examiné + JT/candidature (accusé) ou JT/reponse (décision, action). */
function poserLabelsSuivi_(liste) {
    const parLabel = {};
    const ajouter = (nomLabel, thread) => {
        if (!parLabel[nomLabel]) parLabel[nomLabel] = {};
        parLabel[nomLabel][thread.getId()] = thread;
    };
    liste.forEach(e => {
        ajouter(JT_LABELS.VU, e.thread);
        if (e.label === "ACCUSE_RECEPTION") ajouter(JT_LABELS.CANDIDATURE, e.thread);
        else if (e.label) ajouter(JT_LABELS.REPONSE, e.thread);
    });
    Object.keys(parLabel).forEach(nomLabel => {
        const threads = Object.keys(parLabel[nomLabel]).map(k => parLabel[nomLabel][k]);
        for (let i = 0; i < threads.length; i += 100) labelJT_(nomLabel).addToThreads(threads.slice(i, i + 100));
    });
}

if (typeof module !== "undefined") {
    module.exports = {propositionDejaAJour_, tailleLots_, decouperLots_, lotPeutAttendre_, normaliserResultatIA_, resultatAProposer_, construireProposition_};
}
