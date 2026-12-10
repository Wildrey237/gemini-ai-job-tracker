/**
 * PROPOSITIONS ("A_valider") — tout ce que l'IA ou les extracteurs détectent
 * arrive ici. Rien n'est écrit dans Candidatures sans un clic de l'utilisatrice.
 * La logique de validation (application à une candidature) est en phase 4 (API).
 */

/** Propositions d'un état donné (EN_ATTENTE par défaut), plus récentes d'abord. */
function listerPropositions_(etat) {
    const e = etat || "EN_ATTENTE";
    return lireTable_("A_valider").lignes
        .filter(p => p.etat === e)
        .sort((a, b) => dateTri_(b.recu_le) - dateTri_(a.recu_le));
}

/**
 * Crée des propositions en une seule écriture.
 * Ignore celles dont le thread_id + catégorie existe déjà en attente (pas de doublon).
 */
function creerPropositions_(liste) {
    if (!liste || liste.length === 0) return [];
    const existantes = {};
    lireTable_("A_valider").lignes.forEach(p => {
        if (p.etat === "EN_ATTENTE" && p.thread_id) existantes[p.thread_id + "|" + p.categorie] = true;
    });
    const aAjouter = [];
    liste.forEach(p => {
        const cle = (p.thread_id || "") + "|" + p.categorie;
        if (p.thread_id && existantes[cle]) return;
        existantes[cle] = true;
        aAjouter.push({
            id: Utilities.getUuid(),
            type: JT_ENUMS.TYPE_PROPOSITION.indexOf(p.type) !== -1 ? p.type : "NOUVELLE",
            candidature_id: p.candidature_id || "",
            categorie: p.categorie,
            confiance: typeof p.confiance === "number" ? p.confiance : null,
            entreprise: p.entreprise || "",
            poste: p.poste || "",
            lieu: p.lieu || "",
            date_evenement: p.date_evenement || "",
            heure_evenement: p.heure_evenement || "",
            lien_offre: p.lien_offre || "",
            preuve: p.preuve || "",
            resume: p.resume || "",
            expediteur: p.expediteur || "",
            sujet: p.sujet || "",
            thread_id: p.thread_id || "",
            permalink: p.permalink || "",
            recu_le: p.recu_le || new Date(),
            etat: "EN_ATTENTE",
            traite_le: null,
            candidats: p.candidats || [],
            reference: p.reference || ""
        });
    });
    return ajouterObjets_("A_valider", aAjouter);
}

/** Marque une proposition VALIDEE ou IGNOREE. */
function marquerProposition_(id, etat) {
    if (JT_ENUMS.ETAT_PROPOSITION.indexOf(etat) === -1) throw erreurUtilisateur_(`État inconnu : ${etat}`);
    const p = trouverParId_("A_valider", id);
    if (!p) throw erreurUtilisateur_("Proposition introuvable.");
    p.etat = etat;
    p.traite_le = new Date();
    majObjets_("A_valider", [p]);
    return p;
}
