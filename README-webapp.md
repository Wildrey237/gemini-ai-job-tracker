# Mes candidatures — web app (guide développeur)

> Guide du développeur, avec en fin de document le pas à pas pour une nouvelle utilisatrice (sections 12 et 13) et les limites connues (section 14).

Une seule web app Apps Script, plusieurs utilisateurs, données séparées : chaque personne autorisée ouvre le même lien, l'app crée **son** Google Sheet dans **son** Drive et analyse **sa** boîte Gmail avec **sa** clé Gemini.

## 1. Premier déploiement

Prérequis : [`clasp`](https://github.com/google/clasp) installé (`npm install -g @google/clasp`) et connecté (`clasp login`).

```bash
# Depuis la racine du dépôt
cp .clasp.json.example .clasp.json      # ou : clasp create --type standalone --title "Mes candidatures" --rootDir src
# Renseigner scriptId dans .clasp.json (jamais commité)
clasp push -f
clasp open-script
```

Dans l'éditeur Apps Script :

1. **Paramètres du projet → Propriétés du script** : ajouter `UTILISATEURS_AUTORISES` avec les e-mails autorisés, séparés par des virgules.
2. **Déployer → Nouveau déploiement → Application Web**
   - Exécuter en tant que : **Utilisateur accédant à l'application Web**
   - Accès : **Tout utilisateur disposant d'un compte Google**
3. Copier l'URL `.../exec` : c'est le lien à envoyer aux utilisateurs. Noter aussi l'**ID de déploiement** (`AKfycb...`).

## 2. Ajouter un utilisateur

**Depuis l'app (recommandé)** : Réglages > « Accès à l'app (administrateur) ».

1. Saisir l'adresse Gmail de la personne, puis « Autoriser ».
2. Lui envoyer le lien `.../exec` et le mini-guide (section 10).

Cette section n'apparaît que pour l'administrateur : les adresses de la propriété du script `ADMINS` (séparées par des virgules) ou, si elle est vide, la **première** adresse de `UTILISATEURS_AUTORISES`. Les adresses sont stockées dans les propriétés du script, jamais dans le code ; le journal ne garde qu'une adresse masquée (`a…@gmail.com`).

**Depuis l'éditeur** : Paramètres du projet > Propriétés du script > `UTILISATEURS_AUTORISES`, ajouter l'adresse (séparateur : virgule).

Pour un nouvel utilisateur, l'app crée son propre fichier « Mes candidatures - données » dans son Drive, lance le guide de démarrage (prénom, espace, **sa** clé Gemini, critères, analyse automatique) puis la visite guidée, et démarre une **période de rodage de 7 jours** en mode test (section 4).

Pour retirer quelqu'un : la croix à côté de son adresse (ou l'enlever de la propriété). L'app lui affiche « Accès non autorisé » et ses déclencheurs s'arrêtent à leur prochaine exécution. Ses données restent dans son Drive. L'administrateur ne peut pas retirer son propre accès.

## 3. Mettre à jour l'app SANS changer l'URL

L'URL est liée au **déploiement**, pas à la version : il faut mettre à jour le déploiement existant, jamais en créer un nouveau.

### Option A — depuis l'éditeur

