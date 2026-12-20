import { chmodSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const DEFAULT_BASE_URL = 'http://127.0.0.1:5050';
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Validate and normalize an HTTP(S) base URL without path traversal or credentials in URL.
 */
export function normalizeBaseUrl(raw) {
  const input = String(raw || '').trim();
  if (!input) {
    throw new Error('k-graph-saas baseUrl cannot be empty');
  }
  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error(`Invalid k-graph-saas baseUrl: ${input}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('k-graph-saas baseUrl must use http:// or https://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('k-graph-saas baseUrl must not embed credentials');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

/**
 * Mask a secret token/API key for safe display in browser UI responses.
 */
export function maskSecret(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.length <= 16) return '••••••';
  return `${text.slice(0, 6)}••••${text.slice(-4)}`;
}

/**
 * Resolve persisted config path inside DSH_HOME so profile secrets never live in workspace git trees.
 */
export function resolveConfigFilePath(overridePath) {
  if (overridePath) return overridePath;
  const dshHome = process.env.DSH_HOME || join(homedir(), '.dsh');
  return join(dshHome, 'k-graph-saas.json');
}

/**
 * Host-owned config & credential store.
 * Precedence: persisted runtime config > environment variables > plugin Cordis config > defaults.
 */
export class KGraphConfigStore {
  constructor(pluginConfig = {}, options = {}) {
    this.pluginConfig = pluginConfig && typeof pluginConfig === 'object' ? pluginConfig : {};
    this.configFile = resolveConfigFilePath(options.configFile);
    this.env = options.env || process.env;
    this.envOverridesPersisted = Boolean(options.envOverridesPersisted);
    this.persisted = this._readDisk();
  }

  _readDisk() {
    try {
      if (!existsSync(this.configFile)) return {};
      const parsed = JSON.parse(readFileSync(this.configFile, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  _writeDisk(next) {
    mkdirSync(dirname(this.configFile), { recursive: true, mode: 0o700 });
    writeFileSync(this.configFile, `${JSON.stringify(next, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(this.configFile, 0o600);
    } catch {
      // Ignore on filesystems that do not support POSIX chmod.
    }
    this.persisted = next;
  }

  getResolved() {
    const envUrl = String(this.env.KGRAPH_API_URL || '').trim();
    const rawUrl = this.envOverridesPersisted
      ? (envUrl || this.persisted.baseUrl || this.pluginConfig.baseUrl || DEFAULT_BASE_URL)
      : (this.persisted.baseUrl || envUrl || this.pluginConfig.baseUrl || DEFAULT_BASE_URL);
    let baseUrl = DEFAULT_BASE_URL;
    try {
      baseUrl = normalizeBaseUrl(rawUrl);
    } catch {
      baseUrl = DEFAULT_BASE_URL;
    }

    const envApiKey = String(this.env.KGRAPH_API_KEY || '').trim();
    const envToken = String(this.env.KGRAPH_TOKEN || '').trim();
    const hasEnvAuth = Boolean(envApiKey || envToken);
    const hasPersistedAuth = Boolean(this.persisted.apiKey || this.persisted.token);

    let apiKey = '';
    let token = '';
    if (this.envOverridesPersisted && hasEnvAuth) {
      apiKey = envApiKey;
      token = envApiKey ? '' : envToken;
    } else if (hasPersistedAuth) {
      apiKey = String(this.persisted.apiKey || '').trim();
      token = String(this.persisted.token || '').trim();
    } else {
      apiKey = String(envApiKey || this.pluginConfig.apiKey || '').trim();
      token = String(envToken || this.pluginConfig.token || '').trim();
    }

    const rawTimeout = Number(this.persisted.timeoutMs ?? this.pluginConfig.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 1000 && rawTimeout <= 120_000
      ? Math.round(rawTimeout)
      : DEFAULT_TIMEOUT_MS;

    const credential = apiKey || token;
    const authMode = apiKey ? 'api_key' : token ? 'jwt' : 'none';

    return {
      baseUrl,
      apiKey,
      token,
      credential,
      authMode,
      timeoutMs,
      username: String(this.persisted.username || ''),
    };
  }

  /**
   * Public browser-safe snapshot: never leaks raw secrets.
   */
  getPublicSnapshot() {
    const resolved = this.getResolved();
    return {
      baseUrl: resolved.baseUrl,
      authMode: resolved.authMode,
      hasCredentials: Boolean(resolved.credential),
      maskedCredential: maskSecret(resolved.credential),
      username: resolved.username,
      timeoutMs: resolved.timeoutMs,
    };
  }

  /**
   * Persist updated connection settings. Passing empty string for apiKey/token clears it;
   * omitting a field keeps its current stored value.
   */
  update(patch = {}) {
    const next = { ...this.persisted };
    if (patch.baseUrl !== undefined) {
      next.baseUrl = normalizeBaseUrl(patch.baseUrl);
    }
    if (patch.apiKey !== undefined) {
      const cleaned = String(patch.apiKey || '').trim();
      if (cleaned) {
        next.apiKey = cleaned;
        delete next.token;
      } else {
        delete next.apiKey;
      }
    }
    if (patch.token !== undefined) {
      const cleaned = String(patch.token || '').trim();
      if (cleaned) {
        next.token = cleaned;
        delete next.apiKey;
      } else {
        delete next.token;
      }
    }
    if (patch.username !== undefined) {
      next.username = String(patch.username || '').trim();
    }
    if (patch.timeoutMs !== undefined) {
      const t = Number(patch.timeoutMs);
      if (!Number.isFinite(t) || t < 1000 || t > 120_000) {
        throw new Error('timeoutMs must be between 1000 and 120000');
      }
      next.timeoutMs = Math.round(t);
    }
    this._writeDisk(next);
    return this.getPublicSnapshot();
  }
}
