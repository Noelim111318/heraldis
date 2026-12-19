/* Heraldis — defis « gagnez en N coups ».
 *
 * Chaque defi est une position de partie (la suite de coups qui y mene, depuis
 * le debut) ou le joueur au trait peut forcer la victoire en N de ses coups,
 * quelle que soit la defense, avec un seul premier coup gagnant (`first` : il
 * se verifie sans calcul). La liste est generee et verifiee par
 * tools/make-puzzles.js (ne pas editer a la main).
 * Le solveur sert aussi dans l'app : verifier un coup, choisir la defense.
 */
(function (root) {
  'use strict';
  var G = root.HeraldisGame || (typeof require === 'function' ? require('./game.js') : null);

  // Premiers coups du joueur au trait qui forcent la victoire en au plus k de
  // ses coups. `any` : s'arrete au premier trouve.
  function winningMoves(s, k, any) {
    var att = s.toMove, out = [], moves = G.legalMoves(s);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], rec = G.play(s, m), ok;
      if (s.winner) ok = s.winner === att;
      else ok = k > 1 && everyReplyLoses(s, k - 1, att);
      G.undo(s, m, rec);
      if (ok) { out.push(m); if (any) break; }
    }
    return out;
  }
  function forces(s, k) { return winningMoves(s, k, true).length > 0; }
  // Le defenseur est au trait : toutes ses reponses perdent-elles en k coups ?
  function everyReplyLoses(s, k, att) {
    var rs = G.legalMoves(s);
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i], rec = G.play(s, r);
      var lost = s.winner ? s.winner === att : forces(s, k);
      G.undo(s, r, rec);
      if (!lost) return false;
    }
    return true;
  }
  // Nombre minimal de coups pour gagner (1..k), ou 0 si impossible en k.
  function movesToWin(s, k) {
    for (var j = 1; j <= k; j++) if (forces(s, j)) return j;
    return 0;
  }
  // Meilleure defense : la reponse qui retarde le plus la victoire adverse
  // (au hasard entre les meilleures). k : coups encore accordes a l'attaquant.
  function defend(s, k, rand) {
    var rs = G.legalMoves(s), best = [], bestNeed = -1;
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i], rec = G.play(s, r);
      var need = s.winner ? -1 : (movesToWin(s, k) || k + 1);
      G.undo(s, r, rec);
      if (need > bestNeed) { bestNeed = need; best = [r]; } else if (need === bestNeed) best.push(r);
    }
    return best[Math.floor((rand || Math.random)() * best.length)];
  }
  // Position d'un defi : la partie rejouee depuis le debut.
  function position(p) {
    var s = G.newGame();
    p.moves.forEach(function (m) { G.play(s, m); });
    return s;
  }

  // >>> LISTE (tools/make-puzzles.js)
  var LIST = [
    { k: 2, first: 16, moves: [7, 3, 17, 10, 12, 17, 13, 7, 11, 14, 6, 0] },
    { k: 2, first: 6, moves: [16, 3, 18, 9, 11, 19] },
    { k: 2, first: 13, moves: [12, 17, 8, 16, 18, 6] },
    { k: 2, first: 16, moves: [12, 8, 18, 6, 7, 22, 17, 2] },
    { k: 2, first: 6, moves: [18, 12, 11, 19, 16, 7] },
    { k: 2, first: 12, moves: [12, 2, 6, 24, 0, 6, 13, 10, 14] },
    { k: 2, first: 13, moves: [12, 2, 13, 14, 10, 13, 8, 16, 22, 19] },
    { k: 2, first: 7, moves: [11, 12, 16, 6, 18, 17, 7, 3, 1, 10, 13] },
    { k: 3, first: 17, moves: [17, 21, 18, 12, 16, 14, 4] },
    { k: 3, first: 14, moves: [12, 13, 4, 17, 8, 16, 18, 21, 9, 6, 11] },
    { k: 3, first: 17, moves: [12, 2, 13, 14, 10, 13, 8, 16, 22, 19, 7] },
    { k: 3, first: 3, moves: [12, 17, 15, 13, 6, 21, 9, 24, 7, 8, 18, 0] },
  ];
  // <<< LISTE

  var API = { list: LIST, winningMoves: winningMoves, forces: forces, movesToWin: movesToWin, defend: defend, position: position };
  root.HeraldisPuzzles = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
