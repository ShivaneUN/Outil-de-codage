// Cloudflare Worker de « Outil de codage » (https://outil-de-codage.juvana.cc)
// - /api/github/login et /api/github/callback : la connexion « Se connecter avec GitHub » de l'Atelier
//   (le secret GitHub reste ici, chez Cloudflare : il n'est jamais envoyé au navigateur) ;
// - tout le reste : les fichiers du site (dossier A-publier), comme avant.
// Secrets à régler dans Cloudflare (Settings > Variables and Secrets) : GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET.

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

export default {
  async fetch(request, env) {
    const p = new URL(request.url).pathname
    if (p === '/api/github/login' && request.method === 'GET') return login(request, env)
    if (p === '/api/github/callback' && request.method === 'GET') return callback(request, env)
    if (p.startsWith('/api/')) return refus('Adresse inconnue', 404)
    return env.ASSETS.fetch(request)
  }
}
