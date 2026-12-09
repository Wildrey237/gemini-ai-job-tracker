/**
 * OFFRES — offres repérées dans les alertes emploi.
 * Dédoublonnage sur TOUTE la colonne "cle" (et plus seulement les 100 dernières lignes).
 */

/** Ensemble des clés déjà présentes (chargé une fois par exécution). */
function clesOffresExistantes_() {
    const set = {};
    lireTable_("Offres").lignes.forEach(o => {
        if (o.cle) set[o.cle] = true;
    });
    return set;
}

/** Ensemble des liens canoniques déjà présents (dédoublonnage avant l'IA, voir canonLien_). */
function liensOffresExistants_() {
    const set = {};
    lireTable_("Offres").lignes.forEach(o => {
        if (o.lien) set[canonLien_(o.lien)] = true;
    });
    return set;
}

/**
 * Ajoute des offres en une seule écriture, sans doublon (clé entreprise|poste).
 * Renvoie {ajoutees, doublons}.
 */
function ajouterOffres_(liste) {
    const cles = clesOffresExistantes_();
    const aAjouter = [];
    let doublons = 0;
    (liste || []).forEach(o => {
        const cle = o.cle || cleOffre_(o.entreprise, o.poste);
        if (!cle || cle === "|" || cles[cle]) {
            doublons++;
            return;
        }
        cles[cle] = true;
        aAjouter.push({
            id: Utilities.getUuid(),
            entreprise: o.entreprise || "",
            poste: o.poste || "",
            lieu: o.lieu || "",
            contrat: o.contrat || "",
            pertinence: JT_ENUMS.PERTINENCE.indexOf(o.pertinence) !== -1 ? o.pertinence : "MOYENNE",
            raison: o.raison || "",
            lien: o.lien || "",
            source: o.source || "",
            recu_le: o.recu_le || new Date(),
            cle: cle,
            etat: JT_ENUMS.ETAT_OFFRE.indexOf(o.etat) !== -1 ? o.etat : "NOUVELLE",
            candidature_id: o.candidature_id || ""
        });
    });
    ajouterObjets_("Offres", aAjouter);
    return {ajoutees: aAjouter.length, doublons: doublons};
}

/** Offres d'un état donné (NOUVELLE par défaut), FORTE d'abord puis plus récentes. */
function listerOffres_(etat) {
    const e = etat || "NOUVELLE";
    return lireTable_("Offres").lignes
        .filter(o => o.etat === e)
        .sort((a, b) => {
            if (a.pertinence !== b.pertinence) return a.pertinence === "FORTE" ? -1 : 1;
            return dateTri_(b.recu_le) - dateTri_(a.recu_le);
        });
}

/**
 * Change l'état d'une offre. GARDEE crée une candidature A_POSTULER (source OFFRE_NEWSLETTER),
 * une seule fois : re-garder une offre déjà liée ne crée pas de doublon.
 * Renvoie {offre, candidature|null}.
 */
function changerEtatOffre_(id, etat) {
    if (JT_ENUMS.ETAT_OFFRE.indexOf(etat) === -1) throw erreurUtilisateur_(`État inconnu : ${etat}`);
    const o = trouverParId_("Offres", id);
    if (!o) throw erreurUtilisateur_("Offre introuvable.");
    let candidature = null;
    if (etat === "GARDEE") {
        candidature = o.candidature_id ? trouverParId_("Candidatures", o.candidature_id) : null;
        if (!candidature) {
            const contrat = JT_ENUMS.TYPE_CONTRAT.indexOf(String(o.contrat || "").toUpperCase()) !== -1 ? String(o.contrat).toUpperCase() : "";
            candidature = creerCandidature_({
                entreprise: o.entreprise || "Entreprise à préciser",
                poste: o.poste || "",
                lieu: o.lieu || "",
                type_contrat: contrat,
                statut: "A_POSTULER",
                lien_offre: /^https?:\/\//i.test(o.lien || "") ? o.lien : "",
                notes: o.raison ? "Repérée dans " + (o.source || "une alerte") + " : " + o.raison : ""
            }, {
                source: "OFFRE_NEWSLETTER",
                historique: [{date: new Date().toISOString(), type: "CREATION", texte: "Offre gardée depuis " + (o.source || "une alerte emploi")}]
            });
            o.candidature_id = candidature.id;
        }
    }
    o.etat = etat;
    majObjets_("Offres", [o]);
    return {offre: o, candidature: candidature};
}
