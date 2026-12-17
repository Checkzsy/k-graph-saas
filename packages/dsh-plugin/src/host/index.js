import { KGraphConfigStore } from './config-store.js';
import { KGraphClient } from './client.js';
import { registerKGraphTools } from './tools.js';
import { registerKGraphWebRoutes } from './web-routes.js';

export const name = 'k-graph-saas';

/**
 * Host entry point for `@k-graph-saas/dsh-plugin`.
 *
 * Uses optional `ctx.inject(...)` scopes so the same bundle runs cleanly across
 * `dsh web`, `dsh desktop`, `dsh headless`, and `dsh sdk`:
 * - When `ctx.tools` is present: registers 13 native k-graph-saas Agent tools.
 * - When `ctx.webServer` is present: mounts the authenticated `/api/kgraph` BFF proxy
 *   consumed by the browser UI plugin (`./client`).
 */
export function apply(ctx, config = {}) {
  const configStore = new KGraphConfigStore(config);
  const client = new KGraphClient(configStore);

  ctx.inject(['tools'], (scope) => {
    registerKGraphTools(scope, client);
  });

  ctx.inject(['webServer'], (scope) => {
    registerKGraphWebRoutes(scope, configStore, client);
  });
}

export { KGraphConfigStore } from './config-store.js';
export { KGraphClient, KGraphHttpError } from './client.js';
export { createKGraphTools, registerKGraphTools } from './tools.js';
export { createKGraphWebHandler, registerKGraphWebRoutes, resolveAllowedUpstreamPath, KGRAPH_ROUTE_PREFIX } from './web-routes.js';
