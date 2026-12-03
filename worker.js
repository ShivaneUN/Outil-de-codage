// Cloudflare Worker de « Outil de codage » (https://outil-de-codage.juvana.cc)
// - /api/github/login et /api/github/callback : la connexion « Se connecter avec GitHub » de l'Atelier
//   (le secret GitHub reste ici, chez Cloudflare : il n'est jamais envoyé au navigateur) ;
// - /api/cles et /api/parcours : les clés d'IA et la progression de chaque compte GitHub, gardées chiffrées
//   (chaque personne ne lit que les siennes ; écrasées à chaque enregistrement) ;
// - tout le reste : les fichiers du site (dossier A-publier), comme avant.
// Secrets à régler dans Cloudflare (Settings > Variables and Secrets) : GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, CLE_CHIFFREMENT.
// Stockage des clés et de la progression : un espace KV relié au Worker sous le nom CLES (voir LISEZ-MOI.md).

const COOKIE = 'gh_state'

function refus(texte, status) {
  return new Response(texte, { status: status || 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
}

function memeSite(adresse, origine) {
  try { return new URL(adresse, origine).origin === origine } catch (e) { return false }
}

// 1. On envoie la personne sur la page « Autoriser » de GitHub
function login(request, env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return refus('La connexion GitHub n\'est pas encore réglée (secrets manquants dans Cloudflare).', 500)
  const url = new URL(request.url)
  const retour = url.searchParams.get('retour') || url.origin + '/'
  // le retour doit être sur CE site (sinon quelqu'un pourrait récupérer le jeton)
  if (!memeSite(retour, url.origin)) return refus('Adresse de retour refusée')
  const state = crypto.randomUUID()
  const auth = new URL('https://github.com/login/oauth/authorize')
  auth.searchParams.set('client_id', env.GITHUB_CLIENT_ID)
  auth.searchParams.set('redirect_uri', url.origin + '/api/github/callback')
  auth.searchParams.set('scope', 'repo')
  auth.searchParams.set('state', state)
  // GitHub montre quel compte va être utilisé (et permet d'en choisir un autre), au lieu de reconnecter sans rien dire
  auth.searchParams.set('prompt', 'select_account')
  const cookie = COOKIE + '=' + encodeURIComponent(state + '|' + retour) + '; Path=/api/github; HttpOnly; Secure; SameSite=Lax; Max-Age=600'
  return new Response(null, { status: 302, headers: { Location: auth.toString(), 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } })
}

// 2. GitHub revient avec un code : on l'échange contre un jeton, puis retour sur le site (jeton après « # », jamais envoyé à un serveur)
async function callback(request, env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return refus('La connexion GitHub n\'est pas encore réglée (secrets manquants dans Cloudflare).', 500)
  const url = new URL(request.url)
  const code = url.searchParams.get('code'), state = url.searchParams.get('state')
  const m = new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)').exec(request.headers.get('Cookie') || '')
  const [attendu, retour] = m ? decodeURIComponent(m[1]).split('|') : ['', '']
  if (url.searchParams.get('error')) return refus('Connexion annulée sur GitHub. Tu peux fermer cette page et réessayer.')
  if (!code || !state || state !== attendu) return refus('Connexion refusée (essaie encore une fois).')
  if (!memeSite(retour, url.origin)) return refus('Adresse de retour refusée')
  const r = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'outil-de-codage' },
    body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: url.origin + '/api/github/callback' })
  })
  const j = await r.json().catch(() => ({}))
  if (!j.access_token) return refus('GitHub n\'a pas donné de jeton (code expiré ?). Réessaie.', 502)
  return new Response(null, { status: 302, headers: {
    Location: retour.split('#')[0] + '#gh=' + j.access_token,
    'Set-Cookie': COOKIE + '=; Path=/api/github; Max-Age=0; HttpOnly; Secure; SameSite=Lax',
    'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'
  } })
}

// ===== « Se déconnecter de tous les appareils » =====
// Demande à GitHub d'annuler TOUTES les connexions de ce site pour ce compte (tous les jetons, sur tous les appareils).
// Il faut le secret de l'application : c'est pour ça que ça passe par ici et pas par le navigateur.
async function deconnexionPartout(request, env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return refus('La connexion GitHub n\'est pas encore réglée.', 500)
  const m = /^Bearer\s+([\w.-]{10,200})$/.exec(request.headers.get('Authorization') || '')
  if (!m) return json({ erreur: 'connexion', message: 'Connexion GitHub expirée.' }, 401)
  const r = await fetch('https://api.github.com/applications/' + env.GITHUB_CLIENT_ID + '/grant', {
    method: 'DELETE',
    headers: { Authorization: 'Basic ' + btoa(env.GITHUB_CLIENT_ID + ':' + env.GITHUB_CLIENT_SECRET), Accept: 'application/vnd.github+json', 'User-Agent': 'outil-de-codage', 'Content-Type': 'application/json' },
    body: JSON.stringify({ access_token: m[1] })
  })
  if (r.status === 204 || r.status === 404) return json({ ok: true })
  return json({ erreur: 'github', message: 'GitHub n\'a pas pu couper les connexions (' + r.status + '). Réessaie dans un moment.' }, 502)
}

// ===== Boîtes par compte GitHub : clés d'IA et progression =====
// Le navigateur envoie son jeton GitHub ; on demande à GitHub « qui est-ce ? » et on n'ouvre QUE les boîtes de ce compte
// (rangées sous son numéro de compte, qui ne change jamais). Chaque compte a sa propre clé de chiffrement (AES-256-GCM),
// fabriquée à partir de CLE_CHIFFREMENT et du numéro du compte : lire une boîte ne permet pas de lire les autres.
// Une boîte est ÉCRASÉE à chaque enregistrement (pas d'historique).
const SORTES = {
  cles: { nom: id => 'compte:' + id, max: 8192, parHeure: 10, quoi: 'clés', conflit: false },
  parcours: { nom: id => 'parcours:' + id, max: 131072, parHeure: 30, quoi: 'parcours', conflit: true }
}

