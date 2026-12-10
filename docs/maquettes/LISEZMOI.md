# Maquettes de l'app (référence visuelle)

Fichiers HTML de maquette (format Design Component). Chaque fichier = un écran.
Le markup entre <x-dc> et </x-dc> est du HTML normal avec styles inline ;
les valeurs {{...}} viennent du bloc <script> en bas de chaque fichier (données d'exemple).
Ils ne s'ouvrent pas tels quels dans un navigateur (runtime absent) : les lire comme spécification.

| Fichier | Écran |
|---|---|
| Main.dc.html | Accueil mobile (KPI, tuiles À valider / Offres, À faire, barre d'onglets) |
| Candidatures.dc.html | Liste + recherche + filtres par statut |
| Ajouter.dc.html | Formulaire Ajouter / Modifier |
| Fiche.dc.html | Détail d'une candidature, statut segmenté, historique, notes |
| Stats.dc.html | KPI, envois par semaine, répartition par statut |
| Suggestions.dc.html | À valider (propositions IA) : Valider / Modifier / Ignorer |
| Offres.dc.html | Offres trouvées (newsletters) : Nouvelles / Gardées / Ignorées |
| Parametres.dc.html | Réglages : thèmes (Classique, Rose, Lavande) + mode sombre, rappels, IA, alertes |
| Desktop.dc.html | Version ordinateur (menu latéral, KPI, propositions, tableau) |
| Guide.dc.html | Visite guidée (spotlight + bulle) et checklist Premiers pas |
| Aide.dc.html | Écran Aide (fiches dépliables, Montre-moi, Revoir la visite) |

Les couleurs de thème exactes sont dans Parametres.dc.html (objet P) et dans la section 8 du prompt.
Barre d'onglets finale : Accueil, Candidatures, +, Stats, Réglages.
