/* Tests d'interface (vrai navigateur, Playwright) : partie contre l'IA, aides,
 * chances de victoire, reprise. Saute proprement si Playwright est absent.
 *
 *   npm i playwright && npx playwright install chromium-headless-shell
 *   node --test tools/tests/ui.test.js
 *   NAV=webkit node --test tools/tests/ui.test.js      (ou firefox : npx playwright install webkit firefox)
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

// Navigateur : chromium (defaut), webkit (moteur de Safari) ou firefox.
const NAV = process.env.NAV || 'chromium';
let moteur = null;
try { moteur = require('playwright')[NAV]; } catch (e) { /* pas de navigateur : tests sautes */ }
const SKIP = moteur ? false : 'Playwright absent (npm i playwright)';

const ROOT = path.resolve(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.txt': 'text/plain' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// Espionne les Workers : pour chacun, debut (postMessage) et fin (reponse ou
// arret) de chaque calcul, avec sa nature (« ai » ou « estimate »).
const SPY = `
  (function () {
    var W = window.Worker, n = 0;
    window.__calc = [];
    window.Worker = function (url) {
      var w = new W(url), id = ++n, cur = null;
      var post = w.postMessage.bind(w), term = w.terminate.bind(w);
      w.postMessage = function (m) {
        cur = { worker: id, kind: m && m.kind === 'estimate' ? 'estimate' : 'ai', start: performance.now(), end: null };
        window.__calc.push(cur); post(m);
      };
      w.addEventListener('message', function () { if (cur && cur.end == null) cur.end = performance.now(); });
      w.terminate = function () { if (cur && cur.end == null) cur.end = performance.now(); term(); };
      return w;
    };
  })();`;

let srv, browser, url;
test.before(async () => {
  if (SKIP) return;
  srv = await serve();
  url = 'http://127.0.0.1:' + srv.address().port + '/';
  browser = await moteur.launch();
});
test.after(async () => { if (browser) await browser.close(); if (srv) srv.close(); });

// Navigateur en francais par defaut : sans choix enregistre, l'app suit sa langue.
async function newPage(prefs, locale = 'fr-FR') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('dialog', (d) => d.accept());
  await ctx.addInitScript(SPY);
  await ctx.addInitScript((pr) => {
    if (!sessionStorage.getItem('init')) {
      sessionStorage.setItem('init', '1');
      localStorage.clear();
      localStorage.setItem('heraldis:__schema', '1');
      localStorage.setItem('heraldis:prefs', JSON.stringify(pr));
    }
  }, prefs);
  await p.goto(url);
  return { p, errors };
}

// Joue (coups humains au hasard) jusqu'a la fin de la partie. `think` : temps
// de reflexion du joueur simule avant chaque coup (ms).
async function playToEnd(p, think = 60) {
  for (let k = 0; k < 40 && !(await p.isVisible('#result')); k++) {
    await p.waitForFunction(() => document.querySelector('#board .cell.is-playable') || !document.querySelector('#result').hidden, null, { timeout: 20000 });
    if (await p.isVisible('#result')) break;
    await p.waitForTimeout(think);
    const cells = await p.$$('#board .cell.is-playable');
    if (!cells.length) continue;
    await cells[Math.floor(Math.random() * cells.length)].click({ force: true });
  }
  await p.waitForSelector('#result:not([hidden])', { timeout: 20000 });
}

test('partie contre l\'IA : se joue jusqu\'au bout, sans erreur', { skip: SKIP, timeout: 120000 }, async () => {
  const { p, errors } = await newPage({ mode: 'ai', ai: 'minimax', level: 'facile', side: '1', odds: true });
  await p.click('#start-btn');
  await p.click('#board .cell[data-i="0"]', { force: true });            // Maison au 1er coup : refusee
  assert.match(await p.textContent('#status'), /Premier Serment/);
  await playToEnd(p);
  assert.match(await p.textContent('#result-title'), /Victoire|Défaite|nul/);
  assert.deepStrictEqual(errors, []);
});

test('chances de victoire : jamais calculees pendant que l\'IA reflechit', { skip: SKIP, timeout: 180000 }, async () => {
  const { p, errors } = await newPage({ mode: 'ai', ai: 'mcts', level: 'facile', side: '1', odds: true });
  await p.click('#start-btn');
  await playToEnd(p, 1200);          // le joueur reflechit : c'est la que les chances se calculent
  const calc = await p.evaluate(() => window.__calc.map((c) => Object.assign({}, c, { end: c.end == null ? performance.now() : c.end })));
  const ai = calc.filter((c) => c.kind === 'ai');
  const est = calc.filter((c) => c.kind === 'estimate');
  assert.ok(ai.length > 0, 'l\'IA a joue');
  assert.ok(est.length > 0, 'des chances ont ete calculees');
  for (const e of est) {
    for (const a of ai) {
      const overlap = Math.min(e.end, a.end) - Math.max(e.start, a.start);
      assert.ok(overlap <= 1, `chevauchement de ${Math.round(overlap)} ms entre estimation et IA`);
    }
  }
  // fin de partie : la barre donne le vainqueur a 100 %
  const t1 = await p.textContent('#odds-t1'), t2 = await p.textContent('#odds-t2');
  assert.ok(['100\u00a0%', '0\u00a0%', '50\u00a0%'].includes(t1) && ['100\u00a0%', '0\u00a0%', '50\u00a0%'].includes(t2), t1 + ' / ' + t2);
  assert.deepStrictEqual(errors, []);
});

