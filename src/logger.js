/**
 * LOGGER — onglet "logs" du Sheet utilisateur.
 * Colonnes : Date | Heure | Fonction | Message | Erreur (Oui/Non) | Message d'erreur
 * Fuseau : celui du projet (Session.getScriptTimeZone()), plus de "GMT+1" en dur.
 */

function writeLog_(nomFonction, message, aEuErreur, msgErreur) {
    const maintenant = new Date();
    const tz = Session.getScriptTimeZone();
    const erreur = aEuErreur || "Non";
    console.log(`[${nomFonction}] ${message}${msgErreur ? " | " + msgErreur : ""}`);
    try {
        const f = sheetUtilisateur_().getSheetByName("logs");
        if (!f) return;
        // Une ligne à la fois : les logs sont peu nombreux par exécution.
        f.appendRow([
            maintenant,
            Utilities.formatDate(maintenant, tz, "HH:mm:ss"),
            nomFonction,
            String(message || "").substring(0, 45000),
            erreur,
            String(msgErreur || "").substring(0, 45000)
        ]);
    } catch (e) {
        // Pas encore d'espace (onboarding) ou Sheet inaccessible : console uniquement.
    }
}

/**
 * Écrit plusieurs lignes de logs en UNE écriture (détail par mail en DRY_RUN).
 * lignes : [[nomFonction, message], ...]
 */
function writeLogs_(lignes) {
    if (!lignes || lignes.length === 0) return;
    const maintenant = new Date();
    const heure = Utilities.formatDate(maintenant, Session.getScriptTimeZone(), "HH:mm:ss");
    const valeurs = lignes.map(l => [maintenant, heure, l[0], String(l[1] || "").substring(0, 45000), "Non", ""]);
    valeurs.forEach(v => console.log(`[${v[2]}] ${v[3]}`));
    try {
        const f = sheetUtilisateur_().getSheetByName("logs");
        if (!f) return;
        f.getRange(f.getLastRow() + 1, 1, valeurs.length, 6).setValues(valeurs);
    } catch (e) {
        // Console uniquement.
    }
}

/**
 * Supprime les logs de plus de 30 jours (ex maintenance.js).
 * Réécrit le bloc des lignes conservées en une seule opération.
 */
function nettoyerLogs_() {
    const f = sheetUtilisateur_().getSheetByName("logs");
    if (!f || f.getLastRow() < 2) return 0;
    const limite = new Date();
    limite.setDate(limite.getDate() - 30);
    const plage = f.getRange(2, 1, f.getLastRow() - 1, f.getLastColumn());
    const valeurs = plage.getValues();
    const gardees = valeurs.filter(r => !estDate_(r[0]) || r[0] >= limite);
    const supprimees = valeurs.length - gardees.length;
    if (supprimees === 0) return 0;
    plage.clearContent();
    if (gardees.length > 0) f.getRange(2, 1, gardees.length, gardees[0].length).setValues(gardees);
    writeLog_("nettoyerLogs", `${supprimees} ligne(s) de logs de plus de 30 jours supprimée(s).`, "Non", "");
    return supprimees;
}
