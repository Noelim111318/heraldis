/* Defis (puzzles.js) : chaque position se gagne en exactement k coups, avec
 * un seul premier coup gagnant (celui enregistre), et la defense automatique
 * ne s'en sort jamais.
 *
 *   node --test tools/tests/puzzles.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const G = require('../../game.js');
const P = require('../../puzzles.js');

test('defis : au moins dix, gagnants en 2 puis en 3', () => {
  assert.ok(P.list.length >= 10);
  const ks = P.list.map((p) => p.k);
  assert.deepStrictEqual(ks, ks.slice().sort(), 'du plus facile au plus difficile');
});

P.list.forEach((p, n) => {
  test(`defi ${n + 1} : gagnant en ${p.k}, solution unique`, () => {
    const s = P.position(p);
    assert.strictEqual(s.winner, 0, 'partie en cours');
    assert.ok(!P.forces(s, p.k - 1), 'pas plus court');
    assert.deepStrictEqual(P.winningMoves(s, p.k), [p.first]);
  });
});

test('defense automatique : la solution gagne contre elle', () => {
  P.list.forEach((p) => {
    const s = P.position(p), att = s.toMove;
    let left = p.k;
    while (!s.winner) {
      const m = s.toMove === att ? P.winningMoves(s, left)[0] : P.defend(s, left);
      assert.ok(m != null, 'un coup existe');
      if (s.toMove === att) left--;
      G.play(s, m);
    }
    assert.strictEqual(s.winner, att);
  });
});

// Analyse d'une partie (Revoir la partie) : chaque verdict est verifie par le
// solveur, sur des parties au hasard reproductibles.
test('analyse : erreurs et occasions manquees verifiees', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let seen = { blunder: 0, missed: 0 };
  for (let g = 0; g < 30; g++) {
    const s = G.newGame(), moves = [];
    while (!s.winner && moves.length < 60) {
      const ms = G.legalMoves(s), m = ms[Math.floor(rand() * ms.length)];
      G.play(s, m); moves.push(m);
    }
    const review = P.reviewGame(moves);
    const t = G.newGame();
    review.forEach((a, i) => {
      const m = moves[i];
      if (a) {
        seen[a.type]++;
        assert.ok(G.isLegal(t, a.best) && a.best !== m);
        if (a.type === 'missed') {
          assert.ok(P.winningMoves(t, a.k).includes(a.best), 'le coup propose gagne');
          assert.ok(!P.winningMoves(t, 2).includes(m), 'le coup joue ne gagnait pas');
        } else {
          assert.ok(!P.forces(t, 2), 'pas de victoire forcee manquee en meme temps');
          let rec = G.play(t, m);
          assert.ok(!t.winner && P.movesToWin(t, 2) === a.k, 'l\'adversaire gagne en k');
          G.undo(t, m, rec);
          rec = G.play(t, a.best);
          assert.ok(t.winner || !P.forces(t, 2), 'le coup propose l\'evitait');
          G.undo(t, a.best, rec);
        }
      }
      G.play(t, m);
    });
  }
  assert.ok(seen.blunder > 0 && seen.missed > 0, 'les deux cas se presentent');
});
