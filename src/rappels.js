/**
 * RAPPELS — mail quotidien bienveillant si l'objectif du jour n'est pas atteint.
 *
 * Déclencheur horaire (declencheurRappel). À l'heure RAPPEL_HEURE, si RAPPEL_ACTIF (et RAPPEL_WEEKEND le week-end) :
 *  - compte les candidatures envoyées aujourd'hui + les accusés de réception validés aujourd'hui ;
 *  - si ce total est inférieur à OBJECTIF_JOUR : mail HTML court à EMAIL_RAPPEL (sinon à soi-même) avec
 *    le compteur, les 3 meilleures offres nouvelles (FORTE), les relances à faire et un bouton vers l'app.
 * Jamais deux rappels le même jour : DERNIER_RAPPEL = yyyyMMdd (UserProperties), posé dès que la journée est traitée.
 * Les données [TEST] ne comptent jamais.
 */

const JT_PROP_DERNIER_RAPPEL = "DERNIER_RAPPEL";

/* ---------------------------------------------------------------------------
 * PARTIE PURE (testée dans Node)
 * ------------------------------------------------------------------------- */

/**
 * Faut-il traiter le rappel maintenant ?
 * r : {RAPPEL_ACTIF, RAPPEL_HEURE, RAPPEL_WEEKEND} ; heure : 0-23 ; jourSemaine : 0 (dimanche) - 6 ;
 * aujourdhui : "yyyyMMdd" ; dernier : DERNIER_RAPPEL
 * Renvoie {traiter: bool, raison}.
 */
function decisionRappel_(r, heure, jourSemaine, aujourdhui, dernier) {
    if (!r.RAPPEL_ACTIF) return {traiter: false, raison: "rappel désactivé"};
    if (dernier === aujourdhui) return {traiter: false, raison: "déjà traité aujourd'hui"};
    if (heure !== Number(r.RAPPEL_HEURE)) return {traiter: false, raison: "pas encore l'heure"};
    if ((jourSemaine === 0 || jourSemaine === 6) && !r.RAPPEL_WEEKEND) return {traiter: false, raison: "week-end"};
    return {traiter: true, raison: "heure du rappel"};
}

function echapperHtmlRappel_(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
}

/**
 * Contenu du mail (pure). d : {prenom, fait, objectif, offres: [{poste, entreprise, lieu, lien}], relances: [{entreprise, poste, jours}],
 * urlApp, rodageTermine}. Ton bienveillant, jamais culpabilisant.
 */
