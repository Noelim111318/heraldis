/* Heraldis — donnees du jeu.
 *
 * Tout le contenu editable tient ici : plateau, Maisons, IA proposees et
 * leurs niveaux. La logique des regles vit dans game.js, les IA dans ai.js.
 * Ce fichier est aussi charge par ai-worker.js (pas de DOM ici).
 */
(function (root) {
  'use strict';

  var DATA = {
    title: 'Heraldis',

    // Les cinq Maisons Fondatrices. `key` sert dans BOARD ci-dessous ;
    // `crest` = embleme crests/<crest>.png (silhouette, teintee en CSS).
    houses: [
      { key: 'L', name: 'Loup',     crest: 'loup', color: '#526585' },
      { key: 'A', name: 'Aigle',    crest: 'aigle', color: '#C9962E' },
      { key: 'O', name: 'Ours',     crest: 'ours', color: '#9B6543' },
      { key: 'C', name: 'Cerf',     crest: 'cerf', color: '#4F8E5F' },
      { key: 'S', name: 'Sanglier', crest: 'sanglier', color: '#8A3834' },
    ],

    // Plateau 5x5, ligne par ligne (regles §2). 1 lettre = Maison Fondatrice,
    // 2 lettres = Alliance. Symetrique par rotation a 180°.
    board: [
      'C',  'LA', 'O',  'A',  'L',
      'LO', 'OC', 'AS', 'AO', 'LC',
      'S',  'OS', 'CS', 'SO', 'S',
      'CL', 'OA', 'SA', 'CO', 'OL',
      'L',  'A',  'O',  'AL', 'C',
    ],

    piecesPerPlayer: 13,
    alignToWin: 4,

    // IA proposees, de la plus faible a la plus forte (`stars`), presentees
    // comme des personnages ; `tech` = la methode, affichee en petit. `levels` :
    // reglages par niveau, lus par ai.js.
    // Calibrage (v1.14.0, tournois entre IA) : la force monte toujours, du
    // Novice au Grand Maitre difficile, sans chevauchement d'un adversaire au
    // suivant. Les niveaux sont des budgets de CALCUL (simulations, profondeur,
    // noeuds), pas de temps : meme force sur tous les appareils. `time` n'est
    // qu'un plafond de securite pour les appareils tres lents.
    ais: [
      {
        id: 'random', name: 'Le Novice', tech: 'coups au hasard', stars: 1,
        desc: 'Pose ses pions un peu au hasard. Idéal pour découvrir les règles.',
        levels: null,
      },
      {
        id: 'greedy', name: 'L\'Écuyer', tech: 'glouton, un coup d\'avance', stars: 2,
        desc: 'Cherche le meilleur coup immédiat et pare les menaces évidentes, sans voir plus loin.',
        levels: {
          facile:    { noise: 16 },
          moyen:     { noise: 8 },
          difficile: { noise: 0 },
        },
      },
      {
        id: 'mcts', name: 'Le Chevalier', tech: 'Monte-Carlo (MCTS)', stars: 3,
        desc: 'Imagine des milliers de fins de partie et choisit le coup qui gagne le plus souvent.',
        levels: {
          // `mix` : part de coups « sensés » dans ses parties imaginees (au hasard sinon)
          facile:    { iterations: 20000, mix: 0.3, time: 4000 },
          moyen:     { iterations: 20000, mix: 0.4, time: 4000 },
          difficile: { iterations: 20000, mix: 0.5, time: 4000 },
        },
      },
      {
        id: 'mcts-heavy', name: 'Le Stratège', tech: 'Monte-Carlo guidé', stars: 4,
        desc: 'Comme le Chevalier, mais ses parties imaginées sont jouées avec bon sens : il laisse peu passer.',
        levels: {
          // `guard` : verification tactique (minimax court) avant de choisir
          facile:    { iterations: 6000, time: 4000 },
          moyen:     { iterations: 8000, time: 4000 },
          difficile: { iterations: 80000, guard: 2, time: 6000 },
        },
      },
      {
        id: 'minimax', name: 'Le Grand Maître', tech: 'Minimax α-β', stars: 5,
        desc: 'Calcule plusieurs coups à l\'avance en supposant que vous jouez au mieux. Redoutable.',
        levels: {
          facile:    { depth: 6,  time: 4000 },
          moyen:     { depth: 8,  time: 5000 },
          difficile: { depth: 30, nodes: 3000000, time: 8000 },
        },
      },
    ],

    levels: [
      { id: 'facile',    name: 'Facile' },
      { id: 'moyen',     name: 'Moyen' },
      { id: 'difficile', name: 'Difficile' },
    ],

    // IA utilisee par le bouton « Conseil ».
    hintAi: { id: 'minimax', level: 'moyen' },
  };

  root.HERALDIS_DATA = DATA;
  root.APP_DATA = DATA;
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
})(typeof globalThis !== 'undefined' ? globalThis : this);
