/**
 * Worker entry. Same as `@tanstack/react-start/server-entry`, except it parks
 * the execution context in an AsyncLocalStorage first so server functions can
 * schedule background work with `waitUntil` (see `server/execution-context.ts`).
 * The handler itself only takes the request — env reaches server functions
 * through `cloudflare:workers`.
 */
import {
  createStartHandler,
  defaultStreamHandler,
} from '@tanstack/react-start/server'
import { serveMicrosite } from './microsites'
import { serveAutosana } from './microsites/autosana'
import { serveCruva } from './microsites/cruva'
import { executionContextStore } from './server/execution-context'
import type { ExecutionContextLike } from './server/execution-context'

const handler = createStartHandler(defaultStreamHandler)

export default {
  async fetch(
    request: Request,
    env: Record<string, string | undefined>,
    ctx: ExecutionContextLike | undefined,
  ) {
    const autosana = await serveAutosana(request, env)
    if (autosana) return autosana
    const cruva = await serveCruva(request, env)
    if (cruva) return cruva
    const microsite = serveMicrosite(request)
    if (microsite) return microsite
    if (typeof ctx?.waitUntil !== 'function') return handler(request)
    return executionContextStore.run(ctx, () => handler(request))
  },
}
