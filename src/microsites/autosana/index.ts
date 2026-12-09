/**
 * autosana.tgmlabs.co: password-protected KPIs and Marketing dashboards.
 *
 * The pages are static HTML (kpis.html, marketing.html). Their numbers are
 * NOT in this repo: /data/<name>.csv is read at request time from a private
 * GitHub repo that a daily job keeps current, so nothing private ships here.
 *
 * Secrets (set with `wrangler secret put`):
 *   AUTOSANA_DASHBOARD_PASSWORD  password viewers type on the login screen
 *   AUTOSANA_GITHUB_TOKEN        fine-grained token, read-only "Contents"
 *                                access to AUTOSANA_DATA_REPO only
 * Optional var: AUTOSANA_DATA_REPO (default hamidteghra/autosana-dashboard)
 */
import kpis from './kpis.html?raw'
import marketing from './marketing.html?raw'

export const AUTOSANA_HOST = 'autosana.tgmlabs.co'

const PAGES: Partial<Record<string, string>> = {
  '/kpis': kpis,
  '/marketing': marketing,
}
const DATA_FILES = new Set([
  'daily',
  'devices',
  'countries',
  'hourly',
  'search_terms',
  'landing_pages',
  'ga4_ads_pages',
  'ga4_channels',
  'mkt_daily',
  'mkt_blog_daily',
])
const COOKIE = 'az_auth'
const NO_INDEX = 'noindex, nofollow'

type Env = Partial<
  Record<
    | 'AUTOSANA_DASHBOARD_PASSWORD'
    | 'AUTOSANA_GITHUB_TOKEN'
    | 'AUTOSANA_DATA_REPO',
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
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Autosana metrics</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:Inter,system-ui,sans-serif;background:light-dark(#fbfaf7,#17171a);color:light-dark(#1d1d1f,#ececec)}
form{display:grid;gap:12px;width:min(320px,90vw)}h1{font-size:20px;margin:0 0 4px}input,button{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid light-dark(#d6d2c8,#3a3a40);background:light-dark(#fff,#212126);color:inherit}
button{background:light-dark(#1d1d1f,#ececec);color:light-dark(#fff,#17171a);cursor:pointer;border:0}.e{color:#dc2626;font-size:14px;margin:0}</style></head>
<body><form method="post" action="/login"><h1>Autosana metrics</h1>${error ? '<p class="e">Wrong password.</p>' : ''}<input type="password" name="password" placeholder="Password" autofocus required><button>Open dashboard</button></form></body></html>`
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
  const repo = env.AUTOSANA_DATA_REPO || 'hamidteghra/autosana-dashboard'
  const token = env.AUTOSANA_GITHUB_TOKEN
  if (!token) return new Response('Data source not configured', { status: 500 })
  const upstream = await fetch(
    `https://api.github.com/repos/${repo}/contents/data/${name}.csv`,
    {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github.raw',
        'user-agent': 'autosana-dashboard-worker',
      },
      cf: { cacheTtl: 300, cacheEverything: true },
    } as RequestInit,
  )
  if (!upstream.ok) {
    return new Response('Could not load data', { status: 502 })
  }
  return new Response(upstream.body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-robots-tag': NO_INDEX,
    },
  })
}

export async function serveAutosana(
  request: Request,
  env: Env,
): Promise<Response | undefined> {
  const url = new URL(request.url)
  if (url.hostname.toLowerCase() !== AUTOSANA_HOST) return undefined

  const password = env.AUTOSANA_DASHBOARD_PASSWORD
  if (!password)
    return new Response('Dashboard not configured', { status: 500 })
  const token = await sha256(`autosana-dash:${password}`)

  if (url.pathname === '/login' && request.method === 'POST') {
    const form = await request.formData()
    const given = await sha256(
      `autosana-dash:${String(form.get('password') ?? '')}`,
    )
    if (!timingSafeEqual(given, token)) return loginPage(true)
    return new Response(null, {
      status: 303,
      headers: {
        location: '/kpis',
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
    return Response.redirect(`https://${AUTOSANA_HOST}/kpis`, 302)
  }
  const page = PAGES[url.pathname.replace(/\.html$/, '')]
  if (page !== undefined) {
    return new Response(page, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-robots-tag': NO_INDEX,
      },
    })
  }
  const m = /^\/data\/([a-z0-9_]+)\.csv$/.exec(url.pathname)
  if (m && DATA_FILES.has(m[1])) return fetchData(m[1], env)
  return new Response('Not found', { status: 404 })
}
