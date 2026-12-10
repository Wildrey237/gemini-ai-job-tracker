/**
 * SCHÉMA DU SHEET UTILISATEUR
 * Uniquement des données littérales : rien ici ne dépend d'un autre fichier
 * (Apps Script charge les fichiers dans un ordre non garanti).
 *
 * Types de colonnes :
 *   "date" -> objet Date dans le Sheet
 *   "json" -> chaîne JSON dans le Sheet, objet/tableau en mémoire
 *   "nombre", "texte"
 */

/** Version du schéma. À incrémenter à chaque migration (voir setup.js). */
const JT_SCHEMA_VERSION = 5;

const JT_ENUMS = {
    TYPE_CONTRAT: ["STAGE", "ALTERNANCE", "CDI", "CDD", "JOB", "AUTRE"],
    STATUT: ["A_POSTULER", "ENVOYEE", "ENTRETIEN", "OFFRE", "SANS_REPONSE", "REFUS", "ABANDON"],
    SOURCE: ["MANUEL", "IA_MAIL", "OFFRE_NEWSLETTER", "IMPORT"],
    TYPE_PROPOSITION: ["NOUVELLE", "MISE_A_JOUR", "ACTION_REQUISE"],
    CATEGORIE: ["ACCUSE_RECEPTION", "REFUS", "ENTRETIEN", "OFFRE", "ACTION_REQUISE", "NON_PERTINENT"],
    ETAT_PROPOSITION: ["EN_ATTENTE", "VALIDEE", "IGNOREE"],
    PERTINENCE: ["FORTE", "MOYENNE"],
    ETAT_OFFRE: ["NOUVELLE", "GARDEE", "IGNOREE"]
};

const JT_ONGLETS = {
    Candidatures: {
        colonnes: [
            ["id", "texte"], ["entreprise", "texte"], ["poste", "texte"], ["lieu", "texte"],
            ["type_contrat", "texte"], ["statut", "texte"], ["date_envoi", "date"],
            ["date_derniere_activite", "date"], ["prochaine_etape", "texte"], ["lien_offre", "texte"],
            ["source", "texte"], ["notes", "texte"], ["historique", "json"], ["thread_ids", "texte"],
            ["domaine_expediteur", "texte"], ["cree_le", "date"], ["maj_le", "date"], ["reference", "texte"]
        ],
        validations: {type_contrat: "TYPE_CONTRAT", statut: "STATUT", source: "SOURCE"}
    },
    A_valider: {
        colonnes: [
            ["id", "texte"], ["type", "texte"], ["candidature_id", "texte"], ["categorie", "texte"],
            ["confiance", "nombre"], ["entreprise", "texte"], ["poste", "texte"], ["lieu", "texte"],
            ["date_evenement", "texte"], ["heure_evenement", "texte"], ["lien_offre", "texte"],
            ["preuve", "texte"], ["resume", "texte"], ["expediteur", "texte"], ["sujet", "texte"],
            ["thread_id", "texte"], ["permalink", "texte"], ["recu_le", "date"], ["etat", "texte"],
            ["traite_le", "date"], ["candidats", "json"], ["reference", "texte"]
        ],
        validations: {type: "TYPE_PROPOSITION", categorie: "CATEGORIE", etat: "ETAT_PROPOSITION"}
    },
    Offres: {
        colonnes: [
            ["id", "texte"], ["entreprise", "texte"], ["poste", "texte"], ["lieu", "texte"],
            ["contrat", "texte"], ["pertinence", "texte"], ["raison", "texte"], ["lien", "texte"],
            ["source", "texte"], ["recu_le", "date"], ["cle", "texte"], ["etat", "texte"],
            ["candidature_id", "texte"]
        ],
        validations: {pertinence: "PERTINENCE", etat: "ETAT_OFFRE"}
    },
    Reglages: {
        colonnes: [["cle", "texte"], ["valeur", "texte"]],
        validations: {}
    },
    logs: {
        colonnes: [
            ["Date", "date"], ["Heure", "texte"], ["Fonction", "texte"], ["Message", "texte"],
            ["Erreur", "texte"], ["Message d'erreur", "texte"]
        ],
        validations: {}
    }
};

if (typeof module !== "undefined") {
    module.exports = {JT_SCHEMA_VERSION, JT_ENUMS, JT_ONGLETS};
}
