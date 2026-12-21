#!/usr/bin/env node
/* Genere la liste des defis de puzzles.js (« gagnez en N coups »).
 *
 * Des parties IA contre IA (Glouton bruite, tirage reproductible) fournissent
 * des positions naturelles ; on garde celles ou le joueur au trait force la
 * victoire en exactement N coups (pas moins), avec UN SEUL premier coup
 * gagnant. Quelques-uns commencent par une capture (le coeur du jeu).
 *
 * Les defis deja publies sont gardes tels quels (avec leur numero `id`, sous
 * lequel l'app retient les defis reussis) ; les nouveaux s'y ajoutent. La
 * liste est ecrite du plus facile au plus difficile (k croissant).
 *
 *   node tools/make-puzzles.js          (reecrit la liste dans puzzles.js)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const G = require('../game.js');
const AI = require('../ai.js');
const P = require('../puzzles.js');

const WANT = { 2: 24, 3: 12, 4: 12 }; // nombre de defis par difficulte (anciens compris)
const WANT_CAPTURES = 12;             // dont au moins ceci commencent par une capture
const MAX_GAMES = 20000;

// Tirage reproductible (mulberry32) : la liste ne change pas d'un lancement a l'autre.
let seed = 20261219;
function rand() {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
AI.setRandom(rand);

const found = { 2: [], 3: [], 4: [] };
const seen = new Set();
let captures = 0;
const keyOf = (s) => Array.prototype.join.call(s.board, '') + s.toMove + s.truce;

// Variete. Une position de tout debut de partie (6 pions groupes au centre)
// ressemble a toutes les autres : il faut au moins MIN_PIECES pions. Et deux
// defis doivent differer d'au moins MIN_DIST cases (pions du joueur au trait /
// de l'adversaire), rotations et symetries du plateau comprises.
const MIN_PIECES = 8, MIN_DIST = 6;
const SIDE_MAX = 0.6;                 // au plus 60 % des defis d'une difficulte pour un meme camp
function sym(i, t) {
  const r = Math.floor(i / 5), c = i % 5;
  const q = [[r, c], [c, 4 - r], [4 - r, 4 - c], [4 - c, r], [r, 4 - c], [4 - r, c], [c, r], [4 - c, 4 - r]][t];
  return q[0] * 5 + q[1];
}
const rel = (s) => Array.prototype.map.call(s.board, (v) => (v ? (v === s.toMove ? 1 : 2) : 0));
function dist(a, b) {
  let best = 99;
  for (let t = 0; t < 8; t++) {
    let d = 0;
    for (let i = 0; i < 25; i++) if (a[i] !== b[sym(i, t)]) d++;
    best = Math.min(best, d);
  }
  return best;
}
const pieces = (s) => Array.prototype.filter.call(s.board, Boolean).length;
const all = () => found[2].concat(found[3], found[4]);
function varied(s, k) {
  if (pieces(s) < MIN_PIECES) return false;
  const r = rel(s);
  if (all().some((d) => dist(d.rel, r) < MIN_DIST)) return false;
  const same = found[k].filter((d) => d.side === s.toMove).length;
  return same < Math.ceil(SIDE_MAX * WANT[k]);
}
function add(s, d) {
  d.rel = rel(s); d.side = s.toMove;
  found[d.k].push(d);
  if (d.capture) captures++;
}

// defis deja publies : gardes (avec leur id ; sans id : numero d'origine = rang + 1)
// s'ils respectent les regles de variete, sinon retires
let nextId = 1;
P.list.forEach((d, n) => nextId = Math.max(nextId, (d.id || n + 1) + 1));
P.list.slice().sort((x, y) => (x.id || 0) - (y.id || 0)).forEach((d, n) => {
  const id = d.id || n + 1;
  const s = P.position(d);
  seen.add(keyOf(s));
  if (!varied(s, d.k) || found[d.k].length >= WANT[d.k]) { console.log(`  defi id ${id} retire (trop proche d'un autre, ou trop tot dans la partie)`); return; }
  add(s, { id, moves: d.moves.slice(), k: d.k, first: d.first, capture: s.board[d.first] !== 0 });
});
console.log(`gardes : ${found[2].length} en 2, ${found[3].length} en 3, ${found[4].length} en 4`);
const full = () => [2, 3, 4].every((k) => found[k].length >= WANT[k]) && captures >= WANT_CAPTURES;

function consider(s, moves) {
  const key = keyOf(s);
  if (seen.has(key)) return;
  seen.add(key);
  if (pieces(s) < MIN_PIECES) return;
  if (P.forces(s, 1)) return;                                    // trop facile
  const w2 = P.winningMoves(s, 2);
  let k = 0, first = -1;
  if (w2.length === 1) { k = 2; first = w2[0]; }
  else if (w2.length === 0 && (found[3].length < WANT[3] || found[4].length < WANT[4]) && rand() < 0.25) {
    // gagner en 3, puis en 4 (si pas en 3) : couteux, echantillonne
    const w3 = P.winningMoves(s, 3);
    if (w3.length === 1 && found[3].length < WANT[3]) { k = 3; first = w3[0]; }
    else if (w3.length === 0 && found[4].length < WANT[4]) {
      const w4 = P.winningMoves(s, 4);
      if (w4.length === 1) { k = 4; first = w4[0]; }
    }
  }
  if (!k || !varied(s, k)) return;
  const isCapture = s.board[first] !== 0;
  // on garde de la place pour les captures
  const slotsLeft = WANT[k] - found[k].length;
  if (slotsLeft <= 0) return;
  if (!isCapture && captures < WANT_CAPTURES && slotsLeft <= WANT_CAPTURES - captures) return;
  add(s, { id: nextId++, moves: moves.slice(), k, first, capture: isCapture });
  console.log(`  defi gagnant en ${k} (${found[2].length}+${found[3].length}+${found[4].length}) ${isCapture ? 'capture ' : ''}apres ${moves.length} coups`);
}

let games = 0;
while (!full() && games < MAX_GAMES) {
  games++;
  const s = G.newGame(), moves = [];
  const noise = 6 + Math.floor(rand() * 10);
  while (!s.winner && moves.length < 60) {
    if (moves.length >= 6) consider(G.fromJSON(G.toJSON(s)), moves);
    const m = rand() < 0.15 ? G.legalMoves(s)[Math.floor(rand() * G.legalMoves(s).length)]
      : AI.choose(G.toJSON(s), 'greedy', { noise }).move;
    G.play(s, m);
    moves.push(m);
  }
}
console.log(`${games} parties ; ${found[2].length} defis en 2, ${found[3].length} en 3, ${found[4].length} en 4, ${captures} par capture`);

// Verification finale (independante de la generation) puis ecriture.
const byId = (x, y) => x.id - y.id;
const list = found[2].sort(byId).concat(found[3].sort(byId), found[4].sort(byId)).map((d) => {
  const s = P.position(d);
  const wins = P.winningMoves(s, d.k);
  if (wins.length !== 1 || wins[0] !== d.first || P.forces(s, d.k - 1)) throw new Error('defi invalide : ' + JSON.stringify(d));
  return { id: d.id, moves: d.moves, k: d.k, first: d.first };
});
const file = path.join(__dirname, '..', 'puzzles.js');
const src = fs.readFileSync(file, 'utf8');
const body = '  var LIST = [\n' + list.map((d) => '    { id: ' + d.id + ', k: ' + d.k + ', first: ' + d.first + ', moves: [' + d.moves.join(', ') + '] },').join('\n') + '\n  ];\n';
fs.writeFileSync(file, src.replace(/( {2}\/\/ >>> LISTE[^\n]*\n)[\s\S]*?( {2}\/\/ <<< LISTE)/, '$1' + body + '$2'));
console.log('puzzles.js : ' + list.length + ' defis');
