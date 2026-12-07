/**
 * Standalone HTML pages served on their own subdomain of tgmlabs.co
 * (e.g. idfc.tgmlabs.co). They bypass the TanStack app entirely: the Worker
 * entry checks the Host header and returns the page as-is.
 *
 * To add one: drop the HTML file in this folder, import it with `?raw`, add
 * the hostname below, and add it to `routes` in wrangler.jsonc so the next
 * deploy attaches it as a custom domain.
 */
import idfc from './idfc.html?raw'

const MICROSITES: Partial<Record<string, string>> = {
  'idfc.tgmlabs.co': idfc,
}

export function serveMicrosite(request: Request): Response | undefined {
  const host = new URL(request.url).hostname.toLowerCase()
  const html = MICROSITES[host]
  if (html === undefined) return undefined

  const { pathname } = new URL(request.url)
  if (pathname !== '/' && pathname !== '/index.html') {
    return Response.redirect(`https://${host}/`, 302)
  }

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
      // Prospect-specific audits: shareable by link, kept out of search.
      'x-robots-tag': 'noindex, nofollow',
    },
  })
}