test('chances de victoire : calculees apres l\'affichage du coup', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', odds: true });
  await p.click('#start-btn');
  await p.waitForTimeout(800);
  const t0 = await p.evaluate(() => { window.__calc.length = 0; return performance.now(); });
  await p.click('#board .cell[data-i="11"]', { force: true });
  await p.waitForFunction(() => window.__calc.some((c) => c.kind === 'estimate'), null, { timeout: 5000 });
  const startEst = await p.evaluate(() => window.__calc.find((c) => c.kind === 'estimate').start);
  assert.ok(startEst - t0 >= 300, `estimation lancee ${Math.round(startEst - t0)} ms apres le coup (attendu >= 300)`);
  await p.waitForFunction(() => !document.querySelector('#odds').classList.contains('is-computing'), null, { timeout: 5000 });
  assert.notStrictEqual(await p.textContent('#odds-t1'), '', 'barre mise a jour');
  assert.deepStrictEqual(errors, []);
});

test('sans chances de victoire : aucun calcul d\'estimation', { skip: SKIP, timeout: 60000 }, async () => {
  const { p } = await newPage({ mode: 'duo', odds: false });
  await p.click('#start-btn');
  for (const i of [11, 13, 6]) { await p.click(`#board .cell[data-i="${i}"]`, { force: true }); await p.waitForTimeout(500); }
  assert.ok(await p.isHidden('#odds'));
  assert.strictEqual(await p.evaluate(() => window.__calc.filter((c) => c.kind === 'estimate').length), 0);
});

test('reprise : une partie interrompue se retrouve apres rechargement', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', odds: false });
  await p.click('#start-btn');
  for (const i of [6, 0, 12]) await p.click(`#board .cell[data-i="${i}"]`, { force: true });
  await p.reload();
  await p.click('#resume-btn');
  await p.waitForTimeout(300);
  assert.strictEqual(await p.$$eval('#board .piece', (l) => l.length), 3);
  assert.match(await p.textContent('#status'), /Foncé/);
  assert.deepStrictEqual(errors, []);
});

test('langue : anglais si le navigateur l\'est, bascule FR / EN, historique traduit', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo' }, 'en-US');
  assert.strictEqual(await p.evaluate(() => document.documentElement.lang), 'en');
  assert.strictEqual(await p.textContent('#start-btn'), 'Start');
  const empty = await p.evaluate(() => [...document.querySelectorAll('[data-i18n]')].filter((e) => !e.textContent || e.textContent === 'undefined').length);
  assert.strictEqual(empty, 0, 'aucun texte manquant en anglais');
  await p.click('#start-btn');
  await p.click('#board .cell[data-i="11"]', { force: true });
  assert.match(await p.textContent('#log-list'), /Light plays on B3/);
  await p.click('#quit-btn');
  await p.click('[data-set-lang="fr"]');
  assert.strictEqual(await p.evaluate(() => document.documentElement.lang), 'fr');
  assert.match(await p.textContent('#resume-btn'), /Reprendre la partie à deux/);
  assert.strictEqual(await p.getAttribute('#rules-pdf', 'href'), 'regles-heraldis.pdf');
  await p.click('#resume-btn');
  assert.match(await p.textContent('#log-list'), /Clair pose en B3 \(Ours \+ Sanglier\)/);
  await p.reload();                                   // le choix est retenu
  assert.strictEqual(await p.evaluate(() => document.documentElement.lang), 'fr');
  assert.deepStrictEqual(errors, []);
});

test('tutoriel : se deroule jusqu\'a la victoire, sans rien enregistrer', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({});
  await p.click('#tuto-btn');
  for (let k = 0; k < 8; k++) {
    const step = await p.textContent('#tuto-step');
    const target = await p.$('#board .cell.is-hint');
    if (target) {
      // une autre case est refusee, avec un rappel
      const other = await p.$('#board .cell:not(.is-hint)');
      await other.click({ force: true });
      assert.ok(await p.isVisible('#tuto-nudge'));
      await target.click({ force: true });
    } else await p.click('#tuto-next');
    await p.waitForFunction((st) => document.querySelector('#tuto-step').textContent !== st, step, { timeout: 5000 });
  }
  assert.match(await p.textContent('#tuto-step'), /9 \/ 9/);
  assert.strictEqual(await p.$$eval('#board .cell.is-win', (l) => l.length), 4);
  assert.strictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:game'))), null);
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('heraldis:stats')), null);
  await p.click('#tuto-play');
  assert.ok(await p.isHidden('#tuto'));
  assert.match(await p.textContent('#status'), /Premier Serment/);
  assert.deepStrictEqual(errors, []);
});

test('conseil : projecteur bref, bord blanc jusqu\'au coup, efface par un autre coup ou par Annuler', { skip: SKIP, timeout: 90000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo' });
  await p.click('#start-btn');
  await p.click('#board .cell[data-i="11"]', { force: true });
  await p.click('#hint-btn');
  await p.waitForSelector('#board .cell.is-hint', { timeout: 20000 });
  assert.ok(await p.$eval('#board', (b) => b.classList.contains('is-spot')), 'projecteur allume');
  assert.match(await p.textContent('#status'), /^Conseil\u00a0: /);
  await p.waitForTimeout(1500);
  assert.ok(!(await p.$eval('#board', (b) => b.classList.contains('is-spot'))), 'projecteur eteint');
  assert.strictEqual(await p.$$eval('#board .cell.is-hint', (l) => l.length), 1, 'le bord blanc reste');
  // jouer ailleurs efface le conseil
  const other = await p.$eval('#board', (b) => [...b.querySelectorAll('.cell.is-playable:not(.is-hint)')][0].dataset.i);
  await p.click(`#board .cell[data-i="${other}"]`, { force: true });
  assert.strictEqual(await p.$$eval('#board .cell.is-hint', (l) => l.length), 0);
  // annuler aussi
  await p.click('#hint-btn');
  await p.waitForSelector('#board .cell.is-hint', { timeout: 20000 });
  await p.click('#undo-btn');
  assert.strictEqual(await p.$$eval('#board .cell.is-hint', (l) => l.length), 0);
  assert.deepStrictEqual(errors, []);
});

