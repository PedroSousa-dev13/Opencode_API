/**
 * kaggle.js — Kaggle Jupyter-proxy URL handling.
 *
 * A Kaggle notebook proxy link looks like:
 *   https://kkb-production.jupyter-proxy.kaggle.net/k/<id>/<token>/proxy
 *
 * The OpenAI-compatible API is served on port 8080 of the notebook, reachable
 * through the proxy at `<link>/proxy/8080/v1`. Using the raw link alone makes
 * the client hit `/proxy/chat/completions` and get a 404, so the suffix is
 * always (re-)applied here.
 */

const SUFFIX = '/proxy/8080/v1';
const ALREADY_COMPLETE = /\/proxy\/(proxy\/)?8080\/v1$/;

/**
 * Normalize a user-provided Kaggle link into the provider baseURL.
 * Idempotent: a value that already ends in the 8080/v1 proxy suffix is kept.
 */
export function normalizeKaggleBaseURL(link) {
  if (typeof link !== 'string') throw new TypeError('link must be a string');
  const trimmed = link.trim();
  if (!trimmed) throw new Error('Kaggle link is empty');
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Kaggle link is not a valid URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Kaggle link must be http(s)');
  }
  let base = trimmed.replace(/\/+$/, '');
  if (ALREADY_COMPLETE.test(base)) return base;
  return base + SUFFIX;
}

/** True when a baseURL points at a Kaggle Jupyter proxy. */
export function isKaggleBaseURL(baseURL) {
  return typeof baseURL === 'string' && baseURL.includes('jupyter-proxy.kaggle.net');
}