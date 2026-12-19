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