test('premiere visite : le tutoriel est propose une fois ; ?lang=en impose l\'anglais', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({});
  assert.ok(await p.isVisible('#welcome'), 'bandeau a la premiere visite');
  await p.click('#welcome-close');
  await p.reload();
  assert.ok(await p.isHidden('#welcome'), 'plus de bandeau ensuite');
  await p.goto(url + '?lang=en');
  assert.strictEqual(await p.evaluate(() => document.documentElement.lang), 'en');
  await p.goto(url);
  assert.strictEqual(await p.evaluate(() => document.documentElement.lang), 'en', 'choix retenu');
  assert.deepStrictEqual(errors, []);
});

test('capture : le pion pris rejoint la reserve de son proprietaire', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo' });
  await p.click('#start-btn');
  for (const i of [12, 13, 14, 7, 2, 8]) await p.click(`#board .cell[data-i="${i}"]`, { force: true });
  await p.waitForTimeout(400);
  await p.click('#board .cell[data-i="13"]', { force: true });     // Clair capture Sanglier + Ours
  assert.ok(await p.evaluate(() => !!document.querySelector('body > .piece')), 'pion en vol');
  await p.waitForTimeout(900);
  assert.ok(await p.evaluate(() => !document.querySelector('body > .piece')), 'pion arrive et retire');
  assert.strictEqual(await p.textContent('#reserve-2'), '11');
  assert.deepStrictEqual(errors, []);
});

test('defis : mauvais coup refuse, solution acceptee, defi marque reussi', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.click('#puzzles-btn');
  assert.ok(await p.isVisible('.puzzle-item--daily'), 'defi du jour en tete');
  await p.click('#puzzle-list .puzzle-grid .puzzle-item >> nth=0');
  const wrong = await p.evaluate(() => {
    const P = window.HeraldisPuzzles, s = P.position(P.list[0]);
    return window.HeraldisGame.legalMoves(s).find((m) => m !== P.list[0].first);
  });
  const before = await p.$$eval('#board .piece', (l) => l.length);
  await p.click(`#board .cell[data-i="${wrong}"]`, { force: true });
  assert.ok(await p.isVisible('#tuto-nudge'));
  assert.strictEqual(await p.$$eval('#board .piece', (l) => l.length), before, 'le mauvais coup n\'est pas joue');
  for (let k = 0; k < 3 && !(await p.isVisible('#pz-next')); k++) {
    await p.waitForFunction(() => !document.querySelector('#pz-hint').disabled && document.querySelector('#board .cell.is-playable'), null, { timeout: 10000 });
    await p.click('#pz-hint');
    const i = await p.$eval('#board .cell.is-hint', (c) => c.dataset.i);
    await p.click(`#board .cell[data-i="${i}"]`, { force: true });
    await p.waitForTimeout(900);
  }
  assert.ok(await p.isVisible('#pz-next'), 'defi reussi');
  assert.deepStrictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:puzzles')).done), [1]);
  assert.strictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:game'))), null);
  await p.click('#pz-list');
  assert.strictEqual(await p.$$eval('.puzzle-grid .puzzle-item.is-solved', (l) => l.length), 1);
  // « Retour » depuis la liste : l'accueil (pas la liste une seconde fois)
  await p.click('#puzzles-back-btn');
  await p.waitForSelector('#screen-home.active');
  assert.deepStrictEqual(errors, []);
});

test('defis : les reussites des versions precedentes (rangs) sont reprises', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.evaluate(() => localStorage.setItem('heraldis:puzzles', JSON.stringify({ solved: [0, 9] })));
  await p.click('#puzzles-btn');
  // rang 9 (ancien 10e defi, gagnant en 3) = id 10
  const solved = await p.$$eval('.puzzle-grid .puzzle-item.is-solved', (l) => l.map((e) => e.getAttribute('aria-label')));
  const want = await p.evaluate(() => [1, 10].map((id) => 'Défi ' + (window.HeraldisPuzzles.list.findIndex((d) => d.id === id) + 1) + ', réussi'));
  assert.deepStrictEqual(solved, want);
  assert.deepStrictEqual(errors, []);
});

test('revoir une partie : coup par coup, puis retour au resultat', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.click('#start-btn');
  for (const i of [12, 13, 14, 7, 2, 8, 13, 18, 11]) await p.click(`#board .cell[data-i="${i}"]`, { force: true });
  await p.waitForSelector('#result:not([hidden])');
  await p.click('#review-btn');
  assert.ok(await p.isHidden('#result'));
  await p.click('#rp-first');
  assert.strictEqual(await p.$$eval('#board .piece', (l) => l.length), 0);
  await p.click('#rp-next');
  assert.match(await p.textContent('#status'), /Coup 1 \/ 9\u00a0: Clair pose en C3/);
  await p.keyboard.press('End');
  assert.match(await p.textContent('#status'), /Coup 9 \/ 9/);
  await p.click('#rp-close');
  assert.ok(await p.isVisible('#result'));
  assert.strictEqual(await p.$$eval('#board .cell.is-win', (l) => l.length), 4);
  assert.deepStrictEqual(errors, []);
});

