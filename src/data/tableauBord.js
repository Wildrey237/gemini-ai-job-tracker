/**
 * TABLEAU DE BORD — calculs de l'Accueil et des Statistiques (fonctions pures, testées dans Node).
 * Les dates « du jour » utilisent l'heure locale (fuseau du script dans Apps Script).
 */

// Réponses de l'entreprise. « Sans réponse » (SANS_REPONSE) n'en est pas une : la candidature reste dans les
// envoyées (dénominateur du taux de réponse) sans jamais compter comme répondue.
const JT_STATUTS_REPONSE = ["ENTRETIEN", "OFFRE", "REFUS"];
// Événements posés automatiquement par l'app (pas des réponses), anciens et nouveaux, et corrections de migration.
const JT_EVTS_AUTO = ["SANS_REPONSE_AUTO", "REFUS_AUTO", "MIGRATION"];

/** "AAAA-MM-JJ" local d'une date. */
function jourLocal_(d) {
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Date (objet Date ou chaîne ISO) -> Date, ou null. */
function enDate_(v) {
    if (estDate_(v)) return v;
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
}

/** Jours entiers écoulés entre deux dates. */
function joursEntre_(a, b) {
    return Math.floor((b.getTime() - a.getTime()) / 86400000);
}

/**
 * Relance proposée dans « À faire » : une candidature ENVOYEE ou ENTRETIEN sans nouvelle depuis RELANCE_JOURS.
 * Pour un entretien, le délai court depuis la date de l'entretien si elle est plus récente (un entretien à venir
 * n'est jamais à relancer). Le statut ne change jamais tout seul. Renvoie le nombre de jours, ou 0.
 */
function joursSansNouvelles_(c, maintenant, relanceJours) {
    if (c.statut !== "ENVOYEE" && c.statut !== "ENTRETIEN") return 0;
    let ref = enDate_(c.date_derniere_activite) || enDate_(c.date_envoi);
    if (c.statut === "ENTRETIEN") {
        (Array.isArray(c.historique) ? c.historique : []).forEach(e => {
            const d = e && e.date_evenement ? enDate_(e.date_evenement) : null;
            if (d && (!ref || d > ref)) ref = d;
        });
    }
    if (!ref) return 0;
    const j = joursEntre_(ref, maintenant);
    return j >= relanceJours ? j : 0;
}

/** Le statut actuel vient-il d'un classement automatique (et non d'une réponse) ? */
function statutAutomatique_(c) {
    if (c.statut === "SANS_REPONSE") return true;
    const hist = Array.isArray(c.historique) ? c.historique : [];
    return c.statut === "REFUS" && hist.some(e => e && JT_EVTS_AUTO.indexOf(e.auto) !== -1);
}

/**
 * Première réponse réelle reçue (événement avec statut ou type ENTRETIEN / OFFRE / REFUS, hors événements
 * automatiques), ou null. Candidature importée de l'ancien tableau avec un statut de réponse mais sans
 * événement daté : on prend sa date de dernière mise à jour si elle est postérieure à l'envoi.
 */
function premiereReponse_(c) {
    const hist = Array.isArray(c.historique) ? c.historique : [];
    const dates = hist
        .filter(e => e && JT_EVTS_AUTO.indexOf(e.auto) === -1 && (JT_STATUTS_REPONSE.indexOf(e.statut) !== -1 || JT_STATUTS_REPONSE.indexOf(e.type) !== -1))
        .map(e => enDate_(e.date))
        .filter(Boolean)
        .sort((a, b) => a - b);
    if (dates[0]) return dates[0];
    if (c.source === "IMPORT" && JT_STATUTS_REPONSE.indexOf(c.statut) !== -1 && !statutAutomatique_(c)) {
        const envoi = enDate_(c.date_envoi);
        const maj = enDate_(c.date_derniere_activite);
        if (envoi && maj && maj > envoi) return maj;
    }
    return null;
}

/**
 * Données de l'Accueil.
 * r : {OBJECTIF_JOUR, RELANCE_JOURS}
 */
function calculerAccueil_(candidatures, propositions, offres, r, maintenant) {
    const actives = candidatures.filter(c => c.statut !== "ABANDON");
    const compte = s => actives.filter(c => c.statut === s).length;
    const aujourdhui = jourLocal_(maintenant);

    // Objectif du jour : candidatures envoyées aujourd'hui + accusés de réception validés aujourd'hui (sans double compte)
    const faites = {};
    candidatures.forEach(c => {
        const d = enDate_(c.date_envoi);
        if (d && jourLocal_(d) === aujourdhui) faites[c.id] = true;
    });
    propositions.forEach(p => {
        const t = enDate_(p.traite_le);
        if (p.etat === "VALIDEE" && p.categorie === "ACCUSE_RECEPTION" && t && jourLocal_(t) === aujourdhui) faites[p.candidature_id || p.id] = true;
    });

    const parId = {};
    candidatures.forEach(c => { parId[c.id] = c; });
    const entretiens = propositions
        .filter(p => p.etat === "VALIDEE" && p.categorie === "ENTRETIEN" && /^\d{4}-\d{2}-\d{2}$/.test(String(p.date_evenement || "")) && p.date_evenement >= aujourdhui)
        .filter(p => {
            const c = parId[p.candidature_id];
            return !c || (c.statut !== "REFUS" && c.statut !== "ABANDON");
        })
        .sort((a, b) => (a.date_evenement + (a.heure_evenement || "")).localeCompare(b.date_evenement + (b.heure_evenement || "")))
        .slice(0, 5)
        .map(p => {
            const c = parId[p.candidature_id] || {};
            return {candidature_id: p.candidature_id || "", entreprise: c.entreprise || p.entreprise, poste: c.poste || p.poste, date: p.date_evenement, heure: p.heure_evenement || ""};
        });

    const relances = actives
        .map(c => ({id: c.id, entreprise: c.entreprise, poste: c.poste, jours: joursSansNouvelles_(c, maintenant, r.RELANCE_JOURS)}))
        .filter(x => x.jours > 0)
        .sort((a, b) => b.jours - a.jours);

    const nouvelles = offres.filter(o => o.etat === "NOUVELLE");
    // Envoyées au total (tout sauf « à postuler ») et cette semaine (depuis lundi)
    const debutSemaine = lundi_(maintenant).getTime();
    const envoyeesTotal = candidatures.filter(c => c.statut !== "A_POSTULER" && (c.statut !== "ABANDON" || enDate_(c.date_envoi)));
    const stats = calculerStats_(candidatures, maintenant);
    return {
        kpi: {
            total: actives.length, aPostuler: compte("A_POSTULER"), envoyees: compte("ENVOYEE"), entretiens: compte("ENTRETIEN"),
            offres: compte("OFFRE"), refus: compte("REFUS"), sansReponse: compte("SANS_REPONSE"),
            envoyeesTotal: envoyeesTotal.length,
            envoyeesSemaine: envoyeesTotal.filter(c => enDate_(c.date_envoi) && enDate_(c.date_envoi).getTime() >= debutSemaine).length,
            tauxReponse: stats.tauxReponse
        },
        aValider: propositions.filter(p => p.etat === "EN_ATTENTE").length,
        nouvellesOffres: nouvelles.length,
        offresFortes: nouvelles.filter(o => o.pertinence === "FORTE").length,
        objectifJour: {fait: Object.keys(faites).length, objectif: r.OBJECTIF_JOUR},
        entretiensAVenir: entretiens,
        relances: relances.slice(0, 10),
        nbRelances: relances.length
    };
}

/** Lundi (local, 0 h) de la semaine d'une date. */
function lundi_(d) {
    const l = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    l.setDate(l.getDate() - ((l.getDay() + 6) % 7));
    return l;
}

/**
 * Statistiques : envois par semaine (12 dernières), répartition par statut, taux de réponse,
 * taux d'entretien, délai médian de première réponse réelle (« Sans réponse » exclu).
 */
function calculerStats_(candidatures, maintenant) {
    const debutSemaine = lundi_(maintenant);
    const semaines = [];
    for (let i = 11; i >= 0; i--) {
        const d = new Date(debutSemaine.getFullYear(), debutSemaine.getMonth(), debutSemaine.getDate() - 7 * i);
        semaines.push({debut: jourLocal_(d), envois: 0, _t: d.getTime()});
    }
    const repartition = {};
    JT_ENUMS.STATUT.forEach(s => { repartition[s] = 0; });

    let envoyees = 0;
    let repondues = 0;
    let entretiens = 0;
    const delais = [];
    candidatures.forEach(c => {
        if (repartition[c.statut] !== undefined) repartition[c.statut]++;
        const envoi = enDate_(c.date_envoi);
        if (envoi) {
            const t = lundi_(envoi).getTime();
            const s = semaines.find(x => x._t === t);
            if (s) s.envois++;
        }
        if (c.statut === "A_POSTULER" || (!envoi && c.statut === "ABANDON")) return;
        envoyees++;
        const reponse = premiereReponse_(c);
        // « Sans réponse » (classement automatique) n'est pas une réponse de l'entreprise.
        const aReponse = (JT_STATUTS_REPONSE.indexOf(c.statut) !== -1 && !statutAutomatique_(c)) || !!reponse;
        if (aReponse) repondues++;
        const hist = Array.isArray(c.historique) ? c.historique : [];
        if (c.statut === "ENTRETIEN" || c.statut === "OFFRE" || hist.some(e => e && (e.statut === "ENTRETIEN" || e.type === "ENTRETIEN"))) entretiens++;
        if (envoi && reponse && reponse >= envoi) delais.push((reponse - envoi) / 86400000);
    });
    const pct = (a, b) => (b ? Math.round(100 * a / b) : 0);
    return {
        semaines: semaines.map(s => ({debut: s.debut, envois: s.envois})),
        repartition: repartition,
        envoyees: envoyees,
        repondues: repondues,
        tauxReponse: pct(repondues, envoyees),
        tauxEntretien: pct(entretiens, envoyees),
        delaiMedianJours: mediane_(delais),
        nbDelais: delais.length
    };
}

/** Médiane arrondie au dixième, ou null si la liste est vide. */
function mediane_(valeurs) {
    if (!valeurs.length) return null;
    const t = valeurs.slice().sort((a, b) => a - b);
    const m = Math.floor(t.length / 2);
    const v = t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
    return Math.round(10 * v) / 10;
}

if (typeof module !== "undefined") {
    module.exports = {calculerAccueil_, calculerStats_, joursSansNouvelles_, premiereReponse_, statutAutomatique_};
}
