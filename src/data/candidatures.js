/**
 * CANDIDATURES — CRUD + historique.
 * Aucune suppression physique : "supprimer" = statut ABANDON.
 */

const JT_CHAMPS_CANDIDATURE_EDITABLES = [
    "entreprise", "poste", "lieu", "type_contrat", "statut", "date_envoi",
    "prochaine_etape", "lien_offre", "notes", "reference"
];

/** Convertit une date reçue du front ("2026-12-08", ISO, Date) en Date, ou null. */
function versDate_(v) {
    if (v === null || v === undefined || v === "") return null;
    if (estDate_(v)) return v;
    const s = String(v).trim();
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
}

/**
 * Valide et nettoie les champs d'une candidature venant du front ou d'un import.
 * Lève une erreur lisible si un champ est invalide.
 */
function validerChampsCandidature_(champs, creation) {
    const propre = {};
    JT_CHAMPS_CANDIDATURE_EDITABLES.forEach(k => {
        if (champs[k] === undefined) return;
        let v = champs[k];
        if (k === "date_envoi") {
            v = versDate_(v);
        } else {
            v = v === null ? "" : String(v).trim().substring(0, 2000);
        }
        propre[k] = v;
    });
    if (creation && !propre.entreprise) throw erreurUtilisateur_("Le nom de l'entreprise est obligatoire.");
    if (propre.entreprise !== undefined && !propre.entreprise) throw erreurUtilisateur_("Le nom de l'entreprise ne peut pas être vide.");
    if (propre.statut !== undefined && JT_ENUMS.STATUT.indexOf(propre.statut) === -1) {
        throw erreurUtilisateur_(`Statut inconnu : ${propre.statut}`);
    }
    if (propre.type_contrat && JT_ENUMS.TYPE_CONTRAT.indexOf(propre.type_contrat) === -1) {
        throw erreurUtilisateur_(`Type de contrat inconnu : ${propre.type_contrat}`);
    }
    if (propre.lien_offre && !/^https?:\/\//i.test(propre.lien_offre)) {
        throw erreurUtilisateur_("Le lien de l'offre doit commencer par http:// ou https://");
    }
    return propre;
}

/** Liste filtrée ({statut, recherche}), triée par dernière activité décroissante. */
function listerCandidatures_(filtre) {
    const f = filtre || {};
    const rech = normaliserTexte_(f.recherche || "");
    return lireTable_("Candidatures").lignes
        .filter(c => !f.statut || c.statut === f.statut)
        .filter(c => !rech || normaliserTexte_(`${c.entreprise} ${c.poste} ${c.lieu}`).indexOf(rech) !== -1)
        .sort((a, b) => dateTri_(b.date_derniere_activite || b.maj_le) - dateTri_(a.date_derniere_activite || a.maj_le));
}

function dateTri_(d) {
    return estDate_(d) ? d.getTime() : 0;
}

/**
 * Crée une candidature. options : {source, historique, thread_ids, domaine_expediteur}
 * Renvoie l'objet créé.
 */
function creerCandidature_(champs, options) {
    const o = options || {};
    const propre = validerChampsCandidature_(champs, true);
    const maintenant = new Date();
    const statut = propre.statut || "A_POSTULER";
    const c = {
        id: Utilities.getUuid(),
        entreprise: propre.entreprise,
        poste: propre.poste || "",
        lieu: propre.lieu || "",
        type_contrat: propre.type_contrat || "",
        statut: statut,
        date_envoi: propre.date_envoi || (statut === "A_POSTULER" ? null : maintenant),
        date_derniere_activite: o.date_derniere_activite || maintenant,
        prochaine_etape: propre.prochaine_etape || "",
        lien_offre: propre.lien_offre || "",
        source: JT_ENUMS.SOURCE.indexOf(o.source) !== -1 ? o.source : "MANUEL",
        notes: propre.notes || "",
        historique: o.historique || [{date: maintenant.toISOString(), type: "CREATION", texte: "Candidature ajoutée"}],
        thread_ids: o.thread_ids || "",
        domaine_expediteur: o.domaine_expediteur || "",
        reference: propre.reference || "",
        cree_le: maintenant,
        maj_le: maintenant
    };
    ajouterObjets_("Candidatures", [c]);
    return c;
}

