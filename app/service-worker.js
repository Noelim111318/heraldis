/* Heraldis — service worker.
 * Toute la logique (precache tolerant, network-first, purge, cache runtime)
 * est dans engine/sw-core.js. Ici on declare juste l'identite du cache et la
 * liste des fichiers de la coque.
 *
 * >>> A chaque livraison : ./tools/bump-version.sh vX.Y.Z
 *     (bumpe APP_VERSION ici + index.html + app.js + manifest.json d'un coup)
 *     puis ajoute tout nouveau fichier statique a APP_SHELL ci-dessous.
 */
self.APP_SLUG = 'heraldis';
self.APP_VERSION = 'v1.19.4';

self.APP_SHELL = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './data.js',
  './i18n.js',
  './game.js',
  './puzzles.js',
  './ai.js',
  './ai-worker.js',
  './manifest.json',
  './favicon.ico',
  './og-image.jpg',
  './regles-heraldis.pdf',
  './heraldis-rules.pdf',
  './fonts/cinzel-latin.woff2',
  './fonts/OFL-cinzel.txt',
  './fonts/OFL-nunito.txt',
  './crests/loup.png',
  './crests/aigle.png',
  './crests/ours.png',
  './crests/cerf.png',
  './crests/sanglier.png',
  './diag.html',
  './engine/engine.js',
  './engine/diag.js',
  './engine/engine.css',
  './engine/sw-core.js',
  './engine/fonts/nunito-latin.woff2',
  './engine/fonts/nunito-latin-ext.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './screenshots/telephone.jpg',
  './screenshots/ordinateur.jpg'
];

importScripts('./engine/sw-core.js');

// Firefox : le prechargement de navigation (active par le moteur) y empeche le
// repli sur le cache quand le serveur est injoignable alors que l'appareil se
// croit connecte (Wi-Fi sans acces a Internet) : l'app ne s'ouvrait pas. On le
// coupe pour ce navigateur, juste apres son activation par le moteur.
self.addEventListener('activate', function (event) {
  var np = self.registration.navigationPreload;
  if (!np || !/Firefox\//.test(self.navigator.userAgent)) return;
  event.waitUntil(np.getState().then(function () { return np.disable(); }).catch(function () { /* ignore */ }));
});