function json(o, status) {
  return new Response(JSON.stringify(o), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
}

async function compteGitHub(request) {
  const m = /^Bearer\s+([\w.-]{10,200})$/.exec(request.headers.get('Authorization') || '')
  if (!m) return null
  const r = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + m[1], Accept: 'application/vnd.github+json', 'User-Agent': 'outil-de-codage' } })
  // 401 = jeton vraiment refusé (déconnecté de partout, accès retiré) ; autre souci de GitHub = panne passagère (pas une déconnexion)
  if (r.status === 401) return null
  if (!r.ok) throw new Error('github ' + r.status)
  const u = await r.json().catch(() => null)
  return u && Number.isInteger(u.id) ? { id: u.id, login: String(u.login || '') } : null
}

async function cleDuCompte(env, id) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.CLE_CHIFFREMENT), 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('outil-de-codage/cles-ia'), info: new TextEncoder().encode('compte:' + id) },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s) }
const deB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))
async function ouvrir(env, id, nom, boite) {
  const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: deB64(boite.iv), additionalData: new TextEncoder().encode(nom) }, await cleDuCompte(env, id), deB64(boite.ct))
  return JSON.parse(new TextDecoder().decode(clair))
}

async function boiteDuCompte(request, env, sorte) {
  const S = SORTES[sorte]
  if (!env.CLES || !env.CLE_CHIFFREMENT || String(env.CLE_CHIFFREMENT).length < 32)
    return json({ erreur: 'pas-regle', message: 'La sauvegarde (' + S.quoi + ') n\'est pas encore activée sur ce site.' }, 503)
  const u = await compteGitHub(request)
  if (!u) return json({ erreur: 'connexion', message: 'Connexion GitHub expirée : reconnecte-toi.' }, 401)
  const nom = S.nom(u.id)
  const boite = await env.CLES.get(nom, 'json')
  const lire = async () => { try { return await ouvrir(env, u.id, nom, boite) } catch (e) { return undefined } }
  if (request.method === 'GET') {
    if (!boite || !boite.ct) return json({ vide: true, login: u.login })
    const data = await lire()
    if (data === undefined) return json({ erreur: 'illisible', message: 'Ce qui est gardé sur le site n\'est plus lisible (la clé de chiffrement a changé). Enregistre à nouveau.', login: u.login }, 409)
    return json({ data, ts: boite.ts, cree: boite.cree || boite.ts, login: u.login })
  }
  if (request.method === 'DELETE') {
    await env.CLES.delete(nom)
    return json({ ok: true })
  }
  if (request.method === 'PUT') {
    const texte = await request.text()
    if (new TextEncoder().encode(texte).length > S.max) return json({ erreur: 'trop-gros', message: 'Trop de données (' + Math.round(S.max / 1024) + ' Ko maximum).' }, 413)
    let o
    try { o = JSON.parse(texte) } catch (e) { o = null }
    if (!o || typeof o.data !== 'object' || o.data === null || Array.isArray(o.data)) return json({ erreur: 'format', message: 'Format refusé.' }, 400)
    // un autre appareil a enregistré entre-temps : on renvoie sa version, le navigateur fusionne et renvoie
    if (S.conflit && boite && boite.ct && o.base !== boite.ts) {
      const data = await lire()
      if (data !== undefined) return json({ erreur: 'conflit', data, ts: boite.ts, login: u.login }, 409)
    }
    const maintenant = Date.now()
    const recents = (boite && Array.isArray(boite.w) ? boite.w : []).filter(t => maintenant - t < 3600e3)
    if (recents.length >= S.parHeure) return json({ erreur: 'trop-souvent', message: 'Trop d\'enregistrements en une heure : réessaie plus tard.' }, 429)
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(nom) }, await cleDuCompte(env, u.id), new TextEncoder().encode(JSON.stringify(o.data))))
    const cree = (boite && (boite.cree || boite.ts)) || maintenant
    await env.CLES.put(nom, JSON.stringify({ iv: b64(iv), ct: b64(ct), ts: maintenant, cree, w: recents.concat(maintenant) }))
    return json({ ok: true, ts: maintenant, cree, login: u.login })
  }
  return refus('Méthode refusée', 405)
}

export default {
  async fetch(request, env) {
    const p = new URL(request.url).pathname
    if (p === '/api/github/login' && request.method === 'GET') return login(request, env)
    if (p === '/api/github/callback' && request.method === 'GET') return callback(request, env)
    if (p === '/api/github/deconnexion' && request.method === 'POST') return deconnexionPartout(request, env).catch(() => json({ erreur: 'panne', message: 'Le site n\'a pas pu répondre.' }, 500))
    if (p === '/api/cles' || p === '/api/parcours') return boiteDuCompte(request, env, p === '/api/cles' ? 'cles' : 'parcours').catch(() => json({ erreur: 'panne', message: 'Le site n\'a pas pu répondre. Réessaie dans un moment.' }, 500))
    if (p.startsWith('/api/')) return refus('Adresse inconnue', 404)
    return avecSecurite(await env.ASSETS.fetch(request))
  }
}

// Règles de sécurité envoyées au navigateur avec chaque fichier du site :
// - nosniff : un fichier est lu seulement comme ce qu'il est (une image n'est jamais exécutée comme du code) ;
// - Referrer-Policy : quand on clique un lien vers un autre site, il ne reçoit que l'adresse du site, pas la page exacte.
function avecSecurite(r) {
  const h = new Headers(r.headers)
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h })
}
