import { KGraphHttpError } from './client.js';
import { normalizeBaseUrl } from './config-store.js';

export const KGRAPH_ROUTE_PREFIX = '/api/kgraph';
const MAX_BODY_BYTES = 256 * 1024;

/**
 * Strict allowlist of upstream k-graph-saas API path prefixes accessible through the
 * dsh Host BFF proxy. Prevents arbitrary SSRF / path-escape calls from browser clients.
 */
const ALLOWED_UPSTREAM_PREFIXES = [
  '/graph/',
  '/knowledge/research',
  '/v1/knowledge/tools/',
  '/system/ready',
  '/system/health',
];

/**
 * Read-only POST endpoints permitted for non-owner authenticated peers;
 * all state-mutating POST/PUT/DELETE operations require owner access.
 */
const READONLY_POST_PATHS = new Set([
  '/graph/dual-retrieve',
  '/graph/explain',
  '/graph/path-report',
  '/v1/knowledge/tools/query_kb',
]);

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readBoundedBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.byteLength;
    if (size > MAX_BODY_BYTES) {
      req.resume();
      return null;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

function isOwnerPeer(peer) {
  return peer?.principal?.kind === 'owner';
}

/**
 * Validate and resolve the upstream path under `/api/...` from the suffix after `/api/kgraph`.
 * Rejects traversal, double slashes, encoded dots, or non-allowlisted prefixes.
 */
export function resolveAllowedUpstreamPath(subPath) {
  if (!subPath || !subPath.startsWith('/')) return null;
  let decoded;
  try {
    decoded = decodeURIComponent(subPath);
  } catch {
    return null;
  }
  // Reject double-encoding (%252e%252e), traversal, backslashes, NULs, or empty segments
  if (
    decoded.includes('%')
    || decoded.includes('..')
    || decoded.includes('\\')
    || decoded.includes('\0')
    || decoded.includes('//')
  ) {
    return null;
  }
  const permitted = ALLOWED_UPSTREAM_PREFIXES.some((prefix) => {
    if (prefix.endsWith('/')) {
      return decoded.startsWith(prefix);
    }
    return decoded === prefix || decoded.startsWith(`${prefix}/`);
  });
  if (!permitted) return null;
  return `/api${subPath}`;
}

/**
 * Create the HTTP request handler mounted at `/api/kgraph` on `ctx.webServer`.
 */
export function createKGraphWebHandler(configStore, client) {
  return async function handleKGraphRequest(req, res, peer) {
    if (!peer) {
      sendJson(res, 401, { code: 'unauthorized', message: 'Authentication required' });
      return;
    }

    const rawUrl = req.url || '/';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname;
    if (!pathname.startsWith(KGRAPH_ROUTE_PREFIX)) {
      sendJson(res, 404, { code: 'not-found', message: 'Route not found' });
      return;
    }

    const subPath = pathname.slice(KGRAPH_ROUTE_PREFIX.length) || '/';
    const method = (req.method || 'GET').toUpperCase();

    try {
      // 1. Safe config read/update (credentials never returned in clear)
      if (subPath === '/_config') {
        if (method === 'GET') {
          sendJson(res, 200, configStore.getPublicSnapshot());
          return;
        }
        if (method === 'POST' || method === 'PUT') {
          if (!isOwnerPeer(peer)) {
            sendJson(res, 403, { code: 'forbidden', message: 'Owner access required to update k-graph-saas settings' });
            return;
          }
          const raw = await readBoundedBody(req);
          if (raw === null) {
            sendJson(res, 413, { code: 'payload-too-large', message: 'Request body exceeds 256 KiB' });
            return;
          }
          let body;
          try {
            body = raw ? JSON.parse(raw) : {};
          } catch {
            sendJson(res, 400, { code: 'bad-request', message: 'Invalid JSON body' });
            return;
          }
          const updated = configStore.update(body);
          sendJson(res, 200, updated);
          return;
        }
        res.statusCode = 405;
        res.setHeader('allow', 'GET, POST, PUT');
        res.end();
        return;
      }

      // 2. Owner password login exchange -> stores JWT on Host, returns redacted snapshot
      if (subPath === '/_login') {
        if (method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('allow', 'POST');
          res.end();
          return;
        }
        if (!isOwnerPeer(peer)) {
          sendJson(res, 403, { code: 'forbidden', message: 'Owner access required to sign in' });
          return;
        }
        const raw = await readBoundedBody(req);
        if (raw === null) {
          sendJson(res, 413, { code: 'payload-too-large', message: 'Request body exceeds 256 KiB' });
          return;
        }
        let body;
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          sendJson(res, 400, { code: 'bad-request', message: 'Invalid JSON body' });
          return;
        }
        if (!body.username || !body.password) {
          sendJson(res, 400, { code: 'bad-request', message: 'username and password are required' });
          return;
        }
        const normalizedBase = body.baseUrl ? normalizeBaseUrl(body.baseUrl) : undefined;
        const snapshot = await client.loginWithPassword(body.username, body.password, normalizedBase);
        sendJson(res, 200, snapshot);
        return;
      }

      // 3. Backend readiness probe
      if (subPath === '/_health') {
        if (method !== 'GET') {
          res.statusCode = 405;
          res.setHeader('allow', 'GET');
          res.end();
          return;
        }
        const health = await client.checkHealth();
        sendJson(res, 200, { ...health, config: configStore.getPublicSnapshot() });
        return;
      }

      // 4. Allowlisted proxy pass-through to k-graph-saas /api/*
      const upstreamPath = resolveAllowedUpstreamPath(subPath);
      if (!upstreamPath) {
        sendJson(res, 403, { code: 'forbidden-path', message: `Upstream path is not permitted: ${subPath}` });
        return;
      }

      const isMutating = method !== 'GET' && method !== 'HEAD' && !(method === 'POST' && READONLY_POST_PATHS.has(subPath));
      if (isMutating && !isOwnerPeer(peer)) {
        sendJson(res, 403, { code: 'forbidden', message: 'Owner access required for state-mutating k-graph-saas operations' });
        return;
      }

      const query = Object.fromEntries(parsedUrl.searchParams.entries());
      let body = undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        const raw = await readBoundedBody(req);
        if (raw === null) {
          sendJson(res, 413, { code: 'payload-too-large', message: 'Request body exceeds 256 KiB' });
          return;
        }
        if (raw) {
          body = raw;
        }
      }

      const forwardHeaders = {};
      if (req.headers['content-type']) {
        forwardHeaders['content-type'] = String(req.headers['content-type']);
      }
      if (req.headers.accept) {
        forwardHeaders.accept = String(req.headers.accept);
      }

      const upstream = await client.request(upstreamPath, {
        method,
        query,
        headers: forwardHeaders,
        body,
      });

      res.statusCode = upstream.status;
      res.setHeader('content-type', upstream.contentType || 'application/json; charset=utf-8');
      if (upstream.contentDisposition) {
        res.setHeader('content-disposition', upstream.contentDisposition);
      }
      res.setHeader('cache-control', 'no-store');
      res.setHeader('x-content-type-options', 'nosniff');
      res.end(upstream.rawText);
    } catch (error) {
      if (error instanceof KGraphHttpError) {
        sendJson(res, error.status, {
          code: 'upstream-error',
          status: error.status,
          message: error.message,
          detail: error.body,
        });
        return;
      }
      sendJson(res, 400, {
        code: 'bad-request',
        message: error?.message || 'Unexpected k-graph-saas proxy error',
      });
    }
  };
}

/**
 * Mount the `/api/kgraph` BFF prefix route on `ctx.webServer`.
 */
export function registerKGraphWebRoutes(ctx, configStore, client) {
  const handler = createKGraphWebHandler(configStore, client);
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        auth: 'required',
        path: KGRAPH_ROUTE_PREFIX,
        handler,
      }),
    `k-graph-saas: web route ${KGRAPH_ROUTE_PREFIX}`,
  );
}
