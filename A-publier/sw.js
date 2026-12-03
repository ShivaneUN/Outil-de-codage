/* Service worker : garde une copie du site pour qu'il marche aussi sans connexion.
   Stratégie « réseau d'abord » : en ligne, on prend toujours la dernière version ; hors ligne, la copie gardée.
   La version change à chaque construction (construire.py), ce qui efface les vieilles copies. */
const VERSION = 'codage-20261203145641'
const FICHIERS = ['outil-de-codage.html', 'style.css', 'app.js', 'atelier.html', 'codemirror.js', 'manifest.webmanifest', 'atelier-apercu.jpg', 'icon-180.png', 'icon-192.png', 'icon-512.png']
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(FICHIERS.map(f => c.add(f).catch(() => null)))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', e => {
  const r = e.request
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return
  e.respondWith(fetch(r).then(rep => {
    if (rep && rep.ok) { const copie = rep.clone(); caches.open(VERSION).then(c => c.put(r, copie)) }
    return rep
  }).catch(() => caches.match(r, {ignoreSearch: true}).then(m => m || caches.match('outil-de-codage.html'))))
})
