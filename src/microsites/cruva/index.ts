/**
 * cruva.tgmlabs.co: password-protected Cruva hub (AI search visibility,
 * BOFU query map, knowledge base).
 *
 * The page is static HTML (hub.html). Its data is NOT in this repo:
 * /data/hub.json is read at request time from a private GitHub repo that the
 * twice-weekly AI-visibility run keeps current, so nothing private ships here.
 *
 * Secrets (set with `wrangler secret put`):
 *   CRUVA_DASHBOARD_PASSWORD  password viewers type on the login screen
 *   CRUVA_GITHUB_TOKEN        fine-grained token, read-only "Contents"
 *                             access to CRUVA_DATA_REPO only
 * Optional var: CRUVA_DATA_REPO (default hamidteghra/cruva-dashboard)
 */
import hub from './hub.html?raw'

export const CRUVA_HOST = 'cruva.tgmlabs.co'

const DATA_FILES = new Set(['hub'])
const COOKIE = 'cv_auth'
const NO_INDEX = 'noindex, nofollow'

type Env = Partial<
  Record<
    'CRUVA_DASHBOARD_PASSWORD' | 'CRUVA_GITHUB_TOKEN' | 'CRUVA_DATA_REPO',
    string
  >
>

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  )
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function loginPage(error: boolean): Response {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Cruva Hub</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Inter,system-ui,sans-serif;background:#f6f7f9;color:#0f172a}
form{display:grid;gap:12px;width:min(320px,90vw)}h1{font-size:20px;margin:0 0 4px}input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #e5e7eb;background:#fff;color:inherit}
button{background:#0b1220;color:#fff;cursor:pointer;border:0}.e{color:#dc2626;font-size:14px;margin:0}</style></head>
<body><form method="post" action="/login"><h1>Cruva Hub</h1>${error ? '<p class="e">Wrong password.</p>' : ''}<input type="password" name="password" placeholder="Password" autofocus required><button>Open hub</button></form></body></html>`
  return new Response(html, {
    status: 401,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-robots-tag': NO_INDEX,
    },
  })
}

async function fetchData(name: string, env: Env): Promise<Response> {
  const repo = env.CRUVA_DATA_REPO || 'hamidteghra/cruva-dashboard'
  const token = env.CRUVA_GITHUB_TOKEN
  if (!token) return new Response('Data source not configured', { status: 500 })
  const upstream = await fetch(
    `https://api.github.com/repos/${repo}/contents/data/${name}.json`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github.raw',
        'user-agent': 'cruva-hub-worker',
      },
      cf: { cacheTtl: 300, cacheEverything: true },
    } as RequestInit,
  )
  if (!upstream.ok) {
    return new Response('Could not load data', { status: 502 })
  }
  return new Response(upstream.body, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-robots-tag': NO_INDEX,
    },
  })
}

export async function serveCruva(
  request: Request,
  env: Env,
): Promise<Response | undefined> {
  const url = new URL(request.url)
  if (url.hostname.toLowerCase() !== CRUVA_HOST) return undefined

  const password = env.CRUVA_DASHBOARD_PASSWORD
  if (!password) return new Response('Hub not configured', { status: 500 })
  const token = await sha256(`cruva-hub:${password}`)

  if (url.pathname === '/login' && request.method === 'POST') {
    const form = await request.formData()
    const given = await sha256(
      `cruva-hub:${String(form.get('password') ?? '')}`,
    )
    if (!timingSafeEqual(given, token)) return loginPage(true)
    return new Response(null, {
      status: 303,
      headers: {
        location: '/',
        'set-cookie': `${COOKIE}=${token}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`,
      },
    })
  }

  const cookies = (request.headers.get('cookie') ?? '').split(/;\s*/)
  const authed = cookies.some((c) => {
    const [k, v = ''] = c.split('=')
    return k === COOKIE && timingSafeEqual(v, token)
  })
  if (!authed) return loginPage(false)

  if (url.pathname === '/' || url.pathname === '/index.html') {
    return new Response(hub, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': NO_INDEX,
      },
    })
  }
  const m = /^\/data\/([a-z0-9_]+)\.json$/.exec(url.pathname)
  if (m && DATA_FILES.has(m[1])) return fetchData(m[1], env)
  return new Response('Not found', { status: 404 })
}
