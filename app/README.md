# Heraldis

Le jeu Heraldis (regles : `../REGLES.md`) en PWA installable,
hors-ligne, sans build. Construite sur **pwa-engine** (dossier `engine/`).

Modes : contre l'ordinateur, a deux sur le meme appareil, IA contre IA, et un
tutoriel guide. En francais et en anglais (choix FR / EN dans l'entete ; par defaut,
la langue du navigateur).

## Lancer en local

Un service worker exige http:// (pas file://) :

```
python3 -m http.server 8000
# puis http://localhost:8000
```

## Structure

| Fichier | Role |
|---|---|
| `data.js` | plateau, Maisons, IA proposees et leurs niveaux (`window.HERALDIS_DATA`) |
| `puzzles.js` | les defis « gagnez en N coups » (positions generees par `tools/make-puzzles.js`, chacune avec un `id` stable sous lequel l'app retient les reussites) et leur solveur exhaustif (`HeraldisPuzzles`), qui sert aussi a l'analyse de « Revoir la partie » (dans `ai-worker.js`) |
| `i18n.js` | textes de l'interface en francais et en anglais (`window.HERALDIS_I18N`) ; les regles et l'a-propos sont en deux blocs `data-lang` dans `index.html` |
| `game.js` | moteur de regles pur (`HeraldisGame`) : Premier Serment, capture, immunite, Treve, passe, fin |
| `ai.js` | les IA (`HeraldisAI.choose(state, id, cfg)`) et l'estimation des chances (`HeraldisAI.estimate`) |
| `ai-worker.js` | execute l'IA dans un Web Worker (repli automatique sur la page si indisponible) ; un 2e Worker estime les chances de victoire |
| `app.js` | ecrans, deroulement de la partie, aides de jeu, annuler, conseil, tutoriel guide, langue, sauvegarde, statistiques |
| `app.css` | theme (tokens `:root`) + plateau, cases creusees, contours des pions |
| `index.html` | ecrans + sprites SVG (pions generes par `tools/make-pawns.py`, icones des boutons) |
| `crests/` | les 5 emblemes des Maisons (silhouettes, teintees en CSS : dorure satinee sur le plateau) |
| `fonts/` | Cinzel (titres, OFL), auto-hebergee |
| `regles-heraldis.pdf`, `heraldis-rules.pdf` | les regles en PDF, francais et anglais (bouton de l'ecran des regles), generes par `tools/make-rules-pdf.js` |
| `screenshots/` | captures de la fenetre d'installation (`screenshots` du manifeste : telephone et ordinateur), generees par `tools/make-captures.js` |
| `engine/` | le moteur, **copie** depuis toolbox/pwa-engine (ne pas editer ici) |
| `tools/tests/` | tests automatises : regles (`rules`), IA (`ai`), defis (`puzzles`), interface dans un vrai navigateur (`ui`, Playwright ; saute s'il est absent). Lances par GitHub avant chaque mise en ligne |

## Outils de generation

| Commande | Quand |
|---|---|
| `python3 tools/make-pawns.py` | apres modification du profil des pions (`PROFIL`, angle de vue, contours) : reecrit le sprite dans `index.html` |
| `python3 tools/make-icons.py` | apres modification des pions ou des emblemes (icones + favicon ; necessite Pillow). Les pions viennent de `tools/pawn-*.png`, rendus depuis le sprite |
| `node tools/make-rules-pdf.js` | apres modification du texte des regles (necessite Playwright) |
| `node tools/make-puzzles.js` | pour ajouter des defis (les defis publies sont gardes avec leur `id` ; tirage reproductible, chaque defi re-verifie : gain force en exactement N coups, solution unique), puis bump de version |
| `node tools/make-print-board.js` | plateau a imprimer, A4, avec et sans emblemes (`../docs/plateau-a-imprimer*.pdf`, `../docs/heraldis-print-and-play-board*.pdf` ; necessite Playwright). Hors de l'app |
| `node tools/make-captures.js` | apres un changement d'apparence : captures et GIF du README (`../docs/captures/`, francais et anglais ; necessite Playwright, et python3 + Pillow pour le GIF, assemble par `tools/make-gif.py`) et captures du manifeste (`screenshots/`, dans l'app : bump de version ; `--manifeste` pour ne refaire qu'elles) |
| `node tools/make-og-image.js` | apres modification du plateau ou de l'accroche : `og-image.jpg`, l'image d'apercu d'un lien vers l'app (balises `og:` d'`index.html`) |
| `node tools/make-sell-sheet.js` | apres modification de la fiche de presentation (`../docs/fiche-heraldis.pdf`, `../docs/heraldis-sell-sheet.pdf` ; necessite Playwright). Hors de l'app : pas de changement de version |

Apres l'un d'eux : `./tools/bump-version.sh vX.Y.Z` (ces fichiers sont dans le cache hors-ligne).

**Avant chaque livraison** : `./tools/check-app.sh --compat <derniere-revision-publiee>`.
Ne jamais retirer un identifiant d'element de `index.html` (masquer plutot) : pendant une
mise a jour, l'ancien script tourne un instant sur la nouvelle page.

## Les IA

| IA | Principe | Niveaux |
|---|---|---|
| Le Novice (`random`) | coup legal au hasard | — |
| L'Ecuyer (`greedy`) | glouton : 1 coup d'avance + fonction d'evaluation | bruit 16 / 8 / 0 |
| Le Chevalier (`mcts`) | UCT ; une part des coups simules est guidee, le reste au hasard | 20 000 simulations, part guidee 30 / 40 / 50 % |
| Le Stratege (`mcts-heavy`) | UCT, simulations guidees (gagne, bloque, prefere les Maisons) | 6 000 / 8 000 / 80 000 simulations (+ verification tactique) |
| Le Grand Maitre (`minimax`) | negamax alpha-beta + PVS, approfondissement iteratif, table de transposition Zobrist, coups tueurs, historique | profondeur 6 / 8 / 3 millions de positions |

Les niveaux sont des budgets de calcul, pas de temps : meme force sur tous les
appareils (un plafond de 4 a 8 s protege les plus lents).

L'evaluation (Glouton, Minimax) parcourt les 28 fenetres de 4 cases : une fenetre
est morte si l'adversaire y tient une Maison (immunisee), un pion adverse sur
Alliance coute 1 temps s'il est capturable, 2 sinon ; les pions sur Alliance que
l'adversaire peut capturer valent moins ; menaces immediates et Maisons possedees
comptent. Les niveaux se reglent dans `data.js`.

## Verifier

```
node --test tools/tests/*.test.js      # regles + IA + interface (Playwright, optionnel)
./tools/check-app.sh                   # versions, APP_SHELL, identifiants
```

## Livrer une nouvelle version

1. `./tools/bump-version.sh vX.Y.Z` — bumpe `index.html`, `app.js`,
   `service-worker.js`, `manifest.json` d'un coup.
2. Ajoute tout nouveau fichier statique a `APP_SHELL` dans `service-worker.js`.

## Mettre a jour le moteur

Depuis `toolbox/pwa-engine/` : `./tools/sync-engine.sh <chemin-vers>/heraldis/app`,
puis `./tools/bump-version.sh vX.Y.Z` ici (le cache SW inclut `engine/*`).
