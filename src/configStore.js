/**
 * configStore.js — read/write the GLOBAL OpenCode config only.
 *
 * Scope rules (non-negotiable):
 *  - Only `~/.config/opencode/opencode.jsonc` (fallback `opencode.json`) is
 *    ever read or written. Project-level configs are never touched.
 *  - Every write is atomic: timestamped backup of the old file, write to a
 *    temp file, then rename over the target.
 *  - The new text is re-parsed as JSONC before it is written.
 *
 * Set OPENCODE_CHANGE_CONFIG to point at another file (used by the tests).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { JsoncDocument, nodeToValue, setPath, deletePath } from './jsonc.js';
import { normalizeKaggleBaseURL, isKaggleBaseURL } from './kaggle.js';

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
  }
}

/** Home directory used for global OpenCode files (overridable in tests). */
export function resolveHome() {
  return process.env.OPENCODE_CHANGE_HOME || os.homedir();
}

/** Global OpenCode config directory (`~/.config/opencode`). */
export function resolveOpencodeDir() {
  return path.join(resolveHome(), '.config', 'opencode');
}

export function resolveConfigPath() {
  const override = process.env.OPENCODE_CHANGE_CONFIG;
  if (override) {
    return { path: override, exists: fs.existsSync(override) };
  }
  const dir = resolveOpencodeDir();
  const jsonc = path.join(dir, 'opencode.jsonc');
  const json = path.join(dir, 'opencode.json');
  if (fs.existsSync(jsonc)) return { path: jsonc, exists: true };
  if (fs.existsSync(json)) return { path: json, exists: true };
  return { path: jsonc, exists: false };
}

export function loadDocument() {
  const { path: configPath, exists } = resolveConfigPath();
  const text = exists ? fs.readFileSync(configPath, 'utf8') : '{}\n';
  let doc;
  try {
    doc = new JsoncDocument(text);
  } catch (err) {
    throw new AppError(500, `Config file is not valid JSONC: ${err.message}`);
  }
  return { path: configPath, exists, text, doc };
}

// ---------------------------------------------------------------- keys

export function apiKeyKind(value) {
  if (typeof value !== 'string' || value === '') return 'none';
  if (/^\{env:[A-Za-z_][A-Za-z0-9_]*\}$/.test(value)) return 'env';
  return 'inline';
}

export function maskApiKey(value) {
  if (typeof value !== 'string' || value === '') return '';
  if (apiKeyKind(value) === 'env') return value; // just a variable name, not a secret
  return '••••••••';
}

// ------------------------------------------------------------- providers

function providersNode(doc) {
  return doc.getNode(['providers']);
}

export function listProviders() {
  const { path: configPath, exists, doc } = loadDocument();
  const providers = doc.get(['providers']);
  const entries = providers && typeof providers === 'object' ? Object.entries(providers) : [];
  const summaries = entries.map(([id, p]) => {
    const settings = p && typeof p === 'object' ? p.settings || {} : {};
    const models = p && typeof p === 'object' ? p.models || {} : {};
    const headers = p && typeof p === 'object' ? p.headers || {} : {};
    return {
      id,
      name: (p && p.name) || id,
      package: (p && p.package) || '',
      baseURL: typeof settings.baseURL === 'string' ? settings.baseURL : '',
      kaggle: isKaggleBaseURL(settings.baseURL),
      apiKeyKind: apiKeyKind(settings.apiKey),
      modelCount: Object.keys(models).length,
      headerCount: Object.keys(headers).length,
    };
  });
  const data = doc.get([]) || {};
  return {
    path: configPath,
    exists,
    topKeys: Object.keys(data).filter((k) => k !== 'providers'),
    providers: summaries,
  };
}

export function getProvider(id) {
  const { path: configPath, doc } = loadDocument();
  const node = providersNode(doc);
  const entry = node && node.type === 'object' ? node.entries.find((e) => e.key === id) : null;
  if (!entry) throw new AppError(404, `Provider "${id}" not found`);
  const value = nodeToValue(entry.value);
  return { path: configPath, id, provider: value, kaggle: isKaggleBaseURL(value?.settings?.baseURL) };
}