/** Plusieurs créations en une seule écriture (utilisé par l'import). Objets déjà complets. */
function ajouterCandidaturesBrutes_(liste) {
    return ajouterObjets_("Candidatures", liste);
}

/** Modifie les champs éditables d'une candidature. */
function modifierCandidature_(id, champs) {
    const c = trouverParId_("Candidatures", id);
    if (!c) throw erreurUtilisateur_("Candidature introuvable.");
    const propre = validerChampsCandidature_(champs, false);
    const ancienStatut = c.statut;
    Object.keys(propre).forEach(k => { c[k] = propre[k]; });
    const maintenant = new Date();
    if (propre.statut && propre.statut !== ancienStatut) {
        if (propre.statut === "ENVOYEE" && !c.date_envoi) c.date_envoi = maintenant;
        ajouterEvenementMemoire_(c, "STATUT", `Statut : ${libelleStatut_(ancienStatut)} → ${libelleStatut_(propre.statut)}`, null, {statut: propre.statut});
    }
    c.maj_le = maintenant;
    majObjets_("Candidatures", [c]);
    return c;
}

/**
 * Ajoute un événement à l'historique (en mémoire, sans écrire).
 * extra : champs supplémentaires de l'événement (ex. {statut: "REFUS"} pour les statistiques de réponse,
 * {date: ISO} pour dater l'événement à la réception du mail plutôt qu'à la validation).
 */
function ajouterEvenementMemoire_(c, type, texte, threadId, extra) {
    const maintenant = new Date();
    const hist = Array.isArray(c.historique) ? c.historique : [];
    const evt = {date: maintenant.toISOString(), type: type, texte: texte};
    if (threadId) evt.thread_id = threadId;
    if (extra) Object.keys(extra).forEach(k => { if (extra[k] !== undefined && extra[k] !== null && extra[k] !== "") evt[k] = extra[k]; });
    hist.push(evt);
    c.historique = hist;
    c.date_derniere_activite = maintenant;
    c.maj_le = maintenant;
}

/** Ajoute un événement et enregistre. */
function ajouterEvenement_(id, type, texte, threadId) {
    const c = trouverParId_("Candidatures", id);
    if (!c) throw erreurUtilisateur_("Candidature introuvable.");
    ajouterEvenementMemoire_(c, type, texte, threadId);
    majObjets_("Candidatures", [c]);
    return c;
}

/** Change le statut et note l'événement. */
function changerStatut_(id, statut, note) {
    if (JT_ENUMS.STATUT.indexOf(statut) === -1) throw erreurUtilisateur_(`Statut inconnu : ${statut}`);
    const c = trouverParId_("Candidatures", id);
    if (!c) throw erreurUtilisateur_("Candidature introuvable.");
    const ancien = c.statut;
    c.statut = statut;
    if (statut === "ENVOYEE" && !c.date_envoi) c.date_envoi = new Date();
    let texte = `Statut : ${libelleStatut_(ancien)} → ${libelleStatut_(statut)}`;
    if (note) texte += ` — ${String(note).substring(0, 500)}`;
    ajouterEvenementMemoire_(c, "STATUT", texte, null, {statut: statut});
    majObjets_("Candidatures", [c]);
    return c;
}

/** Note une relance envoyée (événement + date de dernière activité). */
function noterRelance_(id) {
    return ajouterEvenement_(id, "RELANCE", "Relance envoyée");
}

/** "Suppression" = abandon (aucune donnée n'est effacée). */
function abandonnerCandidature_(id) {
    return changerStatut_(id, "ABANDON", "Candidature retirée de la liste");
}

/** Libellés affichés à l'utilisatrice. */
function libelleStatut_(statut) {
    return {
        A_POSTULER: "À postuler", ENVOYEE: "Envoyée", ENTRETIEN: "Entretien",
        OFFRE: "Offre", SANS_REPONSE: "Sans réponse", REFUS: "Refus", ABANDON: "Abandonnée"
    }[statut] || statut || "—";
}