function contenuRappel_(d) {
    const e = echapperHtmlRappel_;
    const reste = Math.max(0, d.objectif - d.fait);
    const bonjour = d.prenom ? "Bonjour " + e(d.prenom) + "," : "Bonjour,";
    const intro = d.fait === 0
        ? "Pas encore de candidature aujourd'hui : il reste un peu de temps pour en envoyer " + (reste > 1 ? reste : "une") + ", si tu en as l'énergie."
        : "Tu as déjà envoyé " + d.fait + " candidature" + (d.fait > 1 ? "s" : "") + " aujourd'hui, bravo. Encore " + reste + " pour atteindre ton objectif, si tu le souhaites.";
    const bloc = (titre, lignes) => lignes.length ? '<h3 style="font-size:15px;margin:20px 0 8px">' + titre + "</h3>" + lignes.join("") : "";
    const offres = (d.offres || []).slice(0, 3).map(o => '<p style="margin:0 0 8px">' +
        (/^https?:\/\//i.test(o.lien || "") ? '<a href="' + e(o.lien) + '" style="color:#4338CA;font-weight:600">' + e(o.poste || "Offre") + "</a>" : "<b>" + e(o.poste || "Offre") + "</b>") +
        (o.entreprise ? " · " + e(o.entreprise) : "") + (o.lieu ? " · " + e(o.lieu) : "") + "</p>");
    const relances = (d.relances || []).slice(0, 5).map(r => '<p style="margin:0 0 8px">' + e(r.entreprise) + (r.poste ? " · " + e(r.poste) : "") +
        ' <span style="color:#5E5C66">(sans réponse depuis ' + r.jours + " jours)</span></p>");
    const html = '<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1C1B22;max-width:520px">' +
        "<p>" + bonjour + "</p><p>" + intro + "</p>" +
        bloc("Offres qui te correspondent", offres) +
        bloc("Relances possibles", relances) +
        (d.rodageTermine ? '<p style="background:#FEF9C3;color:#854D0E;padding:10px 12px;border-radius:10px">Ta période de rodage est terminée : pense à désactiver le mode test dans Réglages &gt; Avancé.</p>' : "") +
        (d.urlApp ? '<p style="margin-top:24px"><a href="' + e(d.urlApp) + '" style="background:#4338CA;color:#FFFFFF;padding:12px 18px;border-radius:12px;text-decoration:none;font-weight:600">Ouvrir mes candidatures</a></p>' : "") +
        '<p style="color:#5E5C66;font-size:13px;margin-top:24px">Tu peux changer l\'heure de ce rappel ou le couper dans Réglages &gt; Rappels.</p></div>';
    const sujet = d.fait === 0 ? "Ta recherche du jour" : "Encore " + reste + " candidature" + (reste > 1 ? "s" : "") + " pour ton objectif du jour";
    return {sujet: sujet, html: html};
}

/* ---------------------------------------------------------------------------
 * SERVICES GOOGLE
 * ------------------------------------------------------------------------- */

/** Données du rappel (compteur du jour, offres FORTES nouvelles, relances) — sans données [TEST]. */
function donneesRappel_() {
    const r = reglages_();
    const cands = sansDonneesTest_(lireTable_("Candidatures").lignes);
    const props = sansDonneesTest_(lireTable_("A_valider").lignes);
    const offres = sansDonneesTest_(lireTable_("Offres").lignes);
    const accueil = calculerAccueil_(cands, props, offres, r, new Date());
    let urlApp = "";
    try { urlApp = ScriptApp.getService().getUrl(); } catch (e) { /* pas encore déployée */ }
    const rodage = etatRodage_();
    return {
        prenom: r.PRENOM,
        fait: accueil.objectifJour.fait,
        objectif: r.OBJECTIF_JOUR,
        offres: offres.filter(o => o.etat === "NOUVELLE" && o.pertinence === "FORTE")
            .sort((a, b) => dateTri_(b.recu_le) - dateTri_(a.recu_le)).slice(0, 3),
        relances: accueil.relances.map(x => ({entreprise: x.entreprise, poste: x.poste, jours: x.jours})),
        urlApp: urlApp,
        rodageTermine: rodage.termine
    };
}

/** Envoie le mail de rappel (à EMAIL_RAPPEL, sinon à soi-même). Renvoie le destinataire. */
function envoyerRappel_(d) {
    const c = contenuRappel_(d);
    const dest = reglage_("EMAIL_RAPPEL") || utilisateurCourant_();
    MailApp.sendEmail({to: dest, subject: c.sujet, htmlBody: c.html, name: "Mes candidatures"});
    return dest;
}

/**
 * Appelé chaque heure par declencheurRappel. Ne fait rien hors de l'heure choisie.
 * DERNIER_RAPPEL est posé dès que la journée est traitée (mail envoyé OU objectif déjà atteint) :
 * jamais deux rappels le même jour.
 */
function verifierRappel_(options) {
    const o = options || {};
    const r = reglages_();
    const tz = Session.getScriptTimeZone();
    const maintenant = new Date();
    const aujourdhui = Utilities.formatDate(maintenant, tz, "yyyyMMdd");
    const heure = parseInt(Utilities.formatDate(maintenant, tz, "H"), 10);
    const jourSemaine = parseInt(Utilities.formatDate(maintenant, tz, "u"), 10) % 7; // u : 1 = lundi … 7 = dimanche
    const decision = o.forcer ? {traiter: true, raison: "envoi forcé (test)"} : decisionRappel_(r, heure, jourSemaine, aujourdhui, propUtilisateur_(JT_PROP_DERNIER_RAPPEL));
    if (!decision.traiter) return {envoye: false, raison: decision.raison};
    const d = donneesRappel_();
    if (!o.forcer) setPropUtilisateur_(JT_PROP_DERNIER_RAPPEL, aujourdhui);
    if (d.fait >= d.objectif && !o.forcer) {
        writeLog_("rappel", `Objectif du jour atteint (${d.fait}/${d.objectif}) : pas de rappel.`, "Non", "");
        return {envoye: false, raison: "objectif atteint", fait: d.fait, objectif: d.objectif};
    }
    const dest = envoyerRappel_(d);
    writeLog_("rappel", `Rappel envoyé à ${dest} (${d.fait}/${d.objectif} aujourd'hui, ${d.offres.length} offre(s), ${d.relances.length} relance(s)).`, "Non", "");
    return {envoye: true, destinataire: dest, fait: d.fait, objectif: d.objectif};
}

if (typeof module !== "undefined") {
    module.exports = {decisionRappel_, contenuRappel_};
}
