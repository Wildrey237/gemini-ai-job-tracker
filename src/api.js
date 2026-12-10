/**
 * API DE L'APP — fonctions appelées par le front via google.script.run (section 7).
 *
 * Toutes passent par api_() (Code.js) : contrôle d'accès, espace présent, migration, try/catch,
 * retour {ok, data} ou {ok:false, code, erreur}, log en cas d'erreur.
 * Les dates partent en chaînes ISO (objetPublic_) : google.script.run ne transmet pas les objets Date.
 * La clé Gemini n'est JAMAIS renvoyée (seulement aCleGemini).
 * Les fonctions d'onboarding (apiEtat, apiCreerEspace…) sont dans Code.js.
 */

/* ---------------------------------------------------------------------------
 * ACCUEIL
 * ------------------------------------------------------------------------- */

/*
 * Cache des lectures (CacheService utilisateur, 6 h) : accueil, listes, stats, pages d'offres.
 * Effacé à CHAQUE écriture (repo, réglages, pipelines) : jamais périmé. La clé contient le jour,
 * pour que les calculs « depuis N jours » (relances, ancienneté) soient refaits chaque jour.
 */
const JT_CACHE_LECTURES_S = 21600;
const JT_CACHE_PREFIXE = "JT_L1_";
const JT_CACHE_NOMS = ["accueil", "candidatures", "propositions", "stats"].concat(
    ["NOUVELLE", "GARDEE", "IGNOREE"].reduce((acc, e) => acc.concat([0, 1, 2, 3, 4, 5].map(p => "offres_" + e + "_" + p)), []));

function cleCacheLecture_(nom) {
    return JT_CACHE_PREFIXE + nom + "_" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd");
}

/** Résultat de fn() en cache utilisateur (6 h, effacé à chaque écriture). */
function lectureEnCache_(nom, fn) {
    const cache = CacheService.getUserCache();
    const cle = cleCacheLecture_(nom);
    try {
        const v = cache.get(cle);
        if (v) return JSON.parse(v);
    } catch (e) {
        // Cache illisible : on recalcule.
    }
    const res = fn();
    try {
        const texte = JSON.stringify(res);
        if (texte.length < 95000) cache.put(cle, texte, JT_CACHE_LECTURES_S);
    } catch (e) {
        // Trop gros pour le cache (100 Ko max) : on s'en passe.
    }
    return res;
}

/** Efface toutes les lectures en cache (appelé à chaque écriture dans le Sheet, les réglages ou après un scan). */
function invaliderCachesLecture_() {
    try {
        CacheService.getUserCache().removeAll(JT_CACHE_NOMS.map(cleCacheLecture_));
    } catch (e) {
        // Cache indisponible : rien à oublier.
    }
}

/**
 * Données de l'Accueil, en cache utilisateur (6 h, effacé à chaque écriture).
 * Offres : seules les colonnes etat / pertinence / entreprise sont lues (pas toute la table).
 */
function donneesAccueil_() {
    return lectureEnCache_("accueil", calculerDonneesAccueil_);
}

function calculerDonneesAccueil_() {
    const r = reglages_();
    // Les données [TEST] (test_api_*) ne comptent ni dans les KPI, ni dans les relances.
    const res = calculerAccueil_(
        sansDonneesTest_(lireTable_("Candidatures").lignes), sansDonneesTest_(lireTable_("A_valider").lignes),
        sansDonneesTest_(lireColonnes_("Offres", ["etat", "pertinence", "entreprise"])), r, new Date()
    );
    const dernier = parseInt(propUtilisateur_(JT_CURSEUR_SUIVI) || "0", 10);
    res.dernierScan = dernier ? new Date(dernier * 1000).toISOString() : null;
    res.automatisationActive = automatisationActive_();
    res.ia = etatIA_();
    res.rodage = etatRodage_();
    res.prenom = r.PRENOM;
    // Mails déjà traités à la main (même statut) : signalés, rien n'a été modifié.
    res.dejaAJour = lireDejaAJour_();
    return res;
}

/** Accès (administrateur) : liste des personnes autorisées. */
function apiAcces() {
    return api_("apiAcces", () => {
        if (!estAdmin_()) throw erreurUtilisateur_("Seul l'administrateur peut gérer les accès.", "ACCES_REFUSE");
        return {autorises: utilisateursAutorises_(), moi: utilisateurCourant_()};
    });
}

/** Accès (administrateur) : ajoute une adresse. La personne ouvre ensuite le lien de l'app avec ce compte Google. */
function apiAjouterAcces(email) {
    return api_("apiAjouterAcces", () => ({autorises: modifierUtilisateursAutorises_(email, true), moi: utilisateurCourant_()}));
}

