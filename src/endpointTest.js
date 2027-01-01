/**
 * endpointTest.js — connectivity test / model discovery for a provider.
 *
 * Calls GET <baseURL>/models and reports status, latency and model ids.
 * API keys are resolved here ({env:VAR} -> process.env.VAR) and never
 * returned in responses.
 */

import { AppError } from './configStore.js';

const ENV_RE = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;

/** Resolve an API key value: inline string or {env:VAR} placeholder. */
export function resolveApiKey(raw) {
  if (typeof raw !== 'string' || raw === '') return { value: '', varName: null };
  const m = ENV_RE.exec(raw);
  if (m) return { value: process.env[m[1]] || '', varName: m[1] };
  return { value: raw, varName: null };
}

function extractModels(parsed) {
  const ids = [];
  const push = (m) => {
    if (m && typeof m === 'object' && typeof m.id === 'string') ids.push(m.id);
    else if (typeof m === 'string') ids.push(m);
  };
  if (Array.isArray(parsed)) {
    parsed.forEach(push);
  } else if (parsed && Array.isArray(parsed.data)) {
    parsed.data.forEach(push);
  } else if (parsed && Array.isArray(parsed.models)) {
    parsed.models.forEach(push);
  }
  return ids;
}

/**
 * Test an endpoint. Returns a result object (never throws for network errors).
 * @param {{baseURL:string, apiKey?:string, headers?:Record<string,string>}} target
 * @param {{timeoutMs?:number}} opts
 */
export async function testEndpoint(target, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 10000;
  if (!target || typeof target.baseURL !== 'string' || target.baseURL.trim() === '') {
    throw new AppError(400, 'baseURL is required');
  }
  let base;
  try {
    base = new URL(target.baseURL.trim());
  } catch {
    throw new AppError(400, 'baseURL is not a valid URL');
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new AppError(400, 'baseURL must be http(s)');
  }

  const { value: apiKey } = resolveApiKey(target.apiKey);
  const url = target.baseURL.trim().replace(/\/+$/, '') + '/models';
  const headers = { accept: 'application/json' };
  if (target.headers && typeof target.headers === 'object') {
    for (const [k, v] of Object.entries(target.headers)) {
      if (typeof v === 'string') headers[k.toLowerCase()] = v;
    }
  }
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetch(url, { headers, signal: ctrl.signal });
    const text = await res.text();
    const latencyMs = Date.now() - started;
    let models = [];
    let error = null;
    if (res.ok) {
      try {
        models = extractModels(JSON.parse(text));
      } catch {
        error = 'Response was not valid JSON';
      }
    } else {
      error = text.slice(0, 300).replace(/\s+/g, ' ').trim() || res.statusText || `HTTP ${res.status}`;
    }
    return { ok: res.ok && !error, status: res.status, statusText: res.statusText, latencyMs, models, error };
  } catch (err) {
    const latencyMs = Date.now() - started;
    if (err.name === 'AbortError') {
      return { ok: false, status: 0, statusText: '', latencyMs, models: [], error: `timeout after ${timeoutMs}ms` };
    }
    const code = err.cause && err.cause.code ? err.cause.code : err.message;
    return { ok: false, status: 0, statusText: '', latencyMs, models: [], error: String(code) };
  } finally {
    clearTimeout(timer);
  }
}