1. `clasp push` (ou modifier le code dans l'éditeur).
2. **Déployer → Gérer les déploiements**.
3. Sélectionner le déploiement Application Web existant → icône **crayon (Modifier)**.
4. **Version → Nouvelle version**, ajouter une description (ex. « Phase 2 : entonnoir sans IA »).
5. **Déployer**. L'URL `.../exec` reste identique ; tous les utilisateurs ont la nouvelle version à leur prochaine visite.

### Option B — en ligne de commande

```bash
clasp push
clasp deployments                                   # retrouver l'ID du déploiement Application Web
clasp deploy -i <ID_DEPLOIEMENT> -d "Phase 2 : entonnoir sans IA"
# équivalent (clasp 3) : clasp redeploy <ID_DEPLOIEMENT> -d "..."
```

> ⚠️ `clasp deploy` **sans** `-i` crée un nouveau déploiement, donc une nouvelle URL. Toujours passer `-i`.

### Points d'attention

- **Nouveau scope OAuth** (modification de `appsscript.json`) : chaque utilisateur devra ré-autoriser l'app à sa prochaine visite. Le signaler dans les notes de version.
- **Migration du Sheet** : si `JT_SCHEMA_VERSION` (src/data/schema.js) augmente, la migration s'applique automatiquement au Sheet de chaque utilisateur à sa prochaine ouverture ou au prochain déclencheur. Les migrations doivent rester idempotentes.
- Les déclencheurs déjà installés continuent de fonctionner : ils appellent les fonctions par leur nom, qui ne doit donc jamais changer (`declencheurSuivi`, `declencheurOffres`, `declencheurDetectionSources`, `declencheurRappel`, `declencheurNettoyageLogs`).

## 4. Période de rodage (7 premiers jours d'un nouvel utilisateur)

Les mails de recrutement ne se ressemblent pas d'un domaine à l'autre (marketing, RH, ingénierie…) : les motifs et les poids du tri sans IA (`src/pipeline/triage.js`) doivent être **validés sur chaque nouveau compte** avant que l'app ne propose quoi que ce soit.

À la création de son espace, chaque utilisateur démarre donc automatiquement une **période de rodage de 7 jours** :

- `DRY_RUN` est activé et `RODAGE_DEBUT` est renseigné (onglet `Reglages`) ;
- chaque scan automatique tourne normalement (y compris l'IA) mais **n'écrit rien** dans `A_valider` ni `Offres`, ne pose **aucun label** Gmail et n'avance pas le curseur ;
- chaque mail analysé est ajouté à l'onglet **Echantillons** (anonymisé, avec niveau de sortie, score, motifs, catégorie, et pour les mails passés à l'IA : catégorie, confiance et preuve renvoyées par Gemini). Un mail déjà présent n'est pas réanalysé (pas de second appel IA) ;
- le détail par mail est aussi écrit dans `logs` (lignes `pipelineSuivi [TEST]` / `pipelineOffres [TEST]`).

Pendant ces 7 jours, l'utilisateur (ou le développeur, avec lui) relit l'onglet Echantillons et remplit la colonne **attendu** quand la catégorie est fausse. `test_exporterFixturesEchantillons` (éditeur) transforme les lignes annotées en fixtures JSON pour ajuster les poids.

**Fin du rodage :** le mode test n'est **jamais** désactivé automatiquement. À partir du 8e jour, l'app affiche un rappel (Accueil et **Réglages > Avancé**) : « Ta période de rodage est terminée… désactive le mode test ». Le bouton appelle `apiTerminerRodage()` (DRY_RUN → false). Les mails de la période de rodage n'ayant reçu aucun label, le curseur est placé au début du rodage : les scans réels suivants reprennent tous ces mails (40 conversations par requête et par passage) et créent les propositions correspondantes. Pour les mails déjà classés par l'IA pendant le rodage, la réponse mémorisée (colonne masquée `ia_brut` d'Echantillons, non anonymisée, jamais exportée) est réutilisée : seuls les mails jamais vus pendant le rodage partent à l'IA.

Autres cas :

- **compte créé avant cette fonctionnalité** : lancer `test_demarrerRodage` depuis l'éditeur (ou Réglages > Avancé > « Relancer une période de rodage », `apiDemarrerRodage()`) ;
- **changement important de critères** (nouveau domaine) : relancer une période de rodage de la même façon ;
- l'état est exposé par `apiEtat().data.rodage` : `{enCours, termine, jour, joursRestants, fin, message}`.

## 5. IA : modèles, quotas, mode test

- **Modèles** : `MODELE_SUIVI` (défaut `gemini-3.5-flash-lite`) et `MODELE_SOURCING` (défaut `gemini-3.8-flash`) dans `Reglages`. Les modèles 2.5 étant réservés aux comptes qui les utilisaient déjà, ils ne sont jamais choisis automatiquement (migration v2 : un réglage en 2.5 passe aux nouveaux défauts).
- **Détection automatique** : à l'enregistrement de la clé et au premier « modèle introuvable », l'app appelle `GET v1beta/models` (aucun quota de génération), garde les modèles qui supportent `generateContent` et choisit le premier disponible dans `JT_PREFERENCES_MODELES` (`src/ia/modeles.js`) : suivi = 3.5-flash-lite > 3.8-flash > 3.1-flash-lite (dernier recours uniquement), offres = 3.8-flash > 3.5-flash-lite. Le choix est écrit dans `logs` (fonction `modelesIA`) et l'appel est relancé avec le nouveau modèle. Si aucun modèle de la liste n'est disponible, le message liste les modèles réellement disponibles (jamais celui qui vient d'échouer) et l'erreur est exposée à l'app (`apiEtat().data.ia.erreur`).
- **Menu Réglages > Avancé** : `apiReglages().data.modeles` fournit les menus déroulants (modèles réellement disponibles, recommandé en tête ; 3.1-flash-lite et 2.5 en fin de liste) ; `apiRafraichirModeles(auto)` relit la liste. Un modèle absent de la liste est refusé à l'enregistrement.
- **Quota quotidien** : `APPELS_IA_MAX_JOUR` (défaut 40) par utilisateur. Au-delà, seul le tri sans IA tourne ; les mails qui avaient besoin de l'IA attendent le lendemain (`REPRISE_SUIVI`) et l'app affiche « Analyse IA en pause jusqu'à demain ».
- **Cadence** : `RPM_MAX` (défaut 8) → au moins 8 s entre deux appels. En cas de 429 / 503 : nouvel essai après 20 s puis 40 s, si le budget de 4 min 30 le permet.
- **Lots** : 5 à 8 mails par appel pour le Suivi (un lot de moins de 4 mails attend le passage suivant si tous ont moins de `LOT_ATTENTE_MAX_H` heures — 12 par défaut —, sauf indice d'entretien ou d'offre, ou scan manuel) ; 15 blocs d'offres maximum par appel.
- **Offres — niveau d'expérience (sans IA)** : si `TYPES_CONTRAT` ne contient que des contrats débutants (STAGE, ALTERNANCE), un titre « expérimenté » (senior, sr, lead, principal, staff, head of, director/directeur, manager, confirmé, expérimenté, « 5+ ans / years ») est écarté sans IA (« Poste expérimenté ») ; un titre « débutant » (stage, stagiaire, intern, internship, alternance, apprenti, work-study, junior, graduate, VIE, fin d'études) passe en FORTE si le domaine correspond. Le marqueur débutant l'emporte (« Product Manager Intern »). Exceptions : « assistant(e) manager », « manager trainee ». Listes : `JT_MARQUEURS_*` dans `src/pipeline/sourcing.js`.
- **Offres sans contrat précisé** : réglage `OFFRES_SANS_CONTRAT` (Réglages > Alertes d'offres) : `AFFICHER` (défaut, pertinence MOYENNE « contrat non précisé ») ou `MASQUER`.
- **Équivalences de domaines** : IA ↔ AI, Data Science → Data Scientist, etc. (`JT_EQUIVALENCES_DOMAINES`).
- **Versions des prompts** : `PROMPT_VERSION` (Reglages, défaut 2) choisit le prompt Suivi et le prompt Offres ; la v1 reste disponible pour comparer. L'onglet Echantillons note la version (`prompt_version`) de chaque mail classé par l'IA ; remplir « attendu » (et « entreprise_attendue » si besoin) puis lancer `test_comparerPrompts` donne, par version, le taux de bonne catégorie et de bonne entreprise. Pour une comparaison équitable : quelques jours de rodage en v1, puis en v2.
- **Référence d'offre** (« 26000HPA », « ID 2026-23480 ») : lue dans le sujet, puis le texte, puis donnée par l'IA ; enregistrée sur la proposition et la candidature ; même référence = +6 au rattachement (prioritaire sur le nom).
- **Indices de liens** : une URL contenant rejected / interview / offer / assessment ajoute « [indice lien Lx : mot] » en fin de texte (dans la limite de 1 200 caractères) ; « rejected » compte comme un refus sans IA.
- **Aucune URL ne passe par l'IA** : les liens sont remplacés par `[L1]`, `[L2]`… et le code retrouve l'URL ; pour les offres, le lien vient toujours du bloc.
- **Tests depuis l'éditeur** : `test_phase3_modeles`, `test_phase3_etat`, `test_phase3_gemini` (1 appel sur 3 mails fictifs), `test_phase3_modeleIntrouvable`, `test_phase3_suivi`, `test_phase3_offres`.

## 6. API de l'app (`google.script.run`)

Toutes les fonctions renvoient `{ok: true, data}` ou `{ok: false, code, erreur}` (message lisible, à afficher tel quel). Dates en chaînes ISO. La clé Gemini n'est jamais renvoyée.

| Fonction | Rôle |
|---|---|
| `apiEtat()` | autorisé, étape d'onboarding, espace, `ia` (quota, pause, erreur), `rodage` |
| `apiAccueil()` | KPI, à valider, nouvelles offres, objectif du jour, entretiens à venir, relances, dernier scan, IA, rodage |
| `apiListerCandidatures({statut, recherche})` / `apiCandidature(id)` | liste (avec `joursSansNouvelles`) / détail + historique + propositions liées |
| `apiEnregistrerCandidature(obj)` | création (sans `id`) ou modification |
| `apiChangerStatut(id, statut, note)` / `apiNoterRelance(id)` / `apiSupprimerCandidature(id)` | historique mis à jour ; « supprimer » = ABANDON |
| `apiListerPropositions()` | cartes « À valider » (`choixRequis`, `faibleConfiance`, `candidats`) |
| `apiValiderProposition(id, corrections, candidatureIdChoisie)` | `candidatureIdChoisie` : id, `"NOUVELLE"` ou vide (= candidature proposée). Code `CHOIX_REQUIS` si aucune candidature n'est désignée. Apprend conversation + expéditeur ; entretien daté → événement Agenda (`agenda.ok` / `agenda.message`) |
| `apiIgnorerProposition(id)` | |
| `apiListerOffres(etat)` / `apiChangerEtatOffre(id, etat)` | GARDEE crée une candidature À postuler (une seule fois) |
| `apiGuide()` / `apiEnregistrerGuide(etat)` | visite, astuces vues, checklist (étapes fixes) |
| `apiStats()` | envois des 12 dernières semaines, répartition, taux de réponse et d'entretien, délai moyen de première réponse |
| `apiReglages()` / `apiEnregistrerReglages(obj)` | seuls les réglages de `JT_REGLAGES_EDITABLES` sont modifiables, validés un par un |
| `apiLancerScan("SUIVI" \| "OFFRES" \| "TOUT")` | refus clair si clé ou critères manquants (`PREREQUIS_MANQUANTS`) ou analyse en cours (`OCCUPE`) ; renvoie un bilan + `message` |
| `apiTerminerRodage()` / `apiDemarrerRodage()` | mode test / période de rodage |

Tests depuis l'éditeur : `test_api_accueil`, `test_api_candidatures`, `test_api_propositions`, `test_api_entretienAgenda` (crée un vrai événement demain 10 h, à supprimer ensuite), `test_api_offres`, `test_api_stats`, `test_api_reglages`, `test_api_guide`, `test_api_scan`. Les données de test sont préfixées `[TEST]` : elles sont exclues de l'Accueil, des Stats, des relances et des rappels, et finissent en ABANDON / IGNOREE. `test_nettoyerDonneesTest` les supprime physiquement (uniquement les lignes dont l'entreprise commence par `[TEST]` dans Candidatures, A_valider et Offres) : c'est la **seule** exception à la règle « aucune suppression physique ».

**Onglet `logs`** : `Erreur = Oui` est réservé aux vraies exceptions (bug, service Google en échec) et aux problèmes d'IA qui demandent une action (modèle introuvable, clé refusée). Les erreurs prévisibles (saisie invalide, `CHOIX_REQUIS`, proposition déjà traitée…) ne sont pas journalisées ; prérequis manquants, analyse déjà en cours et erreurs IA passagères (quota, indisponibilité) le sont avec `Erreur = Non`.

## 7. Interface (phase 5)

Fichiers : `src/ui/index.html` (coquille, thème appliqué avant affichage), `styles.html` (3 thèmes × clair/sombre en variables CSS), `app.html` (appels serveur, routeur `#/…`, cache `sessionStorage`, toasts), `vues.html` (Accueil, Candidatures, Fiche, Ajouter/Modifier), `vues2.html` (À valider, Offres, Stats, Réglages, Aide, onboarding, démarrage), `guide.html` (visite guidée, astuces, checklist, fiches d'aide — contenu en données).

- Mobile (< 1024 px) : barre d'onglets en bas ; ordinateur (≥ 1024 px) : menu latéral, tableau de bord avec propositions et tableau des candidatures.
- UI optimiste pour valider / ignorer / changer un statut / garder une offre (retour arrière + message si erreur).
- Valider une proposition : 1 tap (2 si l'app demande « C'est pour quelle candidature ? »).

**Aperçu local sans Apps Script** (faux serveur avec données fictives) :

```bash
node tests/ui/apercu.js            # écrit tests/ui/sortie/apercu.html
open "tests/ui/sortie/apercu.html#/accueil"
# Paramètres : ?theme=ROSE&sombre=1  ?vide=1 (aucune donnée)  ?visite=1 (visite guidée)
#              ?onboarding=CLE  ?rodage=termine  ?pause=1  ?astuces=0  ?etape=N (avance la visite)
```

Limite connue : la web app Apps Script est servie dans un cadre (iframe). L'icône d'écran d'accueil et la couleur de barre ne peuvent pas être fixées par l'app : iOS utilise une capture de la page.

## 8. Mode debug

Une page technique (`?page=debug`) permet de tester l'onboarding et les appels serveur. Elle n'est servie qu'aux comptes ayant `DEBUG=true` dans **leurs** UserProperties :

- activer pour son propre compte : lancer `test_activerDebug` depuis l'éditeur ;
- désactiver : `test_desactiverDebug`.

Pour tous les autres utilisateurs, le paramètre `?page=debug` est ignoré.

## 9. Tests

```bash
node tests/run-tests.js
```

Tests Node des fonctions pures (nettoyage, tri, extraction, rapprochement, import, prompts, lecture des réponses Gemini, découpage des alertes), simulation complète des deux pipelines avec des services Google factices, et contrôles du scope global Apps Script (aucun nom en double entre fichiers, aucun code au chargement dépendant d'un autre fichier, aucune fonction interne appelable depuis le navigateur).

## 9 bis. Rappels et détection des alertes emploi (phase 6)

- **Rappel quotidien** (`src/rappels.js`, déclencheur horaire `declencheurRappel`) :
  - Il se déclenche à l'heure `RAPPEL_HEURE`, si `RAPPEL_ACTIF`, et le week-end seulement si `RAPPEL_WEEKEND`.
  - Si les candidatures envoyées aujourd'hui, plus les accusés validés aujourd'hui, restent sous `OBJECTIF_JOUR`, un mail court part à `EMAIL_RAPPEL`, ou à soi-même par défaut. Il contient le compteur, les 3 meilleures offres nouvelles (FORTE), les relances à faire et un bouton vers l'app.
  - **Jamais deux rappels le même jour** : `DERNIER_RAPPEL` est posé dès que la journée est traitée.
  - Les données `[TEST]` ne comptent pas.
  - Test : `test_phase6_rappel`. Il affiche la décision pour l'heure actuelle, puis envoie un rappel d'essai à soi-même.
- **Alertes emploi détectées** (`src/pipeline/detectionSources.js`, le dimanche, ou depuis Réglages > Alertes d'offres > « Repérer mes alertes emploi ») :
  - Les candidats sont les expéditeurs inconnus avec au moins 2 mails en 14 jours et au moins 3 liens d'offres dans un mail.
  - Un seul appel IA est fait, avec 10 échantillons de 400 caractères maximum.
  - Les expéditeurs retenus apparaissent dans Réglages (« Ajouter X aux alertes suivies ? ») et à l'étape « critères » de l'onboarding. **Jamais d'ajout automatique**, et un refus n'est jamais reproposé.
  - Test : `test_phase6_detectionSources`.

- **Statut « Sans réponse »** (`appliquerSansReponseAuto_`, une fois par jour avec le déclencheur horaire) :
  - une candidature « Envoyée » ou « Entretien » sans aucune nouvelle depuis `SANS_REPONSE_JOURS` jours passe en « Sans réponse », pas en « Refus » : l'entreprise n'a rien dit (Réglages > Rappels > « Classer en Sans réponse après », 60 par défaut, 0 = jamais). Après un entretien daté, le délai court depuis la date de l'entretien : un entretien à venir n'est jamais classé ;
  - statut distinct : filtre et couleur à part ; pas de relance proposée ;
  - une réponse reçue plus tard met le statut à jour (un accusé de réception la remet en « Envoyée ») ;
  - l'historique l'indique, et noter une relance remet le compteur à zéro ;
  - dans les statistiques, « Sans réponse » n'est jamais une réponse : la candidature reste comptée dans les envoyées (dénominateur du taux de réponse) et n'entre pas dans le délai moyen ;
  - quand le délai change dans Réglages, la règle est appliquée tout de suite ;
  - migration v4 : les candidatures déjà « classées en refus automatiquement » passent en « Sans réponse », et la valeur de l'ancien réglage `REFUS_AUTO_JOURS` est reprise.
- **Délai moyen** (Stats) : de l'envoi à la première réponse réelle (entretien, offre, refus), hors événements automatiques. Pour une candidature importée sans événement daté, la date de dernière mise à jour de l'ancien tableau sert de date de réponse. La tuile est masquée s'il n'y a aucune donnée.
- **Historique d'une fiche** : événements vides ou « ****** » ignorés, tri du plus récent au plus ancien, année affichée si elle diffère de l'année en cours ; « Importée depuis l'ancien tableau » porte la date réelle de l'import.
- **Import de l'ancien tableau** : une ligne sans poste dont l'entreprise est un nom de domaine (ex. `base44.com`) ou un expéditeur non employeur (LinkedIn, Indeed, noreply…) n'est pas créée dans Candidatures : elle part dans À valider avec la mention « À vérifier (import) ».
- **Purge des offres périmées** (`purgerOffres_`, une fois par jour) :
  - les offres non gardées (nouvelles ou ignorées) reçues il y a plus de `OFFRES_PURGE_JOURS` jours sont supprimées (Réglages > Alertes d'offres, 90 par défaut, 0 = jamais) ;
  - les offres gardées, liées à une candidature, ne sont jamais supprimées.

## 10. Réglages

Tout se règle dans l'app (écran Réglages), et est enregistré dans l'onglet `Reglages` du fichier de chaque utilisateur.

| Section | Réglages |
|---|---|
| Apparence | Thème, mode sombre |
| Rappels | Rappel du soir (oui / non, heure, week-end, adresse), objectif par jour, relance proposée après N jours, **« Sans réponse » après** (2 mois par défaut, seulement les candidatures Envoyée) |
| Détection dans tes mails | Analyse automatique (crée ou supprime les déclencheurs), scans par jour (1 à 4), types de contrat suivis, clé Gemini |
| Alertes d'offres | Domaines, villes, offres sans contrat précisé, archivage des alertes lues, purge des offres non gardées, alertes suivies |
| Accès (administrateur) | Personnes autorisées (section 2) |
| Avancé | Prénom, **mode test** (`DRY_RUN`), période de rodage, modèles IA, appels IA par minute et par jour, attente des petits lots, expéditeurs ignorés, lien vers le fichier de données |

La clé Gemini est saisie dans l'app et rangée dans les propriétés de l'utilisateur : elle n'est jamais affichée, écrite dans le Sheet ni dans les logs.

## 11. Retour arrière (même URL)

Chaque `clasp deploy -i` crée une **version** numérotée ; le déploiement pointe sur une version. Pour revenir en arrière sans changer l'URL :

```bash
clasp versions                                  # liste : n° et description
clasp deploy -i <ID_DEPLOIEMENT> -V <n° de la version précédente> -d "Retour à la version <n>"
```

Ou dans l'éditeur : Déployer > Gérer les déploiements > crayon > **Version** : choisir l'ancienne version > Déployer.

À savoir :
- Les **déclencheurs** exécutent toujours le dernier code poussé (`clasp push`), pas la version déployée : pour les ramener aussi en arrière, `git checkout <tag ou commit>` puis `clasp push -f`, et revenir ensuite sur la branche.
- Les **migrations** du Sheet ne se défont pas : une ancienne version lit des données migrées (ex. statut « Sans réponse » inconnu en v1.0 avant la v5). Les migrations étant idempotentes, redéployer ensuite la version récente ne pose pas de problème.

## 12. Mini-guide à envoyer à une nouvelle personne

> 1. Ouvre ce lien sur ton téléphone ou ton ordinateur : <lien de l'app>.
> 2. Connecte-toi avec ton compte Google (Gmail).
> 3. Si Google dit « application non validée » : touche « Paramètres avancés », puis « Accéder à Mes candidatures ».
> 4. Touche « Autoriser » : l'app lit tes mails de recrutement et range tout dans un fichier à toi, que personne d'autre ne voit.
> 5. Crée ta clé d'IA gratuite : dans l'app, touche « Ouvrir Google AI Studio », puis « Create API key », copie la clé et colle-la dans l'app.
> 6. Suis le guide : ton prénom, ce que tu cherches (stage, alternance…), puis « Activer l'analyse automatique ».
> 7. Pendant 7 jours, l'app observe sans rien changer. Ensuite, elle te propose les réponses trouvées : un tap pour valider.

## 13. Pas à pas détaillé pour une nouvelle utilisatrice

1. **Ouvrir le lien** reçu (`https://script.google.com/macros/s/…/exec`) avec son compte Gmail, de préférence dans Safari (iPhone) ou Chrome (Android, ordinateur).
2. **Écran « Google n'a pas validé cette application »** :
   - C'est normal pour une app privée.
   - Toucher « Paramètres avancés » (en bas, petit lien gris), puis « Accéder à Mes candidatures (non sécurisé) ».
3. **Autorisations** :
   - Google liste ce que l'app pourra faire : lire et classer les mails, créer un fichier Sheets, ajouter des événements à l'agenda, envoyer le mail de rappel.
   - Toucher « Autoriser ». L'app tourne avec ce compte, et personne d'autre n'a accès aux données.
4. **Onboarding (5 étapes, reprend où on s'est arrêté)** :
   1. **Bienvenue** : le prénom.
   2. **Ton espace** : « Créer mon espace ». Un fichier « Mes candidatures - données » est créé dans le Drive.
   3. **Ta clé d'IA** :
      - Le bouton « Ouvrir Google AI Studio » mène à la page de création de clé.
      - Toucher « Create API key », copier la clé et la coller dans l'app.
      - L'app la vérifie et choisit seule les modèles disponibles.
   4. **Ce que tu cherches** :
      - Indiquer les types de contrat, les domaines (ex. « marketing, communication ») et les villes.
      - Le bouton « Repérer mes alertes emploi » propose les alertes reçues (LinkedIn, Indeed…) : toucher « Suivre » ou « Non ».
   5. **Dernière étape** : « Activer l'analyse automatique ».
5. **Visite guidée** : 8 bulles présentent l'écran d'accueil. « Passer » l'arrête, et elle se relance depuis Réglages > Aide.
6. **Période de rodage (7 jours)** :
   - L'app observe sans rien modifier. Un bandeau l'indique sur l'accueil.
   - À la fin, un rappel propose de désactiver le mode test. Les réponses détectées arrivent alors dans « À valider ».
7. **Ajouter l'app à l'écran d'accueil** :
   - iPhone : bouton Partager, puis « Sur l'écran d'accueil ».
   - Android : menu ⋮, puis « Ajouter à l'écran d'accueil ».
   - La fiche « Ajouter l'app à mon écran d'accueil » de l'écran Aide détaille la marche à suivre selon l'appareil.
8. **Au quotidien** :
   - La tuile « À valider » contient les réponses trouvées : 1 tap pour valider, ou 2 si l'app demande « C'est pour quelle candidature ? ».
   - La tuile « Offres » contient les offres trouvées : « Je veux postuler » les ajoute aux candidatures, en « À postuler ».
   - Le bouton + permet d'ajouter une candidature à la main.

## 14. Limites connues

- **App non vérifiée par Google** : l'écran d'avertissement s'affiche à la première autorisation (100 utilisateurs maximum, largement suffisant).
- **Quotas comptés par utilisateur** :
  - Apps Script : 6 min par exécution (l'app s'arrête proprement à 4 min 30), mails envoyés, appels externes.
  - Gemini : `APPELS_IA_MAX_JOUR`.
  - Les utilisateurs ne se gênent pas entre eux.
- **Web app servie dans un cadre** : l'app ne peut pas fixer l'icône d'écran d'accueil ni la couleur de la barre. iOS utilise une capture de la page. Le bouton « Coller » peut être bloqué : il faut alors coller dans le champ.
- **Gmail** :
  - La lecture se limite à 40 conversations par requête et par passage ; le reste est pris au passage suivant.
  - Les mails arrivés dans une conversation déjà marquée `JT/vu` sont repérés grâce au curseur de date.
- **Modèles Gemini** : leurs noms changent. L'app les détecte et les choisit seule, mais un compte récent n'a pas accès aux modèles 2.5.