/** Accès (administrateur) : retire une adresse (ses données restent dans SON Drive). */
function apiRetirerAcces(email) {
    return api_("apiRetirerAcces", () => ({autorises: modifierUtilisateursAutorises_(email, false), moi: utilisateurCourant_()}));
}

/** Ferme le bandeau « déjà à jour » de l'accueil. */
function apiFermerDejaAJour() {
    return api_("apiFermerDejaAJour", () => {
        setPropUtilisateur_(JT_PROP_DEJA_A_JOUR, "[]");
        invaliderCachesLecture_();
        return true;
    });
}

/** KPI, à valider, nouvelles offres, actions (entretiens à venir, relances), dernier scan, quota IA, rodage. */
function apiAccueil() {
    return api_("apiAccueil", () => donneesAccueil_());
}

/**
 * Démarrage de l'app en UN aller-retour : état (onboarding, thème…), accueil et guide.
 * accueil et guide sont null tant que l'onboarding n'est pas terminé.
 */
function apiDemarrage() {
    return api_("apiDemarrage", () => {
        const etat = etatApp_();
        const pret = etat.espace.existe && etat.etape === "TERMINE";
        return {etat: etat, accueil: pret ? donneesAccueil_() : null, guide: pret ? guideEtat_() : null};
    }, {espace: false});
}

/* ---------------------------------------------------------------------------
 * CANDIDATURES
 * ------------------------------------------------------------------------- */

/** Liste filtrée {statut, recherche}, triée par dernière activité. */
function apiListerCandidatures(filtre) {
    const f = filtre || {};
    const sansFiltre = !f.statut && !f.recherche;
    return api_("apiListerCandidatures", () => sansFiltre ? lectureEnCache_("candidatures", () => listeCandidaturesPublique_(f)) : listeCandidaturesPublique_(f));
}

/** Liste des candidatures pour le front (sans historique, avec le nombre de jours sans nouvelles). */
function listeCandidaturesPublique_(filtre) {
    const r = reglages_();
    const maintenant = new Date();
    return listerCandidatures_(filtre || {}).map(c => {
        const o = objetPublic_(c);
        delete o.historique;
        o.joursSansNouvelles = estDonneeTest_(c) ? 0 : joursSansNouvelles_(c, maintenant, r.RELANCE_JOURS);
        return o;
    });
}

/** Détail d'une candidature + historique (plus récent d'abord) + propositions en attente qui la concernent. */
function apiCandidature(id) {
    return api_("apiCandidature", () => {
        const c = trouverParId_("Candidatures", id);
        if (!c) throw erreurUtilisateur_("Candidature introuvable.");
        const o = objetPublic_(c);
        o.historique = historiqueAffichable_(c.historique);
        o.joursSansNouvelles = joursSansNouvelles_(c, new Date(), reglage_("RELANCE_JOURS"));
        o.propositionsEnAttente = listerPropositions_("EN_ATTENTE")
            .filter(p => p.candidature_id === id || (p.candidats || []).some(x => x.id === id))
            .map(objetPublic_);
        return o;
    });
}

/** Création (sans id) ou modification (avec id). Champs validés côté serveur. */
function apiEnregistrerCandidature(obj) {
    return api_("apiEnregistrerCandidature", () => {
        const o = obj || {};
        const c = o.id ? modifierCandidature_(o.id, o) : creerCandidature_(o, {source: "MANUEL"});
        return objetPublic_(c);
    });
}

/** Changement de statut + événement dans l'historique. */
function apiChangerStatut(id, statut, note) {
    return api_("apiChangerStatut", () => objetPublic_(changerStatut_(id, statut, note)));
}

/** « Relance envoyée » : événement + date de dernière activité. */
function apiNoterRelance(id) {
    return api_("apiNoterRelance", () => objetPublic_(noterRelance_(id)));
}

/** « Supprimer » = statut ABANDON. Aucune donnée n'est effacée. */
function apiSupprimerCandidature(id) {
    return api_("apiSupprimerCandidature", () => objetPublic_(abandonnerCandidature_(id)));
}

/* ---------------------------------------------------------------------------
 * À VALIDER
 * ------------------------------------------------------------------------- */

/** Cartes « À valider » (plus récentes d'abord), avec les candidatures possibles. */
function apiListerPropositions() {
    return api_("apiListerPropositions", () => lectureEnCache_("propositions", () => listerPropositions_("EN_ATTENTE").map(p => {
        const o = objetPublic_(p);
        o.libelle = JT_LIBELLES_CATEGORIE[p.categorie] || p.categorie;
        o.faibleConfiance = typeof p.confiance === "number" && p.confiance < 0.7;
        o.choixRequis = !p.candidature_id && p.type !== "NOUVELLE";
        return o;
    })));
}

