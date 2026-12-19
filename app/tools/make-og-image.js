#!/usr/bin/env node
/* Genere og-image.jpg (1200 x 630, a la racine de l'app) : l'image qui
 * accompagne un lien vers l'app dans un e-mail, une messagerie ou un reseau
 * (balises og:image d'index.html). Plateau de l'app en cours de partie, titre
 * et accroche.
 *
 *   node tools/make-og-image.js
 *
 * Necessite Playwright (Chromium) : npm i playwright  (ou NODE_PATH vers un
 * node_modules qui le contient). Puis ./tools/bump-version.sh (l'image est
 * dans APP_SHELL).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  console.error('Playwright requis :  npm i playwright   (ou NODE_PATH=<dossier node_modules>)');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'og-image.jpg');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
// Position du plateau : la capture du tutoriel (comme la fiche de presentation).
const MOVES = [12, 13, 14, 7, 2, 8, 13];

const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1200px; height: 630px; overflow: hidden; }
body { display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: flex-start !important; gap: 56px; padding: 0 64px !important; min-height: 0 !important;
  background: radial-gradient(circle at 30% 20%, #232A55, #0B0D19 70%) !important; color: #F5EAD2; font-family: 'Nunito', sans-serif; }
body::before { display: none !important; }
.txt { flex: 1; }
h1 { font-family: 'Cinzel', serif; font-weight: 900; font-size: 92px; color: #E8B84A; letter-spacing: 3px; line-height: 1; }
.tag { font-size: 34px; margin-top: 22px; line-height: 1.25; color: #F5EAD2; }
.tag-en { font-size: 24px; margin-top: 10px; color: #B8AC94; font-style: italic; }
.badges { display: flex; gap: 12px; margin-top: 34px; flex-wrap: wrap; }
.badges span { border: 2px solid rgba(232, 184, 74, 0.6); color: #E8B84A; border-radius: 99px; padding: 6px 18px; font-weight: 800; font-size: 22px; }
img { width: 500px; height: 500px; border-radius: 18px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6); flex: none; }
`;

const BANNER = (board) => '<div class="txt"><h1>⚜ Heraldis</h1>'
  + '<p class="tag">Forgez vos alliances,<br>alignez quatre blasons.</p>'
  + '<p class="tag-en">Forge your alliances, line up four crests.</p>'
  + '<div class="badges"><span>2 joueurs</span><span>8 ans et +</span><span>15–20 min</span></div></div>'
  + '<img src="data:image/png;base64,' + board + '" alt="">';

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

(async () => {
  const srv = await serve();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', deviceScaleFactor: 2, viewport: { width: 390, height: 900 } });
  await ctx.addInitScript(() => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    localStorage.clear();
    localStorage.setItem('heraldis:__schema', '1');
    localStorage.setItem('heraldis:prefs', JSON.stringify({ lang: 'fr', mode: 'duo', lastMove: true, truce: true, sound: false }));
  });
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:' + srv.address().port + '/index.html');
  await page.evaluate(() => document.fonts.ready);
  await page.click('#start-btn');
  for (const i of MOVES) { await page.click(`#board .cell[data-i="${i}"]`, { force: true }); await page.waitForTimeout(120); }
  await page.mouse.move(2, 2);
  await page.waitForTimeout(900);
  const board = (await page.locator('#board').screenshot({ type: 'png' })).toString('base64');
  await ctx.close();
  // banniere a l'echelle 1 (1200 x 630), dans la page de l'app (polices) videe
  const ctx2 = await browser.newContext({ deviceScaleFactor: 1, viewport: { width: 1200, height: 630 }, serviceWorkers: 'block' });
  const p2 = await ctx2.newPage();
  await p2.goto('http://127.0.0.1:' + srv.address().port + '/index.html');
  await p2.evaluate(() => document.fonts.ready);
  await p2.evaluate(([html, css]) => {
    document.body.className = '';
    document.body.innerHTML = html;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  }, [BANNER(board), CSS]);
  await p2.evaluate(() => document.fonts.ready);
  await p2.waitForTimeout(300);
  await p2.screenshot({ path: OUT, type: 'jpeg', quality: 86 });
  await browser.close();
  srv.close();
  console.log('Image ecrite :', OUT, '(' + Math.round(fs.statSync(OUT).size / 1024) + ' Ko)');
})();
