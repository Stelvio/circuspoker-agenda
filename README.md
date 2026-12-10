# Agenda Circus Poker

Version lisible de l'agenda des tournois du Circus : Namur et Spa en ligne, + Paris en local.

## En ligne (GitHub Pages)

Le site est publié sur **https://stelvio.github.io/circuspoker-agenda/**.

- Le workflow [`.github/workflows/sync.yml`](.github/workflows/sync.yml) lance `node sync.js namur spa`
  **toutes les 3 heures**, enregistre `data/<lieu>.json` (tournois + historique des passés) et
  `data/blinds-<lieu>.json` (structures des blinds) dans le dépôt, puis publie le site.
- Mise à jour à la demande : onglet **Actions** → « Synchro et publication » → **Run workflow**
  (case « Synchro complète » pour relire toutes les fiches).
- La version en ligne n'a pas de serveur : le bouton de mise à jour y est remplacé par
  « Mise à jour automatique » et l'export Outlook (.ics) est généré dans le navigateur.

Mise en place (une seule fois) : Settings → Pages → Source : **GitHub Actions**.

## En local

```
npm start
```

puis ouvrir http://localhost:3000. Aucune dépendance (Node 18+). Le bouton
**Mettre à jour le calendrier** lance la synchro depuis ton PC.

## Synchro incrémentale

Les 7 pages de la liste sont toujours relues. La fiche d'un tournoi n'est relue que s'il est
nouveau, si sa ligne dans la liste a changé, s'il commence dans les 48 h, ou si la lecture
précédente avait échoué. Une synchro complète a lieu automatiquement tous les 7 jours.
Résultat typique : ~12 requêtes au lieu de 114.

Le Circus retire les tournois passés de son agenda : chaque synchro conserve ceux déjà enregistrés.

- `node sync.js [namur spa paris]` : synchro en ligne de commande (`FULL=1` pour une synchro complète).
- `node scraper.js namur [ancien.json] [--full]` : scraping brut, sortie JSON.

Note : dans l'URL du Circus, le numéro est le **lieu** (1 = Namur, 2 = Spa, 3 = Paris) ;
les pages se parcourent avec `?PageIndex=`.
