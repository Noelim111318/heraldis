/* Heraldis — logique de l'app (ecrans, partie, IA).
 *
 * La coque PWA (service worker, bandeau installer, helpers) est fournie par
 * AppEngine (engine/engine.js). Les regles sont dans game.js, les IA dans
 * ai.js (executees dans ai-worker.js quand c'est possible).
 */
(function () {
  'use strict';

  var APP_VERSION = 'v1.19.4';
  var E = window.AppEngine;
  var D = window.HERALDIS_DATA;
  var G = window.HeraldisGame;
  var I18N = window.HERALDIS_I18N;
  var PASS = G.PASS;

  E.boot({
    id: 'heraldis',
    version: APP_VERSION,
    streakBadgeSel: false,
    backButton: true,          // bouton retour Android -> accueil
    updateWhen: true,          // maj du SW seulement depuis l'accueil, jamais en pleine partie
    install: { showOn: function () { return E.screens.current() === 'screen-home'; } },
  });

  var $ = E.$;
  // Element d'une famille d'identifiants : pid('name', 1) -> #name-1.
  function pid(key, p) { return document.getElementById(key + '-' + p); }
  var DEMO_MAX_PLY = 300;      // garde-fou IA contre IA (les regles n'ont pas de limite)
  var AI_MIN_DELAY = 450;      // l'IA ne repond jamais plus vite : on voit le tour passer
  var DEMO_DELAY = 750;

  /* ------------------------------------------------------------ Reglages */
  // Aides visuelles : dernier coup et Treve actives par defaut ; captures et
  // coordonnees coupees (ressenti proche du vrai jeu). La migration 1 (v1.7.0)
  // avait tout coupe chez ceux qui avaient deja des reglages.
  E.store.migrate({
    1: function () {
      var p = E.store.load('prefs', null);
      if (!p) return;
      p.hints = false; p.captures = false; p.lastMove = false; p.truce = false;
      E.store.save('prefs', p);
    },
  });
  var prefs = Object.assign({
    // Par defaut, une premiere partie battable : le Chevalier en Facile.
    mode: 'ai', ai: 'mcts', level: 'facile', side: '1',
    demo1: 'minimax:moyen', demo2: 'mcts-heavy:moyen',
    // Chances de victoire coupees par defaut : avis de l'ordinateur, pas une regle
    // (et des l'ouverture la barre laisserait croire a un avantage du 1er joueur).
    captures: false, lastMove: true, truce: true, odds: false,
    sound: true, haptic: true, coords: false, crests: false, pieces: 'disc',
  }, E.store.load('prefs', {}));
  function savePrefs() { E.store.save('prefs', prefs); }

  /* ------------------------------------------------------------- Langue */
  // Francais ou anglais (textes dans i18n.js). Sans choix enregistre : la
  // langue du navigateur (francais si elle l'est, anglais sinon).
  // ?lang=en dans l'adresse (lien partage, QR code de la fiche anglaise) :
  // impose la langue et la retient.
  var urlLang = (location.search.match(/[?&]lang=(fr|en)\b/) || [])[1];
  if (urlLang && urlLang !== prefs.lang) { prefs.lang = urlLang; savePrefs(); }
  var lang = I18N.langs.indexOf(prefs.lang) !== -1 ? prefs.lang
    : (/^fr\b/i.test(navigator.language || '') ? 'fr' : 'en');
  // t('cle', args...) : texte de la langue courante (repli sur le francais).
  // En francais, espace insecable devant : ; ! ? % » et apres « (jamais de
  // « ! » ou de « % » seul en debut de ligne).
  function t(key) {
    var v = I18N[lang][key];
    if (v === undefined) v = I18N.fr[key];
    if (typeof v === 'function') v = v.apply(null, Array.prototype.slice.call(arguments, 1));
    return lang === 'fr' && typeof v === 'string' ? v.replace(/ ([:;!?%»])/g, '\u00a0$1').replace(/« /g, '«\u00a0') : v;
  }
  function sideName(p) { return t(p === 1 ? 'light' : 'dark'); }
  function houseName(k) { return t('houses')[k]; }
  function cellName(i) { return G.CELLS[i].syms.map(houseName).join(' + '); }
  function cellAt(i) { return G.CELLS[i].label + ' (' + cellName(i) + ')'; }
  // Texte d'un coup (historique, annonce), a calculer AVANT de le jouer.
  function moveText(s, m) {
    var who = sideName(s.toMove);
    if (m === PASS) return t('movePass', who);
    return t(s.board[m] ? 'moveCapture' : 'movePlace', who, cellAt(m));
  }
  function fmtNum(x, digits) { return x.toFixed(digits).replace('.', t('decimal')); }
  function fmtInt(n) { return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, t('thousands')); }

  function aiById(id) {
    for (var i = 0; i < D.ais.length; i++) if (D.ais[i].id === id) return D.ais[i];
    return D.ais[0];
  }
  function aiText(id, key) { var a = t('ais')[id] || I18N.fr.ais[id]; return a ? a[key] : ''; }
  function aiName(id) { return aiText(aiById(id).id, 'name'); }
  function levelName(id) { return t('levels')[id] || ''; }
  function aiLabel(ai, level) {
    var a = aiById(ai);
    return aiName(ai) + (a.levels ? ' · ' + levelName(level) : '');
  }
  // « Le Chevalier (facile) » : phrases du resultat.
  function aiShort(ai, level) {
    return aiName(ai) + (aiById(ai).levels ? ' (' + levelName(level).toLowerCase() + ')' : '');
  }
  function aiCfg(ai, level) {
    var a = aiById(ai);
    return a.levels ? (a.levels[level] || a.levels.moyen) : null;
  }

  // Style des pions : 'disc' (palet plat, defaut) ou 'pawn' (pion tourne).
  function pieceKind() { return prefs.pieces === 'pawn' ? 'pawn' : 'disc'; }
  // Mini-pions (accueil, fiches des joueurs) : meme style que le plateau. Le
  // palet n'occupe que le bas du cadre du pion : on recadre sur lui. Les icones
  // du choix de style (.dot--fixed) ne changent pas.
  // cadre du palet : x 13..87, y 52..120 (voir PALET dans tools/make-pawns.py) + marge
  var DOT_VIEWBOX = { disc: '11 50 78 73', pawn: '0 0 100 120' };
  function applyPieceStyle() {
    var kind = pieceKind();
    document.querySelectorAll('svg.dot:not(.dot--fixed)').forEach(function (svg) {
      var u = svg.querySelector('use');
      // dimensions du symbole : sinon <use> prend celles du cadre recadre et deforme le dessin
      u.setAttribute('width', '100'); u.setAttribute('height', '120');
      svg.setAttribute('viewBox', DOT_VIEWBOX[kind]);
      svg.classList.toggle('dot--disc', kind === 'disc');
      u.setAttribute('href', '#' + kind + '-' + (/-2$/.test(u.getAttribute('href')) ? 2 : 1));
    });
  }

  // Icone du sprite d'index.html (#i-back, #i-replay...), a la couleur du texte.
  function icon(name) { return '<svg class="ico" aria-hidden="true"><use href="#i-' + name + '"/></svg>'; }

  /* ------------------------------------------------------------ Plateau */
  // Embleme d'une Maison : silhouette PNG utilisee comme masque (couleur en CSS).
  function crest(k) {
    var e = document.createElement('span');
    e.className = 'crest crest--' + D.houses[k].crest;
    e.setAttribute('aria-hidden', 'true');
    return e;
  }

  // Construit les 25 cases (une seule fois). interactive=false : plateau des regles.
  function buildBoard(el, interactive) {
    el.textContent = '';
    var cells = [];
    G.CELLS.forEach(function (c) {
      var b = document.createElement(interactive ? 'button' : 'div');
      if (interactive) { b.type = 'button'; b.tabIndex = c.i === focusCell ? 0 : -1; }
      b.className = 'cell ' + (c.house ? 'cell--house' : 'cell--alliance');
      b.dataset.i = c.i;
      var h1 = D.houses[c.syms[0]], h2 = D.houses[c.syms[c.syms.length - 1]];
      b.style.setProperty('--c1', h1.color);
      b.style.setProperty('--c2', h2.color);
      b.style.setProperty('--gx', (c.i * 53 % 220) + 'px');     // chaque case a son propre veinage
      b.style.setProperty('--gy', (c.i * 97 % 220) + 'px');
      c.syms.forEach(function (k, n) {
        var s = document.createElement('span');
        // classe fixe (sym--1 en haut a gauche, sym--2 en bas a droite) : ne
        // depend pas de l'ordre des elements de la case (un pion s'insere en tete)
        s.className = 'sym sym--' + (n + 1);
        s.appendChild(crest(k));
        b.appendChild(s);
      });
      if (interactive) {                               // pas de coordonnees sur le plateau des regles
        var co = document.createElement('span');
        co.className = 'coord';
        co.textContent = c.label;
        b.appendChild(co);
      }
      el.appendChild(b);
      cells.push(b);
    });
    return cells;
  }

  // Clavier : un seul arret de tabulation sur le plateau (la case « courante »),
  // les fleches deplacent le focus de case en case, Entree / Espace jouent.
  var focusCell = 12;
  var boardEl = $('#board');
  var cellEls = buildBoard(boardEl, true);
  boardEl.addEventListener('animationend', function (e) {
    if (e.animationName === 'shake') e.target.classList.remove('shake');
  });
  buildBoard($('#rules-board'), false);

  // Houses possedees : 5 symboles par joueur.
  // Pastille a la couleur de chaque Maison : pleine si possedee, en creux sinon.
  [1, 2].forEach(function (p) {
    var box = pid('houses', p);
    D.houses.forEach(function (h, k) {
      var chip = document.createElement('span');
      chip.className = 'hchip';
      chip.style.setProperty('--hc', h.color);
      chip.appendChild(crest(k));
      box.appendChild(chip);
    });
  });

  /* ------------------------------------------------------------- Partie */
  var game = null;           // { mode, players:{1,2}, state, history:[], over, paused, counted }
  var turnTimer = null;
  var hintCell = -1;
  var litCells = [];         // tutoriel : cases mises en lumiere (les autres s'assombrissent)
  var shownPieces = new Int8Array(25).fill(-1);

  // Nom et sous-titre affiches d'un joueur, dans la langue courante (les noms
  // enregistres avec la partie ne servent plus qu'aux anciennes versions).
  function playerInfo(p) {
    var pl = game.players[p];
    if (pl.type === 'script') return { name: t('tutoOpponent'), sub: sideName(p) };   // tutoriel
    if (pl.type === 'ai') {
      var lv = aiById(pl.ai).levels ? levelName(pl.level || 'moyen') : '';
      var both = game.mode === 'demo' || game.mode === 'shared';
      return { name: aiName(pl.ai), sub: both ? sideName(p) + (lv ? ' · ' + lv : '') : lv };
    }
    if (game.mode === 'duo') return { name: sideName(p), sub: t('playerN', p) };
    if (game.mode === 'shared' && game.origin === 'duo') return { name: sideName(p), sub: t('playerN', p) };
    if (game.mode === 'shared' && game.human === p) return { name: t('you'), sub: sideName(p) };   // « Mes parties »
    if (game.mode === 'shared') return { name: sideName(p), sub: t('player') };    // partie recue par lien
    return { name: t('you'), sub: sideName(p) };
  }

  function makePlayers(mode) {
    var P = {};
    if (mode === 'duo') {
      P[1] = { type: 'human', name: 'Clair', sub: 'Joueur 1' };
      P[2] = { type: 'human', name: 'Foncé', sub: 'Joueur 2' };
    } else if (mode === 'demo') {
      [1, 2].forEach(function (p) {
        var parts = String(prefs['demo' + p]).split(':');
        P[p] = { type: 'ai', ai: parts[0], level: parts[1] || 'moyen', name: aiById(parts[0]).name, sub: G.playerName(p) + (aiById(parts[0]).levels ? ' · ' + levelName(parts[1] || 'moyen') : '') };
      });
    } else {
      var human = prefs.side === '0' ? (Math.random() < 0.5 ? 1 : 2) : Number(prefs.side);
      var ai = { type: 'ai', ai: prefs.ai, level: prefs.level, name: aiById(prefs.ai).name, sub: aiById(prefs.ai).levels ? levelName(prefs.level) : '' };
      P[human] = { type: 'human', name: 'Vous', sub: G.playerName(human) };
      P[3 - human] = ai;
    }
    return P;
  }

  function newGame() {
    stopTurn();
    game = {
      mode: prefs.mode,
      players: makePlayers(prefs.mode),
      state: G.newGame(),
      history: [],
      over: false,
      paused: false,
      counted: false,
    };
    shownPieces.fill(-1);
    $('#log-list').textContent = '';
    setTutoUi(false);
    showAiInfo(null);
    Odds.reset();
    saveGame();
    E.sound.resume(); Wood.wake();
    showPlay();
  }

  function saveGame() {
    if (game && (game.mode === 'tuto' || game.mode === 'puzzle' || game.mode === 'shared')) return;   // tutoriel, defis, partie recue : jamais enregistres
    // Pas de partie en cours : la cle est videe, pas supprimee (diag.html
    // signale toute cle qui disparait comme une possible perte de donnees).
    if (!game || game.over) { E.store.save('game', null); return; }
    E.store.save('game', {
      mode: game.mode, players: game.players,
      state: G.toJSON(game.state),
      history: game.history.map(function (h) { return { state: h.state, move: h.move, text: h.text }; }),
      hinted: !!game.hinted,
    });
  }

  function loadSavedGame() {
    var g = E.store.load('game', null);
    // enregistrement abime (ecriture interrompue, ancienne version) : ignore
    if (!g || !g.state || !g.state.board || !g.players || !g.players[1] || !g.players[2]) return null;
    try {
      return {
        mode: g.mode, players: g.players,
        state: G.fromJSON(g.state),
        history: g.history || [],
        over: false, paused: false, counted: false, hinted: !!g.hinted,
      };
    } catch (e) { return null; }
  }

  function resumeGame() {
    var g = loadSavedGame();
    if (!g) { refreshHome(); return; }
    stopTurn();
    game = g;
    shownPieces.fill(-1);
    setTutoUi(false);
    rebuildLog();
    showAiInfo(null);
    Odds.reset();
    E.sound.resume(); Wood.wake();
    showPlay();
  }

  // Affiche l'ecran de jeu ; l'ecouteur screen:show (plus bas) lance le tour.
  // Une seule entree d'historique depuis l'accueil (bouton retour -> accueil).
  function showPlay() {
    E.screens.show('screen-play', { push: E.screens.current() !== 'screen-play' });
  }

  function current() { return game.players[game.state.toMove]; }
  function isHumanTurn() { return game && !game.over && current().type === 'human'; }

  function stopTurn() {
    clearTimeout(turnTimer);
    turnTimer = null;
    AIRunner.cancel();
  }

  function startTurn() {
    stopTurn();
    hintCell = -1;
    spotlight(false);
    if (game.mode === 'tuto') { render(); Tuto.afterMove(); return; }
    if (game.mode === 'puzzle') { render(); Puzzle.afterMove(); return; }
    var s = game.state;
    if (s.winner) { endGame(); return; }
    if (game.mode === 'demo' && s.ply >= DEMO_MAX_PLY) { endGame(true); return; }
    render();
    Odds.update();
    var p = s.toMove, pl = current();
    var moves = G.legalMoves(s);

    if (moves.length === 1 && moves[0] === PASS) {             // §3 : passe automatique
      setStatus(t('passes', sideName(p)));
      turnTimer = setTimeout(function () { doMove(PASS); }, 1300);
      return;
    }
    if (pl.type === 'ai') {
      if (game.paused) { setStatus(t('paused')); return; }
      setStatus(t('thinking', playerInfo(p).name), true);
      boardEl.classList.add('is-busy');
      var started = Date.now(), ply0 = s.ply;
      var minDelay = game.mode === 'demo' ? DEMO_DELAY : AI_MIN_DELAY;
      AIRunner.think(s, pl.ai, aiCfg(pl.ai, pl.level), function (res) {
        var wait = Math.max(0, minDelay - (Date.now() - started));
        turnTimer = setTimeout(function () {
          if (!game || game.over || game.state !== s || s.ply !== ply0) return;
          showAiInfo(pl, res.info);
          doMove(res.move);
        }, wait);
      });
      return;
    }
    // Humain
    var who = game.mode === 'duo' ? t('turnOf', sideName(p)) : t('yourTurn');
    who += s.ply === 0 ? t('firstOath') : '.';
    setStatus(who);
  }

  function doMove(m) {
    var s = game.state;
    if (!G.isLegal(s, m)) return;
    var text = moveText(s, m);
    var capture = m !== PASS && s.board[m] !== 0;
    game.history.push({ state: G.toJSON(s), move: m, text: text });
    G.play(s, m);
    addLog(text);
    E.announce(text);
    // s.toMove est deja l'adversaire : le pion pose est celui de l'autre camp
    if (capture) { Wood.capture(); E.haptic([20, 40, 30]); }
    else if (m !== PASS) { Wood.place(3 - s.toMove); E.haptic('tap'); }
    saveGame();
    startTurn();
  }

  function endGame(capped) {
    var s = game.state;
    game.over = true;
    stopTurn();
    render();
    if (capped) { Odds.cancel(); Odds.show(0.5); } else Odds.update();
    E.store.save('game', null);
    var title, sub = '';
    var w = capped ? G.DRAW : s.winner;
    var humanWon = w !== G.DRAW && game.players[w].type === 'human';
    if (w === G.DRAW) {
      title = t('draw');
      sub = capped ? t('drawCapped', DEMO_MAX_PLY) : t('drawFull');
    } else if (game.mode === 'ai') {
      title = t(humanWon ? 'win' : 'loss');
      sub = humanWon ? t('youAlign') : t('aligns', playerInfo(w).name);
    } else {
      title = game.mode === 'demo' ? t('winDemo', playerInfo(w).name, sideName(w)) : t('winDuo', sideName(w));
      sub = t('inTurns', Math.ceil(s.ply / 2));
    }
    // couronne (sprite #i-crown) devant toute victoire
    $('#result-title').innerHTML = (w !== G.DRAW && !(game.mode === 'ai' && !humanWon) ? icon('crown') : '') + '<span></span>';
    $('#result-title').lastChild.textContent = title;
    $('#result-sub').textContent = sub;
    $('#result').hidden = false;
    setStatus(t(w === G.DRAW ? 'statusDraw' : 'statusOver'));
    [1, 2].forEach(function (p) { pid('player', p).classList.toggle('is-winner', w === p); });
    E.announce(title + '. ' + sub, true);

    if (game.mode === 'ai' && !humanWon && w !== G.DRAW) {
      E.sound.feedback(false); E.haptic('error');
    } else {
      E.sound.feedback(true); E.haptic('success');
    }
    // premiere victoire contre cette IA a ce niveau : on le dit, et on propose la suite
    var note = '';
    if (game.mode === 'ai' && humanWon && !game.counted) {
      var opp = game.players[3 - w];
      if (game.hinted) {
        if (!beaten(opp.ai, opp.level)) note = t('hintedWin');
      } else if (!beaten(opp.ai, opp.level)) {
        var nx = nextChallenge(opp.ai, opp.level);
        note = t('firstWin', aiShort(opp.ai, opp.level)) + ' ' + (nx ? t('tryNext', aiShort(nx.ai, nx.level)) : allBeatenBut(opp.ai, opp.level) ? t('beatAll') : '');
      }
    }
    $('#result-note').textContent = note;
    $('#result-note').hidden = !note;
    if (!game.counted) { recordStats(w); recordGame(w); game.counted = true; }
    renderActions();
  }

  function moveFocus(i) {
    cellEls[focusCell].tabIndex = -1;
    focusCell = i;
    cellEls[i].tabIndex = 0;
    cellEls[i].focus();
  }
  boardEl.addEventListener('keydown', function (e) {
    if (!game || game.replay != null) return;              // Revoir : les fleches changent de coup
    var d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -G.SIZE, ArrowDown: G.SIZE }[e.key];
    if (!d && e.key !== 'Home' && e.key !== 'End') return;
    var i = focusCell, col = i % G.SIZE;
    if (e.key === 'Home') i = 0;
    else if (e.key === 'End') i = G.N - 1;
    else if ((d === -1 && col > 0) || (d === 1 && col < G.SIZE - 1) || (Math.abs(d) === G.SIZE && i + d >= 0 && i + d < G.N)) i += d;
    e.preventDefault();
    moveFocus(i);
  });
  boardEl.addEventListener('focusin', function (e) {
    var cell = e.target.closest('.cell');
    if (cell && Number(cell.dataset.i) !== focusCell) moveFocus(Number(cell.dataset.i));
  });

  /* --------------------------------------------------------- Clic humain */
  boardEl.addEventListener('click', function (e) {
    var cell = e.target.closest('.cell');
    if (!cell || !game) return;
    Wood.wake();
    var i = Number(cell.dataset.i);
    if (game.mode === 'tuto') { Tuto.click(i, cell); return; }
    if (game.mode === 'puzzle') { Puzzle.click(i, cell); return; }
    if (!isHumanTurn()) return;
    var s = game.state;
    if (G.isLegal(s, i)) {
      E.sound.resume(); Wood.wake();
      doMove(i);
      return;
    }
    // Coup refuse : on explique pourquoi.
    setStatus(whyIllegal(s, i));
    refuse(cell);
  });

  // Coup refuse : la case tremble une fois. La classe est retiree a la fin de
  // l'animation : restee en place, elle rejouait le tremblement a chaque
  // reaffichage du plateau (nouvelle partie, retour sur l'ecran de jeu).
  function refuse(cell) {
    cell.classList.remove('shake');
    void cell.offsetWidth;
    cell.classList.add('shake');
    E.haptic('error');
    tone(180, 0.12, 'square', 0, 0.06);
  }

  function whyIllegal(s, i) {
    var p = s.toMove, v = s.board[i], c = G.CELLS[i];
    if (s.ply === 0 && c.house) return t('whyOath');
    if (v === p) return t('whyOwn');
    if (v && c.house) return t('whyHouse');
    if (v && i === s.truce) return t('whyTruce');
    if (v) {
      var missing = c.syms.filter(function (k) { return !(s.hmask[p] & (1 << k)); }).map(houseName);
      return t('whyNeed', missing);
    }
    return t('whyNo');
  }

  /* --------------------------------------------------------------- Rendu */
  function setStatus(text, thinking) {
    var el = $('#status');
    el.textContent = '';
    var span = document.createElement('span');
    span.textContent = text;
    if (thinking) span.className = 'thinking';
    el.appendChild(span);
  }

  // Position affichee : celle de la partie, ou celle du coup revu (Revoir).
  function shownState() {
    var r = game.replay;
    if (r == null || r >= game.history.length) return game.state;
    return G.fromJSON(game.history[r].state);
  }

  function render() {
    var s = shownState(), replaying = game.replay != null;
    var human = isHumanTurn();
    var tuto = game.mode === 'tuto';
    // tutoriel : seule la case de l'etape est jouable
    var legal = !human ? [] : tuto ? (hintCell >= 0 ? [hintCell] : []) : G.legalMoves(s);
    boardEl.classList.toggle('show-captures', !!prefs.captures && human);
    boardEl.classList.toggle('show-last', !!prefs.lastMove);
    boardEl.classList.toggle('is-busy', !human && !game.over);
    var winSet = s.winLine || [];
    boardEl.classList.toggle('has-winner', winSet.length > 0);
    boardEl.classList.toggle('is-focus', litCells.length > 0);

    for (var i = 0; i < 25; i++) {
      var el = cellEls[i], v = s.board[i], c = G.CELLS[i];
      // pion : recree seulement s'il change (pour l'animation de pose)
      if (shownPieces[i] !== v) {
        var old = el.querySelector('.piece');
        if (old) {
          // capture : le pion pris rejoint la reserve de son proprietaire
          if (v && shownPieces[i] > 0 && shownPieces[i] !== v && !replaying) flyToReserve(old, shownPieces[i]);
          else old.remove();
        }
        if (v) {
          var pc = document.createElement('span');
          pc.className = 'piece piece--' + v;
          // pion dessine dans le sprite SVG d'index.html (#pawn-1 / #pawn-2)
          // style choisi dans les reglages : palet plat (#disc-*) ou pion tourne (#pawn-*)
          var kind = pieceKind();
          pc.innerHTML = '<svg class="pawn-shadow" viewBox="0 0 100 120" aria-hidden="true"><use href="#' + kind + '-shadow"/></svg>' +
            '<svg class="pawn" viewBox="0 0 100 120" aria-hidden="true"><use href="#' + kind + '-' + v + '"/></svg>';
          el.insertBefore(pc, el.firstChild);
        }
        shownPieces[i] = v;
      }
      var isLegal = legal.indexOf(i) !== -1;
      el.classList.toggle('has-piece', !!v);
      el.classList.toggle('is-playable', isLegal);
      el.classList.toggle('is-capturable', isLegal && !!v);
      el.classList.toggle('is-locked', human && !tuto && s.ply === 0 && c.house);   // tutoriel : il met lui-meme en avant
      el.classList.toggle('is-last', s.lastMove === i && !s.winner);
      el.classList.toggle('is-win', winSet.indexOf(i) !== -1);
      el.classList.toggle('is-hint', hintCell === i);
      el.classList.toggle('is-lit', litCells.indexOf(i) !== -1);

      var truce = el.querySelector('.truce');
      var showTruce = (!!prefs.truce || tuto) && s.truce === i && !s.winner;
      if (showTruce && !truce) {
        truce = document.createElement('span');
        truce.className = 'truce';
        truce.innerHTML = '<svg aria-hidden="true"><use href="#i-flag"/></svg>';
        truce.title = t('truce');
        el.appendChild(truce);
      } else if (!showTruce && truce) truce.remove();

      var label = c.label + ', ' + t(c.house ? 'cellHouse' : 'cellAlliance') + ' ' + cellName(i) + ', ' +
        (v ? t('cellPiece', sideName(v)) : t('cellEmpty')) +
        (isLegal && v && prefs.captures ? ', ' + t('cellCapturable') : '') + (showTruce ? ', ' + t('cellTruce') : '') +
        (hintCell === i ? ', ' + t('cellHinted') : '');
      el.setAttribute('aria-label', label);
      el.setAttribute('aria-disabled', isLegal ? 'false' : 'true');
    }

    [1, 2].forEach(function (p) {
      var info = playerInfo(p);
      pid('name', p).textContent = info.name;
      pid('sub', p).textContent = info.sub;
      var r = G.reserve(s, p);
      pid('reserve', p).textContent = r;
      pid('reserve', p).parentNode.classList.toggle('is-empty', r === 0);
      pid('player', p).classList.toggle('is-turn', !game.over && s.toMove === p);
      if (!game.over) pid('player', p).classList.remove('is-winner');
      var spans = pid('houses', p).children, owned = [];
      for (var k = 0; k < spans.length; k++) {
        spans[k].classList.toggle('on', !!(s.hmask[p] & (1 << k)));
        if (s.hmask[p] & (1 << k)) owned.push(houseName(k));
      }
      // lecteur d'ecran : les emblemes sont decoratifs, la liste est dans l'etiquette
      pid('houses', p).setAttribute('aria-label', t('housesOwnedList', owned));
    });

    if (!game.over) $('#result').hidden = true;
    if (!replaying) $('#replay').hidden = true;
    // legende : seulement les aides activees
    // data-pref peut lister plusieurs aides (« lastMove captures ») : toutes requises
    document.querySelectorAll('.legend [data-pref]').forEach(function (it) {
      it.hidden = !it.dataset.pref.split(' ').every(function (k) { return prefs[k]; });
    });
    renderActions();
  }

  // Capture : le pion pris glisse jusqu'a la reserve de son proprietaire
  // (« rien ne se perd »), puis le compteur palpite. Transform et opacite
  // seulement (GPU). Rien si l'utilisateur limite les animations.
  var reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var FLY_MS = 600;
  function flyToReserve(pc, owner) {
    var target = pid('reserve', owner);
    var a = pc.getBoundingClientRect(), b = target.getBoundingClientRect();
    if (!pc.animate || (reducedMotion && reducedMotion.matches) || !b.width) { pc.remove(); return; }
    pc.style.cssText = 'position:fixed;margin:0;z-index:50;pointer-events:none;animation:none;transform:none;' +
      'left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px';
    document.body.appendChild(pc);
    var dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    pc.animate([
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: 'translate(' + dx * 0.15 + 'px, ' + (dy * 0.15 - 18) + 'px) scale(0.9)', opacity: 1, offset: 0.25 },
      { transform: 'translate(' + dx + 'px, ' + dy + 'px) scale(0.3)', opacity: 0.35 },
    ], { duration: FLY_MS, easing: 'ease-in' }).onfinish = function () {
      pc.remove();
      target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'ease-out' });
    };
  }

  function renderActions() {
    var demo = game.mode === 'demo' || game.mode === 'shared', tuto = game.mode === 'tuto' || game.mode === 'puzzle';
    var undoable = !demo && !tuto && !game.over && lastUndoIndex() >= 0;
    // partie finie : la carte de resultat (ou Revoir) a ses propres boutons
    var over = game.over && !tuto;
    $('#undo-btn').hidden = demo || tuto || over;
    $('#undo-btn').disabled = !undoable;
    $('#hint-btn').hidden = demo || tuto || over;
    $('#quit-btn').hidden = over;
    $('#actions').hidden = over;
    $('#hint-btn').disabled = !isHumanTurn();
    $('#pause-btn').hidden = !demo || game.over;
    $('#pause-btn').innerHTML = game.paused ? icon('play') + '<span></span>' : icon('pause') + '<span></span>';
    $('#pause-btn').lastChild.textContent = t(game.paused ? 'resumePlay' : 'pause');
    $('#actions').classList.toggle('is-over', game.over);
  }

  // Deux lignes fixes (la place est reservee des qu'une IA joue, pour que le
  // plateau ne bouge pas) : 1) nom de l'IA + temps, 2) ce qu'elle a calcule.
  function showAiInfo(pl, info) {
    var el = $('#ai-info');
    el.classList.toggle('has-ai', !!game && (game.players[1].type === 'ai' || game.players[2].type === 'ai'));
    var l1 = '', l2 = [];
    if (pl && info) {
      l1 = aiName(pl.ai) + (pl.level && aiById(pl.ai).levels ? ' (' + levelName(pl.level).toLowerCase() + ')' : '');
      if (info.ms != null) l1 += ' · ' + (info.ms < 100 ? '< ' + fmtNum(0.1, 1) : fmtNum(info.ms / 1000, 1)) + ' s';
      l2.push(aiText(aiById(pl.ai).id, 'tech'));
      if (info.forced) l2.push(t('aiForced'));
      else if (info.depth != null) {
        l2.push(t('aiDepth', info.depth));
        l2.push(t('aiPositions', fmtInt(info.nodes)));
        if (info.mate) l2.push(t(info.score > 0 ? 'aiWinForced' : 'aiLost'));
      } else if (info.iterations != null) {
        l2.push(t('aiSims', fmtInt(info.iterations)));
      } else if (info.moves != null) {
        l2.push(t(pl.ai === 'random' ? 'aiMovesPossible' : 'aiMovesEval', info.moves));
      }
    }
    $('#ai-info-1').textContent = l1;
    $('#ai-info-2').textContent = l2.join(' · ');
  }

  function addLog(text) {
    var li = document.createElement('li');
    li.textContent = text;
    $('#log-list').appendChild(li);
  }
  function rebuildLog() {
    $('#log-list').textContent = '';
    // texte recalcule depuis la position : suit la langue courante
    game.history.forEach(function (h) { addLog(moveText(G.fromJSON(h.state), h.move)); });
  }

  function tone(freq, dur, type, at, peak) {
    E.sound.tone(freq, at || 0, dur, type || 'sine', peak || 0.15);
  }

  // Sons de bois : un « toc » synthetise (bruit filtre tres bref pour le choc,
  // resonance sinusoidale courte pour le corps), sans fichier audio. Contexte
  // audio propre a l'app (le moteur n'expose pas le sien et ses attaques sont
  // trop lentes pour un choc) ; cree et relance au premier geste. Les autres
  // sons (victoire, erreur) restent ceux du moteur.
  var Wood = (function () {
    var ctx = null, noise = null;
    function ensure() {
      if (!ctx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try { ctx = new AC(); } catch (e) { ctx = null; return; }
        noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.1), ctx.sampleRate);
        var d = noise.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      // « suspended », ou « interrupted » (iPhone : appel, ecran verrouille)
      if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(function () {});
    }
    function knock(pitch, gain, at) {
      if (!ctx || ctx.state !== 'running') return;
      var t = ctx.currentTime + (at || 0);
      var src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g1 = ctx.createGain();
      src.buffer = noise;
      bp.type = 'bandpass'; bp.frequency.value = pitch * 2.6; bp.Q.value = 1.4;
      g1.gain.setValueAtTime(gain, t);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      src.connect(bp); bp.connect(g1); g1.connect(ctx.destination);
      src.start(t); src.stop(t + 0.05);
      var o = ctx.createOscillator(), g2 = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(pitch, t);
      o.frequency.exponentialRampToValueAtTime(pitch * 0.82, t + 0.09);
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(gain, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g2); g2.connect(ctx.destination);
      o.start(t); o.stop(t + 0.12);
    }
    return {
      wake: function () { if (prefs.sound) ensure(); },
      // Clair (erable) un peu plus aigu que Fonce (noyer)
      place: function (p) { if (!prefs.sound) return; ensure(); knock(p === 1 ? 520 : 430, 0.5); },
      // capture : le choc du pion pose, puis le pion pris qui retombe dans la reserve
      capture: function () { if (!prefs.sound) return; ensure(); knock(400, 0.5); knock(300, 0.3, 0.42); knock(330, 0.18, 0.5); },
    };
  })();

  /* ----------------------------------------------- Annuler / conseil / pause */
  // Index du coup a annuler : le dernier coup (non force) joue par un humain.
  function lastUndoIndex() {
    for (var i = game.history.length - 1; i >= 0; i--) {
      var h = game.history[i];
      if (game.players[h.state.toMove].type === 'human' && h.move !== PASS) return i;
    }
    return -1;
  }

  $('#undo-btn').addEventListener('click', function () {
    if (!game || game.over) return;
    var i = lastUndoIndex();
    if (i < 0) return;
    stopTurn();
    game.state = G.fromJSON(game.history[i].state);
    game.history.length = i;
    shownPieces.fill(-1);
    rebuildLog();
    showAiInfo(null);
    saveGame();
    startTurn();
    setStatus(t('undone') + ' ' + $('#status').textContent);
  });

  // Conseil : projecteur bref sur la case, puis le seul bord blanc (voir app.css).
  var spotTimer = null;
  function spotlight(on) {
    clearTimeout(spotTimer);
    boardEl.classList.toggle('is-spot', on);
    if (on) spotTimer = setTimeout(function () { boardEl.classList.remove('is-spot'); }, 1100);
  }

  $('#hint-btn').addEventListener('click', function () {
    if (!isHumanTurn()) return;
    var s = game.state, ply0 = s.ply;
    game.hinted = true;                       // progression : une victoire avec Conseil ne valide pas le niveau
    saveGame();                               // retenu meme si l'app est fermee avant le coup
    setStatus(t('hintSearch'), true);
    $('#hint-btn').disabled = true;
    AIRunner.think(s, D.hintAi.id, aiCfg(D.hintAi.id, D.hintAi.level), function (res) {
      if (!game || game.state !== s || s.ply !== ply0 || !isHumanTurn()) return;
      hintCell = res.move;
      render();
      spotlight(res.move !== PASS);
      setStatus(res.move === PASS ? t('hintPass') : t(s.board[res.move] ? 'hintCapture' : 'hintPlace', cellAt(res.move)));
    });
  });

  $('#pause-btn').addEventListener('click', function () {
    if (!game || game.mode !== 'demo' || game.over) return;
    game.paused = !game.paused;
    if (game.paused) { stopTurn(); setStatus(t('paused')); renderActions(); }
    else startTurn();
  });

  /* ------------------------------------------------- Revoir une partie */
  // Partie terminee (ou recue par lien) : on rejoue l'historique coup par coup
  // (position avant chaque coup, conservee dans game.history), sans toucher a
  // la partie. Lecture automatique possible. L'analyse (puzzles.js, dans le
  // Worker) signale les erreurs et occasions manquees, exactes a 2 coups.
  var RP_PLAY_MS = 1100;
  var Replay = {
    timer: null,
    open: function (from) {
      if (!game || !game.over || !game.history.length) return;
      game.replay = from == null ? game.history.length : from;    // par defaut : depuis la fin
      $('#result').hidden = true;
      $('#replay').hidden = false;
      Replay.analyze();
      Replay.show();
    },
    go: function (r, keepPlaying) {
      if (!game || game.replay == null) return;
      if (!keepPlaying) Replay.stop();
      game.replay = Math.max(0, Math.min(game.history.length, r));
      Replay.show();
    },
    // Analyse de toute la partie, une fois (resultat garde avec la partie).
    analyze: function () {
      if (game.review) return;
      var g = game;
      ReviewRunner.review(g.history.map(function (h) { return h.move; }), function (res) {
        g.review = res.review || [];
        if (game === g && g.replay != null) Replay.show();
      });
    },
    show: function () {
      var r = game.replay, n = game.history.length;
      var a = game.review && r > 0 ? game.review[r - 1] : null;
      hintCell = a && a.best != null ? a.best : -1;     // erreur : le meilleur coup, encadre de blanc
      render();
      var who = r > 0 ? G.fromJSON(game.history[r - 1].state).toMove : 0;
      setStatus(r === 0 ? t('rpStart', n) : t('rpMove', r, n, moveText(G.fromJSON(game.history[r - 1].state), game.history[r - 1].move)));
      var note = '';
      if (a) note = t(RV_TEXT[a.type], sideName(who), sideName(3 - who), a.k, a.best != null ? cellAt(a.best) : '');
      else if (r === n) note = endText();
      $('#rp-note').textContent = note;
      $('#rp-note').hidden = !note;
      Replay.keys();
      $('#rp-share-row').hidden = !game.origin;              // partie des Statistiques : on peut la partager
      $('#rp-first').disabled = $('#rp-prev').disabled = r === 0;
      $('#rp-next').disabled = $('#rp-last').disabled = r === n;
      var playing = !!Replay.timer;
      $('#rp-play').innerHTML = icon(playing ? 'pause' : 'play');
      $('#rp-play').setAttribute('aria-label', t(playing ? 'pause' : 'rpPlay'));
    },
    // Moments cles : un bouton par coup brillant, seul coup, erreur ou occasion
    // manquee (les simples « bons coups » sont seulement marques dans l'historique).
    keys: function () {
      var box = $('#rp-keys'), rv = game.review;
      box.textContent = '';
      var lab = document.createElement('span');
      lab.className = 'rp-keys-label';
      box.appendChild(lab);
      if (!rv) { lab.textContent = t('rvRunning'); return; }
      // historique des coups : chaque coup note est marque (!!, !, ?, ?!)
      var lis = $('#log-list').children;
      for (var i = 0; i < lis.length; i++) {
        for (var ty in RV_TEXT) lis[i].classList.toggle('is-' + ty, !!(rv[i] && rv[i].type === ty));
      }
      var marks = [];
      rv.forEach(function (a, i) { if (a && a.type !== 'best') marks.push(i + 1); });
      if (!marks.length) { lab.textContent = t('rvNone'); return; }
      lab.textContent = t('rvKeys');
      marks.forEach(function (m) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'rp-key rp-key--' + rv[m - 1].type;
        b.textContent = m + ' ' + RV_SYM[rv[m - 1].type];      // le symbole, pas seulement la couleur
        b.setAttribute('aria-label', t('rvKeyAria', m, t(RV_TEXT[rv[m - 1].type] + 'Short')));
        if (m === game.replay) b.setAttribute('aria-current', 'true');
        b.addEventListener('click', function () { Replay.go(m); });
        box.appendChild(b);
      });
    },
    play: function () {
      if (Replay.timer) { Replay.stop(); Replay.show(); return; }
      if (game.replay >= game.history.length) game.replay = 0;
      Replay.timer = setInterval(function () {
        if (!game || game.replay == null || game.replay >= game.history.length) { Replay.stop(); if (game && game.replay != null) Replay.show(); return; }
        Replay.go(game.replay + 1, true);
      }, RP_PLAY_MS);
      Replay.show();
    },
    stop: function () { clearInterval(Replay.timer); Replay.timer = null; },
    close: function () {
      if (!game || game.replay == null) return;
      Replay.stop();
      game.replay = null;
      hintCell = -1;
      shownPieces.fill(-1);
      $('#replay').hidden = true;
      if (game.mode === 'shared') { goHome(); return; }     // partie recue : pas de carte de resultat
      $('#result').hidden = false;
      render();
      setStatus(t(game.state.winner && game.state.winner !== G.DRAW ? 'statusOver' : 'statusDraw'));
    },
  };
  // Notes de l'analyse (puzzles.js, reviewMove) -> textes (cle, et cle + 'Short').
  var RV_TEXT = { brilliant: 'rvBrilliant', best: 'rvBest', only: 'rvOnly', missed: 'rvMissed', blunder: 'rvBlunder' };
  var RV_SYM = { brilliant: '!!', best: '!', only: '!', missed: '?!', blunder: '?' };
  // Resultat d'une partie terminee, en une phrase (fin du replay).
  function endText() {
    var w = game.state.winner;
    if (!w) return '';
    if (w === G.DRAW) return t('drawFull');
    if (game.mode === 'shared' && game.origin === 'ai') return w === game.human ? t('rvYouWin') : t('rvWins', playerInfo(w).name);
    return t('rvEnd', sideName(w));
  }
  $('#review-btn').addEventListener('click', function () { Replay.open(); });
  $('#rp-first').addEventListener('click', function () { Replay.go(0); });
  $('#rp-prev').addEventListener('click', function () { Replay.go(game.replay - 1); });
  $('#rp-play').addEventListener('click', function () { Replay.play(); });
  $('#rp-next').addEventListener('click', function () { Replay.go(game.replay + 1); });
  $('#rp-last').addEventListener('click', function () { Replay.go(game.history.length); });
  $('#rp-close').addEventListener('click', Replay.close);
  document.addEventListener('keydown', function (e) {
    if (!game || game.replay == null || E.screens.current() !== 'screen-play') return;
    if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
    var k = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (k) { Replay.go(game.replay + k); e.preventDefault(); }
    else if (e.key === 'Home') { Replay.go(0); e.preventDefault(); }
    else if (e.key === 'End') { Replay.go(game.history.length); e.preventDefault(); }
    else if (e.key === ' ') { Replay.play(); e.preventDefault(); }
    else if (e.key === 'Escape') Replay.close();
  });

  /* ------------------------------------------------- Partager une partie */
  // Lien vers une partie terminee : ?g=<coups>&p=<joueurs>. Un coup = une
  // lettre (a..y : cases 0..24, z : passe) ; joueurs : « h » (humain) ou
  // l'IA et son niveau (« mcts.facile »), Clair puis Fonce, separes par « ~ ».
  // Le destinataire voit la partie dans « Revoir la partie », avec l'analyse.
  var MOVE_CHARS = 'abcdefghijklmnopqrstuvwxyz';
  function playerCode(pl) { return pl.type === 'ai' ? pl.ai + (aiById(pl.ai).levels ? '.' + (pl.level || 'moyen') : '') : 'h'; }
  function shareUrl() {
    var moves = game.history.map(function (h) { return MOVE_CHARS.charAt(h.move); }).join('');
    return location.origin + location.pathname + '?g=' + moves + '&p=' + playerCode(game.players[1]) + '~' + playerCode(game.players[2]);
  }
  // Partie decrite par l'adresse, ou null (lien abime : on l'ignore).
  function sharedFromUrl() {
    var q = location.search.replace(/%7e/gi, '~');            // certaines messageries encodent le « ~ »
    var g = (q.match(/[?&]g=([a-z]{1,400})(?:&|$)/) || [])[1];
    if (!g) return null;
    return gameFromCodes(g, (q.match(/[?&]p=([a-z.~-]{1,60})(?:&|$)/) || [])[1] || 'h~h');
  }
  // Partie terminee rejouee a partir de ses codes (lien partage, ou « Mes parties »),
  // ouverte dans « Revoir la partie » ; null si un coup est illegal.
  function gameFromCodes(g, pcodes) {
    var codes = pcodes.split('~');
    var players = {};
    [1, 2].forEach(function (p) {
      var c = (codes[p - 1] || 'h').split('.'), a = c[0] !== 'h' && D.ais.filter(function (x) { return x.id === c[0]; })[0];
      players[p] = a ? { type: 'ai', ai: a.id, level: a.levels && a.levels[c[1]] ? c[1] : 'moyen' } : { type: 'human' };
    });
    var s = G.newGame(), history = [];
    for (var i = 0; i < g.length && !s.winner; i++) {
      var m = MOVE_CHARS.indexOf(g.charAt(i));
      if (!G.isLegal(s, m)) return null;
      history.push({ state: G.toJSON(s), move: m, text: '' });
      G.play(s, m);
    }
    return { mode: 'shared', players: players, state: s, history: history, over: true, paused: false, counted: true };
  }
  function openShared(g) {
    stopTurn();
    game = g;
    shownPieces.fill(-1);
    setTutoUi(false);
    rebuildLog();
    showAiInfo(null);
    Odds.cancel();
    $('#odds').hidden = true;
    showPlay();
  }
  $('#rp-share').addEventListener('click', function () { $('#share-btn').click(); });
  $('#share-btn').addEventListener('click', function () {
    if (!game || !game.over) return;
    var url = shareUrl();
    var copied = function () { setStatus(t('shareCopied')); E.announce(t('shareCopied')); };
    var manual = function () { window.prompt(t('shareCopy'), url); };
    if (navigator.share) {
      navigator.share({ title: 'Heraldis', text: t('shareText'), url: url }).catch(function () { /* annule */ });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(copied, manual);
    } else manual();
  });

  $('#quit-btn').addEventListener('click', goHome);
  $('#home-btn').addEventListener('click', goHome);
  $('#again-btn').addEventListener('click', function () {
    // Rejouer la meme affiche : memes adversaires, meme si les choix de l'accueil
    // ont change depuis (partie reprise). Le camp « au hasard » est retire au sort.
    prefs.mode = game.mode;
    [1, 2].forEach(function (p) {
      var pl = game.players[p];
      if (pl.type !== 'ai') { if (game.mode === 'ai' && prefs.side !== '0') prefs.side = String(p); return; }
      if (game.mode === 'demo') prefs['demo' + p] = pl.ai + (aiById(pl.ai).levels ? ':' + (pl.level || 'moyen') : '');
      else { prefs.ai = pl.ai; if (aiById(pl.ai).levels) prefs.level = pl.level || 'moyen'; }
    });
    savePrefs();
    setRadio('mode', prefs.mode);
    setRadio('side', prefs.side);
    newGame();
  });

  // Les ecrans secondaires sont tous ouverts depuis l'accueil avec une entree
  // d'historique : revenir = history.back(), comme le bouton retour Android.
  function goHome() {
    stopTurn();
    if (game && !game.over) saveGame();
    if (E.screens.current() !== 'screen-home') E.screens.back();
  }

  E.on('screen:show', function (id) {
    if (id === 'screen-play') {
      // Arrivee sur le jeu (nouvelle partie, reprise, ou bouton « suivant »).
      if (!game) { E.screens.show('screen-home'); return; }
      // reponse adverse en attente quand on a quitte l'ecran (Regles) : on la relance
      if (game.mode === 'tuto') { if (Tuto.busy) Tuto.reply(TUTO[Tuto.step].reply); else Tuto.show(); }
      else if (game.mode === 'puzzle') { if (Puzzle.busy) Puzzle.defend(); else Puzzle.show(); }
      else if (game.mode === 'shared') {
        if (game.replay != null) Replay.show();
        else if (game.origin) Replay.open();                 // « Mes parties » : la fin et ses moments cles
        else { Replay.open(0); Replay.play(); }               // lien recu : lecture depuis le debut
      }
      else if (game.over) render(); else startTurn();
      return;
    }
    // Quitter le jeu : on suspend l'IA ; la partie reste sauvegardee.
    clearTimeout(turnTimer);
    clearTimeout(Tuto.timer);
    clearTimeout(Puzzle.timer);
    Replay.stop();
    AIRunner.cancel();
    Odds.cancel();
    if (id !== 'screen-opponent' && oppTarget) { oppTarget = 0; setRadio('ai', prefs.ai); setRadio('level', prefs.level); }
    if (id === 'screen-home') refreshHome();
    if (id === 'screen-puzzles') renderPuzzleList();      // reussites a jour (retour depuis un defi)
  });
  E.on('screen:back', function () { E.screens.show('screen-home'); });

  /* ------------------------------------------------------------- IA (Worker) */
  // Un « runner » = un Worker (ai-worker.js) et au plus un calcul en cours.
  // Deux runners independants : l'IA qui joue, et l'estimation des chances
  // (qui ne doit jamais interrompre la reflexion de l'IA).
  function makeRunner() {
    var worker = null, broken = false, seq = 0, pending = null;

    function spawn() {
      if (worker || broken || typeof Worker === 'undefined') return worker;
      try {
        worker = new Worker('ai-worker.js');
        worker.onmessage = function (e) {
          var d = e.data || {};
          if (!pending || d.id !== pending.id) return;
          var p = pending; pending = null;
          if (d.error) { console.warn('IA :', d.error); runLocal(p); return; }
          p.cb(d);
        };
        worker.onerror = function (e) {
          // Worker indisponible (file://, vieux navigateur...) : repli sur la page.
          if (e && e.preventDefault) e.preventDefault();
          broken = true;
          try { worker.terminate(); } catch (x) { /* ignore */ }
          worker = null;
          if (pending) { var p = pending; pending = null; runLocal(p); }
        };
      } catch (e) { broken = true; worker = null; }
      return worker;
    }

    // Repli sans Worker : meme calcul sur la page.
    function runLocal(p) {
      pending = p;
      setTimeout(function () {
        if (pending !== p) return;
        var AI = window.HeraldisAI, m = p.msg;
        var res = m.kind === 'estimate' ? { light: AI.estimate(m.state, m.cfg).light }
          : m.kind === 'review' ? { review: window.HeraldisPuzzles.reviewGame(m.moves) }
          : AI.choose(m.state, m.ai, m.cfg);
        if (pending !== p) return;
        pending = null;
        p.cb(res);
      }, 30);
    }

    function run(msg, cb) {
      cancel();
      msg.id = ++seq;
      var p = { id: msg.id, msg: msg, cb: cb };
      pending = p;
      var w = spawn();
      if (w) w.postMessage(msg);
      else runLocal(p);
    }
    // Abandonne le calcul en cours ; un worker occupe est remplace (arret immediat).
    function cancel() {
      if (!pending) return;
      pending = null;
      if (worker) { try { worker.terminate(); } catch (e) { /* ignore */ } worker = null; }
    }

    return {
      think: function (state, ai, cfg, cb) { run({ state: G.toJSON(state), ai: ai, cfg: cfg }, cb); },
      estimate: function (state, cfg, cb) { run({ state: G.toJSON(state), kind: 'estimate', cfg: cfg }, cb); },
      review: function (moves, cb) { run({ moves: moves, kind: 'review' }, cb); },
      cancel: cancel,
    };
  }
  var AIRunner = makeRunner();
  var OddsRunner = makeRunner();
  var ReviewRunner = makeRunner();     // analyse d'une partie (Revoir)

  /* ------------------------------------------------- Chances de victoire */
  // Barre bicolore sous les joueurs : probabilite de victoire de chacun
  // (nulle comptee pour moitie), recalculee apres chaque coup dans son propre
  // Worker. La valeur precedente reste affichee pendant le calcul.
  // Le calcul passe toujours APRES l'affichage du coup, et jamais pendant que
  // l'ordinateur reflechit (partie contre l'IA) : sur telephone, les deux
  // calculs et l'animation se disputaient le processeur (ralentissement
  // mesure). La barre garde sa valeur pendant le tour de l'IA et se met a jour
  // pendant que le joueur reflechit.
  var ODDS_TIME = 400;          // duree du calcul (Worker)
  var ODDS_DELAY = 350;         // laisse le pion se poser et l'ecran se redessiner
  var oddsTimer = null;
  function whenIdle(fn) {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 600 });
    else setTimeout(fn, 0);
  }
  var Odds = {
    update: function () {
      var el = $('#odds');
      el.hidden = !prefs.odds;
      Odds.cancel();
      if (!prefs.odds || !game) return;
      var s = game.state, ply0 = s.ply;
      if (s.winner) { Odds.show(s.winner === 1 ? 1 : s.winner === 2 ? 0 : 0.5); return; }
      if (game.mode === 'ai' && current().type === 'ai') return;     // l'IA reflechit : on attend
      el.classList.add('is-computing');
      oddsTimer = setTimeout(function () {
        oddsTimer = null;
        whenIdle(function () {
          if (!game || game.state !== s || s.ply !== ply0) return;
          OddsRunner.estimate(s, { time: ODDS_TIME }, function (res) {
            if (!game || game.state !== s || s.ply !== ply0) return;
            el.classList.remove('is-computing');
            Odds.show(res.light);
          });
        });
      }, ODDS_DELAY);
    },
    cancel: function () {
      clearTimeout(oddsTimer);
      oddsTimer = null;
      OddsRunner.cancel();
      $('#odds').classList.remove('is-computing');
    },
    show: function (light) {
      var pc = Math.round(Math.max(0, Math.min(1, light)) * 100);
      var fill = $('#odds-fill');
      fill.style.transform = 'translateX(' + (pc - 100) + '%)';
      fill.classList.toggle('is-full', pc === 0 || pc === 100);   // pas de trait de separation au bord
      $('#odds-t1').textContent = t('pct', pc);
      $('#odds-t2').textContent = t('pct', 100 - pc);
      $('#odds').setAttribute('aria-label', t('oddsAria', t('pct', pc), t('pct', 100 - pc)));
    },
    reset: function () { Odds.cancel(); Odds.show(0.5); },
  };

  /* ------------------------------------------------------------- Tutoriel */
  // Partie guidee, ecrite a l'avance (textes : t('tuto')[n]). Chaque etape a
  // soit une case a jouer (`target`, encadree de blanc, seule jouable), soit un
  // bouton « Suivant ». `reply` : coup fixe de l'adversaire apres le joueur
  // (ou apres « Suivant » pour une etape sans case). `lit` : cases mises en
  // lumiere. Rien n'est enregistre : ni partie, ni statistiques.
  var HOUSE_CELLS = G.CELLS.filter(function (c) { return c.house; }).map(function (c) { return c.i; });
  var TUTO = [
    {},                                   // le but
    { lit: HOUSE_CELLS },                 // Maisons et Alliances
    { target: 12, reply: 13 },            // Premier Serment : une Alliance
    { target: 14, reply: 7 },             // Maison Sanglier : immunite
    { target: 2, reply: 8 },              // Maison Ours : prerequis d'Alliance
    { target: 13 },                       // capture de Sanglier + Ours
    { lit: [13], reply: 18 },             // la Treve
    { target: 11 },                       // quatrieme pion aligne : victoire
    { end: true },
  ];
  var TUTO_REPLY_DELAY = 700;

  function setTutoUi(on) {
    $('#tuto').hidden = !on;
    $('#status').hidden = on;
    if (!on) { litCells = []; boardEl.classList.remove('is-focus'); }
  }

  var Tuto = {
    step: 0, busy: false, timer: null,
    start: function () {
      if (!prefs.tutoSeen) { prefs.tutoSeen = true; savePrefs(); }
      stopTurn();
      clearTimeout(Tuto.timer);
      game = {
        mode: 'tuto', players: { 1: { type: 'human' }, 2: { type: 'script' } },
        state: G.newGame(), history: [], over: false, paused: false, counted: true,
      };
      Tuto.step = 0; Tuto.busy = false;
      shownPieces.fill(-1);
      $('#log-list').textContent = '';
      showAiInfo(null);
      Odds.cancel();
      $('#odds').hidden = true;
      setTutoUi(true);
      E.sound.resume(); Wood.wake();
      showPlay();
    },
    // Affiche l'etape courante (texte, boutons, cases mises en avant).
    show: function () {
      var st = TUTO[Tuto.step], texts = t('tuto');
      $('#tuto-step').textContent = t('tutoStep', Tuto.step + 1, TUTO.length);
      $('#tuto-text').textContent = texts[Tuto.step];
      $('#tuto-nudge').textContent = t('tutoTap');
      $('#tuto-nudge').hidden = true;
      ['#pz-hint', '#pz-next', '#pz-list'].forEach(function (b) { $(b).hidden = true; });
      // « Suivant » garde sa place quand il est masque : le plateau ne saute pas
      $('#tuto-next').style.visibility = st.target != null || st.end || Tuto.busy ? 'hidden' : '';
      $('#tuto-next').hidden = !!st.end;
      $('#tuto-play').hidden = !st.end;
      litCells = st.lit || [];
      hintCell = st.target != null && !Tuto.busy ? st.target : -1;
      render();
      spotlight(hintCell >= 0);
    },
    go: function (n) { Tuto.step = n; Tuto.show(); },
    // Coup ecrit de l'adversaire, apres un court temps de « reflexion ».
    reply: function (m) {
      clearTimeout(Tuto.timer);
      Tuto.busy = true;
      Tuto.show();
      Tuto.timer = setTimeout(function () {
        Tuto.busy = false;
        if (game && game.mode === 'tuto') doMove(m);
      }, TUTO_REPLY_DELAY);
    },
    // Appele apres chaque coup (startTurn) : reponse ecrite, ou etape suivante.
    afterMove: function () {
      var st = TUTO[Tuto.step];
      if (game.state.winner) {
        game.over = true;
        render();
        pid('player', 1).classList.add('is-winner');
        E.sound.feedback(true); E.haptic('success');
      }
      if (game.state.toMove === 2 && st.target != null && st.reply != null && !game.state.winner) Tuto.reply(st.reply);
      else Tuto.go(Tuto.step + 1);
    },
    next: function () {
      var st = TUTO[Tuto.step];
      if (Tuto.busy || st.target != null || st.end) return;
      if (st.reply != null) Tuto.reply(st.reply); else Tuto.go(Tuto.step + 1);
    },
    click: function (i, cell) {
      var st = TUTO[Tuto.step];
      if (!Tuto.busy && st.target === i && isHumanTurn()) { E.sound.resume(); doMove(i); return; }
      if (Tuto.busy || st.target == null) return;
      $('#tuto-nudge').hidden = false;
      refuse(cell);
    },
  };
  $('#tuto-next').addEventListener('click', Tuto.next);
  $('#tuto-play').addEventListener('click', function () { setTutoUi(false); newGame(); });
  $('#tuto-btn').addEventListener('click', Tuto.start);
  $('#welcome-go').addEventListener('click', Tuto.start);
  $('#welcome-close').addEventListener('click', function () {
    prefs.tutoSeen = true; savePrefs();
    $('#welcome').hidden = true;
  });

  /* ---------------------------------------------------------------- Defis */
  // « Gagnez en N coups » (positions et solveur : puzzles.js). Le joueur au
  // trait doit forcer la victoire : un coup qui ne la force pas est refuse,
  // avec une explication ; l'adversaire se defend au mieux. Les defis reussis
  // sont retenus (store 'puzzles') ; rien d'autre n'est enregistre.
  var PZ = window.HeraldisPuzzles;
  var PZ_REPLY_DELAY = 650;
  // Defis reussis : leurs `id` (store 'puzzles', champ done). Les versions
  // 1.12 retenaient des rangs (champ solved) : rang n = id n + 1.
  function solvedIds() {
    var st = E.store.load('puzzles', {}), ids = (st.done || []).slice();
    (st.solved || []).forEach(function (n) { if (ids.indexOf(n + 1) === -1) ids.push(n + 1); });
    return ids;
  }
  function isSolved(n) { return solvedIds().indexOf(PZ.list[n].id) !== -1; }
  function markSolved(n) {
    var ids = solvedIds(), st = E.store.load('puzzles', {});
    if (ids.indexOf(PZ.list[n].id) === -1) ids.push(PZ.list[n].id);
    var out = { done: ids };
    if (st.daily) out.daily = st.daily;
    // defi du jour reussi : la serie continue si le precedent date d'hier
    if (n === dailyPuzzle() && (!st.daily || st.daily.last !== dayKey(0))) {
      out.daily = { last: dayKey(0), streak: st.daily && st.daily.last === dayKey(-1) ? (st.daily.streak || 0) + 1 : 1 };
    }
    E.store.save('puzzles', out);
    keepData();
  }
  // Jour local « 2026-12-21 » (decalage en jours : -1 = hier).
  function dayKey(offset) {
    var d = new Date();
    d.setDate(d.getDate() + offset);
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  // Serie en cours : jours d'affilee avec le defi du jour reussi (0 si rompue).
  function dailyStreak() {
    var dl = E.store.load('puzzles', {}).daily;
    return dl && (dl.last === dayKey(0) || dl.last === dayKey(-1)) ? dl.streak || 0 : 0;
  }
  // Defi du jour : change a minuit (heure locale), parcourt toute la liste.
  function dailyPuzzle() {
    var d = new Date(), day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    return (day * 17) % PZ.list.length;
  }
  function puzzleButton(n, label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'puzzle-item' + (isSolved(n) ? ' is-solved' : '');
    var a = document.createElement('span');
    a.textContent = label;
    b.appendChild(a);
    if (isSolved(n)) {
      var c = document.createElement('span');
      c.className = 'puzzle-done';
      c.textContent = '✓ ' + t('pzSolvedMark');
      b.appendChild(c);
    }
    b.addEventListener('click', function () { Puzzle.start(n); });
    return b;
  }
  // Case numerotee de la grille (comme une grille de niveaux) : le numero seul,
  // le nom complet et « reussi » pour les lecteurs d'ecran.
  function puzzleTile(n) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'puzzle-item puzzle-tile' + (isSolved(n) ? ' is-solved' : '');
    b.textContent = String(n + 1);
    b.setAttribute('aria-label', t('pzItem', n + 1) + (isSolved(n) ? ', ' + t('pzSolvedMark') : ''));
    b.addEventListener('click', function () { Puzzle.start(n); });
    return b;
  }
  function renderPuzzleList() {
    var box = $('#puzzle-list');
    box.textContent = '';
    var day = puzzleButton(dailyPuzzle(), t('pzDaily', dailyPuzzle() + 1, PZ.list[dailyPuzzle()].k));
    day.classList.add('puzzle-item--daily');
    var streak = dailyStreak();
    if (streak) {
      var sk = document.createElement('span');
      sk.className = 'puzzle-streak';
      sk.textContent = t('pzStreak', streak);
      day.appendChild(sk);
    }
    box.appendChild(day);
    // une section par difficulte (gagner en 2, en 3...), avec la progression
    var ks = [];
    PZ.list.forEach(function (p) { if (ks.indexOf(p.k) === -1) ks.push(p.k); });
    ks.forEach(function (k) {
      var idx = [];
      PZ.list.forEach(function (p, n) { if (p.k === k) idx.push(n); });
      var h = document.createElement('h3');
      h.className = 'puzzle-head';
      h.textContent = t('pzSection', k);
      var done = document.createElement('span');
      done.className = 'puzzle-count';
      done.textContent = idx.filter(isSolved).length + ' / ' + idx.length;
      h.appendChild(done);
      box.appendChild(h);
      var grid = document.createElement('div');
      grid.className = 'puzzle-grid';
      idx.forEach(function (n) { grid.appendChild(puzzleTile(n)); });
      box.appendChild(grid);
    });
  }
  function nudge(text) { $('#tuto-nudge').textContent = text; $('#tuto-nudge').hidden = false; }

  var Puzzle = {
    n: 0, side: 1, left: 0, busy: false, solved: false, timer: null, msg: '',
    start: function (n) {
      stopTurn();
      clearTimeout(Puzzle.timer);
      var p = PZ.list[n], s = PZ.position(p), players = {};
      players[s.toMove] = { type: 'human' };
      players[3 - s.toMove] = { type: 'script' };
      game = { mode: 'puzzle', players: players, state: s, history: [], over: false, paused: false, counted: true };
      Puzzle.n = n; Puzzle.side = s.toMove; Puzzle.left = p.k; Puzzle.busy = false; Puzzle.solved = false;
      Puzzle.msg = t('pzGoal', sideName(s.toMove), p.k);
      hintCell = -1;
      shownPieces.fill(-1);
      $('#log-list').textContent = '';
      showAiInfo(null);
      Odds.cancel();
      $('#odds').hidden = true;
      setTutoUi(true);
      E.sound.resume(); Wood.wake();
      if (E.screens.current() === 'screen-play') Puzzle.show(); else showPlay();
    },
    show: function () {
      $('#tuto-step').textContent = t('pzStep', Puzzle.n + 1, PZ.list.length);
      $('#tuto-text').textContent = Puzzle.msg;
      $('#tuto-nudge').hidden = true;
      $('#tuto-next').hidden = true;
      $('#tuto-play').hidden = true;
      $('#pz-hint').hidden = Puzzle.solved;
      $('#pz-hint').disabled = Puzzle.busy;
      $('#pz-next').hidden = $('#pz-list').hidden = !Puzzle.solved;
      litCells = [];
      render();
    },
    click: function (i, cell) {
      if (Puzzle.busy || Puzzle.solved || !isHumanTurn()) return;
      var s = game.state, p = PZ.list[Puzzle.n];
      if (!G.isLegal(s, i)) { nudge(whyIllegal(s, i)); refuse(cell); return; }
      // 1er coup : la solution est connue ; ensuite, verification par le solveur
      var ok = !game.history.length ? i === p.first
        : PZ.winningMoves(G.fromJSON(G.toJSON(s)), Puzzle.left).indexOf(i) !== -1;
      if (!ok) { nudge(t('pzWrong')); refuse(cell); return; }
      Puzzle.left--;
      doMove(i);
    },
    // Appele apres chaque coup (startTurn) : victoire, ou defense de l'adversaire.
    afterMove: function () {
      var s = game.state;
      if (s.winner) {
        game.over = true;
        render();
        if (s.winner === Puzzle.side) {
          Puzzle.solved = true;
          markSolved(Puzzle.n);
          Puzzle.msg = t('pzSolved') + (Puzzle.n === dailyPuzzle() ? ' ' + t('pzStreakNow', dailyStreak()) : '');
          pid('player', Puzzle.side).classList.add('is-winner');
          E.sound.feedback(true); E.haptic('success');
        }
        Puzzle.show();
        return;
      }
      if (s.toMove !== Puzzle.side) Puzzle.defend(); else Puzzle.show();
    },
    // Defense de l'adversaire, apres un court temps de « reflexion ».
    defend: function () {
      clearTimeout(Puzzle.timer);
      Puzzle.busy = true;
      Puzzle.msg = t('pzDefends');
      Puzzle.show();
      Puzzle.timer = setTimeout(function () {
        if (!game || game.mode !== 'puzzle') return;
        var r = PZ.defend(G.fromJSON(G.toJSON(game.state)), Puzzle.left);
        Puzzle.busy = false;
        Puzzle.msg = t('pzGood', Puzzle.left);
        doMove(r);
      }, PZ_REPLY_DELAY);
    },
    hint: function () {
      if (Puzzle.busy || Puzzle.solved || !isHumanTurn()) return;
      var p = PZ.list[Puzzle.n];
      var wins = !game.history.length ? [p.first] : PZ.winningMoves(G.fromJSON(G.toJSON(game.state)), Puzzle.left);
      hintCell = wins[0];
      render();
      spotlight(true);
    },
    // Retour a la liste : le defi a ete ouvert depuis elle (entree d'historique
    // poussee), on y revient donc par l'historique. Sinon « Retour » depuis la
    // liste ramenait... a la liste.
    list: function () {
      stopTurn();
      clearTimeout(Puzzle.timer);
      if (E.screens.current() === 'screen-play') E.screens.back();
      else { renderPuzzleList(); E.screens.show('screen-puzzles'); }
    },
  };
  $('#pz-hint').addEventListener('click', Puzzle.hint);
  $('#pz-list').addEventListener('click', Puzzle.list);
  // « Defi suivant » : le prochain defi pas encore reussi (en reprenant au debut
  // de la liste) ; tous reussis : retour a la liste.
  function nextPuzzle(n) {
    for (var i = 1; i < PZ.list.length; i++) {
      var m = (n + i) % PZ.list.length;
      if (!isSolved(m)) return m;
    }
    return -1;
  }
  $('#pz-next').addEventListener('click', function () {
    var m = nextPuzzle(Puzzle.n);
    if (m === -1) Puzzle.list(); else Puzzle.start(m);
  });
  $('#puzzles-btn').addEventListener('click', function () { renderPuzzleList(); E.screens.show('screen-puzzles', { push: true }); });
  $('#puzzles-back-btn').addEventListener('click', goHome);
  // Defis reussis : effaces seuls (statistiques, reglages et partie en cours gardes).
  $('#puzzles-reset-btn').addEventListener('click', function () {
    ask(t('confirmPuzzles'), t('askReset'), function () {
      E.store.remove('puzzles');
      renderPuzzleList();
    });
  });

  /* ---------------------------------------------------------- Progression */
  // Adversaires battus (au moins une victoire, d'apres les statistiques).
  function statKey(ai, level) { return 'ai:' + ai + (aiById(ai).levels ? ':' + level : ''); }
  // Niveau battu : au moins une victoire sans Conseil (v). Statistiques d'avant
  // v1.18.0 (sans v) : toutes leurs victoires comptent.
  function beaten(ai, level) {
    var r = E.store.load('stats', {})[statKey(ai, level)];
    return !!r && (r.v != null ? r.v : r.w) > 0;
  }
  // Prochain defi : niveau suivant de la meme IA, sinon IA suivante (premier niveau non battu).
  function challenges() {
    var seq = [];
    D.ais.forEach(function (a) { (a.levels ? D.levels.map(function (l) { return l.id; }) : [null]).forEach(function (l) { seq.push({ ai: a.id, level: l }); }); });
    return seq;
  }
  // Tous battus, sauf peut-etre celui-ci (il vient de l'etre, pas encore enregistre) ?
  function allBeatenBut(ai, level) {
    return challenges().every(function (x) { return (x.ai === ai && (!x.level || x.level === level)) || beaten(x.ai, x.level); });
  }
  function nextChallenge(ai, level) {
    var seq = challenges();
    var at = 0;
    seq.forEach(function (x, i) { if (x.ai === ai && (x.level === level || !x.level)) at = i; });
    for (var i = at + 1; i < seq.length; i++) if (!beaten(seq[i].ai, seq[i].level) && !(seq[i].ai === ai && seq[i].level === level)) return seq[i];
    return null;
  }
  // Accueil : badge « ✓ 2/3 » (niveaux battus) sur chaque adversaire, ✓ dans le choix du niveau.
  function renderProgress() {
    document.querySelectorAll('#ai-list .ai-opt').forEach(function (lab) {
      var a = aiById(lab.querySelector('input').value), box = lab.querySelector('.ai-beaten');
      var lv = a.levels ? D.levels.map(function (l) { return l.id; }) : [null];
      var won = lv.filter(function (l) { return beaten(a.id, l); });
      box.hidden = !won.length;
      if (!won.length) return;
      box.textContent = '✓' + (a.levels ? ' ' + won.length + '/' + lv.length : '');
      box.setAttribute('aria-label', a.levels ? t('beatenLevels', won.map(levelName)) : t('beatenOnce'));
      box.title = box.getAttribute('aria-label');
    });
    document.querySelectorAll('#level-seg input').forEach(function (inp) {
      var mark = inp.nextElementSibling.querySelector('.lv-beaten');
      var on = beaten(oppChoice().ai, inp.value);
      if (on && !mark) {
        mark = document.createElement('span');
        mark.className = 'lv-beaten';
        mark.textContent = ' ✓';
        mark.setAttribute('aria-label', t('beatenShort'));
        inp.nextElementSibling.appendChild(mark);
      } else if (!on && mark) mark.remove();
    });
  }

  /* --------------------------------------------------------- Statistiques */
  // Application installee : demande au navigateur de ne pas purger les donnees
  // (statistiques, defis, serie) quand l'appareil manque de place. Pas dans un
  // simple onglet : Firefox y poserait une question a l'utilisateur.
  function keepData() {
    if (navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) E.store.persist();
  }

  function recordStats(w) {
    var st = E.store.load('stats', {});
    var key, rec;
    if (game.mode === 'ai') {
      var human = game.players[1].type === 'human' ? 1 : 2;
      var ai = game.players[3 - human];
      key = 'ai:' + ai.ai + (aiById(ai.ai).levels ? ':' + ai.level : '');
      rec = st[key] || { w: 0, l: 0, d: 0, v: 0 };
      if (rec.v == null) rec.v = rec.w;          // enregistrement d'avant v1.18.0
      if (w === G.DRAW) rec.d++; else if (w === human) { rec.w++; if (!game.hinted) rec.v++; } else rec.l++;
    } else if (game.mode === 'duo') {
      key = 'duo';
      rec = st[key] || { w: 0, l: 0, d: 0 };       // w = Clair, l = Fonce
      if (w === G.DRAW) rec.d++; else if (w === 1) rec.w++; else rec.l++;
    } else return;
    st[key] = rec;
    E.store.save('stats', st);
    keepData();
  }

  // « Mes parties » : les GAMES_KEEP dernieres parties terminees (contre l'IA, a
  // deux), sous la forme compacte des liens partages : coups en lettres, joueurs.
  var GAMES_KEEP = 20;
  function recordGame(w) {
    if (game.mode !== 'ai' && game.mode !== 'duo') return;
    var list = E.store.load('games', []);
    list.unshift({
      t: Date.now(), m: game.mode, w: w,
      g: game.history.map(function (h) { return MOVE_CHARS.charAt(h.move); }).join(''),
      p: playerCode(game.players[1]) + '~' + playerCode(game.players[2]),
      h: game.mode === 'ai' ? (game.players[1].type === 'human' ? 1 : 2) : 0,
    });
    E.store.save('games', list.slice(0, GAMES_KEEP));
  }
  function gameTitle(e) {
    if (e.m === 'duo') return e.w === G.DRAW ? t('gameDuoDraw') : t('gameDuoWin', sideName(e.w));
    var opp = gameFromCodes('', e.p).players[3 - e.h];
    var who = aiShort(opp.ai, opp.level);
    return t(e.w === G.DRAW ? 'gameDraw' : e.w === e.h ? 'gameWin' : 'gameLoss', who);
  }
  function openSavedGame(e) {
    var g = gameFromCodes(e.g, e.p);
    if (!g) return;
    g.origin = e.m; g.human = e.h;
    openShared(g);
  }
  function renderGames(body) {
    var list = E.store.load('games', []);
    if (!list.length) return;
    var h = document.createElement('h3');
    h.className = 'h-small games-head';
    h.textContent = t('gamesTitle');
    body.appendChild(h);
    var hint = document.createElement('p');
    hint.className = 'games-hint';
    hint.textContent = t('gamesHint');
    body.appendChild(hint);
    var box = document.createElement('div');
    box.className = 'games-list';
    list.forEach(function (e) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'game-item' + (e.m === 'ai' ? (e.w === e.h ? ' is-win' : e.w === G.DRAW ? '' : ' is-loss') : '');
      var a = document.createElement('span'); a.className = 'game-title'; a.textContent = gameTitle(e);
      var d = new Date(e.t);
      var m = document.createElement('span'); m.className = 'game-meta';
      m.textContent = t('gameMeta', d.toLocaleDateString(lang, { day: 'numeric', month: 'short' }) + ', ' +
        d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }), e.g.length);
      b.appendChild(a); b.appendChild(m);
      b.addEventListener('click', function () { openSavedGame(e); });
      box.appendChild(b);
    });
    body.appendChild(box);
  }

  function renderStats() {
    var st = E.store.load('stats', {});
    var body = $('#stats-body');
    body.textContent = '';
    var keys = Object.keys(st);
    if (!keys.length && !E.store.load('games', []).length) {
      // rien encore : on propose de quoi commencer
      var p = document.createElement('p');
      p.className = 'stats-empty';
      p.textContent = t('statsEmpty');
      body.appendChild(p);
      var row = document.createElement('div');
      row.className = 'stats-empty-actions';
      [['statsPlay', 'swords', 'btn--primary', goHome], ['statsTuto', 'learn', 'btn--soft', Tuto.start]].forEach(function (x) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + x[2];
        b.innerHTML = icon(x[1]) + '<span></span>';
        b.lastChild.textContent = t(x[0]);
        b.addEventListener('click', x[3]);
        row.appendChild(b);
      });
      body.appendChild(row);
      return;
    }
    var aiKeys = [];
    D.ais.forEach(function (a) {
      (a.levels ? D.levels.map(function (l) { return 'ai:' + a.id + ':' + l.id; }) : ['ai:' + a.id])
        .forEach(function (k) { if (st[k]) aiKeys.push(k); });
    });
    if (aiKeys.length) {
      body.appendChild(table(t('statsVsAi'), t('statsHeadAi'), aiKeys.map(function (k) {
        var r = st[k], n = r.w + r.l + r.d, parts = k.split(':');
        return [aiLabel(parts[1], parts[2]), n, [r.w, 'w'], [r.l, 'l'], r.d, n ? t('pct', Math.round(100 * r.w / n)) : '–'];
      })));
    }
    if (st.duo) {
      var r = st.duo;
      body.appendChild(table(t('statsDuo'), t('statsHeadDuo'), [[t('statsTotal'), r.w + r.l + r.d, r.w, r.l, r.d]]));
    }
    renderGames(body);
  }

  function table(caption, head, rows) {
    var t = document.createElement('table');
    t.className = 'stats-table';
    var cap = document.createElement('caption');
    cap.textContent = caption;
    cap.className = 'h-small';
    cap.style.textAlign = 'left';
    cap.style.color = 'var(--gold)';
    cap.style.padding = '12px 0 4px';
    t.appendChild(cap);
    var tr = document.createElement('tr');
    head.forEach(function (h) { var th = document.createElement('th'); th.textContent = h; th.scope = 'col'; tr.appendChild(th); });
    t.appendChild(tr);
    rows.forEach(function (row) {
      var r = document.createElement('tr');
      row.forEach(function (v) {
        var td = document.createElement('td');
        if (Array.isArray(v)) { td.textContent = v[0]; td.className = v[1]; } else td.textContent = v;
        r.appendChild(td);
      });
      t.appendChild(r);
    });
    return t;
  }

  /* ------------------------------------------------------------- Accueil */
  // Listes de l'accueil (adversaires, niveaux, IA de la demo) : reconstruites
  // a chaque changement de langue.
  function fillHomeLists() {
    var list = $('#ai-list');
    list.textContent = '';
    D.ais.forEach(function (a) {
      var lab = document.createElement('label');
      lab.className = 'ai-opt';
      var inp = document.createElement('input');
      inp.type = 'radio'; inp.name = 'ai'; inp.value = a.id;
      var span = document.createElement('span');
      var nm = document.createElement('span'); nm.className = 'ai-name'; nm.textContent = aiName(a.id);
      var force = document.createElement('small'); force.textContent = '★★★★★'.slice(0, a.stars || 1); nm.appendChild(force);
      var ds = document.createElement('span'); ds.className = 'ai-desc'; ds.textContent = aiText(a.id, 'desc');
      var tc = document.createElement('span'); tc.className = 'ai-tech'; tc.textContent = aiText(a.id, 'tech'); ds.appendChild(tc);
      var bt = document.createElement('span'); bt.className = 'ai-beaten'; bt.setAttribute('role', 'img'); bt.hidden = true; nm.appendChild(bt);
      span.appendChild(nm); span.appendChild(ds);
      lab.appendChild(inp); lab.appendChild(span);
      list.appendChild(lab);
    });
    var seg = $('#level-seg');
    seg.textContent = '';
    D.levels.forEach(function (l) {
      var lab = document.createElement('label');
      var inp = document.createElement('input');
      inp.type = 'radio'; inp.name = 'level'; inp.value = l.id;
      var span = document.createElement('span'); span.textContent = levelName(l.id);
      lab.appendChild(inp); lab.appendChild(span);
      seg.appendChild(lab);
    });
    [1, 2].forEach(function (p) {
      var sel = pid('demo-ai', p);
      sel.textContent = '';
      D.ais.forEach(function (a) {
        (a.levels ? D.levels : [null]).forEach(function (l) {
          var o = document.createElement('option');
          o.value = a.id + (l ? ':' + l.id : '');
          o.textContent = aiName(a.id) + (l ? ' — ' + levelName(l.id) : '');
          sel.appendChild(o);
        });
      });
      sel.value = prefs['demo' + p];
      if (!sel.value) sel.selectedIndex = 0;
    });
    setRadio('ai', oppChoice().ai);
    setRadio('level', oppChoice().level);
  }

  function buildHome() {
    fillHomeLists();
    // Rangee decorative des cinq Maisons, sous le titre de l'accueil.
    D.houses.forEach(function (h, k) {
      var chip = document.createElement('span');
      chip.className = 'house-chip';
      chip.style.setProperty('--hc', h.color);
      chip.appendChild(crest(k));
      $('#home-band').appendChild(chip);
    });
    [1, 2].forEach(function (p) {
      var sel = pid('demo-ai', p);
      sel.addEventListener('change', function () { prefs['demo' + p] = sel.value; savePrefs(); });
    });

    setRadio('mode', prefs.mode);
    setRadio('side', prefs.side);
    setRadio('pieces', prefs.pieces);
    applyPieceStyle();
    // un seul ecouteur (delegation) : les listes sont reconstruites au changement de langue.
    // Accueil, choix de l'adversaire et reglages : on ecoute tout le conteneur.
    var RADIOS = ['mode', 'ai', 'level', 'side', 'pieces'];
    $('#main').addEventListener('change', function (e) {
      var inp = e.target;
      if (!inp.checked || RADIOS.indexOf(inp.name) === -1) return;
      if (oppTarget && (inp.name === 'ai' || inp.name === 'level')) {
        var cur = oppChoice(), ai = inp.name === 'ai' ? inp.value : cur.ai;
        prefs['demo' + oppTarget] = ai + (aiById(ai).levels ? ':' + (inp.name === 'level' ? inp.value : cur.level) : '');
      } else prefs[inp.name] = inp.value;
      savePrefs(); refreshHome();
      if (inp.name === 'pieces') { applyPieceStyle(); shownPieces.fill(-1); if (game) render(); }
    });

    // aides de jeu (toutes coupees par defaut) + chances de victoire
    var rerender = function (v, init) { if (!init && game && E.screens.current() === 'screen-play') render(); };
    bindToggle('set-captures', 'captures', rerender);
    bindToggle('set-last', 'lastMove', rerender);
    bindToggle('set-truce', 'truce', rerender);
    bindToggle('set-odds', 'odds');
    // au demarrage, on ne cree l'AudioContext qu'au 1er geste (politique autoplay)
    bindToggle('set-sound', 'sound', function (v, init) { if (!init || !v) E.sound.enable(v); });
    bindToggle('set-haptic', 'haptic');
    bindToggle('set-coords', 'coords', function (v) { document.body.classList.toggle('show-coords', v); });
    // emblemes des Maisons sur le plateau de jeu (les couleurs suffisent a identifier les cases)
    bindToggle('set-crests', 'crests', function (v) { document.body.classList.toggle('show-crests', v); });
  }

  function setRadio(name, value) {
    var inp = document.querySelector('input[name="' + name + '"][value="' + value + '"]') ||
      document.querySelector('input[name="' + name + '"]');
    if (inp) inp.checked = true;
  }

  function bindToggle(id, key, apply) {
    var el = $('#' + id);
    if (!el) return;              // HTML d'une autre version (mise a jour en cours) : on n'insiste pas
    el.checked = !!prefs[key];
    if (apply) apply(!!prefs[key], true);
    el.addEventListener('change', function () {
      prefs[key] = el.checked;
      savePrefs();
      if (apply) apply(el.checked, false);
    });
  }

  // Choix d'IA en cours sur l'ecran « adversaire » : 0 = adversaire (contre l'IA),
  // 1 / 2 = IA Clair / IA Fonce (IA contre IA, prefs.demo1 / demo2 = « ia:niveau »).
  var oppTarget = 0;
  function demoChoice(p) {
    var parts = String(prefs['demo' + p]).split(':');
    return { ai: aiById(parts[0]).id, level: parts[1] || 'moyen' };
  }
  function oppChoice() { return oppTarget ? demoChoice(oppTarget) : { ai: prefs.ai, level: prefs.level }; }
  function fillOppRow(btn, aiId, level) {
    var a = aiById(aiId);
    btn.querySelector('.opp-name').textContent = aiName(a.id);
    btn.querySelector('.opp-stars').textContent = '★★★★★'.slice(0, a.stars || 1);
    btn.querySelector('.opp-sub').textContent = (a.levels ? t('oppLevel', levelName(level)) + ' · ' : '') + aiText(a.id, 'tech');
    var mark = btn.querySelector('.opp-beaten');
    if (!mark) return;
    var badge = document.querySelector('#ai-list input[value="' + a.id + '"]');
    badge = badge && badge.parentNode.querySelector('.ai-beaten');
    mark.hidden = !badge || badge.hidden;
    if (badge && !badge.hidden) {
      mark.textContent = badge.textContent;
      mark.setAttribute('aria-label', badge.getAttribute('aria-label'));
    }
  }
  function openOpponent(target) {
    oppTarget = target;
    var c = oppChoice();
    setRadio('ai', c.ai);
    setRadio('level', c.level);
    refreshHome();
    E.screens.show('screen-opponent', { push: true });
  }

  function refreshHome() {
    $('#opt-ai').hidden = prefs.mode !== 'ai';
    $('#opt-demo').hidden = prefs.mode !== 'demo';
    $('#opt-duo').hidden = prefs.mode !== 'duo';
    $('#level-field').hidden = !aiById(oppChoice().ai).levels;
    $('#opponent-title').textContent = oppTarget ? t('chooseAi', sideName(oppTarget)) : t('chooseOpp');
    renderProgress();
    // Lignes d'adversaire (contre l'IA ; IA Clair et IA Fonce) : la toucher ouvre la liste.
    fillOppRow($('#opp-btn'), prefs.ai, prefs.level);
    [1, 2].forEach(function (p) {
      var c = demoChoice(p);
      fillOppRow(pid('opp-btn', p), c.ai, c.level);
    });
    var saved = loadSavedGame();
    // premiere visite (ni partie en cours, ni partie terminee) : proposer le tutoriel
    $('#welcome').hidden = !!prefs.tutoSeen || !!saved || Object.keys(E.store.load('stats', {})).length > 0;
    var btn = $('#resume-btn');
    btn.hidden = !saved;
    if (saved) {
      var opp = saved.players[1].type === 'ai' ? saved.players[1] : saved.players[2];
      btn.innerHTML = icon('play') + '<span></span>';
      btn.lastChild.textContent = t('resume', saved.mode, opp.ai ? aiName(opp.ai) : '', saved.state.ply + 1);
    }
  }

  // Les vibrations se coupent en enveloppant E.haptic (le moteur n'a pas d'interrupteur).
  var rawHaptic = E.haptic;
  E.haptic = function (t) { if (prefs.haptic) rawHaptic(t); };

  // Applique la langue : HTML statique (data-i18n, data-i18n-attr), blocs
  // data-lang (CSS, via <html lang>), listes de l'accueil, textes du moteur.
  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(function (el) { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-attr]').forEach(function (el) {
      el.dataset.i18nAttr.split(';').forEach(function (pair) {
        var kv = pair.split(':');
        if (kv.length === 2) el.setAttribute(kv[0].trim(), t(kv[1].trim()));
      });
    });
    document.querySelectorAll('[data-set-lang]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.setLang === lang));
    });
    [1, 2].forEach(function (p) {
      Array.prototype.forEach.call(pid('houses', p).children, function (s, k) { s.title = houseName(k); });
    });
    E.setStrings({ installIosHint: t('iosHint') });
    fillHomeLists();
    refreshHome();
    if (E.screens.current() === 'screen-stats') renderStats();
    if (E.screens.current() === 'screen-puzzles') renderPuzzleList();
  }
  document.querySelectorAll('[data-set-lang]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.setLang === lang) return;
      lang = prefs.lang = b.dataset.setLang;
      savePrefs();
      applyLang();
    });
  });

  /* ---------------------------------------------------- Confirmation */
  // Fenetre de confirmation aux couleurs de l'app (<dialog>) ; confirm() du
  // navigateur si <dialog> n'existe pas. Echap ou Annuler : rien ne se passe.
  // Sans « then » : simple message (un seul bouton).
  function ask(text, okLabel, then) {
    var d = $('#ask-dialog');
    if (!d || typeof d.showModal !== 'function') { if (!then) window.alert(text); else if (window.confirm(text)) then(); return; }
    $('#ask-text').textContent = text;
    $('#ask-ok').textContent = okLabel;
    $('#ask-cancel').hidden = !then;
    d.returnValue = '';
    d.onclose = function () { if (then && d.returnValue === 'ok') then(); };
    d.showModal();
  }
  $('#ask-ok').addEventListener('click', function () { $('#ask-dialog').close('ok'); });
  $('#ask-cancel').addEventListener('click', function () { $('#ask-dialog').close('cancel'); });
  // un clic a cote de la fenetre (sur le fond) vaut Annuler
  $('#ask-dialog').addEventListener('click', function (e) { if (e.target === e.currentTarget) e.currentTarget.close('cancel'); });

  /* --------------------------------------------------------------- Cablage */
  buildHome();
  applyLang();

  // Ecran large et couche : l'historique des coups est ouvert d'office dans la
  // colonne de droite (place disponible) ; replie ailleurs, ou il pousserait tout.
  var wideMq = window.matchMedia('(orientation: landscape) and (min-width: 760px) and (min-height: 521px)');
  var syncLog = function () { $('#screen-play .log').open = wideMq.matches; };
  syncLog();
  if (wideMq.addEventListener) wideMq.addEventListener('change', syncLog);

  $('#start-btn').addEventListener('click', function () {
    if (loadSavedGame()) ask(t('confirmNew'), t('askNew'), newGame);
    else newGame();
  });
  $('#resume-btn').addEventListener('click', resumeGame);
  $('#rules-btn').addEventListener('click', function () { E.screens.show('screen-rules', { push: true }); });
  // Regles en pleine partie : Retour ramene a la partie (historique du navigateur).
  $('#play-rules-btn').addEventListener('click', function () { E.screens.show('screen-rules', { push: true }); });
  $('#stats-btn').addEventListener('click', function () { renderStats(); E.screens.show('screen-stats', { push: true }); });
  $('#rules-back-btn').addEventListener('click', goHome);
  $('#opp-btn').addEventListener('click', function () { openOpponent(0); });
  [1, 2].forEach(function (p) { pid('opp-btn', p).addEventListener('click', function () { openOpponent(p); }); });
  $('#opponent-ok').addEventListener('click', goHome);
  $('#settings-btn').addEventListener('click', function () { E.screens.show('screen-settings', { push: true }); });
  $('#settings-back-btn').addEventListener('click', goHome);
  $('#about-btn').addEventListener('click', function () {
    $('#about-version').textContent = APP_VERSION;
    E.screens.show('screen-about', { push: true });
  });
  $('#about-back-btn').addEventListener('click', goHome);
  $('#stats-back-btn').addEventListener('click', goHome);
  $('#stats-reset-btn').addEventListener('click', function () {
    ask(t('confirmStats'), t('askClear'), function () {
      E.store.remove('stats');
      E.store.remove('games');
      renderStats();
    });
  });

  E.screens.show('screen-home');
  // Partie recue par lien (?g=...) : ouverte dans « Revoir la partie ». L'adresse
  // est nettoyee (un rechargement ramene a l'accueil, pas a la partie).
  // Lien abime : adresse nettoyee aussi, et un message plutot qu'un silence.
  if (/[?&][gp]=/.test(location.search)) {
    var shared = sharedFromUrl();
    try { history.replaceState(history.state, '', location.pathname + location.search.replace(/[?&](g|p)=[^&]*/g, '').replace(/^&/, '?')); } catch (e) { /* ignore */ }
    if (shared) openShared(shared);
    else ask(t('sharedBad'), 'OK', null);
  }
  document.documentElement.classList.remove('booting');     // pret : on affiche (voir index.html)
})();
