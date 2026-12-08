# Mes candidatures — web app (guide développeur)

> Document en cours : complété à chaque phase. La version finale (pas à pas utilisatrice, limites, captures décrites) arrive en phase 6.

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

1. Ajouter son e-mail dans `UTILISATEURS_AUTORISES` (Propriétés du script).
2. Lui envoyer le lien `.../exec`.

Pour retirer quelqu'un : enlever son e-mail. L'app lui affiche « Accès non autorisé » et ses déclencheurs se suppriment d'eux-mêmes à leur prochaine exécution.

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

## 4. Mode debug

Une page technique (`?page=debug`) permet de tester l'onboarding et les appels serveur. Elle n'est servie qu'aux comptes ayant `DEBUG=true` dans **leurs** UserProperties :

- activer pour son propre compte : lancer `test_activerDebug` depuis l'éditeur ;
- désactiver : `test_desactiverDebug`.

Pour tous les autres utilisateurs, le paramètre `?page=debug` est ignoré.

## 5. Tests

```bash
node tests/run-tests.js
```

Tests Node des fonctions pures (nettoyage, tri, extraction, rapprochement, import) et contrôles du scope global Apps Script (aucun nom en double entre fichiers, aucun code au chargement dépendant d'un autre fichier, aucune fonction interne appelable depuis le navigateur).
