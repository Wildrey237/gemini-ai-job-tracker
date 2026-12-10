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

const JT_OFFRES_PAR_PAGE = 50;

/** Offres d'un état donné (NOUVELLE par défaut), plus récentes d'abord (FORTE d'abord à date égale). */
function listerOffres_(etat) {
    const e = etat || "NOUVELLE";
    return lireTable_("Offres").lignes
        .filter(o => o.etat === e)
        .sort((a, b) => {
            const d = dateTri_(b.recu_le) - dateTri_(a.recu_le);
            if (d !== 0) return d;
            return a.pertinence === b.pertinence ? 0 : (a.pertinence === "FORTE" ? -1 : 1);
        });
}

/** Une page d'une liste (pure). Renvoie {elements, total, page, parPage, suivante}. */
function paginer_(liste, page, parPage) {
    const n = Math.max(1, parPage || 50);
    const p = Math.max(0, parseInt(page, 10) || 0);
    const elements = (liste || []).slice(p * n, (p + 1) * n);
    return {elements: elements, total: (liste || []).length, page: p, parPage: n, suivante: (p + 1) * n < (liste || []).length};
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

/* ---------------------------------------------------------------------------
 * PURGE DES OFFRES PÉRIMÉES
 * Les offres non gardées (NOUVELLE ou IGNOREE) reçues il y a plus de OFFRES_PURGE_JOURS jours
 * (réglage, 90 par défaut, 0 = jamais) sont supprimées physiquement, une fois par jour.
 * Les offres GARDEE (liées à une candidature) ne sont jamais supprimées.
 * C'est une demande explicite de l'utilisatrice : une offre de plus de 3 mois est périmée.
 * ------------------------------------------------------------------------- */

const JT_PROP_DERNIERE_PURGE = "DERNIERE_PURGE_OFFRES";

/** Offres à supprimer (pure) : non gardées, reçues il y a plus de `jours` jours. Sans date : conservées. */
function offresAPurger_(offres, maintenant, jours) {
    const j = parseInt(jours, 10) || 0;
    if (j <= 0) return [];
    return (offres || []).filter(o => {
        if (o.etat === "GARDEE") return false;
        const d = estDate_(o.recu_le) ? o.recu_le : null;
        return !!d && (maintenant.getTime() - d.getTime()) / 86400000 > j;
    });
}

/** Regroupe des numéros de ligne en blocs contigus, du bas vers le haut (pure) : [[debut, nombre], …]. */
function blocsLignes_(lignes) {
    const tri = Array.from(new Set(lignes)).sort((a, b) => b - a);
    const blocs = [];
    tri.forEach(n => {
        const dernier = blocs[blocs.length - 1];
        if (dernier && dernier[0] - 1 === n) {
            dernier[0] = n;
            dernier[1]++;
        } else {
            blocs.push([n, 1]);
        }
    });
    return blocs;
}

/** Supprime les offres périmées (une fois par jour, sauf options.forcer). Renvoie {supprimees, jours}. */
function purgerOffres_(options) {
    const o = options || {};
    const jours = reglage_("OFFRES_PURGE_JOURS");
    const aujourdhui = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd");
    if (!jours || (!o.forcer && propUtilisateur_(JT_PROP_DERNIERE_PURGE) === aujourdhui)) return {supprimees: 0, jours: jours};
    invaliderTable_("Offres");
    const table = lireTable_("Offres");
    const aSupprimer = offresAPurger_(table.lignes, new Date(), jours);
    // Du bas vers le haut, par blocs contigus : les numéros des lignes restantes ne bougent pas.
    blocsLignes_(aSupprimer.map(x => x._ligne)).forEach(b => table.feuille.deleteRows(b[0], b[1]));
    invaliderTable_("Offres");
    invaliderCachesLecture_();
    setPropUtilisateur_(JT_PROP_DERNIERE_PURGE, aujourdhui);
    if (aSupprimer.length) writeLog_("purgeOffres", `${aSupprimer.length} offre(s) non gardée(s) de plus de ${jours} jours supprimée(s).`, "Non", "");
    return {supprimees: aSupprimer.length, jours: jours};
}