/* ---------------------------------------------------------------------------
 * « SANS RÉPONSE » AUTOMATIQUE
 * Seule une candidature ENVOYEE sans aucune nouvelle depuis SANS_REPONSE_JOURS jours (réglage, 60 par défaut,
 * 0 = désactivé) passe en SANS_REPONSE. Ce n'est pas un refus : l'entreprise n'a rien dit. Les autres statuts
 * (Entretien, Offre, Refus, À postuler) ne sont jamais touchés ; après un entretien sans nouvelle, l'app propose
 * seulement une relance dans « À faire » (voir joursSansNouvelles_).
 * L'événement est marqué auto = "SANS_REPONSE_AUTO" : il reste visible dans l'historique, se défait d'un tap
 * (statut « Envoyée ») et ne compte jamais comme une réponse dans les statistiques. Une relance notée remet
 * le compteur à zéro (date de dernière activité). Une vraie réponse reçue plus tard met à jour le statut.
 * ------------------------------------------------------------------------- */

const JT_PROP_DERNIER_SANS_REPONSE = "DERNIER_SANS_REPONSE";

/** Seul statut concerné par le classement automatique. */
const JT_STATUTS_EN_ATTENTE = ["ENVOYEE"];

/** Marqueurs des événements posés automatiquement (pas des réponses de l'entreprise). */
const JT_AUTO_SANS_REPONSE = "SANS_REPONSE_AUTO";
const JT_AUTO_ANCIEN_REFUS = "REFUS_AUTO"; // versions < 4
const JT_AUTO_MIGRATION = "MIGRATION";

/** Candidatures à classer en « Sans réponse » (pure) : ENVOYEE, hors [TEST], sans nouvelle depuis `jours` jours. */
function candidaturesSansReponse_(candidatures, maintenant, jours) {
    const j = parseInt(jours, 10) || 0;
    if (j <= 0) return [];
    return (candidatures || []).filter(c => {
        if (JT_STATUTS_EN_ATTENTE.indexOf(c.statut) === -1 || estDonneeTest_(c)) return false;
        const ref = versDate_(c.date_derniere_activite) || versDate_(c.date_envoi);
        return !!ref && (maintenant.getTime() - ref.getTime()) / 86400000 >= j;
    });
}

/** Texte de l'événement posé automatiquement. */
function texteSansReponseAuto_(jours) {
    return `Classée en « Sans réponse » automatiquement : pas de nouvelle depuis ${jours} jours`;
}

/**
 * Applique le classement automatique. options.forcer : ignore la limite d'une fois par jour (changement de réglage).
 * Renvoie {classees: [{id, entreprise, poste}], jours}.
 */
function appliquerSansReponseAuto_(options) {
    const o = options || {};
    const jours = reglage_("SANS_REPONSE_JOURS");
    const tz = Session.getScriptTimeZone();
    const aujourdhui = Utilities.formatDate(new Date(), tz, "yyyyMMdd");
    if (!jours || (!o.forcer && propUtilisateur_(JT_PROP_DERNIER_SANS_REPONSE) === aujourdhui)) return {classees: [], jours: jours};
    const maintenant = new Date();
    const aClasser = candidaturesSansReponse_(lireTable_("Candidatures").lignes, maintenant, jours);
    aClasser.forEach(c => {
        ajouterEvenementMemoire_(c, "STATUT", texteSansReponseAuto_(jours), null,
            {statut: "SANS_REPONSE", auto: JT_AUTO_SANS_REPONSE});
        c.statut = "SANS_REPONSE";
        c.maj_le = maintenant;
    });
    if (aClasser.length) majObjets_("Candidatures", aClasser);
    setPropUtilisateur_(JT_PROP_DERNIER_SANS_REPONSE, aujourdhui);
    if (aClasser.length) {
        writeLog_("sansReponse", `${aClasser.length} candidature(s) sans nouvelle depuis ${jours} jours classée(s) en « Sans réponse » : ` +
            aClasser.map(c => c.entreprise).join(", "), "Non", "");
    }
    return {classees: aClasser.map(c => ({id: c.id, entreprise: c.entreprise, poste: c.poste})), jours: jours};
}

