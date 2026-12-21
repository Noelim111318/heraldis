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
const AI = require('../../ai.js');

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
test('analyse : chaque note (brillant, bon, seul coup, erreur, occasion manquee) verifiee', () => {
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const seen = { brilliant: 0, best: 0, only: 0, blunder: 0, missed: 0 };
  const safeAfter = (t, x) => { const rec = G.play(t, x); const ok = !!t.winner || !P.forces(t, 2); G.undo(t, x, rec); return ok; };
  for (let g = 0; g < 40; g++) {
    const s = G.newGame(), moves = [];
    // moitie au hasard, moitie Glouton : erreurs d'un cote, coups justes de l'autre
    while (!s.winner && moves.length < 60) {
      const ms = G.legalMoves(s);
      const m = g % 2 ? ms[Math.floor(rand() * ms.length)] : AI.choose(G.toJSON(s), 'greedy', { noise: 8 }).move;
      G.play(s, m); moves.push(m);
    }
    const review = P.reviewGame(moves);
    const t = G.newGame();
    review.forEach((a, i) => {
      const m = moves[i];
      if (a) {
        seen[a.type]++;
        const wins = P.winningMoves(t, 2);
        if (a.type === 'brilliant' || a.type === 'best') {
          assert.ok(wins.includes(m), 'le coup force la victoire');
          assert.strictEqual(a.type === 'brilliant', wins.length === 1, 'brillant = seul coup gagnant');
          assert.strictEqual(P.winningMoves(t, 1).length, 0, 'pas de victoire immediate disponible');
        } else if (a.type === 'only') {
          assert.ok(!wins.length && safeAfter(t, m), 'le coup joue tient');
          const others = G.legalMoves(t).filter((x) => x !== m);
          assert.ok(others.length > 0 && others.every((x) => !safeAfter(t, x)), 'tous les autres perdent');
        } else {
          assert.ok(G.isLegal(t, a.best) && a.best !== m);
          if (a.type === 'missed') {
            assert.ok(P.winningMoves(t, a.k).includes(a.best), 'le coup propose gagne');
            assert.ok(!wins.includes(m), 'le coup joue ne gagnait pas');
          } else {
            assert.ok(!wins.length, 'pas de victoire forcee manquee en meme temps');
            const rec = G.play(t, m);
            assert.ok(!t.winner && P.movesToWin(t, 2) === a.k, 'l\'adversaire gagne en k');
            G.undo(t, m, rec);
            assert.ok(safeAfter(t, a.best), 'le coup propose l\'evitait');
          }
        }
      }
      G.play(t, m);
    });
  }
  Object.keys(seen).forEach((k) => assert.ok(seen[k] > 0, 'cas rencontre : ' + k));
});