// ----------------------------------------------------------- validation

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function validateProviderBody(body, { requireId = false } = {}) {
  if (!isPlainObject(body)) throw new AppError(400, 'Body must be a JSON object');
  if (requireId) {
    if (typeof body.id !== 'string' || !ID_RE.test(body.id)) {
      throw new AppError(400, 'id must match /^[A-Za-z0-9][A-Za-z0-9_.-]*$/');
    }
  }
  if (typeof body.name !== 'string' || body.name.trim() === '') {
    throw new AppError(400, 'name is required');
  }
  if (typeof body.package !== 'string' || body.package.trim() === '') {
    throw new AppError(400, 'package is required');
  }
  if (body.settings !== undefined) {
    if (!isPlainObject(body.settings)) throw new AppError(400, 'settings must be an object');
    for (const k of ['baseURL', 'apiKey', 'provider']) {
      if (body.settings[k] !== undefined && typeof body.settings[k] !== 'string') {
        throw new AppError(400, `settings.${k} must be a string`);
      }
    }
    const apiKey = body.settings.apiKey;
    if (typeof apiKey === 'string' && apiKey.startsWith('{env:') && !/^\{env:[A-Za-z_][A-Za-z0-9_]*\}$/.test(apiKey)) {
      throw new AppError(400, 'settings.apiKey has a malformed {env:VAR} placeholder');
    }
  }
  if (body.headers !== undefined) {
    if (!isPlainObject(body.headers)) throw new AppError(400, 'headers must be an object');
    for (const [k, v] of Object.entries(body.headers)) {
      if (typeof v !== 'string') throw new AppError(400, `headers.${k} must be a string`);
    }
  }
  if (body.models !== undefined) {
    if (!isPlainObject(body.models)) throw new AppError(400, 'models must be an object');
    for (const [modelId, m] of Object.entries(body.models)) {
      if (!modelId.trim()) throw new AppError(400, 'model id cannot be empty');
      if (!isPlainObject(m)) throw new AppError(400, `models.${modelId} must be an object`);
      if (m.name !== undefined && typeof m.name !== 'string') throw new AppError(400, `models.${modelId}.name must be a string`);
      if (m.limit !== undefined) {
        if (!isPlainObject(m.limit)) throw new AppError(400, `models.${modelId}.limit must be an object`);
        for (const k of ['context', 'output']) {
          if (m.limit[k] !== undefined && !(Number.isInteger(m.limit[k]) && m.limit[k] > 0)) {
            throw new AppError(400, `models.${modelId}.limit.${k} must be a positive integer`);
          }
        }
      }
    }
  }
  if (body.compatibility !== undefined && body.compatibility !== null && !isPlainObject(body.compatibility)) {
    throw new AppError(400, 'compatibility must be an object');
  }
  if (body.kaggleLink !== undefined && typeof body.kaggleLink !== 'string') {
    throw new AppError(400, 'kaggleLink must be a string');
  }
}

/** Apply kaggleLink -> settings.baseURL normalization when present. */
function applyKaggleLink(body) {
  const out = { ...body };
  if (typeof out.kaggleLink === 'string' && out.kaggleLink.trim() !== '') {
    const settings = { ...(out.settings || {}) };
    settings.baseURL = normalizeKaggleBaseURL(out.kaggleLink);
    out.settings = settings;
  }
  delete out.kaggleLink;
  return out;
}

// ----------------------------------------------------------------- CRUD

/** Atomic write: timestamped backup of the old file, temp file, then rename. */
export function saveFileWithBackup(targetPath, newText) {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  let backup = null;
  if (fs.existsSync(targetPath)) {
    backup = `${targetPath}.bak-${Date.now()}`;
    fs.copyFileSync(targetPath, backup);
  }
  const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, newText, 'utf8');
  fs.renameSync(tmp, targetPath);
  return { backup };
}