/* ---------------------------------------------------------------------------
 * HISTORIQUE AFFICHÉ ET MIGRATION DES STATUTS AUTOMATIQUES (pures)
 * ------------------------------------------------------------------------- */

/** Événement sans contenu utile (texte vide ou seulement « ****** », tirets, points…). */
function evenementVide_(e) {
    if (!e || typeof e !== "object") return true;
    return !/[0-9A-Za-zÀ-ÖØ-öø-ÿ]/.test(String(e.texte || ""));
}

/** Historique pour l'affichage : sans événements vides, du plus récent au plus ancien (sans date à la fin). */
function historiqueAffichable_(historique) {
    const t = e => {
        const d = e.date ? new Date(e.date) : null;
        return d && !isNaN(d.getTime()) ? d.getTime() : -Infinity;
    };
    return (Array.isArray(historique) ? historique : []).filter(e => !evenementVide_(e)).sort((a, b) => t(b) - t(a));
}

/** Événement de statut posé automatiquement (ancien refus automatique ou « Sans réponse » automatique). */
function evenementStatutAuto_(e) {
    if (!e || typeof e !== "object") return false;
    if (e.auto === JT_AUTO_ANCIEN_REFUS || e.auto === JT_AUTO_SANS_REPONSE) return true;
    return /^Classée en (refus|« Sans réponse ») automatiquement/.test(String(e.texte || ""));
}

/** Statut porté par un événement : champ `statut`, sinon « Statut : X → Y » dans le texte. */
function statutDeEvenement_(e) {
    if (e && JT_ENUMS.STATUT.indexOf(e.statut) !== -1) return e.statut;
    const m = String((e && e.texte) || "").match(/^Statut : .+ → ([^—]+?)\s*(?:—|$)/);
    if (!m) return null;
    const libelles = {"À postuler": "A_POSTULER", "Envoyée": "ENVOYEE", "Entretien": "ENTRETIEN", "Offre": "OFFRE",
        "Sans réponse": "SANS_REPONSE", "Refus": "REFUS", "Abandonnée": "ABANDON"};
    return libelles[m[1].trim()] || null;
}

/**
 * Statut qu'une candidature devrait avoir si son statut actuel vient d'un classement automatique (pure) :
 *  - le dernier changement de statut est automatique et le statut actuel en est encore le résultat ;
 *  - statut d'avant Entretien ou Offre -> ce statut est remis ;
 *  - sinon -> SANS_REPONSE (pas de nouvelle n'est pas un refus).
 * Renvoie {avant, apres} si un changement est nécessaire, sinon null. Un vrai refus (mail, ancien tableau)
 * n'est jamais touché : son dernier changement de statut n'est pas automatique.
 */
