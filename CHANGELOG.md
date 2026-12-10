# Journal des versions

## v1.0.0 — 10 décembre 2026

Première version de production de la web app « Mes candidatures » (Apps Script, multi-utilisateur). Elle remplace l'ancien script S1/S2/S3.

### Fonctionnalités
- **Multi-utilisateur** : un seul lien ; chaque personne a son propre fichier Google Sheets dans son Drive et sa propre clé Gemini. Accès gérés par l'administrateur depuis Réglages.
- **Suivi des candidatures** : lecture des mails de recrutement (accusés, refus, entretiens, offres, actions à faire), tri sans IA autant que possible, IA Gemini par lots pour les cas ambigus. Rien n'est écrit sans validation (« À valider »).
- **Mail déjà traité à la main** : si le statut est déjà le bon, rien n'est proposé ; un bandeau et l'historique le signalent (« rien n'a été modifié »).
- **Statut « Sans réponse »** : posé automatiquement sur une candidature Envoyée sans nouvelle depuis 2 mois (réglable). Ce n'est jamais un refus ; un entretien n'est jamais reclassé, une relance est proposée à la place.
- **Tableau des candidatures** : filtres et tri par colonne comme dans un tableur, changement de statut depuis le tableau.
- **Offres** : offres tirées des alertes emploi (LinkedIn, Indeed, Welcome to the Jungle, HelloWork, Glassdoor…), filtre d'expérience sans IA, purge des offres non gardées.
- **Statistiques** : taux de réponse (« Sans réponse » n'est pas une réponse), taux d'entretien, délai médian de première réponse.
- **Rappel du soir**, ajout des entretiens à l'agenda, guide de démarrage, visite guidée, thèmes, mode sombre.
- **Période de rodage** de 7 jours en mode test pour chaque nouvel utilisateur.
- **Import de l'ancien tableau** : candidatures, offres récentes et réglages ; lignes douteuses envoyées dans « À valider » (« À vérifier (import) »).
- **Demandes de logement** écartées (jamais une candidature, jamais d'appel IA).

### Garde-fous
- Onglet `logs` purgé chaque semaine au-delà de 30 jours.
- Erreur Gemini (quota, modèle introuvable, clé refusée, service indisponible) : le scan s'arrête proprement, les mails sont repris au passage suivant, et un message clair s'affiche sur l'accueil.
- Migrations du fichier de données automatiques et idempotentes (schéma v5).

### Migration des données existantes (v5)
- Les anciens « refus automatiques » sont corrigés : Entretien ou Offre remis si c'était le statut d'avant, sinon « Sans réponse ». Chaque ligne corrigée porte « Statut corrigé (migration) » dans son historique.
- Historiques nettoyés (événements vides ou « ****** » retirés, date d'import réelle).