// Partie a deux jouee jusqu'a la victoire de Clair (meme suite que le tutoriel).
const DUO_WIN = [12, 13, 14, 7, 2, 8, 13, 18, 11];
// Partie courte avec une erreur de Fonce (coup 4) et une victoire manquee par Clair (coup 5).
const DUO_ERRORS = [13, 6, 12, 4, 10, 3, 11];

test('revoir : analyse (moments cles) et lecture automatique', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.click('#start-btn');
  for (const i of DUO_ERRORS) await p.click(`#board .cell[data-i="${i}"]`, { force: true });
  await p.waitForSelector('#result:not([hidden])');
  await p.click('#review-btn');
  await p.waitForFunction(() => !/Analyse en cours/.test(document.querySelector('#rp-keys').textContent));
  assert.deepStrictEqual(await p.$$eval('#rp-keys .rp-key', (l) => l.map((b) => b.textContent)), ['4 ?', '5 ?!']);
  await p.click('#rp-keys .rp-key >> nth=0');
  assert.match(await p.textContent('#rp-note'), /^Erreur\u00a0: Clair peut maintenant gagner/);
  assert.strictEqual(await p.$$eval('#board .cell.is-hint', (l) => l.length), 1, 'meilleur coup encadre');
  await p.click('#rp-keys .rp-key >> nth=1');
  assert.match(await p.textContent('#rp-note'), /^Occasion manquée\u00a0: Clair pouvait/);
  assert.strictEqual(await p.$$eval('#log-list li.is-blunder', (l) => l.length), 1);
  await p.click('#rp-first');
  await p.click('#rp-play');
  await p.waitForFunction(() => /Coup 2 \/ 7/.test(document.querySelector('#status').textContent), null, { timeout: 5000 });
  await p.$eval('#rp-play', (b) => b.click());             // pause, sans attendre (navigateur lent : la lecture irait au bout)
  const at = await p.textContent('#status');
  await p.waitForTimeout(1400);
  assert.strictEqual(await p.textContent('#status'), at, 'la lecture s\'arrete');
  assert.deepStrictEqual(errors, []);
});

test('partager : le lien ouvre la partie dans Revoir, sans rien enregistrer', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.evaluate(() => {
    window.__copied = null;
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (u) => { window.__copied = u; return Promise.resolve(); } }, configurable: true });
  });
  await p.click('#start-btn');
  for (const i of DUO_WIN) await p.click(`#board .cell[data-i="${i}"]`, { force: true });
  await p.waitForSelector('#result:not([hidden])');
  await p.click('#share-btn');
  await p.waitForFunction(() => window.__copied);
  const link = await p.evaluate(() => window.__copied);
  assert.match(link, /\?g=mnohcinsl&p=h~h$/);
  assert.match(await p.textContent('#status'), /copié/);

  const { p: q, errors: e2 } = await newPage({ tutoSeen: true });
  await q.goto(link.replace(/^http:\/\/[^/]+\//, url));
  await q.waitForSelector('#replay:not([hidden])');
  assert.ok(await q.isVisible('#screen-play'));
  assert.match(await q.textContent('#name-1'), /Clair/);
  await q.waitForFunction(() => /Coup [1-9] \/ 9/.test(document.querySelector('#status').textContent), null, { timeout: 5000 });
  assert.ok(!/[?&]g=/.test(await q.evaluate(() => location.search)), 'adresse nettoyee');
  await q.$eval('#rp-last', (b) => { if (!b.disabled) b.click(); });      // sans attendre : la lecture peut deja etre au bout
  assert.match(await q.textContent('#rp-note'), /Victoire de Clair/);
  await q.click('#rp-close');
  await q.waitForSelector('#screen-home.active');
  assert.ok(await q.isHidden('#resume-btn'), 'rien a reprendre');
  assert.strictEqual(await q.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('heraldis:stats') || '{}')).length), 0);
  // lien abime : ignore
  await q.goto(url + '?g=zzzz');
  await q.waitForSelector('#screen-home.active');
  assert.deepStrictEqual(errors.concat(e2), []);
});

test('clavier : fleches pour choisir la case, Entree pour jouer ; Maisons annoncees', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.click('#start-btn');
  assert.strictEqual(await p.$$eval('#board .cell[tabindex="0"]', (l) => l.length), 1, 'un seul arret de tabulation');
  await p.focus('#board .cell[data-i="12"]');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('ArrowUp');
  assert.strictEqual(await p.evaluate(() => document.activeElement.dataset.i), '8');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('Enter');                            // C2 (7), une Alliance : jouable au 1er coup
  assert.strictEqual(await p.$$eval('#board .cell[data-i="7"] .piece', (l) => l.length), 1);
  await p.keyboard.press('Home');
  assert.strictEqual(await p.evaluate(() => document.activeElement.dataset.i), '0');
  await p.keyboard.press('ArrowLeft');                        // bord : on reste
  assert.strictEqual(await p.evaluate(() => document.activeElement.dataset.i), '0');
  await p.keyboard.press('Enter');                            // Maison (Foncé)
  assert.match(await p.getAttribute('#houses-2', 'aria-label'), /^Maisons possédées\u00a0: \w+/);
  assert.strictEqual(await p.getAttribute('#houses-1', 'aria-label'), 'Maisons possédées\u00a0: aucune');
  assert.deepStrictEqual(errors, []);
});

