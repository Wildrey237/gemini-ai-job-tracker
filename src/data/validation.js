/**
 * VALIDATION D'UNE PROPOSITION — le seul chemin par lequel une détection (IA ou N3) arrive dans Candidatures,
 * et toujours après un clic de l'utilisatrice.
 *
 * planValidation_ (pure) décide de ce qui change ; appliquerProposition_ l'écrit.
 * À la validation, l'app apprend la conversation (thread_id) et l'expéditeur (cleExpediteur_) :
 * le rapprochement des mails suivants s'améliore au fil du temps.
 */

/** Champs qu'on peut corriger sur la carte « À valider » avant de valider. */
const JT_CORRECTIONS_PROPOSITION = ["categorie", "entreprise", "poste", "lieu", "date_evenement", "heure_evenement", "lien_offre", "type_contrat", "reference"];

/** Valeur spéciale de candidatureIdChoisie : « c'est une nouvelle candidature ». */
const JT_CHOIX_NOUVELLE = "NOUVELLE";

/** Statut de candidature correspondant à une catégorie de mail. */
const JT_STATUT_PAR_CATEGORIE = {ACCUSE_RECEPTION: "ENVOYEE", REFUS: "REFUS", ENTRETIEN: "ENTRETIEN", OFFRE: "OFFRE"};

/** Libellés d'événement affichés dans l'historique. */
const JT_LIBELLES_CATEGORIE = {
    ACCUSE_RECEPTION: "Candidature bien reçue", REFUS: "Réponse négative", ENTRETIEN: "Entretien proposé",
    OFFRE: "Proposition reçue", ACTION_REQUISE: "Action demandée par le recruteur", NON_PERTINENT: "Mail sans rapport"
};

