/* Heraldis — defis « gagnez en N coups ».
 *
 * Chaque defi est une position de partie (la suite de coups qui y mene, depuis
 * le debut) ou le joueur au trait peut forcer la victoire en N de ses coups,
 * quelle que soit la defense, avec un seul premier coup gagnant (`first` : il
 * se verifie sans calcul). La liste est generee et verifiee par
 * tools/make-puzzles.js (ne pas editer a la main).
 * Le solveur sert aussi dans l'app : verifier un coup, choisir la defense,
 * analyser une partie terminee (Revoir la partie, dans ai-worker.js).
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
  // Analyse d'un coup joue (Revoir la partie), exacte sur 2 coups d'avance :
  //  - 'missed'  : le joueur pouvait forcer la victoire en k coups (k <= 2) et
  //                ne l'a pas fait ; best = un coup qui gagnait ;
  //  - 'blunder' : apres le coup, l'adversaire force la victoire en k coups,
  //                alors qu'un autre coup (best) l'evitait.
  // null sinon (dont : position deja perdue, aucun coup ne sauvait).
  var DEPTH = 2;
  function reviewMove(s, m) {
    var wins = winningMoves(s, DEPTH);
    if (wins.length) {
      if (wins.indexOf(m) !== -1) return null;
      var now = winningMoves(s, 1);
      return { type: 'missed', k: now.length ? 1 : DEPTH, best: now.length ? now[0] : wins[0] };
    }
    var rec = G.play(s, m), k = s.winner ? 0 : movesToWin(s, DEPTH);
    G.undo(s, m, rec);
    if (!k) return null;
    var alts = G.legalMoves(s);
    for (var i = 0; i < alts.length; i++) {
      var a = alts[i];
      if (a === m) continue;
      rec = G.play(s, a);
      var safe = s.winner || !forces(s, DEPTH);
      G.undo(s, a, rec);
      if (safe) return { type: 'blunder', k: k, best: a };
    }
    return null;
  }
  // Toute une partie, depuis le debut : un resultat (ou null) par coup.
  function reviewGame(moves) {
    var s = G.newGame(), out = [];
    for (var i = 0; i < moves.length; i++) {
      out.push(G.isLegal(s, moves[i]) ? reviewMove(s, moves[i]) : null);
      G.play(s, moves[i]);
      if (s.winner) break;
    }
    return out;
  }

  // Position d'un defi : la partie rejouee depuis le debut.
  function position(p) {
    var s = G.newGame();
    p.moves.forEach(function (m) { G.play(s, m); });
    return s;
  }

  // >>> LISTE (tools/make-puzzles.js)
  var LIST = [
    { id: 1, k: 2, first: 16, moves: [7, 3, 17, 10, 12, 17, 13, 7, 11, 14, 6, 0] },
    { id: 2, k: 2, first: 6, moves: [16, 3, 18, 9, 11, 19] },
    { id: 3, k: 2, first: 13, moves: [12, 17, 8, 16, 18, 6] },
    { id: 4, k: 2, first: 16, moves: [12, 8, 18, 6, 7, 22, 17, 2] },
    { id: 5, k: 2, first: 6, moves: [18, 12, 11, 19, 16, 7] },
    { id: 6, k: 2, first: 12, moves: [12, 2, 6, 24, 0, 6, 13, 10, 14] },
    { id: 7, k: 2, first: 13, moves: [12, 2, 13, 14, 10, 13, 8, 16, 22, 19] },
    { id: 8, k: 2, first: 7, moves: [11, 12, 16, 6, 18, 17, 7, 3, 1, 10, 13] },
    { id: 13, k: 2, first: 7, moves: [12, 16, 13, 11, 6, 18, 17, 24] },
    { id: 14, k: 2, first: 13, moves: [11, 20, 6, 16, 12, 18] },
    { id: 15, k: 2, first: 17, moves: [13, 3, 0, 12, 21, 17, 14, 7, 12, 11, 7, 5] },
    { id: 16, k: 2, first: 7, moves: [13, 18, 12, 14, 17, 9] },
    { id: 17, k: 2, first: 16, moves: [12, 3, 13, 11, 9, 7, 15, 6, 10] },
    { id: 18, k: 2, first: 7, moves: [12, 18, 8, 16, 17, 6] },
    { id: 19, k: 2, first: 18, moves: [12, 22, 13, 11, 8, 16] },
    { id: 20, k: 2, first: 6, moves: [12, 6, 2, 7, 0, 8] },
    { id: 21, k: 2, first: 7, moves: [12, 18, 8, 16, 17, 21] },
    { id: 22, k: 2, first: 7, moves: [8, 12, 13, 18, 6, 17] },
    { id: 23, k: 2, first: 16, moves: [8, 7, 13, 18, 12, 11] },
    { id: 24, k: 2, first: 13, moves: [12, 21, 9, 22, 11, 5] },
    { id: 25, k: 2, first: 6, moves: [7, 12, 6, 8, 16, 11, 13, 4, 1, 19, 9, 24, 17, 9, 14, 22, 2] },
    { id: 28, k: 2, first: 17, moves: [12, 4, 11, 5, 23, 10, 13, 14, 8, 18, 20, 16, 22, 21, 17] },
    { id: 31, k: 2, first: 6, moves: [12, 11, 16, 8, 24, 6, 22, 7] },
    { id: 35, k: 2, first: 12, moves: [17, 7, 6, 3, 5, 11, 15, 10, 16, 17, 12, 0, 8] },
    { id: 9, k: 3, first: 17, moves: [17, 21, 18, 12, 16, 14, 4] },
    { id: 10, k: 3, first: 14, moves: [12, 13, 4, 17, 8, 16, 18, 21, 9, 6, 11] },
    { id: 11, k: 3, first: 17, moves: [12, 2, 13, 14, 10, 13, 8, 16, 22, 19, 7] },
    { id: 12, k: 3, first: 3, moves: [12, 17, 15, 13, 6, 21, 9, 24, 7, 8, 18, 0] },
    { id: 26, k: 3, first: 24, moves: [12, 8, 6, 1, 15, 0] },
    { id: 27, k: 3, first: 14, moves: [12, 4, 11, 5, 23, 10] },
    { id: 29, k: 3, first: 5, moves: [12, 3, 6, 7, 1, 11, 15, 18, 8, 16, 20, 17, 19] },
    { id: 30, k: 3, first: 11, moves: [13, 12, 8, 18, 6, 7, 17, 14, 21, 9] },
    { id: 32, k: 3, first: 18, moves: [7, 3, 12, 17, 6, 8, 21] },
    { id: 33, k: 3, first: 5, moves: [8, 10, 12, 20, 16, 4, 15, 0, 6, 15] },
    { id: 34, k: 3, first: 12, moves: [8, 3, 7, 14, 6, 7, 16, 11, 15] },
    { id: 36, k: 3, first: 5, moves: [16, 12, 10, 7, 17, 18, 23, 1] },
  ];
  // <<< LISTE

  var API = { list: LIST, winningMoves: winningMoves, forces: forces, movesToWin: movesToWin, defend: defend, position: position,
    reviewMove: reviewMove, reviewGame: reviewGame };
  root.HeraldisPuzzles = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
