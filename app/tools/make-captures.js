#!/usr/bin/env node
/* Genere les visuels du README, en francais et en anglais :
 *   docs/captures/{accueil,partie,regles}.jpg      (et docs/captures/en/...)
 *   docs/captures/partie.gif                       (et docs/captures/en/...)
 * et les captures du manifeste (fenetre d'installation de Chrome) :
 *   screenshots/telephone.jpg (390 x 844, x2), screenshots/ordinateur.jpg (1280 x 800)
 * Captures : ecran d'accueil, partie contre l'IA apres deux coups, regles
 * (telephone 390 x 844, ecran x2). GIF : une partie IA contre IA filmee image
 * par image, assemblee par tools/make-gif.py (Python + Pillow).
 *
 *   node tools/make-captures.js
 *
 * Necessite Playwright (Chromium) : npm i playwright  (ou NODE_PATH vers un
 * node_modules qui le contient), et python3 avec Pillow pour le GIF.
 * A relancer quand l'apparence de l'app change.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.error('Playwright requis :  npm i playwright   (ou NODE_PATH=<dossier node_modules>)');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
const CAPS = path.resolve(ROOT, '..', 'docs', 'captures');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };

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

function context(browser, lang, scale) {
  return browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale,
    serviceWorkers: 'block', locale: lang === 'en' ? 'en-US' : 'fr-FR' });
}

// Captures fixes : accueil, partie, regles.
async function screens(browser, url, lang, out) {
  const ctx = await context(browser, lang, 2);
  const p = await ctx.newPage();
  const fresh = async (prefs) => {
    await p.goto(url);
    await p.evaluate((pr) => {
      localStorage.clear();
      localStorage.setItem('heraldis:__schema', '1');
      localStorage.setItem('heraldis:prefs', JSON.stringify(pr));
    }, Object.assign({ lang, tutoSeen: true, sound: false }, prefs));
    await p.reload();
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(800);
  };
  const shot = (name) => p.screenshot({ path: path.join(out, name + '.jpg'), type: 'jpeg', quality: 84 });
  await fresh({});
  await shot('accueil');
  await fresh({ mode: 'ai', ai: 'mcts', level: 'facile', side: '1' });
  await p.click('#start-btn');
  await p.waitForTimeout(400);
  for (const i of [11, 6]) {
    await p.waitForSelector('#board .cell.is-playable', { timeout: 20000 });
    await p.click(`#board .cell[data-i="${i}"]:not(.has-piece)`, { force: true }).catch(() => {});
    await p.waitForTimeout(2200);
  }
  await p.mouse.move(2, 2);
  await p.waitForTimeout(400);
  await shot('partie');
  await p.click('#quit-btn');
  await p.waitForTimeout(300);
  await p.click('#rules-btn');
  await p.waitForTimeout(600);
  await shot('regles');
  await ctx.close();
}

// Partie IA contre IA filmee (screencast du navigateur), images dans `dir`.
async function cast(browser, url, lang, dir) {
  const ctx = await context(browser, lang, 1);
  await ctx.addInitScript((lg) => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    localStorage.clear();
    localStorage.setItem('heraldis:__schema', '1');
    localStorage.setItem('heraldis:prefs', JSON.stringify({ lang: lg, tutoSeen: true, mode: 'demo',
      demo1: 'minimax:moyen', demo2: 'mcts-heavy:moyen', lastMove: true, truce: true, sound: false }));
  }, lang);
  const p = await ctx.newPage();
  await p.goto(url);
  await p.waitForTimeout(1200);
  const cdp = await ctx.newCDPSession(p);
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => {
    frames.push({ t: f.metadata.timestamp, data: f.data });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) { /* fin */ }
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await p.waitForTimeout(600);
  await p.click('#start-btn');
  await p.waitForSelector('#result:not([hidden])', { timeout: 240000 });
  await p.mouse.move(2, 2);
  await p.waitForTimeout(3500);
  await cdp.send('Page.stopScreencast');
  frames.push({ t: Date.now() / 1000, data: (await p.screenshot()).toString('base64') });   // image finale nette
  fs.mkdirSync(dir, { recursive: true });
  frames.forEach((f, i) => fs.writeFileSync(path.join(dir, `f${String(i).padStart(4, '0')}_${f.t.toFixed(3)}.png`), Buffer.from(f.data, 'base64')));
  const moves = await p.evaluate(() => document.querySelectorAll('#log-list li').length);
  console.log(lang, ':', frames.length, 'images,', moves, 'coups,', (await p.textContent('#result-title')).trim());
  await ctx.close();
}

// Captures du manifeste : partie en cours, sur telephone et sur ordinateur.
async function manifestShots(browser, url) {
  const dir = path.join(ROOT, 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, vp, scale] of [['telephone', { width: 390, height: 844 }, 2], ['ordinateur', { width: 1280, height: 800 }, 1]]) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: scale, serviceWorkers: 'block', locale: 'fr-FR' });
    const p = await ctx.newPage();
    await p.goto(url);
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('heraldis:__schema', '1');
      localStorage.setItem('heraldis:prefs', JSON.stringify({ lang: 'fr', tutoSeen: true, sound: false }));
      // position de milieu de partie (la meme que la fiche) : on voit captures et Treve
      const G = window.HeraldisGame, s = G.newGame(), history = [];
      [12, 7, 2, 8, 13, 14, 17, 14].forEach((m) => { if (!G.isLegal(s, m)) return; history.push({ state: G.toJSON(s), move: m, text: '' }); G.play(s, m); });
      localStorage.setItem('heraldis:game', JSON.stringify({ mode: 'ai', players: { 1: { type: 'human' }, 2: { type: 'ai', ai: 'mcts', level: 'moyen' } }, state: G.toJSON(s), history }));
    });
    await p.reload();
    await p.evaluate(() => document.fonts.ready);
    await p.click('#resume-btn');
    await p.mouse.move(2, 2);
    await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(dir, name + '.jpg'), type: 'jpeg', quality: 78 });
    await ctx.close();
  }
}

(async () => {
  const srv = await serve();
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  await manifestShots(browser, url);
  if (process.argv.includes('--manifeste')) { await browser.close(); srv.close(); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heraldis-gif-'));
  for (const lang of ['fr', 'en']) {
    const out = lang === 'fr' ? CAPS : path.join(CAPS, 'en');
    fs.mkdirSync(out, { recursive: true });
    await screens(browser, url, lang, out);
    await cast(browser, url, lang, path.join(tmp, lang));
    const r = spawnSync('python3', [path.join(__dirname, 'make-gif.py'), path.join(tmp, lang), path.join(out, 'partie.gif')], { stdio: 'inherit' });
    if (r.status !== 0) { console.error('GIF non genere (python3 + Pillow requis)'); process.exitCode = 1; }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  await browser.close();
  srv.close();
})();