test('progression : premiere victoire annoncee, adversaires battus a l\'accueil', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'ai', ai: 'mcts', level: 'facile', side: '1', tutoSeen: true });
  // partie en cours : Clair aligne trois pions, a lui de jouer le quatrieme (11)
  await p.evaluate(() => {
    const G = window.HeraldisGame, s = G.newGame(), history = [];
    [12, 0, 13, 1, 14, 2].forEach((m) => { history.push({ state: G.toJSON(s), move: m, text: '' }); G.play(s, m); });
    localStorage.setItem('heraldis:game', JSON.stringify({
      mode: 'ai', players: { 1: { type: 'human' }, 2: { type: 'ai', ai: 'mcts', level: 'facile' } },
      state: G.toJSON(s), history,
    }));
  });
  await p.reload();
  assert.strictEqual(await p.$$eval('.ai-beaten:not([hidden])', (l) => l.length), 0);
  await p.click('#resume-btn');
  await p.click('#board .cell[data-i="11"]', { force: true });
  await p.waitForSelector('#result:not([hidden])');
  // fin de partie : plus de boutons Annuler / Conseil / Abandonner
  assert.strictEqual(await p.isVisible('#actions'), false);
  assert.match(await p.textContent('#result-note'), /Premier succès contre Le Chevalier \(facile\)\u00a0! Prochain défi\u00a0: Le Chevalier \(moyen\)\./);
  await p.click('#home-btn');
  await p.waitForSelector('#screen-home.active');
  assert.strictEqual(await p.$$eval('.ai-beaten:not([hidden])', (l) => l.length), 1);
  assert.strictEqual(await p.textContent('.ai-beaten:not([hidden])'), '✓ 1/3');
  assert.match(await p.textContent('#level-seg'), /Facile ✓/);
  assert.strictEqual(await p.textContent('#opp-beaten'), '✓ 1/3');     // repris sur la ligne de l'accueil
  assert.deepStrictEqual(errors, []);
});

test('coup refuse : la case tremble une fois, pas a chaque nouvelle partie', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.click('#start-btn');
  await p.click('#board .cell[data-i="0"]', { force: true });          // Maison au 1er coup : refuse
  assert.strictEqual(await p.$$eval('#board .cell.shake', (l) => l.length), 1);
  await p.waitForFunction(() => !document.querySelector('#board .cell.shake'), null, { timeout: 3000 });
  assert.deepStrictEqual(errors, []);
});

test('accueil : adversaire et reglages sur leurs propres ecrans, retour par Retour / Valider', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'ai', ai: 'mcts', level: 'facile', side: '1', tutoSeen: true });
  assert.strictEqual(await p.$$eval('#home-band .house-chip', (l) => l.length), 5);
  assert.match(await p.textContent('#opp-btn'), /Le Chevalier.*Niveau facile · Monte-Carlo/);
  await p.click('#opp-btn');
  await p.waitForSelector('#screen-opponent.active');
  await p.click('#ai-list .ai-opt:has(input[value="minimax"])');
  await p.click('#level-seg label:has(input[value="difficile"])');
  await p.click('#opponent-ok');
  await p.waitForSelector('#screen-home.active');
  assert.match(await p.textContent('#opp-btn'), /Le Grand Maître.*Niveau difficile/);
  assert.deepStrictEqual(JSON.parse(await p.evaluate(() => localStorage.getItem('heraldis:prefs'))).ai, 'minimax');
  // reglages : roue dentee (accueil seulement), Retour par l'historique
  await p.click('#settings-btn');
  await p.waitForSelector('#screen-settings.active');
  assert.strictEqual(await p.isVisible('#settings-btn'), false);
  await p.click('#pieces-seg label:has(input[value="pawn"])');
  await p.goBack();
  await p.waitForSelector('#screen-home.active');
  assert.strictEqual(JSON.parse(await p.evaluate(() => localStorage.getItem('heraldis:prefs'))).pieces, 'pawn');
  // IA contre IA : meme ecran de choix, pour chaque camp ; l'adversaire « contre l'IA » ne change pas
  await p.click('#mode-seg label:has(input[value="demo"])');
  await p.click('#opp-btn-2');
  await p.waitForSelector('#screen-opponent.active');
  assert.match(await p.textContent('#opponent-title'), /Choisir l'IA Foncé/);
  await p.click('#ai-list .ai-opt:has(input[value="greedy"])');
  await p.click('#level-seg label:has(input[value="facile"])');
  await p.click('#opponent-ok');
  await p.waitForSelector('#screen-home.active');
  assert.match(await p.textContent('#opp-btn-2'), /L'Écuyer.*Niveau facile/);
  let prefs = JSON.parse(await p.evaluate(() => localStorage.getItem('heraldis:prefs')));
  assert.strictEqual(prefs.demo2, 'greedy:facile');
  assert.strictEqual(prefs.ai + ':' + prefs.level, 'minimax:difficile');
  await p.click('#mode-seg label:has(input[value="ai"])');
  await p.click('#opp-btn');
  assert.strictEqual(await p.isChecked('#ai-list input[value="minimax"]'), true, 'liste remise sur l\'adversaire');
  assert.match(await p.textContent('#opponent-title'), /Choisir l'adversaire/);
  await p.click('#opponent-ok');
  await p.waitForSelector('#screen-home.active');
  prefs = JSON.parse(await p.evaluate(() => localStorage.getItem('heraldis:prefs')));
  assert.strictEqual(prefs.demo2, 'greedy:facile');
  // Commencer lance bien une partie contre l'adversaire choisi
  await p.click('#start-btn');
  await p.waitForSelector('#screen-play.active');
  assert.match(await p.textContent('#name-2'), /Grand Maître/);
  assert.deepStrictEqual(errors, []);
});

test('defis : reinitialiser efface les reussites, et rien d\'autre', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.evaluate(() => {
    localStorage.setItem('heraldis:puzzles', JSON.stringify({ done: [1, 4] }));
    localStorage.setItem('heraldis:stats', JSON.stringify({ duo: { played: 1 } }));
  });
  await p.reload();
  await p.click('#puzzles-btn');
  await p.waitForSelector('#screen-puzzles.active');
  const solved = () => p.$$eval('#puzzle-list .is-solved', (l) => l.length);
  assert.ok(await solved() >= 2);
  await p.click('#puzzles-reset-btn');
  await p.click('#ask-ok');                               // confirmation (fenetre de l'app)
  await p.waitForFunction(() => !localStorage.getItem('heraldis:puzzles'));   // l'evenement close est asynchrone
  assert.strictEqual(await solved(), 0);
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('heraldis:puzzles')), null);
  assert.ok(await p.evaluate(() => localStorage.getItem('heraldis:stats')), 'statistiques gardees');
  assert.deepStrictEqual(errors, []);
});

