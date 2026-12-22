# ⚜ Heraldis

*[English version](README.en.md)*

**Forgez vos alliances, alignez quatre blasons.**

Un jeu de société abstrait pour **2 joueurs**, de **Jean-Sébastien MERMIN**.
8 ans et + · 15 à 20 minutes · 1 plateau de 25 cases, 13 pions par joueur.

**[▶ Jouer en ligne](https://noelim111318.github.io/heraldis/)** ·
**[Règles (PDF, 1 page)](https://noelim111318.github.io/heraldis/regles-heraldis.pdf)** ·
[Rules in English (PDF)](https://noelim111318.github.io/heraldis/heraldis-rules.pdf) ·
[Règles (texte)](REGLES.md)

**Fiche de présentation** : [français (PDF)](docs/fiche-heraldis.pdf) ·
[English sell sheet (PDF)](docs/heraldis-sell-sheet.pdf) ·
**Plateau à imprimer** : [PDF, A4](docs/plateau-a-imprimer.pdf) · [sans emblèmes](docs/plateau-a-imprimer-sans-emblemes.pdf) (avec 13 + 13 pions de dames ou jetons)

<p align="center">
  <img src="docs/captures/accueil.jpg" width="260" alt="Écran d'accueil : choix du mode et de l'adversaire">
  <img src="docs/captures/partie.jpg" width="260" alt="Partie en cours sur le plateau de 25 blasons">
  <img src="docs/captures/regles.jpg" width="260" alt="Règles du jeu dans l'application">
</p>

<p align="center">
  <img src="docs/captures/partie.gif" width="280" alt="Une partie complète entre deux adversaires de l'ordinateur, jusqu'à la victoire"><br>
  <em>Une partie complète : le Grand Maître contre le Stratège.</em>
</p>

## Le jeu

Le plateau compte 25 cases : **10 Maisons Fondatrices** (Loup, Aigle, Ours, Cerf,
Sanglier, chacune deux fois) et **15 Alliances** qui associent deux Maisons. Chaque
joueur pose à son tour un pion de sa réserve. Le premier qui **aligne 4 pions**
(ligne, colonne ou diagonale) l'emporte.

Ce qui fait le sel du jeu :

- **Les Maisons sont des sièges sûrs** : un pion posé sur une Maison ne peut jamais
  être pris.
- **Les Alliances se conquièrent** : pour prendre un pion adverse sur une Alliance, il
  faut tenir une Maison de *chacun* de ses deux symboles, n'importe où sur le plateau.
  Chaque Maison occupée ouvre donc de nouvelles menaces.
- **Rien ne se perd** : un pion capturé retourne dans la réserve de son propriétaire.
- **Le Premier Serment** : le premier joueur doit ouvrir sur une Alliance, jamais sur
  une Maison.
- **La Trêve** : on ne peut pas reprendre immédiatement une case qu'on vient de perdre.

Règles complètes : [REGLES.md](REGLES.md).

## L'application

Une démonstration jouable, installable sur téléphone, qui fonctionne hors-ligne,
sans publicité ni collecte de données.

- **Contre l'ordinateur**, à **deux** sur le même appareil, ou **ordinateur contre
  ordinateur** pour observer des parties.
- **Cinq adversaires** de force croissante (le Novice, l'Écuyer, le Chevalier, le
  Stratège, le Grand Maître), en trois niveaux chacun (sauf le Novice), calibrés par tournois entre
  IA : la force monte toujours d'un niveau au suivant, sur tous les appareils.
- **Aides de jeu** facultatives (dernier coup, Trêve, pions capturables,
  coordonnées), **emblèmes des Maisons** sur le plateau (recommandés aux daltoniens),
  **conseil** à la demande, **estimation des chances** de victoire,
  annulation, reprise d'une partie interrompue, statistiques et progression (adversaires
  battus, niveau suivant proposé).
- **Tutoriel guidé** : une courte partie commentée sur le vrai plateau, pour apprendre
  les règles en deux minutes.
- **Défis** : 48 positions à gagner en 2, 3 ou 4 coups quelle que soit la défense,
  vérifiées par l'ordinateur, et un défi du jour (avec sa série de jours réussis).
- **Revoir une partie** terminée, coup par coup ou en lecture automatique, avec
  l'**analyse** des coups (calcul exact à 2 coups d'avance) : coups brillants, seuls
  coups, erreurs, victoires manquées.
- **Dernières parties** : les 20 dernières, gardées dans les statistiques, à revoir
  avec l'analyse ou à partager.
- **Partager une partie** par un simple lien : le destinataire la revoit dans son
  navigateur, sans rien installer.
- **Règles intégrées** et téléchargeables en PDF.
- **Français et anglais** : on passe de l'un à l'autre d'un geste (FR / EN), règles et
  PDF compris.
- S'adapte au téléphone (portrait ou paysage), à la tablette et à l'ordinateur ;
  se joue aussi au clavier et avec un lecteur d'écran.

## Contact

**Jean-Sébastien MERMIN** — [mermin@gmail.com](mailto:mermin@gmail.com)

## Droits

© 2026 Jean-Sébastien MERMIN. **Tous droits réservés.** Le jeu, ses règles et le
code de l'application sont présentés ici à titre de consultation ; toute
reproduction ou exploitation nécessite l'accord écrit de l'auteur. Les
illustrations des Maisons sont des visuels provisoires générés par intelligence
artificielle, destinés à la démonstration.
Détails et composants tiers (polices sous licence libre) : [LICENSE](LICENSE).

---

<details>
<summary>Informations techniques</summary>

Application web progressive (PWA) sans dépendance ni étape de compilation, dans
[`app/`](app/) : moteur de règles, cinq IA (aléatoire, glouton, Monte-Carlo, Monte-Carlo
guidé, minimax alpha-bêta) exécutées en arrière-plan, publication automatique sur
GitHub Pages à chaque mise à jour (`.github/workflows/pages.yml`), après les tests.

```
cd app
python3 -m http.server 8000          # puis http://localhost:8000
node --test tools/tests/*.test.js    # tests : règles, IA, interface (navigateur)
./tools/check-app.sh                 # contrôle de l'application
```

Notice détaillée : [app/README.md](app/README.md).
</details>
