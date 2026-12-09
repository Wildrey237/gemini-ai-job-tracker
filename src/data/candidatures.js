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
        OFFRE: "Offre", REFUS: "Refus", ABANDON: "Abandonnée"
    }[statut] || statut || "—";
}
