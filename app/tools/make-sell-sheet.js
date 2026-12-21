#!/usr/bin/env node
/* Genere la fiche de presentation (une page A4, pour les editeurs) :
 * docs/fiche-heraldis.pdf (francais) et docs/heraldis-sell-sheet.pdf (anglais).
 * Le plateau est celui de l'app (capture d'une position de partie), les
 * polices aussi. Le QR code (docs/fiche/qr-app.svg, qr-app-en.svg) ouvre
 * l'app en ligne, dans la langue de la fiche.
 *
 *   node tools/make-sell-sheet.js
 *
 * Necessite Playwright (Chromium) : npm i playwright  (ou NODE_PATH vers un
 * node_modules qui le contient). A relancer quand le texte de la fiche change.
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
const qr = (file) => fs.readFileSync(path.join(DOCS, 'fiche', file), 'utf8').replace(/<\?xml[^>]*>/, '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

// Position du plateau : la capture du tutoriel (dernier coup + drapeau de Treve).
const MOVES = [12, 13, 14, 7, 2, 8, 13];
const HOUSES = [['#526585', 'loup'], ['#C9962E', 'aigle'], ['#9B6543', 'ours'], ['#4F8E5F', 'cerf'], ['#8A3834', 'sanglier']];

const TEXT = {
  fr: {
    out: 'fiche-heraldis.pdf',
    qr: 'qr-app.svg',
    url: 'noelim111318.github.io/heraldis',
    tagline: 'Forgez vos alliances, alignez quatre blasons.',
    badges: ['2 joueurs', '8 ans et +', '15 à 20 min', 'Jeu abstrait'],
    pitchTitle: 'Le jeu en bref',
    pitch: 'Sur un plateau de 25 blasons, chaque joueur pose ses pions pour en <b>aligner quatre</b>. '
      + 'Les <b>Maisons</b> protègent : un pion posé dessus est imprenable. Les <b>Alliances</b> se disputent : '
      + 'on ne peut capturer une Alliance adverse qu\'en tenant <b>ses deux Maisons</b>. Chaque pion posé ouvre '
      + 'ou ferme des menaces, et rien ne se perd : un pion capturé revient dans la réserve.',
    whyTitle: 'Pourquoi Heraldis',
    why: [
      '<b>Expliqué en deux minutes</b> : des règles sur une page, sans exception ni cas particulier.',
      '<b>Profond à maîtriser</b> : chaque case compte double, pour l\'alignement et pour les captures.',
      '<b>Tendu jusqu\'au bout</b> : les pions capturés reviennent en jeu, aucune partie n\'est jouée d\'avance.',
      '<b>Un thème fort</b> : héraldique, maisons et alliances, qui se prête à un bel objet.',
    ],
    housesTitle: 'Les cinq Maisons',
    houses: ['Loup', 'Aigle', 'Ours', 'Cerf', 'Sanglier'],
    boardCaption: 'Clair vient de capturer une Alliance ; le drapeau de la Trêve empêche la reprise immédiate.',
    howTitle: 'Un tour de jeu',
    how: [
      ['Poser', 'un pion de sa réserve sur une case vide.'],
      ['Capturer', 'une Alliance adverse si l\'on tient ses deux Maisons.'],
      ['Trêve', 'pas de reprise immédiate d\'une case perdue.'],
      ['Aligner', 'quatre pions : en ligne, colonne ou diagonale.'],
    ],
    matTitle: 'Matériel',
    mat: '1 plateau de 25 cases illustrées (10 Maisons, 15 Alliances) · 26 pions (13 clairs, 13 foncés) · 1 page de règles.',
    statusTitle: 'État du projet',
    status: 'Règles finalisées. Illustrations des Maisons provisoires, à confier à un illustrateur.',
    appTitle: 'Essayer le jeu',
    app: 'Application gratuite, sans installation : contre cinq adversaires de l\'ordinateur, à deux, avec un tutoriel guidé et 48 défis. Français et anglais.',
    by: 'Un jeu de',
    rights: '© 2026 Jean-Sébastien MERMIN · Tous droits réservés',
  },
  en: {
    out: 'heraldis-sell-sheet.pdf',
    qr: 'qr-app-en.svg',
    url: 'noelim111318.github.io/heraldis/?lang=en',
    tagline: 'Forge your alliances, line up four crests.',
    badges: ['2 players', 'Ages 8+', '15–20 min', 'Abstract game'],
    pitchTitle: 'The game in brief',
    pitch: 'On a board of 25 coats of arms, players place their pieces to <b>line up four</b>. '
      + '<b>Houses</b> protect: a piece placed on one can never be taken. <b>Alliances</b> are contested: '
      + 'you can only capture an opposing Alliance if you hold <b>both of its Houses</b>. Every piece opens '
      + 'or closes threats, and nothing is lost: a captured piece goes back to its owner\'s reserve.',
    whyTitle: 'Why Heraldis',
    why: [
      '<b>Taught in two minutes</b>: one page of rules, with no exceptions or special cases.',
      '<b>Deep to master</b>: every cell counts twice, for lines and for captures.',
      '<b>Tense to the end</b>: captured pieces come back into play, no game is decided early.',
      '<b>A strong theme</b>: heraldry, houses and alliances, made for a beautiful product.',
    ],
    housesTitle: 'The five Houses',
    houses: ['Wolf', 'Eagle', 'Bear', 'Stag', 'Boar'],
    boardCaption: 'Light has just captured an Alliance; the Truce flag prevents an immediate retake.',
    howTitle: 'A turn',
    how: [
      ['Place', 'a piece from your reserve on an empty cell.'],
      ['Capture', 'an opposing Alliance if you hold both its Houses.'],
      ['Truce', 'no immediate retake of a cell you just lost.'],
      ['Line up', 'four pieces: in a row, column or diagonal.'],
    ],
    matTitle: 'Components',
    mat: '1 board of 25 illustrated cells (10 Houses, 15 Alliances) · 26 pieces (13 light, 13 dark) · 1 page of rules.',
    statusTitle: 'Project status',
    status: 'Rules final. House illustrations are provisional, to be entrusted to an illustrator.',
    appTitle: 'Try the game',
    app: 'Free app, nothing to install: play five computer opponents or a friend, with a guided tutorial and 48 puzzles. English and French.',
    by: 'A game by',
    rights: '© 2026 Jean-Sébastien MERMIN · All rights reserved',
  },
};

const CSS = `
@page { size: A4; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #FBF6EC !important; color: #2A2118; }
body { width: 210mm; height: 297mm; overflow: hidden; font-family: 'Nunito', sans-serif; font-size: 10pt; line-height: 1.42;
  display: block !important; padding: 0 !important; min-height: 0 !important; }
body::before { display: none !important; }
.band { background: linear-gradient(160deg, #1A1F3D, #0B0D19); color: #F5EAD2; padding: 9mm 14mm 7mm; text-align: center; }
.band h1 { font-family: 'Cinzel', serif; font-weight: 900; font-size: 34pt; letter-spacing: 2pt; color: #E8B84A; line-height: 1; }
.band .tag { font-size: 12.5pt; margin-top: 2.5mm; color: #E9DDC4; }
.badges { display: flex; justify-content: center; gap: 3mm; margin-top: 4mm; }
.badges span { border: 1px solid rgba(232, 184, 74, 0.55); color: #E8B84A; border-radius: 99px; padding: 1mm 3.5mm; font-weight: 800; font-size: 9pt; }
.main { padding: 7mm 14mm 0; display: grid; grid-template-columns: 82mm 1fr; gap: 8mm; }
.board-img { width: 82mm; height: 82mm; display: block; border-radius: 3mm; box-shadow: 0 2mm 5mm rgba(60, 40, 10, 0.25); }
.caption { font-size: 8pt; color: #6B5E4A; margin-top: 2mm; font-style: italic; line-height: 1.3; }
h2 { font-family: 'Cinzel', serif; font-weight: 900; color: #8A6414; font-size: 12.5pt; margin-bottom: 1.5mm; letter-spacing: 0.3pt; }
.block + .block { margin-top: 4.5mm; }
p b, li b { color: #140E08; }
ul { list-style: none; }
ul li { padding-left: 4.5mm; position: relative; margin-top: 1.4mm; }
ul li::before { content: '⚜'; position: absolute; left: 0; color: #B88A2E; font-size: 8pt; top: 0.4mm; }
.houses { display: flex; justify-content: space-between; margin-top: 4mm; }
.houses figure { text-align: center; font-size: 8.5pt; font-weight: 800; color: #4A3F30; }
.houses .chip { width: 11mm; height: 11mm; border-radius: 2.2mm; display: grid; place-items: center; margin: 0 auto 1mm; }
.houses .chip img { width: 8mm; height: 8mm; }
.how { margin: 6mm 14mm 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
.how div { background: #F1E7D2; border-radius: 2.5mm; padding: 2.5mm 3mm; border-top: 1mm solid #B88A2E; }
.how b { display: block; font-family: 'Cinzel', serif; font-weight: 900; color: #8A6414; font-size: 10.5pt; }
.how span { font-size: 8.8pt; line-height: 1.3; display: block; margin-top: 0.6mm; }
.howtitle { margin: 6mm 14mm 0; }
.howtitle + .how { margin-top: 2mm; }
.bottom { margin: 6mm 14mm 0; display: grid; grid-template-columns: 1fr 1fr; gap: 8mm; }
.app { display: grid; grid-template-columns: 1fr 27mm; gap: 3mm; align-items: start; }
.app svg { margin-top: 7mm; }
.app svg { width: 27mm; height: 27mm; display: block; }
.app .url { font-weight: 900; color: #8A6414; margin-top: 1mm; font-size: 9.5pt; }
.foot { position: absolute; left: 0; right: 0; bottom: 0; background: #1A1F3D; color: #E9DDC4; padding: 4.5mm 14mm;
  display: flex; justify-content: space-between; align-items: center; font-size: 9.5pt; }
.foot .who b { color: #E8B84A; font-family: 'Cinzel', serif; font-size: 11pt; }
.foot .rights { font-size: 8pt; color: #B8AC94; }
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

function sheet(T, boardPng, crests) {
  const houses = HOUSES.map(([c, n], k) => `<figure><div class="chip" style="background:${c}"><img src="${crests[n]}" alt=""></div>${T.houses[k]}</figure>`).join('');
  return `
<header class="band">
  <h1>⚜ Heraldis</h1>
  <p class="tag">${T.tagline}</p>
  <div class="badges">${T.badges.map((b) => `<span>${b}</span>`).join('')}</div>
</header>
<section class="main">
  <div>
    <img class="board-img" src="data:image/jpeg;base64,${boardPng}" alt="">
    <p class="caption">${T.boardCaption}</p>
    <div class="houses">${houses}</div>
  </div>
  <div>
    <div class="block"><h2>${T.pitchTitle}</h2><p>${T.pitch}</p></div>
    <div class="block"><h2>${T.whyTitle}</h2><ul>${T.why.map((w) => `<li>${w}</li>`).join('')}</ul></div>
  </div>
</section>
<h2 class="howtitle">${T.howTitle}</h2>
<section class="how">${T.how.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</section>
<section class="bottom">
  <div>
    <div class="block"><h2>${T.matTitle}</h2><p>${T.mat}</p></div>
    <div class="block"><h2>${T.statusTitle}</h2><p>${T.status}</p></div>
  </div>
  <div class="app">
    <div><h2>${T.appTitle}</h2><p>${T.app}</p><p class="url">${T.url}</p></div>
    ${qr(T.qr)}
  </div>
</section>
<footer class="foot">
  <span class="who">${T.by} <b>Jean-Sébastien MERMIN</b> · mermin@gmail.com</span>
  <span class="rights">${T.rights}</span>
</footer>`;
}

(async () => {
  const srv = await serve();
  const url = 'http://127.0.0.1:' + srv.address().port + '/index.html';
  const browser = await chromium.launch();
  for (const lang of Object.keys(TEXT)) {
    const T = TEXT[lang];
    const ctx = await browser.newContext({ serviceWorkers: 'block', deviceScaleFactor: 3, viewport: { width: 390, height: 900 } });
    await ctx.addInitScript((lg) => {
      if (sessionStorage.getItem('init')) return;
      sessionStorage.setItem('init', '1');
      localStorage.clear();
      localStorage.setItem('heraldis:__schema', '1');
      localStorage.setItem('heraldis:prefs', JSON.stringify({ lang: lg, mode: 'duo', lastMove: true, truce: true, sound: false }));
    }, lang);
    const page = await ctx.newPage();
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    await page.click('#start-btn');
    for (const i of MOVES) { await page.click(`#board .cell[data-i="${i}"]`, { force: true }); await page.waitForTimeout(120); }
    await page.mouse.move(2, 2);
    await page.waitForTimeout(700);
    const board = (await page.locator('#board').screenshot({ type: 'jpeg', quality: 88 })).toString('base64');
    // emblemes creme (pastilles de couleur), comme dans le PDF des regles
    const crests = await page.evaluate(async () => {
      const out = {};
      for (const n of ['loup', 'aigle', 'ours', 'cerf', 'sanglier']) {
        const im = new Image(); im.src = 'crests/' + n + '.png'; await im.decode();
        const c = document.createElement('canvas'); c.width = c.height = 128;
        const g = c.getContext('2d'); g.drawImage(im, 0, 0, 128, 128);
        g.globalCompositeOperation = 'source-in'; g.fillStyle = '#F5EAD2'; g.fillRect(0, 0, 128, 128);
        out[n] = c.toDataURL('image/png');
      }
      return out;
    });
    await page.evaluate(([html, css]) => {
      document.querySelector('meta[name="color-scheme"]').setAttribute('content', 'light');
      const sprites = Array.from(document.querySelectorAll('body > svg')).map((s) => s.outerHTML).join('');
      document.body.className = '';
      document.body.innerHTML = sprites + html;
      const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    }, [sheet(T, board, crests), CSS]);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    await page.emulateMedia({ media: 'print' });
    const out = path.join(DOCS, T.out);
    await page.pdf({ path: out, format: 'A4', printBackground: true, preferCSSPageSize: true });
    await page.setViewportSize({ width: 794, height: 1123 });
    await page.screenshot({ path: path.join(DOCS, 'fiche', lang + '.png') });
    await ctx.close();
    console.log('Fiche ecrite :', out, '(' + Math.round(fs.statSync(out).size / 1024) + ' Ko)');
  }
  await browser.close();
  srv.close();
})();