test('defi du jour : la serie continue d\'un jour a l\'autre', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.evaluate(() => {
    const d = new Date(); d.setDate(d.getDate() - 1);
    const y = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
    localStorage.setItem('heraldis:puzzles', JSON.stringify({ done: [], daily: { last: y, streak: 2 } }));
  });
  await p.click('#puzzles-btn');
  assert.strictEqual(await p.textContent('.puzzle-item--daily .puzzle-streak'), 'Série\u00a0: 2 jours');
  await p.click('.puzzle-item--daily');
  for (let k = 0; k < 4 && !(await p.isVisible('#pz-next')); k++) {
    await p.waitForFunction(() => !document.querySelector('#pz-hint').disabled && document.querySelector('#board .cell.is-playable'), null, { timeout: 15000 });
    await p.click('#pz-hint');
    const i = await p.$eval('#board .cell.is-hint', (c) => c.dataset.i);
    await p.click(`#board .cell[data-i="${i}"]`, { force: true });
    await p.waitForTimeout(900);
  }
  assert.match(await p.textContent('#tuto-text'), /Défi du jour réussi 3 jours d'affilée/);
  assert.strictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:puzzles')).daily.streak), 3);
  assert.deepStrictEqual(errors, []);
});

test('dernieres parties : gardees dans Statistiques, revues avec l\'analyse', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'ai', ai: 'mcts', level: 'facile', side: '1', tutoSeen: true });
  // statistiques vides : de quoi commencer
  await p.click('#stats-btn');
  assert.strictEqual(await p.$$eval('.stats-empty-actions .btn', (l) => l.length), 2);
  await p.click('.stats-empty-actions .btn--primary');
  await p.waitForSelector('#screen-home.active');
  // une partie gagnee contre le Chevalier (Clair aligne au coup 7)
  await p.evaluate(() => {
    const G = window.HeraldisGame, s = G.newGame(), history = [];
    [12, 0, 13, 1, 14, 2].forEach((m) => { history.push({ state: G.toJSON(s), move: m, text: '' }); G.play(s, m); });
    localStorage.setItem('heraldis:game', JSON.stringify({
      mode: 'ai', players: { 1: { type: 'human' }, 2: { type: 'ai', ai: 'mcts', level: 'facile' } },
      state: G.toJSON(s), history,
    }));
  });
  await p.reload();
  await p.click('#resume-btn');
  await p.click('#board .cell[data-i="11"]', { force: true });
  await p.waitForSelector('#result:not([hidden])');
  await p.click('#home-btn');
  await p.waitForSelector('#screen-home.active');
  await p.click('#stats-btn');
  assert.strictEqual(await p.$$eval('.game-item', (l) => l.length), 1);
  assert.strictEqual(await p.textContent('.game-item .game-title'), 'Victoire contre Le Chevalier (facile)');
  assert.match(await p.textContent('.game-item .game-meta'), /· 7 coups$/);
  await p.click('.game-item');
  await p.waitForSelector('#replay:not([hidden])');
  assert.strictEqual(await p.textContent('#name-1'), 'Vous');
  assert.match(await p.textContent('#status'), /^Coup 7 \/ 7/);
  assert.ok(await p.isVisible('#rp-share'), 'partage possible');
  assert.match(await p.textContent('#rp-note'), /^Vous gagnez la partie\./);
  await p.click('#rp-close');
  await p.waitForSelector('#screen-stats.active');            // retour a la liste
  // effacer les statistiques efface aussi les dernieres parties
  await p.click('#stats-reset-btn');
  assert.match(await p.textContent('#ask-text'), /dernières parties/);
  await p.click('#ask-ok');
  await p.waitForFunction(() => !localStorage.getItem('heraldis:games'));
  assert.deepStrictEqual(errors, []);
});

