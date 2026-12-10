# Mes candidatures

Suivi de candidatures (stage, alternance, emploi) qui lit tes mails de recrutement pour toi. C'est une web app Google Apps Script, sans serveur ni base de données : tout tourne sur ton compte Google.

- **Suivi des réponses.** L'app lit tes mails de recrutement (accusés de réception, refus, entretiens, offres, demandes d'action) et te propose les mises à jour. Rien n'est enregistré sans ta validation.
- **Offres trouvées.** Elle repère les offres de tes alertes emploi (LinkedIn, Indeed, Welcome to the Jungle, HelloWork, Glassdoor…) qui correspondent à tes critères.
- **Rappels.** Un mail le soir si l'objectif du jour n'est pas atteint, avec les meilleures offres et les relances à faire.
- **Agenda.** Un entretien validé avec une date est ajouté à Google Agenda.
- **Plusieurs utilisateurs.** Un seul lien, des données séparées : chacun a son propre fichier Google Sheets dans son Drive et sa propre clé Gemini.

## Comment ça marche

Un entonnoir trie les mails **sans IA** autant que possible : requête Gmail ciblée, expéditeur et sujet, score sur le texte, extraction de l'entreprise et du poste. Seuls les mails ambigus partent à Gemini, par lots de 5 à 8. Les liens ne passent jamais par l'IA. Pendant les 7 premiers jours (période de rodage), l'app observe sans rien modifier et remplit un onglet « Echantillons » pour vérifier ses choix.

## Pour qui, et comment l'utiliser

- **Utilisatrice :** ouvre le lien qu'on t'a envoyé. Le pas à pas est dans [README-webapp.md](README-webapp.md#10-pas-à-pas-pour-une-nouvelle-utilisatrice).
- **Développeur :** déploiement, ajout d'utilisateurs, mises à jour sans changer l'URL, tests : [README-webapp.md](README-webapp.md).

## Code

- `src/` : le projet Apps Script (poussé avec `clasp`, `rootDir: src`).
  - Le pipeline et l'IA sont dans `src/pipeline` et `src/ia`.
  - Les données sont dans `src/data`.
  - L'interface est dans `src/ui`.
- `tests/` : tests Node (`node tests/run-tests.js`), fixtures de mails anonymisés, aperçu local de l'interface (`node tests/ui/apercu.js`).
- `docs/maquettes/` : maquettes de l'interface.

Licence MIT.
