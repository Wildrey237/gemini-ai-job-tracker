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
