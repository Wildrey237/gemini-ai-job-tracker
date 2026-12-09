/**
 * TABLEAU DE BORD — calculs de l'Accueil et des Statistiques (fonctions pures, testées dans Node).
 * Les dates « du jour » utilisent l'heure locale (fuseau du script dans Apps Script).
 */

const JT_STATUTS_REPONSE = ["ENTRETIEN", "OFFRE", "REFUS"];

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

/** Une candidature ENVOYEE sans activité depuis RELANCE_JOURS est à relancer. Renvoie le nombre de jours, ou 0. */
function joursSansNouvelles_(c, maintenant, relanceJours) {
    if (c.statut !== "ENVOYEE") return 0;
    const ref = enDate_(c.date_derniere_activite) || enDate_(c.date_envoi);
    if (!ref) return 0;
    const j = joursEntre_(ref, maintenant);
    return j >= relanceJours ? j : 0;
}

/** Première réponse reçue (événement avec statut ou type ENTRETIEN / OFFRE / REFUS), ou null. */
function premiereReponse_(c) {
    const hist = Array.isArray(c.historique) ? c.historique : [];
    const dates = hist
        .filter(e => e && e.auto !== "REFUS_AUTO" && (JT_STATUTS_REPONSE.indexOf(e.statut) !== -1 || JT_STATUTS_REPONSE.indexOf(e.type) !== -1))
        .map(e => enDate_(e.date))
        .filter(Boolean)
        .sort((a, b) => a - b);
    return dates[0] || null;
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
            offres: compte("OFFRE"), refus: compte("REFUS"),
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
 * taux d'entretien, délai moyen de première réponse.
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
        // Un refus automatique (pas de réponse depuis N jours) n'est pas une réponse de l'entreprise.
        const refusAuto = c.statut === "REFUS" && (Array.isArray(c.historique) ? c.historique : []).some(e => e && e.auto === "REFUS_AUTO");
        const aReponse = (JT_STATUTS_REPONSE.indexOf(c.statut) !== -1 && !refusAuto) || !!reponse;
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
        delaiMoyenJours: delais.length ? Math.round(10 * delais.reduce((a, b) => a + b, 0) / delais.length) / 10 : null,
        nbDelais: delais.length
    };
}

if (typeof module !== "undefined") {
    module.exports = {calculerAccueil_, calculerStats_, joursSansNouvelles_, premiereReponse_};
}
