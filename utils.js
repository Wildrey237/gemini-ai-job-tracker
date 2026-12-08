/**
 * UTILS : Fonctions partagées pour le Matching, Nettoyage et Labels
 */

// Cache config chargé une seule fois par exécution
let _configCache = null;

/**
 * Normalise un texte pour comparaison (Matching souple)
 */
function normaliserTexte(t) {
    if (!t) return "";
    return t.toString().toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/(hiring team|team|group|sas|inc|corp|ltd|sarl|re:|fwd:)/gi, "")
        .replace(/[^\w\s]/gi, "")
        .trim();
}

/**
 * Sécurise les valeurs extraites par l'IA
 */
function safeValue(val) {
    if (!val || val === "null" || val === "undefined" || val === "Inconnu") {
        return "Inconnu";
    }
    return val.toString().trim();
}

/**
 * Extrait le domaine d'une adresse email (ex: talan.com)
 * Utile pour le matching du Script 1
 */
function extraireDomaine(email) {
    const match = email.toLowerCase().match(/@([\w.-]+)/);
    if (!match) return "";
    let domaine = match[1];
    // Nettoyage des domaines de sous-traitance RH courants
    const exclusions = ["smartrecruiters", "workday", "lever", "greenhouse"];
    exclusions.forEach(ex => {
        if (domaine.includes(ex)) {
            domaine = domaine.split('.').slice(-2).join('.');
        }
    });
    return domaine;
}

/**
 * Envoi d'un mail d'alerte groupé (Sécurité S2)
 */
function envoyerMailAlerteGroupee(alertes) {
    if (alertes.length === 0) return;

    const destinataire = Session.getActiveUser().getEmail();
    const sujet = "⚠️ Alerte : Réponses RH non répertoriées";
    const corps = "Bonjour,\n\nLe script a détecté des mails de recrutement importants, mais l'entreprise n'est pas marquée 'En attente' dans votre Sheet.\n\n" +
        "Détails :\n- " + alertes.join("\n- ") +
        "\n\nAucune modification n'a été faite dans votre tableau.";

    MailApp.sendEmail(destinataire, sujet, corps);
    console.log("[MAIL] Alerte envoyée à " + destinataire);
}

/**
 * Création de l'événement Calendrier pour les entretiens
 */
function creerEvenementCalendrier(entreprise, rdv, mailLink) {
    try {
        const start = new Date(`${rdv.date}T${rdv.heure}:00`);
        const end = new Date(start.getTime() + (rdv.duree || 60) * 60000);

        CalendarApp.getDefaultCalendar().createEvent(
            `Entretien : ${entreprise}`,
            start,
            end,
            {
                description: `Lien vers le mail : ${mailLink}`,
                location: entreprise
            }
        );
        console.log(`[CALENDAR] Événement créé pour ${entreprise} le ${rdv.date}`);
    } catch (e) {
        console.error("Erreur Calendrier: " + e);
    }
}

/**
 * Récupère un paramètre depuis l'onglet "config" — chargé une seule fois par exécution.
 */
function getParam(cle) {
    if (!_configCache) {
        try {
            const ss = SpreadsheetApp.getActiveSpreadsheet();
            const sheetConfig = ss.getSheetByName('config');
            _configCache = {};
            if (!sheetConfig) return null;
            const data = sheetConfig.getDataRange().getValues();
            for (let i = 0; i < data.length; i++) {
                if (data[i][0]) _configCache[String(data[i][0])] = data[i][1];
            }
        } catch (e) {
            console.error("Erreur chargement config : " + e);
            return null;
        }
    }
    const val = _configCache[cle];
    return val !== undefined ? val : null;
}

/**
 * Écrit un paramètre dans l'onglet "config" et invalide le cache.
 */
function setParam(cle, valeur) {
    _configCache = null;
    try {
        const ss = SpreadsheetApp.getActiveSpreadsheet();
        const sheetConfig = ss.getSheetByName('config');
        if (!sheetConfig) return;

        const data = sheetConfig.getDataRange().getValues();
        for (let i = 0; i < data.length; i++) {
            if (data[i][0] === cle) {
                sheetConfig.getRange(i + 1, 2).setValue(valeur);
                return;
            }
        }
        sheetConfig.appendRow([cle, valeur]);
    } catch (e) {
        console.error("Erreur setParam : " + e.toString());
    }
}

function normaliserS1(t) {
    return normaliserTexte(t);
}

function appliquerLabelVerdict(thread, statut) {
    const labels = {
        "Refusé": "IA-Réponse-Refusée",
        "Entretien": "IA-Réponse-Entretien",
        "Accepté": "IA-Réponse-Acceptée"
    };

    // Supprimer anciens labels
    const anciensLabels = [
        "IA-Réponse-Refusée",
        "IA-Réponse-Entretien",
        "IA-Réponse-Acceptée",
        "IA-Réponse-En-Cours"
    ];

    anciensLabels.forEach(nom => {
        const label = GmailApp.getUserLabelByName(nom);
        if (label) thread.removeLabel(label);
    });

    // Appliquer nouveau label seulement si valide
    const labelName = labels[statut];
    if (!labelName) {
        console.log(`[LABEL] Aucun label appliqué pour statut = ${statut}`);
        return;
    }

    let label = GmailApp.getUserLabelByName(labelName);
    if (!label) {
        label = GmailApp.createLabel(labelName);
    }

    thread.addLabel(label);
    console.log(`[LABEL] ${labelName} appliqué`);
}