/**
 * Valide une proposition.
 * corrections : champs corrigés sur la carte ; candidatureIdChoisie : id, « NOUVELLE », ou vide (= celle proposée).
 * Renvoie {candidature, agenda}. agenda.ok = false -> message à afficher (la validation est faite quand même).
 */
function apiValiderProposition(id, corrections, candidatureIdChoisie) {
    return api_("apiValiderProposition", () => {
        const res = appliquerProposition_(id, corrections, candidatureIdChoisie);
        return {candidature: objetPublic_(res.candidature), agenda: res.agenda};
    });
}

function apiIgnorerProposition(id) {
    return api_("apiIgnorerProposition", () => objetPublic_(marquerProposition_(id, "IGNOREE")));
}

/* ---------------------------------------------------------------------------
 * OFFRES
 * ------------------------------------------------------------------------- */

/**
 * Offres d'un état, plus récentes d'abord, par pages de 50 (page 0, 1, 2…).
 * Renvoie {offres, total, page, parPage, suivante}.
 */
function apiListerOffres(etat, page) {
    return api_("apiListerOffres", () => {
        const e = etat || "NOUVELLE";
        if (JT_ENUMS.ETAT_OFFRE.indexOf(e) === -1) throw erreurUtilisateur_(`État inconnu : ${e}`);
        const n = Math.max(0, parseInt(page, 10) || 0);
        const calcul = () => {
            const p = paginer_(listerOffres_(e), n, JT_OFFRES_PAR_PAGE);
            p.offres = p.elements.map(objetPublic_);
            delete p.elements;
            return p;
        };
        return n <= 5 ? lectureEnCache_("offres_" + e + "_" + n, calcul) : calcul();
    });
}

/** NOUVELLE / GARDEE / IGNOREE. GARDEE crée une candidature A_POSTULER (une seule fois). */
function apiChangerEtatOffre(id, etat) {
    return api_("apiChangerEtatOffre", () => {
        const res = changerEtatOffre_(id, etat);
        return {offre: objetPublic_(res.offre), candidature: res.candidature ? objetPublic_(res.candidature) : null};
    });
}

/* ---------------------------------------------------------------------------
 * GUIDE
 * ------------------------------------------------------------------------- */

/** Étapes de la checklist « Premiers pas » (les autres clés sont refusées). */
const JT_CHECKLIST_ETAPES = ["PREMIERE_CANDIDATURE", "PROPOSITION_VALIDEE", "OFFRE_GARDEE", "STATUT_CHANGE", "THEME_CHOISI", "ECRAN_ACCUEIL"];

function guideEtat_() {
    const r = reglages_();
    return {
        visiteFaite: r.GUIDE_VISITE_FAITE,
        astucesVues: r.ASTUCES_VUES,
        checklist: r.CHECKLIST || {},
        checklistMasquee: r.CHECKLIST_MASQUEE,
        etapesChecklist: JT_CHECKLIST_ETAPES
    };
}

function apiGuide() {
    return api_("apiGuide", () => guideEtat_());
}

/** etat : {visiteFaite?, astucesVues? (liste), checklist? ({ETAPE: true}), checklistMasquee?} — fusionné avec l'existant. */
function apiEnregistrerGuide(etat) {
    return api_("apiEnregistrerGuide", () => {
        const e = etat || {};
        const maj = {};
        if (e.visiteFaite !== undefined) maj.GUIDE_VISITE_FAITE = !!e.visiteFaite;
        if (e.checklistMasquee !== undefined) maj.CHECKLIST_MASQUEE = !!e.checklistMasquee;
        if (e.astucesVues !== undefined) {
            const ids = decouperListe_(reglage_("ASTUCES_VUES").concat(decouperListe_(e.astucesVues)))
                .filter(x => /^[a-z0-9_-]{1,40}$/i.test(x)).slice(0, 100);
            maj.ASTUCES_VUES = ids;
        }
        if (e.checklist !== undefined) {
            const c = Object.assign({}, reglage_("CHECKLIST") || {});
            Object.keys(e.checklist || {}).forEach(k => {
                if (JT_CHECKLIST_ETAPES.indexOf(k) === -1) throw erreurUtilisateur_(`Étape de checklist inconnue : ${k}`);
                c[k] = !!e.checklist[k];
            });
            maj.CHECKLIST = c;
        }
        setReglages_(maj);
        return true;
    });
}