test('nouvelle partie pendant une partie en cours : confirmation dans l\'app, Annuler garde la partie', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.click('#start-btn');
  await p.click('#board .cell[data-i="12"]', { force: true });
  await p.click('#quit-btn');
  await p.waitForSelector('#screen-home.active');
  const saved = await p.evaluate(() => localStorage.getItem('heraldis:game'));
  await p.click('#start-btn');
  assert.ok(await p.isVisible('#ask-dialog'));
  assert.strictEqual(await p.textContent('#ask-ok'), 'Nouvelle partie');
  await p.click('#ask-cancel');
  await p.waitForFunction(() => !document.querySelector('#ask-dialog').open);
  assert.ok(await p.isVisible('#screen-home'), 'on reste sur l\'accueil');
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('heraldis:game')), saved, 'partie gardee');
  await p.click('#start-btn');
  await p.click('#ask-ok');
  await p.waitForSelector('#screen-play.active');
  assert.strictEqual(await p.$$eval('#board .piece', (l) => l.length), 0, 'nouvelle partie');
  assert.deepStrictEqual(errors, []);
});

test('regles en pleine partie : Retour ramene a la partie, intacte', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'duo', tutoSeen: true });
  await p.click('#start-btn');
  await p.click('#board .cell[data-i="12"]', { force: true });
  await p.click('#play-rules-btn');
  await p.waitForSelector('#screen-rules.active');
  await p.click('#rules-back-btn');
  await p.waitForSelector('#screen-play.active');
  assert.strictEqual(await p.$$eval('#board .piece', (l) => l.length), 1, 'le coup joue est toujours la');
  assert.deepStrictEqual(errors, []);
});

test('defi suivant : saute les defis deja reussis', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.evaluate(() => localStorage.setItem('heraldis:puzzles', JSON.stringify({ done: window.HeraldisPuzzles.list.slice(1, 3).map((d) => d.id) })));
  await p.click('#puzzles-btn');
  await p.click('#puzzle-list .puzzle-grid .puzzle-item >> nth=0');
  for (let k = 0; k < 3 && !(await p.isVisible('#pz-next')); k++) {
    await p.waitForFunction(() => !document.querySelector('#pz-hint').disabled && document.querySelector('#board .cell.is-playable'), null, { timeout: 10000 });
    await p.click('#pz-hint');
    const i = await p.$eval('#board .cell.is-hint', (c) => c.dataset.i);
    await p.click(`#board .cell[data-i="${i}"]`, { force: true });
    await p.waitForTimeout(900);
  }
  await p.click('#pz-next');
  assert.match(await p.textContent('#tuto-step'), /^Défi 4 \//, 'defis 2 et 3 deja reussis : on passe au 4');
  assert.deepStrictEqual(errors, []);
});

test('progression : une victoire avec Conseil ne valide pas le niveau (anciennes victoires gardees)', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ mode: 'ai', ai: 'mcts', level: 'facile', side: '1', tutoSeen: true });
  await p.evaluate(() => {
    // victoire d'avant v1.18.0 (sans champ v) contre le Chevalier moyen : reste « battu »
    localStorage.setItem('heraldis:stats', JSON.stringify({ 'ai:mcts:moyen': { w: 1, l: 0, d: 0 } }));
    const G = window.HeraldisGame, s = G.newGame(), history = [];
    [12, 0, 13, 1, 14, 2].forEach((m) => { history.push({ state: G.toJSON(s), move: m, text: '' }); G.play(s, m); });
    localStorage.setItem('heraldis:game', JSON.stringify({
      mode: 'ai', players: { 1: { type: 'human' }, 2: { type: 'ai', ai: 'mcts', level: 'facile' } },
      state: G.toJSON(s), history,
    }));
  });
  await p.reload();
  await p.click('#resume-btn');
  await p.click('#hint-btn');
  await p.waitForSelector('#board .cell.is-hint', { timeout: 20000 });
  await p.click('#board .cell[data-i="11"]', { force: true });
  await p.waitForSelector('#result:not([hidden])');
  assert.match(await p.textContent('#result-note'), /Victoire avec Conseil\u00a0: gagnez sans Conseil pour valider ce niveau\./);
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:stats')));
  assert.deepStrictEqual(st['ai:mcts:facile'], { w: 1, l: 0, d: 0, v: 0 }, 'victoire comptee, niveau non valide');
  await p.click('#home-btn');
  await p.waitForSelector('#screen-home.active');
  assert.strictEqual(await p.textContent('#opp-beaten'), '✓ 1/3', 'seul le niveau moyen (ancienne victoire) est valide');
  assert.deepStrictEqual(errors, []);
});

test('robustesse : lien de partie abime (message, adresse nettoyee) et partie enregistree abimee', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.goto(url + '?g=zz&p=h~h');
  await p.waitForSelector('#ask-dialog[open]');
  assert.match(await p.textContent('#ask-text'), /lien de partie est incomplet ou abîmé/);
  assert.strictEqual(await p.isVisible('#ask-cancel'), false, 'un seul bouton');
  assert.strictEqual(await p.evaluate(() => location.search), '', 'adresse nettoyee');
  await p.click('#ask-ok');
  await p.waitForFunction(() => !document.querySelector('#ask-dialog').open);
  assert.strictEqual(await p.evaluate(() => document.querySelector('.screen.active').id), 'screen-home');
  // enregistrement d'une partie abime : ignore, pas de « Reprendre », pas d'erreur
  await p.evaluate(() => localStorage.setItem('heraldis:game', JSON.stringify({ mode: 'ai', state: null, players: {} })));
  await p.reload();
  assert.strictEqual(await p.isVisible('#resume-btn'), false);
  await p.click('#start-btn');
  await p.waitForSelector('#screen-play.active');
  assert.strictEqual(await p.isVisible('#ask-dialog'), false, 'pas de confirmation pour une partie illisible');
  assert.deepStrictEqual(errors, []);
});