function correctionStatutAuto_(c) {
    const hist = Array.isArray(c.historique) ? c.historique : [];
    const statuts = hist
        .map((e, i) => ({e: e, i: i, s: statutDeEvenement_(e)}))
        .filter(x => x.s)
        .sort((a, b) => String(a.e.date || "").localeCompare(String(b.e.date || "")) || a.i - b.i);
    const dernier = statuts[statuts.length - 1];
    if (!dernier || !evenementStatutAuto_(dernier.e) || dernier.s !== c.statut) return null;
    const precedent = statuts.slice(0, -1).reverse().find(x => !evenementStatutAuto_(x.e));
    let avantAuto = precedent ? precedent.s : null;
    if (!avantAuto && /après l'entretien/.test(String(dernier.e.texte || ""))) avantAuto = "ENTRETIEN";
    const apres = avantAuto === "ENTRETIEN" || avantAuto === "OFFRE" ? avantAuto : "SANS_REPONSE";
    return apres === c.statut ? null : {avant: c.statut, apres: apres};
}

/**
 * Migration v5 d'une candidature (pure, idempotente). Modifie `c` et renvoie la correction de statut
 * ({avant, apres}) ou true si seul l'historique a changé, false si rien n'a changé :
 *  - statut posé automatiquement : Entretien / Offre remis, sinon « Sans réponse » ; événement
 *    « Statut corrigé (migration) » ajouté (marqué auto, jamais compté comme une réponse) ;
 *  - événements vides ou « ****** » retirés ;
 *  - « Importée depuis l'ancien tableau » datée du jour réel de l'import (cree_le).
 */
function migrerCandidatureStatuts_(c, maintenant) {
    let change = false;
    const correction = correctionStatutAuto_(c);
    const hist = Array.isArray(c.historique) ? c.historique : [];
    if (correction) {
        hist.push({date: (maintenant || new Date()).toISOString(), type: "STATUT", statut: correction.apres, auto: JT_AUTO_MIGRATION,
            texte: `Statut corrigé (migration) : ${libelleStatut_(correction.avant)} → ${libelleStatut_(correction.apres)}`});
        c.statut = correction.apres;
        change = true;
    }
    const propres = hist.filter(e => !evenementVide_(e));
    if (propres.length !== hist.length) change = true;
    const creeLe = versDate_(c.cree_le);
    if (c.source === "IMPORT" && creeLe) {
        propres.forEach(e => {
            if (e.type === "CREATION" && e.texte === "Importée depuis l'ancien tableau" && e.date !== creeLe.toISOString()) {
                e.date = creeLe.toISOString();
                change = true;
            }
        });
    }
    c.historique = propres;
    return correction || change;
}

/**
 * Ligne importée de l'ancien tableau à revoir plutôt qu'à garder dans Candidatures (pure) : sans poste, aucun mail
 * suivi depuis, et une « entreprise » qui est un nom de domaine ou un expéditeur non employeur (voir importAncien.js).
 */
function candidatureImportAVerifier_(c) {
    if (!c || c.source !== "IMPORT" || String(c.thread_ids || "").trim()) return false;
    return ligneAncienneAVerifier_(c.entreprise, c.poste);
}

/** Proposition « À vérifier (import) » tirée d'une ligne de l'ancien tableau (pure). */
function propositionImportAVerifier_(c) {
    const categories = {REFUS: "REFUS", ENTRETIEN: "ENTRETIEN", OFFRE: "OFFRE"};
    const notes = (Array.isArray(c.historique) ? c.historique : [])
        .filter(e => e && e.type === "NOTE_IMPORT" && !evenementVide_(e)).map(e => e.texte);
    return {
        type: "NOUVELLE",
        categorie: categories[c.statut] || "ACCUSE_RECEPTION",
        entreprise: c.entreprise || "",
        poste: c.poste || "",
        lieu: c.lieu || "",
        lien_offre: c.lien_offre || "",
        resume: "À vérifier (import) : ligne de l'ancien tableau sans poste, « " + (c.entreprise || "?") +
            " » ressemble à un expéditeur plutôt qu'à un employeur." + (notes.length ? " Remarques : " + notes.join(" | ").substring(0, 300) : ""),
        expediteur: c.entreprise || "",
        recu_le: versDate_(c.date_envoi) || versDate_(c.cree_le) || new Date()
    };
}

/**
 * Plan de la migration v5 sur une liste de candidatures (pure, sans rien modifier) : ce qui changerait.
 * Renvoie {statuts: [{entreprise, poste, avant, apres}], aVerifier: [{entreprise, poste, statut}], historiques: n}.
 */
function planMigrationStatuts_(candidatures, maintenant) {
    const plan = {statuts: [], aVerifier: [], historiques: 0};
    (candidatures || []).forEach(original => {
        if (candidatureImportAVerifier_(original)) {
            plan.aVerifier.push({entreprise: original.entreprise, poste: original.poste || "", statut: original.statut});
            return;
        }
        const c = JSON.parse(JSON.stringify(original));
        c.cree_le = original.cree_le;
        const r = migrerCandidatureStatuts_(c, maintenant);
        if (r && r.apres) plan.statuts.push({entreprise: c.entreprise, poste: c.poste || "", avant: r.avant, apres: r.apres});
        else if (r) plan.historiques++;
    });
    return plan;
}
