/**
 * AGENDA — événement Google Agenda pour un entretien VALIDÉ (jamais à la détection).
 *
 * API REST Calendar avec le jeton de l'utilisateur (scope calendar.events) : CalendarApp exigerait
 * le scope complet « calendar » (lecture de tous les agendas), inutile ici.
 * Un échec de l'agenda ne bloque jamais la validation : il est signalé à l'utilisatrice.
 */

const JT_AGENDA_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const JT_DUREE_ENTRETIEN_MIN = 60;

/** "2026-02-03" + "23:30" + 60 min -> {date: "2026-02-04", heure: "00:30"} (sans fuseau, arithmétique pure). */
function ajouterMinutes_(date, heure, minutes) {
    const d = date.split("-").map(Number);
    const h = heure.split(":").map(Number);
    const t = new Date(Date.UTC(d[0], d[1] - 1, d[2], h[0], h[1] + minutes));
    const p = n => String(n).padStart(2, "0");
    return {date: `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}`, heure: `${p(t.getUTCHours())}:${p(t.getUTCMinutes())}`};
}

/**
 * Corps de l'événement (pure).
 * e : {entreprise, poste, date "AAAA-MM-JJ", heure "HH:MM" ou "", permalink, preuve} ; tz : fuseau du script
 * Sans heure : événement sur la journée entière.
 */
function evenementAgenda_(e, tz) {
    const titre = "Entretien – " + (e.entreprise || "candidature") + (e.poste ? " (" + e.poste + ")" : "");
    const description = [
        e.preuve ? "« " + e.preuve + " »" : "",
        e.permalink ? "Mail : " + e.permalink : "",
        "Ajouté par Mes candidatures."
    ].filter(Boolean).join("\n");
    const corps = {summary: titre.substring(0, 200), description: description, reminders: {useDefault: true}};
    if (e.heure) {
        const fin = ajouterMinutes_(e.date, e.heure, JT_DUREE_ENTRETIEN_MIN);
        corps.start = {dateTime: `${e.date}T${e.heure}:00`, timeZone: tz};
        corps.end = {dateTime: `${fin.date}T${fin.heure}:00`, timeZone: tz};
    } else {
        const lendemain = ajouterMinutes_(e.date, "00:00", 24 * 60).date;
        corps.start = {date: e.date};
        corps.end = {date: lendemain};
    }
    return corps;
}

/** Crée l'événement dans l'agenda principal de l'utilisatrice. Renvoie {ok, lien} ou {ok:false, message}. */
function creerEvenementAgenda_(e) {
    try {
        const rep = UrlFetchApp.fetch(JT_AGENDA_URL, {
            method: "post",
            contentType: "application/json",
            headers: {Authorization: "Bearer " + ScriptApp.getOAuthToken()},
            payload: JSON.stringify(evenementAgenda_(e, Session.getScriptTimeZone())),
            muteHttpExceptions: true
        });
        const code = rep.getResponseCode();
        if (code === 200 || code === 201) {
            const ev = jsonSur_(rep.getContentText(), {}) || {};
            return {ok: true, lien: ev.htmlLink || ""};
        }
        writeLog_("agenda", "Événement d'agenda non créé.", "Oui", `HTTP ${code} : ${String(rep.getContentText()).substring(0, 300)}`);
        return {ok: false, message: "La candidature est à jour, mais l'entretien n'a pas pu être ajouté à ton agenda. Ajoute-le à la main."};
    } catch (err) {
        writeLog_("agenda", "Événement d'agenda non créé.", "Oui", String(err));
        return {ok: false, message: "La candidature est à jour, mais l'entretien n'a pas pu être ajouté à ton agenda. Ajoute-le à la main."};
    }
}

if (typeof module !== "undefined") {
    module.exports = {ajouterMinutes_, evenementAgenda_};
}