// Partie enregistree : Clair a trois pions alignes (12, 13, 14) et gagne en 11.
async function saveNearWin(p, players) {
  await p.evaluate((pl) => {
    const G = window.HeraldisGame, s = G.newGame(), history = [];
    [12, 0, 13, 1, 14, 2].forEach((m) => { history.push({ state: G.toJSON(s), move: m, text: '' }); G.play(s, m); });
    localStorage.setItem('heraldis:game', JSON.stringify({ mode: 'ai', players: pl, state: G.toJSON(s), history }));
  }, players);
  await p.reload();
  await p.click('#resume-btn');
}

test('regles ouvertes pendant la reponse adverse : defi et tutoriel reprennent', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.click('#puzzles-btn');
  await p.click('.puzzle-tile >> nth=0');
  const first = await p.evaluate(() => window.HeraldisPuzzles.list[0].first);
  await p.click(`#board .cell[data-i="${first}"]`, { force: true });
  await p.click('#play-rules-btn');
  await p.waitForTimeout(800);                             // la reponse aurait du tomber pendant ce temps
  await p.click('#rules-back-btn');
  await p.waitForFunction(() => /Un coup pour gagner/.test(document.querySelector('#tuto-text').textContent));
  assert.strictEqual(await p.isDisabled('#pz-hint'), false);
  await p.click('#quit-btn');
  await p.waitForSelector('#screen-puzzles.active');
  await p.click('#puzzles-back-btn');
  await p.click('#tuto-btn');
  await p.click('#tuto-next');
  await p.click('#tuto-next');
  await p.click('#board .cell[data-i="12"]', { force: true });
  await p.click('#play-rules-btn');
  await p.waitForTimeout(800);
  await p.click('#rules-back-btn');
  await p.waitForFunction(() => /Étape 4/.test(document.querySelector('#tuto-step').textContent));
  assert.deepStrictEqual(errors, []);
});

test('rejouer une partie reprise : meme adversaire, et l\'accueil suit', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true, mode: 'duo', ai: 'minimax', level: 'difficile' });
  await saveNearWin(p, { 1: { type: 'human' }, 2: { type: 'ai', ai: 'greedy', level: 'facile' } });
  await p.click('#board .cell[data-i="11"]', { force: true });
  await p.waitForSelector('#result:not([hidden])');
  await p.click('#again-btn');
  assert.strictEqual(await p.textContent('#name-2'), 'L\'Écuyer');
  await p.click('#quit-btn');
  await p.waitForSelector('#screen-home.active');
  assert.strictEqual(await p.evaluate(() => document.querySelector('[name=mode]:checked').value), 'ai');
  assert.strictEqual(await p.isVisible('#opt-ai'), true);
  assert.deepStrictEqual(errors, []);
});

test('dernier adversaire battu : « tous les adversaires » seulement si c\'est vrai', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  const gm = { 1: { type: 'human' }, 2: { type: 'ai', ai: 'minimax', level: 'difficile' } };
  const win = async () => {
    await saveNearWin(p, gm);
    await p.click('#board .cell[data-i="11"]', { force: true });
    await p.waitForSelector('#result:not([hidden])');
    return p.textContent('#result-note');
  };
  assert.doesNotMatch(await win(), /tous les adversaires/);
  await p.evaluate(() => {
    const st = {};
    window.HERALDIS_DATA.ais.forEach((a) => (a.levels ? Object.keys(a.levels) : ['']).forEach((l) => { st['ai:' + a.id + (l ? ':' + l : '')] = { w: 1, l: 0, d: 0, v: 1 }; }));
    delete st['ai:minimax:difficile'];
    localStorage.setItem('heraldis:stats', JSON.stringify(st));
  });
  assert.match(await win(), /Vous avez battu tous les adversaires/);
  assert.deepStrictEqual(errors, []);
});

test('lien partage dont le « ~ » est encode : les joueurs sont reconnus', { skip: SKIP, timeout: 30000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true });
  await p.goto(url + '?g=mandoc&p=h%7Emcts.facile');
  await p.waitForSelector('#replay:not([hidden])');
  assert.strictEqual(await p.textContent('#name-2'), 'Le Chevalier');
  assert.deepStrictEqual(errors, []);
});

test('petit telephone a l\'horizontale : le plateau tient en entier dans l\'ecran', { skip: SKIP, timeout: 60000 }, async () => {
  const { p, errors } = await newPage({ tutoSeen: true, mode: 'duo' });
  for (const [width, height] of [[568, 320], [640, 360], [740, 360], [844, 390]]) {
    await p.setViewportSize({ width, height });
    await p.reload();
    await p.evaluate(() => localStorage.setItem('heraldis:game', 'null'));
    await p.reload();
    await p.click('#start-btn');
    const m = await p.evaluate(() => {
      const r = document.querySelector('#board').getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, over: document.documentElement.scrollWidth - innerWidth };
    });
    assert.ok(m.top >= 0 && m.bottom <= height, `${width}x${height} : plateau de ${m.top} a ${m.bottom}`);
    assert.ok(m.over <= 0, 'pas de defilement horizontal');
    await p.click('#quit-btn');
  }
  assert.deepStrictEqual(errors, []);
});

test('anglais : « an Eagle House », « a Wolf House »', () => {
  const { en } = require('../../i18n.js');
  assert.strictEqual(en.whyNeed(['Wolf', 'Eagle']), 'To capture this Alliance, you need a Wolf House and an Eagle House.');
});
