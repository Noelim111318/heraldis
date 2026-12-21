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
  // Analyse d'un coup joue (Revoir la partie), exacte sur 2 coups d'avance.
  // Seul ce que le calcul prouve est note :
  //  - 'brilliant' : le seul coup qui force la victoire (en 2 coups) ;
  //  - 'best'      : un coup qui force la victoire en 2 coups, parmi plusieurs ;
  //  - 'only'      : le seul coup qui evite une defaite forcee ;
  //  - 'missed'    : le joueur pouvait forcer la victoire en k coups (k <= 2) et
  //                  ne l'a pas fait ; best = un coup qui gagnait ;
  //  - 'blunder'   : apres le coup, l'adversaire force la victoire en k coups,
  //                  alors qu'un autre coup (best) l'evitait.
  // null sinon : coup sans enjeu prouve, victoire immediate (evidente), ou
  // position deja perdue (aucun coup ne sauvait).
  var DEPTH = 2;
  function reviewMove(s, m) {
    var wins = winningMoves(s, DEPTH), rec;
    if (wins.length) {
      var now = winningMoves(s, 1);
      if (wins.indexOf(m) === -1) return { type: 'missed', k: now.length ? 1 : DEPTH, best: now.length ? now[0] : wins[0] };
      if (now.length) return null;                    // gagner tout de suite : rien a souligner
      return { type: wins.length === 1 ? 'brilliant' : 'best', k: DEPTH };
    }
    rec = G.play(s, m);
    var k = s.winner ? 0 : movesToWin(s, DEPTH);
    G.undo(s, m, rec);
    var alts = G.legalMoves(s), i, a, safe;
    if (!k) {
      // coup sur : etait-il le seul ? (on s'arrete au premier autre coup sur)
      if (alts.length < 2) return null;
      for (i = 0; i < alts.length; i++) {
        a = alts[i];
        if (a === m) continue;
        rec = G.play(s, a);
        safe = s.winner || !forces(s, DEPTH);
        G.undo(s, a, rec);
        if (safe) return null;
      }
      return { type: 'only', k: 0 };
    }
    for (i = 0; i < alts.length; i++) {
      a = alts[i];
      if (a === m) continue;
      rec = G.play(s, a);
      safe = s.winner || !forces(s, DEPTH);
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
    { id: 4, k: 2, first: 16, moves: [12, 8, 18, 6, 7, 22, 17, 2] },
    { id: 6, k: 2, first: 12, moves: [12, 2, 6, 24, 0, 6, 13, 10, 14] },
    { id: 7, k: 2, first: 13, moves: [12, 2, 13, 14, 10, 13, 8, 16, 22, 19] },
    { id: 8, k: 2, first: 7, moves: [11, 12, 16, 6, 18, 17, 7, 3, 1, 10, 13] },
    { id: 13, k: 2, first: 7, moves: [12, 16, 13, 11, 6, 18, 17, 24] },
    { id: 15, k: 2, first: 17, moves: [13, 3, 0, 12, 21, 17, 14, 7, 12, 11, 7, 5] },
    { id: 17, k: 2, first: 16, moves: [12, 3, 13, 11, 9, 7, 15, 6, 10] },
    { id: 25, k: 2, first: 6, moves: [7, 12, 6, 8, 16, 11, 13, 4, 1, 19, 9, 24, 17, 9, 14, 22, 2] },
    { id: 28, k: 2, first: 17, moves: [12, 4, 11, 5, 23, 10, 13, 14, 8, 18, 20, 16, 22, 21, 17] },
    { id: 35, k: 2, first: 12, moves: [17, 7, 6, 3, 5, 11, 15, 10, 16, 17, 12, 0, 8] },
    { id: 37, k: 2, first: 22, moves: [7, 2, 0, 10, 6, 8, 12, 18] },
    { id: 38, k: 2, first: 6, moves: [7, 3, 22, 0, 12, 17, 8, 4] },
    { id: 39, k: 2, first: 6, moves: [11, 16, 12, 13, 4, 19, 17, 7, 1, 8, 2, 3, 18] },
    { id: 40, k: 2, first: 1, moves: [23, 8, 20, 3, 22, 21, 7, 18, 13, 17] },
    { id: 41, k: 2, first: 4, moves: [23, 8, 20, 3, 22, 21, 7, 18, 13, 17, 19, 1, 0, 16, 18] },
    { id: 42, k: 2, first: 16, moves: [5, 12, 17, 20, 11, 23, 6, 8] },
    { id: 43, k: 2, first: 8, moves: [12, 1, 6, 18, 11, 13, 16, 21] },
    { id: 44, k: 2, first: 12, moves: [13, 14, 18, 22, 8, 13, 12, 24, 16] },
    { id: 45, k: 2, first: 6, moves: [12, 13, 8, 4, 20, 16, 18, 7] },
    { id: 46, k: 2, first: 13, moves: [12, 7, 16, 8, 6, 18, 22, 13, 10, 2] },
    { id: 48, k: 2, first: 16, moves: [6, 21, 18, 12, 7, 8, 16, 2, 17] },
    { id: 49, k: 2, first: 18, moves: [17, 12, 16, 18, 0, 4, 2, 24] },
    { id: 50, k: 2, first: 8, moves: [13, 3, 12, 11, 18, 7, 15, 6, 16, 17, 8, 2, 22] },
    { id: 10, k: 3, first: 14, moves: [12, 13, 4, 17, 8, 16, 18, 21, 9, 6, 11] },
    { id: 11, k: 3, first: 17, moves: [12, 2, 13, 14, 10, 13, 8, 16, 22, 19, 7] },
    { id: 12, k: 3, first: 3, moves: [12, 17, 15, 13, 6, 21, 9, 24, 7, 8, 18, 0] },
    { id: 29, k: 3, first: 5, moves: [12, 3, 6, 7, 1, 11, 15, 18, 8, 16, 20, 17, 19] },
    { id: 33, k: 3, first: 5, moves: [8, 10, 12, 20, 16, 4, 15, 0, 6, 15] },
    { id: 34, k: 3, first: 12, moves: [8, 3, 7, 14, 6, 7, 16, 11, 15] },
    { id: 36, k: 3, first: 5, moves: [16, 12, 10, 7, 17, 18, 23, 1] },
    { id: 47, k: 3, first: 13, moves: [12, 10, 8, 0, 2, 15, 5, 12, 3] },
    { id: 51, k: 3, first: 12, moves: [18, 12, 17, 16, 8, 13, 11, 3, 23, 5, 24, 22, 14, 20] },
    { id: 52, k: 3, first: 9, moves: [12, 6, 16, 8, 7, 17, 11, 13, 3, 15, 2, 21] },
    { id: 53, k: 3, first: 2, moves: [12, 21, 11, 13, 17, 22, 23, 5] },
    { id: 54, k: 3, first: 16, moves: [8, 12, 13, 18, 7, 5, 6, 9, 1, 19, 11] },
    { id: 55, k: 4, first: 16, moves: [13, 17, 2, 5, 3, 11, 23, 1, 22, 6] },
    { id: 56, k: 4, first: 7, moves: [18, 8, 12, 0, 6, 24, 16, 22, 1, 6, 17, 18] },
    { id: 57, k: 4, first: 20, moves: [1, 3, 6, 11, 12, 7, 15, 18, 8, 4] },
    { id: 58, k: 4, first: 16, moves: [1, 3, 8, 20, 7, 10, 6, 7, 11] },
    { id: 59, k: 4, first: 6, moves: [12, 8, 13, 11, 17, 5, 10, 7] },
    { id: 60, k: 4, first: 5, moves: [13, 12, 18, 8, 16, 17, 7, 0, 1, 19, 6, 11, 4] },
    { id: 61, k: 4, first: 15, moves: [6, 11, 12, 24, 18, 7, 22, 0, 16] },
    { id: 62, k: 4, first: 1, moves: [18, 12, 4, 13, 11, 7, 17, 19] },
    { id: 63, k: 4, first: 1, moves: [12, 7, 23, 21, 11, 13, 17, 5, 16, 8, 6] },
    { id: 64, k: 4, first: 6, moves: [12, 7, 13, 11, 19, 3, 15, 8] },
    { id: 65, k: 4, first: 5, moves: [13, 0, 22, 6, 12, 10, 2, 12, 18, 15] },
    { id: 66, k: 4, first: 19, moves: [12, 24, 17, 7, 11, 13, 5, 23, 21, 18, 8] },
  ];
  // <<< LISTE

  var API = { list: LIST, winningMoves: winningMoves, forces: forces, movesToWin: movesToWin, defend: defend, position: position,
    reviewMove: reviewMove, reviewGame: reviewGame };
  root.HeraldisPuzzles = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
