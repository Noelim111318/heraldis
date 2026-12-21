#!/usr/bin/env node
/* Genere le plateau a imprimer (print & play), une page A4, en deux versions :
 * avec les emblemes des Maisons (docs/plateau-a-imprimer.pdf,
 * docs/heraldis-print-and-play-board.pdf) et sans (couleurs seules :
 * docs/plateau-a-imprimer-sans-emblemes.pdf, docs/heraldis-print-and-play-board-plain.pdf).
 * Le plateau est celui de l'app, a 19 cm de cote
 * (cases d'environ 3,5 cm : des pions de dames ou des jetons de 3 cm y tiennent).
 * Les pions ne sont pas fournis : en papier, ils seraient peu maniables.
 *
 *   node tools/make-print-board.js
 *
 * Necessite Playwright (Chromium) : npm i playwright  (ou NODE_PATH vers un
 * node_modules qui le contient).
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
const DOCS = path.resolve(ROOT, '..', 'docs');
const BOARD_MM = 190;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

const TEXT = {
  fr: {
    out: 'plateau-a-imprimer.pdf',
    sub: 'Plateau à imprimer',
    howto: 'Imprimez cette page <b>à 100 % (taille réelle)</b>, sur papier A4, de préférence épais. '
      + 'Pions : <b>13 clairs et 13 foncés</b> d\'environ 3 cm (pions d\'un jeu de dames, jetons, pièces de monnaie). '
      + 'Règles : regles-heraldis.pdf, ou dans l\'application.',
    scale: 'Contrôle d\'échelle : ce trait mesure 5 cm.',
    foot: 'Heraldis — un jeu de Jean-Sébastien MERMIN · © 2026, tous droits réservés · Illustrations provisoires',
    plain: { out: 'plateau-a-imprimer-sans-emblemes.pdf', sub: 'Plateau à imprimer · sans emblèmes',
      foot: 'Heraldis — un jeu de Jean-Sébastien MERMIN · © 2026, tous droits réservés' },
  },
  en: {
    out: 'heraldis-print-and-play-board.pdf',
    sub: 'Print & play board',
    howto: 'Print this page <b>at 100% (actual size)</b> on A4 paper, ideally thick. '
      + 'Pieces: <b>13 light and 13 dark</b>, about 3 cm wide (draughts pieces, tokens, coins). '
      + 'Rules: heraldis-rules.pdf, or in the app.',
    scale: 'Scale check: this line is 5 cm long.',
    foot: 'Heraldis — a game by Jean-Sébastien MERMIN · © 2026, all rights reserved · Provisional artwork',
    plain: { out: 'heraldis-print-and-play-board-plain.pdf', sub: 'Print & play board · no emblems',
      foot: 'Heraldis — a game by Jean-Sébastien MERMIN · © 2026, all rights reserved' },
  },
};

const CSS = `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #FFFFFF !important; color: #2A2118; }
body { width: 210mm; height: 297mm; overflow: hidden; display: block !important; padding: 9mm 10mm 0 !important;
  min-height: 0 !important; font-family: 'Nunito', sans-serif; font-size: 9.5pt; line-height: 1.4; }
body::before { display: none !important; }
header { display: flex; align-items: baseline; gap: 4mm; }
h1 { font-family: 'Cinzel', serif; font-weight: 900; font-size: 22pt; color: #8A6414; letter-spacing: 1pt; }
.sub { font-family: 'Cinzel', serif; font-weight: 700; font-size: 12pt; color: #6B5E4A; }
.howto { margin-top: 2mm; color: #2A2118; }
.howto b { color: #140E08; }
.board-img { display: block; width: ${BOARD_MM}mm; height: ${BOARD_MM}mm; margin: 6mm auto 0; }
.scale { display: flex; align-items: center; gap: 3mm; margin-top: 5mm; color: #6B5E4A; font-size: 8.5pt; }
.scale i { display: block; width: 50mm; height: 0; border-top: 0.6mm solid #2A2118; position: relative; }
.scale i::before, .scale i::after { content: ''; position: absolute; top: -1.6mm; height: 2.6mm; border-left: 0.6mm solid #2A2118; }
.scale i::before { left: 0; } .scale i::after { right: 0; }
footer { position: absolute; left: 10mm; right: 10mm; bottom: 7mm; text-align: center; font-size: 8pt; color: #8A7A60; }
`;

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

// Plateau vide, capture a ~300 dpi (19 cm = 2244 px), emblemes visibles ou non.
async function boardImage(browser, url, crests) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', deviceScaleFactor: 5, viewport: { width: 520, height: 1100 } });
  await ctx.addInitScript((crests) => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    localStorage.clear();
    localStorage.setItem('heraldis:__schema', '1');
    localStorage.setItem('heraldis:prefs', JSON.stringify({ lang: 'fr', mode: 'duo', crests, sound: false, tutoSeen: true }));
  }, crests);
  const page = await ctx.newPage();
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.click('#start-btn');
  await page.mouse.move(2, 2);
  await page.waitForTimeout(600);
  // fond blanc derriere les coins arrondis du plateau (papier)
  await page.addStyleTag({ content: 'html, body, #screen-play, .board-wrap { background: #FFFFFF !important; } body::before, .stars { display: none !important; }' });
  await page.addStyleTag({ content: '.cell.is-locked::before { background: var(--grain-soft) var(--gx, 0) var(--gy, 0) / 200px 200px, rgba(12, 14, 26, 0.14) !important; }' });
  await page.waitForTimeout(200);
  const board = (await page.locator('#board').screenshot({ type: 'jpeg', quality: 90 })).toString('base64');
  // arrondi du plateau, en part de sa largeur : l'image est arrondie pareil
  // dans le PDF (sinon les coins du JPEG, hors du plateau, s'impriment en gris)
  const radius = await page.$eval('#board', (b) => parseFloat(getComputedStyle(b).borderTopLeftRadius) / b.getBoundingClientRect().width);
  await ctx.close();
  return { board, radius };
}

(async () => {
  const srv = await serve();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await chromium.launch();
  const boards = { crests: await boardImage(browser, url, true), plain: await boardImage(browser, url, false) };

  for (const [lang, kind] of Object.keys(TEXT).flatMap((l) => [[l, 'crests'], [l, 'plain']])) {
    const T = kind === 'plain' ? Object.assign({}, TEXT[lang], TEXT[lang].plain) : TEXT[lang];
    const { board, radius } = boards[kind];
    const c2 = await browser.newContext({ serviceWorkers: 'block' });
    const p = await c2.newPage();
    await p.goto(url);
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(([T, b, css, radius]) => {
      document.querySelector('meta[name="color-scheme"]').setAttribute('content', 'light');
      document.body.className = '';
      document.body.innerHTML = '<header><h1>⚜ Heraldis</h1><span class="sub">' + T.sub + '</span></header>'
        + '<p class="howto">' + T.howto + '</p>'
        + '<img class="board-img" src="data:image/jpeg;base64,' + b + '" alt="">'
        + '<div class="scale"><i></i><span>' + T.scale + '</span></div>'
        + '<footer>' + T.foot + '</footer>';
      const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
      document.querySelector('.board-img').style.borderRadius = (radius * 100) + '% / ' + (radius * 100) + '%';
    }, [T, board, CSS, radius]);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    await p.emulateMedia({ media: 'print' });
    const out = path.join(DOCS, T.out);
    await p.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true });
    await c2.close();
    console.log('Plateau ecrit :', out, '(' + Math.round(fs.statSync(out).size / 1024) + ' Ko)');
  }
  await browser.close();
  srv.close();
})();