/* ---------------------------------------------------------------------------
 * STATISTIQUES
 * ------------------------------------------------------------------------- */

function apiStats() {
    return api_("apiStats", () => lectureEnCache_("stats", () => calculerStats_(sansDonneesTest_(lireTable_("Candidatures").lignes), new Date())));
}

/* ---------------------------------------------------------------------------
 * RÉGLAGES
 * ------------------------------------------------------------------------- */

/** Tous les réglages + informations utiles à l'écran. Jamais la clé : seulement aCleGemini. */
function apiReglages() {
    return api_("apiReglages", () => {
        const r = reglages_();
        if (!r.EMAIL_RAPPEL) r.EMAIL_RAPPEL = utilisateurCourant_();
        return {
            reglages: r,
            modifiables: Object.keys(JT_REGLAGES_EDITABLES),
            aCleGemini: aCleGemini_(),
            email: utilisateurCourant_(),
            automatisationActive: automatisationActive_(),
            dernierScan: (() => { const n = parseInt(propUtilisateur_(JT_CURSEUR_SUIVI) || "0", 10); return n ? new Date(n * 1000).toISOString() : null; })(),
            urlFichier: "https://docs.google.com/spreadsheets/d/" + propUtilisateur_("SHEET_ID") + "/edit",
            ia: etatIA_(),
            // Menus déroulants de Réglages > Avancé : modèles réellement disponibles avec la clé (recommandé en tête).
            modeles: menusModeles_(),
            // Alertes emploi repérées dans les mails, en attente d'une réponse (jamais ajoutées toutes seules).
            sourcesProposees: sourcesProposees_().proposees,
            rodage: etatRodage_(),
            estAdmin: estAdmin_(),
            lienDebug: debugActif_() ? ScriptApp.getService().getUrl() + "?page=debug" : ""
        };
    });
}

/**
 * Enregistre des réglages ({cle: valeur}), validés un par un (message clair au premier invalide).
 * Effets : SCAN_PAR_JOUR modifié -> planification réinstallée ; modèle IA modifié -> ancienne erreur effacée.
 */
function apiEnregistrerReglages(obj) {
    return api_("apiEnregistrerReglages", () => {
        const avant = reglages_();
        const maj = validerReglagesSaisis_(obj);
        const connus = modelesMemorises_();
        ["MODELE_SUIVI", "MODELE_SOURCING"].forEach(role => {
            if (maj[role] && connus && Array.isArray(connus.liste) && connus.liste.indexOf(maj[role]) === -1) {
                throw erreurUtilisateur_(`Le modèle « ${maj[role]} » n'est pas disponible avec ta clé. Choisis-en un dans la liste.`);
            }
        });
        setReglages_(maj);
        const effets = [];
        if (maj.SCAN_PAR_JOUR !== undefined && maj.SCAN_PAR_JOUR !== avant.SCAN_PAR_JOUR && automatisationActive_()) {
            activerAutomatisation_(true);
            effets.push("planification mise à jour");
        }
        if (maj.SANS_REPONSE_JOURS !== undefined && maj.SANS_REPONSE_JOURS !== avant.SANS_REPONSE_JOURS && maj.SANS_REPONSE_JOURS > 0) {
            const ra = appliquerSansReponseAuto_({forcer: true});
            effets.push(ra.classees.length + " candidature(s) classée(s) en « Sans réponse »");
        }
        if (maj.OFFRES_PURGE_JOURS !== undefined && maj.OFFRES_PURGE_JOURS !== avant.OFFRES_PURGE_JOURS && maj.OFFRES_PURGE_JOURS > 0) {
            effets.push(purgerOffres_({forcer: true}).supprimees + " offre(s) périmée(s) supprimée(s)");
        }
        if ((maj.MODELE_SUIVI && maj.MODELE_SUIVI !== avant.MODELE_SUIVI) || (maj.MODELE_SOURCING && maj.MODELE_SOURCING !== avant.MODELE_SOURCING)) {
            memoriserErreurIA_(null);
            effets.push("modèle IA changé");
        }
        return {reglages: reglages_(), effets: effets};
    });
}

/**
 * Relit la liste des modèles disponibles avec la clé (aucun quota de génération) et renvoie les menus.
 * auto = true : choisit aussi automatiquement les modèles selon la liste de préférence.
 */
