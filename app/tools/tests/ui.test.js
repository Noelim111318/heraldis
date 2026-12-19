/* Tests d'interface (vrai navigateur, Playwright) : partie contre l'IA, aides,
 * chances de victoire, reprise. Saute proprement si Playwright est absent.
 *
 *   npm i playwright && npx playwright install chromium-headless-shell
 *   node --test tools/tests/ui.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { /* pas de navigateur : tests sautes */ }
const SKIP = chromium ? false : 'Playwright absent (npm i playwright)';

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
  browser = await chromium.launch();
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
  assert.ok(['100 %', '0 %', '50 %'].includes(t1) && ['100 %', '0 %', '50 %'].includes(t2), t1 + ' / ' + t2);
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
  assert.match(await p.textContent('#status'), /^Conseil : /);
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
  await p.click('#puzzle-list .puzzle-item:nth-child(1)');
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
  assert.deepStrictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:puzzles')).solved), [0]);
  assert.strictEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('heraldis:game'))), null);
  await p.click('#pz-list');
  assert.strictEqual(await p.$$eval('.puzzle-item.is-solved', (l) => l.length), 1);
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
  assert.match(await p.textContent('#status'), /Coup 1 \/ 9 : Clair pose en C3/);
  await p.keyboard.press('End');
  assert.match(await p.textContent('#status'), /Coup 9 \/ 9/);
  await p.click('#rp-close');
  assert.ok(await p.isVisible('#result'));
  assert.strictEqual(await p.$$eval('#board .cell.is-win', (l) => l.length), 4);
  assert.deepStrictEqual(errors, []);
});