/** Corrections du front -> champs propres (lève une erreur lisible si invalide). */
function nettoyerCorrections_(corrections) {
    const c = corrections || {};
    const res = {};
    JT_CORRECTIONS_PROPOSITION.forEach(k => {
        if (c[k] === undefined || c[k] === null) return;
        res[k] = String(c[k]).trim().substring(0, 500);
    });
    if (res.categorie && JT_ENUMS.CATEGORIE.indexOf(res.categorie) === -1) throw erreurUtilisateur_(`Catégorie inconnue : ${res.categorie}`);
    if (res.date_evenement && !/^\d{4}-\d{2}-\d{2}$/.test(res.date_evenement)) throw erreurUtilisateur_("La date doit être au format AAAA-MM-JJ.");
    if (res.heure_evenement && !/^([01]\d|2[0-3]):[0-5]\d$/.test(res.heure_evenement)) throw erreurUtilisateur_("L'heure doit être au format HH:MM.");
    if (res.lien_offre && !/^https?:\/\//i.test(res.lien_offre)) throw erreurUtilisateur_("Le lien doit commencer par http:// ou https://");
    if (res.type_contrat && JT_ENUMS.TYPE_CONTRAT.indexOf(res.type_contrat) === -1) throw erreurUtilisateur_(`Type de contrat inconnu : ${res.type_contrat}`);
    return res;
}

/** « 2026-12-11 » + « 14:00 » -> « Entretien 11/12 14h00 ». */
function libelleProchaineEtape_(categorie, date, heure, resume) {
    if (categorie === "ENTRETIEN") {
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
        if (!m) return "Entretien à planifier";
        return `Entretien ${m[3]}/${m[2]}` + (heure ? " " + heure.replace(":", "h") : "");
    }
    if (categorie === "ACTION_REQUISE") return resume ? String(resume).substring(0, 120) : "Répondre au recruteur";
    if (categorie === "OFFRE") return "Répondre à la proposition";
    return null;
}

/**
 * Ce que la validation va faire (pure).
 * p : proposition (ligne A_valider) ; corr : corrections nettoyées
 * cible : candidature existante choisie (objet) ou null ; choixNouvelle : true si l'utilisatrice a choisi « nouvelle »
 * Renvoie {action: "CREER"|"METTRE_A_JOUR", champs (création), maj (champs à modifier), evenement, apprendre, agenda}
 */
function planValidation_(p, corr, cible, choixNouvelle, maintenant) {
    const v = Object.assign({}, {
        categorie: p.categorie, entreprise: p.entreprise, poste: p.poste, lieu: p.lieu,
        date_evenement: p.date_evenement, heure_evenement: p.heure_evenement, lien_offre: p.lien_offre, type_contrat: "",
        reference: p.reference || ""
    }, corr || {});
    if (v.categorie === "NON_PERTINENT") throw erreurUtilisateur_("Ce mail est marqué « sans rapport » : ignore-le plutôt.");
    const recu = estDate_(p.recu_le) ? p.recu_le : maintenant;
    const evenement = {
        type: v.categorie,
        texte: JT_LIBELLES_CATEGORIE[v.categorie] + (p.resume ? " : " + p.resume : ""),
        thread_id: p.thread_id || null,
        extra: {
            date: recu.toISOString(),
            statut: JT_STATUT_PAR_CATEGORIE[v.categorie] || null,
            preuve: p.preuve || null,
            date_evenement: v.date_evenement || null,
            heure: v.heure_evenement || null
        }
    };
    const apprendre = {thread_id: p.thread_id || "", expediteur: p.expediteur ? cleExpediteur_(p.expediteur) : null};
    const agenda = v.categorie === "ENTRETIEN" && v.date_evenement ? {date: v.date_evenement, heure: v.heure_evenement || ""} : null;
    const etape = libelleProchaineEtape_(v.categorie, v.date_evenement, v.heure_evenement, p.resume);

    if (!cible) {
        if (!choixNouvelle && p.type !== "NOUVELLE") {
            throw erreurUtilisateur_("Choisis la candidature concernée par ce mail (ou « nouvelle candidature »).", "CHOIX_REQUIS");
        }
        if (!v.entreprise) throw erreurUtilisateur_("Indique le nom de l'entreprise avant de valider.");
        const statut = JT_STATUT_PAR_CATEGORIE[v.categorie] || "ENVOYEE";
        return {
            action: "CREER",
            champs: {
                entreprise: v.entreprise, poste: v.poste || "", lieu: v.lieu || "", type_contrat: v.type_contrat || "",
                statut: statut, date_envoi: recu, prochaine_etape: etape || "", lien_offre: v.lien_offre || "",
                reference: v.reference || ""
            },
            evenement: evenement, apprendre: apprendre, agenda: agenda
        };
    }

    const maj = {};
    const statutVise = JT_STATUT_PAR_CATEGORIE[v.categorie];
    // Un accusé de réception ne fait jamais reculer une candidature déjà plus avancée.
    if (v.categorie === "ACCUSE_RECEPTION") {
        // « À postuler » -> envoyée ; « Sans réponse » -> l'entreprise s'est manifestée, retour en attente.
        if (cible.statut === "A_POSTULER" || cible.statut === "SANS_REPONSE") maj.statut = "ENVOYEE";
        if (!cible.date_envoi) maj.date_envoi = recu;
    } else if (statutVise && statutVise !== cible.statut) {
        maj.statut = statutVise;
    }
    if (etape) maj.prochaine_etape = etape;
    else if (maj.statut === "REFUS") maj.prochaine_etape = "";
    ["poste", "lieu", "lien_offre", "type_contrat", "reference"].forEach(k => {
        if (v[k] && !cible[k]) maj[k] = v[k];
    });
    return {action: "METTRE_A_JOUR", maj: maj, evenement: evenement, apprendre: apprendre, agenda: agenda};
}

/** Ajoute un thread_id à la liste « a,b,c » (sans doublon). */
function ajouterThreadId_(liste, threadId) {
    const ids = String(liste || "").split(",").map(s => s.trim()).filter(Boolean);
    if (threadId && ids.indexOf(threadId) === -1) ids.push(threadId);
    return ids.join(",");
}

/**
 * Valide une proposition : crée ou met à jour la candidature, apprend thread + expéditeur,
 * crée l'événement Agenda pour un entretien daté, marque la proposition VALIDEE.
 * Renvoie {candidature, agenda: {ok, lien|message} | null}.
 */
function appliquerProposition_(id, corrections, candidatureIdChoisie) {
    const p = trouverParId_("A_valider", id);
    if (!p) throw erreurUtilisateur_("Cette proposition n'existe plus.");
    if (p.etat !== "EN_ATTENTE") throw erreurUtilisateur_("Cette proposition a déjà été traitée.");
    const corr = nettoyerCorrections_(corrections);
    const choixNouvelle = candidatureIdChoisie === JT_CHOIX_NOUVELLE;
    const idCible = choixNouvelle ? null : (candidatureIdChoisie || p.candidature_id || null);
    const cible = idCible ? trouverParId_("Candidatures", idCible) : null;
    if (idCible && !cible) throw erreurUtilisateur_("La candidature choisie n'existe plus.");
    const maintenant = new Date();
    const plan = planValidation_(p, corr, cible, choixNouvelle, maintenant);

    let c;
    if (plan.action === "CREER") {
        c = creerCandidature_(plan.champs, {
            source: "IA_MAIL",
            historique: [{date: maintenant.toISOString(), type: "CREATION", texte: "Candidature détectée dans tes mails"}],
            thread_ids: plan.apprendre.thread_id,
            domaine_expediteur: plan.apprendre.expediteur || ""
        });
    } else {
        c = cible;
        Object.keys(plan.maj).forEach(k => {
            if (k !== "statut") c[k] = plan.maj[k];
        });
        if (plan.maj.statut) {
            ajouterEvenementMemoire_(c, "STATUT", `Statut : ${libelleStatut_(c.statut)} → ${libelleStatut_(plan.maj.statut)}`, null, {statut: plan.maj.statut});
            c.statut = plan.maj.statut;
        }
        c.thread_ids = ajouterThreadId_(c.thread_ids, plan.apprendre.thread_id);
        if (plan.apprendre.expediteur && !c.domaine_expediteur) c.domaine_expediteur = plan.apprendre.expediteur;
    }
    // L'événement est daté à la réception du mail (sert au délai de réponse dans les statistiques).
    ajouterEvenementMemoire_(c, plan.evenement.type, plan.evenement.texte, plan.evenement.thread_id, plan.evenement.extra);
    majObjets_("Candidatures", [c]);

    let agenda = null;
    if (plan.agenda) {
        agenda = creerEvenementAgenda_({
            entreprise: c.entreprise, poste: c.poste, date: plan.agenda.date, heure: plan.agenda.heure,
            permalink: p.permalink, preuve: p.preuve
        });
        if (agenda.ok) {
            ajouterEvenementMemoire_(c, "AGENDA", "Ajouté à ton agenda", null, {lien: agenda.lien});
            majObjets_("Candidatures", [c]);
        }
    }

    p.etat = "VALIDEE";
    p.traite_le = maintenant;
    p.candidature_id = c.id;
    majObjets_("A_valider", [p]);
    return {candidature: c, agenda: agenda};
}

if (typeof module !== "undefined") {
    module.exports = {nettoyerCorrections_, planValidation_, libelleProchaineEtape_, ajouterThreadId_};
}
