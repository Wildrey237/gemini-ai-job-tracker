/**
 * Faux serveur pour l'aperçu local de l'interface (tests/ui/apercu.js).
 * Remplace google.script.run : window.JT_SIMULATION(nom, args) -> Promise<{ok, data}>.
 * Paramètres d'URL : ?theme=ROSE&sombre=1&vide=1&visite=1&onboarding=CLE&rodage=termine
 * Données fictives uniquement.
 */
(function () {
  const q = new URLSearchParams(location.search);
  const vide = q.get("vide") === "1";
  const jour = n => new Date(Date.now() - n * 86400000).toISOString();
  const futur = n => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().substring(0, 10); };

  const candidatures = vide ? [] : [
    {id: "c1", entreprise: "L'Oréal", poste: "Stage Chef de projet marketing", lieu: "Clichy", type_contrat: "STAGE", statut: "ENTRETIEN", date_envoi: jour(19), date_derniere_activite: jour(2), cree_le: jour(19), lien_offre: "https://exemple.fr/offre/1", notes: "Contact : recruteuse RH. Préparer des exemples de projets marketing.", prochaine_etape: "Entretien " + futur(2).split("-").reverse().slice(0, 2).join("/") + " 14h00", joursSansNouvelles: 0},
    {id: "c2", entreprise: "Decathlon", poste: "Stage Assistant(e) RH", lieu: "Lille", type_contrat: "STAGE", statut: "ENVOYEE", date_envoi: jour(15), date_derniere_activite: jour(15), cree_le: jour(15), joursSansNouvelles: 15},
    {id: "c3", entreprise: "Sephora", poste: "Stage Business Developer", lieu: "Paris", type_contrat: "STAGE", statut: "ENVOYEE", date_envoi: jour(21), date_derniere_activite: jour(21), cree_le: jour(21), joursSansNouvelles: 21},
    {id: "c4", entreprise: "BNP Paribas", poste: "Stage Analyste", lieu: "Paris", type_contrat: "STAGE", statut: "REFUS", date_envoi: jour(27), date_derniere_activite: jour(7), cree_le: jour(27), joursSansNouvelles: 0},
    {id: "c5", entreprise: "Danone", poste: "Stage Supply Chain", lieu: "Paris", type_contrat: "STAGE", statut: "A_POSTULER", date_envoi: null, date_derniere_activite: jour(1), cree_le: jour(1), joursSansNouvelles: 0},
    {id: "c6", entreprise: "Airbus", poste: "Stage Contrôle de gestion", lieu: "Toulouse", type_contrat: "STAGE", statut: "ENVOYEE", date_envoi: jour(3), date_derniere_activite: jour(3), cree_le: jour(3), joursSansNouvelles: 0},
    {id: "c8", entreprise: "Michelin", poste: "Stage Marketing produit", lieu: "Clermont-Ferrand", type_contrat: "STAGE", statut: "SANS_REPONSE", date_envoi: jour(75), date_derniere_activite: jour(15), cree_le: jour(75), joursSansNouvelles: 0}
  ];
  const propositions = vide ? [] : [
    {id: "p1", type: "NOUVELLE", categorie: "ACCUSE_RECEPTION", confiance: 0.92, entreprise: "Danone", poste: "Stage Supply Chain", lieu: "Paris",
      preuve: "Nous avons bien reçu votre candidature pour le poste de stagiaire Supply Chain", expediteur: "Danone Talents <recrutement@danone.com>", recu_le: jour(2),
      permalink: "https://mail.google.com/mail/#all/1", candidats: [{id: "c5", entreprise: "Danone", poste: "Stage Supply Chain", statut: "A_POSTULER"}], candidature_id: "", choixRequis: false, faibleConfiance: false},
    {id: "p2", type: "MISE_A_JOUR", categorie: "REFUS", confiance: 0.95, entreprise: "Sephora", poste: "Stage Business Developer",
      preuve: "Après étude attentive de votre profil, nous ne pouvons pas donner suite", expediteur: "talents@sephora.fr", recu_le: jour(1),
      permalink: "https://mail.google.com/mail/#all/2", candidats: [{id: "c3", entreprise: "Sephora", poste: "Stage Business Developer", statut: "ENVOYEE"}], candidature_id: "c3", choixRequis: false, faibleConfiance: false},
    {id: "p3", type: "MISE_A_JOUR", categorie: "ENTRETIEN", confiance: 0.62, entreprise: "Airbus", poste: "", date_evenement: futur(5), heure_evenement: "10:30",
      preuve: "Nous souhaiterions échanger avec vous lors d'un premier entretien", expediteur: "no-reply@airbus.com", recu_le: jour(0),
      permalink: "", candidats: [{id: "c6", entreprise: "Airbus", poste: "Stage Contrôle de gestion", statut: "ENVOYEE"}, {id: "c7", entreprise: "Airbus", poste: "Stage Achats", statut: "ENVOYEE"}],
      candidature_id: "", choixRequis: true, faibleConfiance: true}
  ];
  const offres = vide ? [] : [
    {id: "o1", source: "LinkedIn", recu_le: jour(0), pertinence: "FORTE", poste: "Stage Chargé(e) de communication", entreprise: "Galeries Lafayette", lieu: "Paris", contrat: "STAGE", raison: "Poste débutant dans ton domaine", lien: "https://exemple.fr/o1", etat: "NOUVELLE"},
    {id: "o2", source: "Welcome to the Jungle", recu_le: jour(1), pertinence: "MOYENNE", poste: "Assistant(e) chef de produit", entreprise: "Pernod Ricard", lieu: "Paris", contrat: "", raison: "Domaine correspondant, contrat non précisé", lien: "https://exemple.fr/o2", etat: "NOUVELLE"},
    {id: "o3", source: "Indeed", recu_le: jour(1), pertinence: "FORTE", poste: "Alternance Business Developer", entreprise: "Doctolib", lieu: "Levallois", contrat: "ALTERNANCE", raison: "Contrat et domaine correspondent à tes critères", lien: "https://exemple.fr/o3", etat: "NOUVELLE"}
  ];
  const reglages = {
    PRENOM: "Camille", EMAIL_RAPPEL: "", THEME: q.get("theme") || "CLASSIQUE", MODE_SOMBRE: q.get("sombre") === "1", RAPPEL_ACTIF: true, RAPPEL_HEURE: 19, RAPPEL_WEEKEND: false,
    OBJECTIF_JOUR: 2, RELANCE_JOURS: 14, SANS_REPONSE_JOURS: 60, SCAN_PAR_JOUR: 3, TYPES_CONTRAT: ["STAGE", "ALTERNANCE"], DOMAINES: ["Marketing", "Communication"], VILLES: ["Paris"],
    SOURCES_NEWSLETTERS: ["jobalerts-noreply@linkedin.com", "alert@indeed.com"], DOMAINES_IGNORES: [], ARCHIVER_NEWSLETTERS: false, MODELE_SUIVI: "gemini-3.5-flash-lite",
    MODELE_SOURCING: "gemini-3.8-flash", RPM_MAX: 8, APPELS_IA_MAX_JOUR: 40, DRY_RUN: q.get("rodage") !== null, LOT_ATTENTE_MAX_H: 12, OFFRES_SANS_CONTRAT: "AFFICHER",
    RODAGE_DEBUT: "2026-12-09"
  };
  const rodage = q.get("rodage") === "termine"
    ? {enCours: false, termine: true, dryRun: true, message: "Ta période de rodage est terminée. Relis l'onglet « Echantillons », puis désactive le mode test dans Réglages > Avancé."}
    : q.get("rodage") ? {enCours: true, termine: false, dryRun: true, jour: 3, message: "Période de rodage : jour 3 sur 7. L'app observe tes mails sans rien modifier."}
      : {enCours: false, termine: false, dryRun: false};
  const semaines = [];
  for (let i = 11; i >= 0; i--) semaines.push({debut: futur(-7 * i), envois: vide ? 0 : [2, 3, 1, 4, 2, 5, 2, 5, 3, 1, 4, 2][11 - i]});

  const R = {
    apiEtat: () => ({autorise: true, email: "camille@exemple.fr", etape: q.get("onboarding") || "TERMINE", espace: {existe: !q.get("onboarding") || ["CLE", "CRITERES", "AUTOMATISATION"].indexOf(q.get("onboarding")) !== -1, introuvable: false, url: ""},
      aCleGemini: true, automatisationActive: true, prenom: "Camille", theme: reglages.THEME, sombre: reglages.MODE_SOMBRE, typesContrat: reglages.TYPES_CONTRAT, ia: {}, rodage: rodage}),
    apiAccueil: () => ({kpi: vide ? {total: 0, aPostuler: 0, envoyees: 0, entretiens: 0, offres: 0, refus: 0, envoyeesTotal: 0, envoyeesSemaine: 0, tauxReponse: 0}
        : {total: 6, aPostuler: 1, envoyees: 3, entretiens: 1, offres: 0, refus: 1, envoyeesTotal: 5, envoyeesSemaine: 1, tauxReponse: 40},
      aValider: propositions.length, nouvellesOffres: offres.length, offresFortes: 2, objectifJour: {fait: 0, objectif: 2},
      entretiensAVenir: vide ? [] : [{candidature_id: "c1", entreprise: "L'Oréal", poste: "Stage Chef de projet marketing", date: futur(2), heure: "14:00"}],
      relances: vide ? [] : [{id: "c3", entreprise: "Sephora", jours: 21}, {id: "c2", entreprise: "Decathlon", jours: 15}], nbRelances: 2,
      dernierScan: jour(0), automatisationActive: true, ia: q.get("pause") ? {enPause: true, messagePause: "Analyse IA en pause jusqu'à demain : le nombre maximum d'appels du jour est atteint."} : {}, rodage: rodage, prenom: "Camille"}),
    apiListerCandidatures: () => candidatures,
    apiCandidature: id => Object.assign({}, candidatures.find(c => c.id === id) || candidatures[0], {
      historique: [{date: jour(2), type: "ENTRETIEN", statut: "ENTRETIEN", texte: "Entretien proposé : premier échange RH"}, {date: jour(4), type: "RELANCE", texte: "Relance envoyée"},
        {date: jour(19), type: "STATUT", statut: "ENVOYEE", texte: "Statut : À postuler → Envoyée"}, {date: jour(19), type: "CREATION", texte: "Candidature ajoutée"}],
      propositionsEnAttente: []}),
    apiListerPropositions: () => propositions,
    apiListerOffres: (etat, page) => { const l = offres.filter(o => o.etat === etat); return {offres: l, total: l.length, page: page || 0, parPage: 50, suivante: false}; },
    apiDemarrage: () => ({etat: R.apiEtat(), accueil: R.apiEtat().etape === "TERMINE" ? R.apiAccueil() : null, guide: R.apiEtat().etape === "TERMINE" ? R.apiGuide() : null}),
    apiStats: () => ({semaines: semaines, repartition: vide ? {A_POSTULER: 0, ENVOYEE: 0, ENTRETIEN: 0, OFFRE: 0, SANS_REPONSE: 0, REFUS: 0, ABANDON: 0} : {A_POSTULER: 4, ENVOYEE: 12, ENTRETIEN: 3, OFFRE: 0, SANS_REPONSE: 3, REFUS: 6, ABANDON: 0},
      envoyees: vide ? 0 : 24, repondues: 9, tauxReponse: vide ? 0 : 38, tauxEntretien: 13, delaiMedianJours: vide ? null : 12, nbDelais: 9}),
    apiReglages: () => ({reglages: reglages, modifiables: [], aCleGemini: true, email: "camille@exemple.fr", automatisationActive: true, urlFichier: "https://docs.google.com/spreadsheets/d/x",
      ia: {}, rodage: rodage, lienDebug: "", sourcesProposees: [{expediteur: "carrieres@ecole-exemple.fr", nom: "École Carrières", raison: "Liste chaque semaine des offres de stage"}], modeles: {connus: true, MODELE_SUIVI: [{id: "gemini-3.5-flash-lite", recommande: true}, {id: "gemini-3.8-flash"}, {id: "gemini-3.1-flash-lite"}],
        MODELE_SOURCING: [{id: "gemini-3.8-flash", recommande: true}, {id: "gemini-3.5-flash-lite"}]}}),
    apiGuide: () => ({visiteFaite: q.get("visite") !== "1", astucesVues: q.get("astuces") === "0" ? ["fiche", "ajouter", "offres", "stats", "valider-confiance"] : [], checklist: vide ? {} : {PREMIERE_CANDIDATURE: true, THEME_CHOISI: true}, checklistMasquee: false}),
    apiEnregistrerGuide: () => true,
    apiEnregistrerReglages: obj => { Object.assign(reglages, obj); return {reglages: reglages, effets: []}; },
    apiValiderProposition: () => ({candidature: candidatures[0], agenda: null}),
    apiIgnorerProposition: id => ({id: id}),
    apiChangerStatut: (id, statut) => Object.assign({}, candidatures.find(c => c.id === id), {statut: statut}),
    apiChangerEtatOffre: (id, etat) => ({offre: {id: id, etat: etat}, candidature: etat === "GARDEE" ? candidatures[4] : null}),
    apiEnregistrerCandidature: obj => Object.assign({id: "c9"}, obj),
    apiNoterRelance: id => candidatures.find(c => c.id === id),
    apiDetecterSources: () => ({nouvelles: [], proposees: [], erreur: ""}),
    apiRepondreSource: () => ({proposees: [], sources: []}),
    apiLancerScan: () => ({message: "2 nouvelle(s) réponse(s) à valider · 3 nouvelle(s) offre(s)."})
  };
  // ?etape=N : lance la visite guidée et avance jusqu'à l'étape N (captures d'écran automatiques)
  if (q.get("etape")) {
    // Captures en « temps virtuel » : les transitions CSS n'avancent pas, on les coupe pour l'aperçu.
    document.write("<style>.guide-spot{transition:none!important}</style>");
    window.addEventListener("load", () => setTimeout(() => {
      window.Guide.demarrer();
      let n = +q.get("etape") - 1;
      (function avancer() {
        if (n-- <= 0) return;
        setTimeout(() => { const b = document.querySelector(".guide-bulle .suiv"); if (b) b.click(); avancer(); }, 700);
      })();
    }, 600));
  }
  window.JT_SIMULATION = (nom, args) => new Promise(ok => setTimeout(() => {
    const fn = R[nom];
    ok(fn ? {ok: true, data: fn.apply(null, args)} : {ok: false, code: "INCONNU", erreur: "Simulation : " + nom + " absent"});
  }, 60));
})();