export function createProvider(body) {
  validateProviderBody(body, { requireId: true });
  const { path: configPath, doc } = loadDocument();
  const existing = doc.getNode(['providers', body.id]);
  if (existing) throw new AppError(409, `Provider "${body.id}" already exists`);

  const payload = applyKaggleLink(body);
  delete payload.id;
  if (payload.compatibility === null) delete payload.compatibility;
  const provider = { ...payload };
  if (provider.settings && !provider.settings.provider) {
    provider.settings.provider = body.id;
  }
  const newText = setPath(doc, ['providers', body.id], provider);
  const { backup } = saveFileWithBackup(configPath, newText);
  return { id: body.id, path: configPath, backup };
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}

/**
 * Apply only the changed leaves of `target` onto `current` in the document,
 * so untouched subtrees keep their comments, formatting and key order.
 */
function syncNode(doc, path, current, target) {
  if (deepEqual(current, target)) return doc;
  if (isPlainObject(current) && isPlainObject(target)) {
    let nextDoc = doc;
    for (const key of Object.keys(current)) {
      if (!Object.prototype.hasOwnProperty.call(target, key)) {
        nextDoc = new JsoncDocument(deletePath(nextDoc, [...path, key]));
      }
    }
    for (const key of Object.keys(target)) {
      if (!Object.prototype.hasOwnProperty.call(current, key)) {
        nextDoc = new JsoncDocument(setPath(nextDoc, [...path, key], target[key]));
      } else {
        nextDoc = syncNode(nextDoc, [...path, key], current[key], target[key]);
      }
    }
    return nextDoc;
  }
  return new JsoncDocument(setPath(doc, path, target));
}

export function updateProvider(id, body) {
  validateProviderBody(body);
  const { path: configPath, doc } = loadDocument();
  const existingNode = doc.getNode(['providers', id]);
  if (!existingNode) throw new AppError(404, `Provider "${id}" not found`);
  const existing = nodeToValue(existingNode);

  const payload = applyKaggleLink(body);
  const next = { ...existing };
  for (const key of ['name', 'package', 'settings', 'headers', 'models', 'compatibility']) {
    if (key in payload) {
      if (payload[key] === null) delete next[key];
      else next[key] = payload[key];
    }
  }
  const nextDoc = syncNode(doc, ['providers', id], existing, next);
  const { backup } = saveFileWithBackup(configPath, nextDoc.text);
  return { id, path: configPath, backup };
}

export function deleteProvider(id) {
  const { path: configPath, doc } = loadDocument();
  const existing = doc.getNode(['providers', id]);
  if (!existing) throw new AppError(404, `Provider "${id}" not found`);
  const newText = deletePath(doc, ['providers', id]);
  const { backup } = saveFileWithBackup(configPath, newText);
  return { id, path: configPath, backup };
}

// ------------------------------------------------------------------- MCPs

export function listMcps() {
  const { path: configPath, exists, doc } = loadDocument();
  const servers = doc.get(['mcp', 'servers']);
  const entries = isPlainObject(servers) ? Object.entries(servers) : [];
  const mcps = entries.map(([id, raw]) => {
    const m = isPlainObject(raw) ? raw : {};
    const type = m.type === 'remote' || m.type === 'local' ? m.type : typeof m.url === 'string' ? 'remote' : 'local';
    const command = Array.isArray(m.command) ? m.command.filter((v) => typeof v === 'string') : [];
    return {
      id,
      type,
      url: typeof m.url === 'string' ? m.url : '',
      command,
      disabled: m.disabled === true,
      envCount: isPlainObject(m.environment) ? Object.keys(m.environment).length : 0,
      headerCount: isPlainObject(m.headers) ? Object.keys(m.headers).length : 0,
      oauth: isPlainObject(m.oauth),
    };
  });
  return { path: configPath, exists, mcps };
}

export function deleteMcp(id) {
  const { path: configPath, doc } = loadDocument();
  const node = doc.getNode(['mcp', 'servers', id]);
  if (!node) throw new AppError(404, `MCP server "${id}" not found`);
  const newText = deletePath(doc, ['mcp', 'servers', id]);
  const { backup } = saveFileWithBackup(configPath, newText);
  return { id, path: configPath, backup };
}