function apiRafraichirModeles(auto) {
    return api_("apiRafraichirModeles", () => {
        const cle = cleGemini_();
        if (!cle) throw erreurUtilisateur_("Enregistre d'abord ta clé Gemini.", "PREREQUIS_MANQUANTS");
        const liste = auto ? configurerModelesAuto_(cle, "choix automatique demandé") : listerModelesGemini_(cle);
        if (!liste.ok) throw erreurUtilisateur_(liste.message, liste.code);
        const r = reglages_();
        return {menus: menusModeles_(), MODELE_SUIVI: r.MODELE_SUIVI, MODELE_SOURCING: r.MODELE_SOURCING};
    });
}

/* ---------------------------------------------------------------------------
 * ALERTES EMPLOI DÉTECTÉES (propositions)
 * ------------------------------------------------------------------------- */

/** Cherche maintenant les alertes emploi reçues mais pas encore suivies (1 appel IA au plus). */
function apiDetecterSources() {
    return api_("apiDetecterSources", () => {
        if (!aCleGemini_()) throw erreurUtilisateur_("Enregistre d'abord ta clé Gemini.", "PREREQUIS_MANQUANTS");
        const res = avecVerrouUtilisateur_("apiDetecterSources", () => detecterSources_(), 2000);
        if (!res.ok) throw erreurUtilisateur_("Une analyse est déjà en cours. Réessaie dans quelques minutes.", "OCCUPE");
        return {nouvelles: res.data.proposees, proposees: sourcesProposees_().proposees, erreur: res.data.erreur || ""};
    });
}

/** Ajouter (accepter = true) ou ne plus proposer une alerte emploi repérée. */
function apiRepondreSource(expediteur, accepter) {
    return api_("apiRepondreSource", () => repondreSource_(expediteur, !!accepter));
}

/* ---------------------------------------------------------------------------
 * SCAN MANUEL
 * ------------------------------------------------------------------------- */

/**
 * Lance une analyse maintenant : "SUIVI", "OFFRES" ou "TOUT".
 * Refus propre (message clair + log) si la clé Gemini ou les critères manquent, ou si une analyse tourne déjà.
 * TOUT partage un seul budget de 4 min 30 : les offres passent au prochain passage s'il ne reste pas assez de temps.
 */
function apiLancerScan(type) {
    return api_("apiLancerScan", () => {
        const t = String(type || "TOUT").toUpperCase();
        if (["SUIVI", "OFFRES", "TOUT"].indexOf(t) === -1) throw erreurUtilisateur_(`Type d'analyse inconnu : ${t}`);
        verifierPrerequisScan_();
        const res = avecVerrouUtilisateur_("apiLancerScan", () => {
            const budget = creerBudget_(JT_BUDGET_MS);
            const bilan = {suivi: null, offres: null, offresReportees: false};
            if (t !== "OFFRES") bilan.suivi = pipelineSuivi_({manuel: true, budget: budget});
            if (t !== "SUIVI") {
                if (budget.restant() > 60000) bilan.offres = pipelineOffres_({budget: budget});
                else bilan.offresReportees = true;
            }
            bilan.message = resumeScan_(bilan);
            return bilan;
        }, 2000);
        if (!res.ok) {
            throw erreurUtilisateur_("Une analyse est déjà en cours. Réessaie dans quelques minutes.", "OCCUPE");
        }
        return res.data;
    });
}

/** Phrase courte affichée après un scan manuel. */
function resumeScan_(b) {
    const morceaux = [];
    if (b.suivi) {
        const n = b.suivi.propositions;
        morceaux.push(b.suivi.dryRun
            ? `${b.suivi.vus} mail(s) analysé(s) en mode test`
            : (n ? `${n} nouvelle(s) réponse(s) à valider` : "Aucune nouvelle réponse"));
    }
    if (b.suivi && b.suivi.dejaAJour && b.suivi.dejaAJour.length) {
        morceaux.push(`${b.suivi.dejaAJour.length} mail(s) déjà traité(s) par toi, rien modifié (` +
            b.suivi.dejaAJour.map(x => `${x.entreprise} : ${libelleReponse_(x.categorie)}`).join(", ") + ")");
    }
    if (b.offres) morceaux.push(b.offres.dryRun ? `${b.offres.ajoutees} offre(s) trouvée(s) en mode test` : `${b.offres.ajoutees} nouvelle(s) offre(s)`);
    if (b.offresReportees) morceaux.push("les offres seront analysées au prochain passage");
    if (b.suivi && b.suivi.arretIA) morceaux.push(messageErreurIA_(b.suivi.arretIA, reglage_("MODELE_SUIVI")));
    else if (b.offres && b.offres.arretIA) morceaux.push(messageErreurIA_(b.offres.arretIA, reglage_("MODELE_SOURCING")));
    return morceaux.join(" · ") + ".";
}
