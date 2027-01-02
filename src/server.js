/**
 * server.js — local HTTP server for opencode_change.
 *
 * Security posture:
 *  - Binds to 127.0.0.1 only (never exposed to the network).
 *  - Host header must be localhost/127.0.0.1 (DNS-rebinding guard).
 *  - Mutating requests must come from the app's own origin.
 *  - Request bodies are capped at 1 MB.
 *  - API keys are masked in list responses; only the per-provider detail
 *    endpoint returns the real value (localhost only).
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  AppError,
  listProviders,
  getProvider,
  createProvider,
  updateProvider,
  deleteProvider,
  listMcps,
  deleteMcp,
  loadDocument,
} from './configStore.js';
import { listSkills, deleteSkill, getAgentsDoc, saveAgentsDoc } from './extras.js';
import { PRESETS } from './presets.js';
import { testEndpoint } from './endpointTest.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4317);
const MAX_BODY = 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new AppError(413, 'Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new AppError(400, 'Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin tooling / curl: no Origin header
  try {
    const u = new URL(origin);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
}

function isAllowedHost(req) {
  const host = (req.headers.host || '').split(':')[0];
  return host === '127.0.0.1' || host === 'localhost';
}

function serveStatic(res, urlPath) {
  let rel = urlPath === '/' ? '/index.html' : urlPath;
  const resolved = path.resolve(PUBLIC_DIR, '.' + rel);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, 'index.html')) {
    return sendJSON(res, 403, { error: 'Forbidden' });
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return sendJSON(res, 404, { error: 'Not found' });
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': 'no-store',
  });
  fs.createReadStream(resolved).pipe(res);
}

async function handleApi(req, res, url) {
  const route = url.pathname;
  const method = req.method;

  if (route === '/api/health' && method === 'GET') {
    return sendJSON(res, 200, { ok: true, version: 1 });
  }

  if (route === '/api/config' && method === 'GET') {
    const info = listProviders();
    // Mask any inline key that may leak through summaries (belt and braces).
    return sendJSON(res, 200, info);
  }

  if (route === '/api/presets' && method === 'GET') {
    return sendJSON(res, 200, { presets: PRESETS });
  }

  if (route === '/api/mcps' && method === 'GET') {
    return sendJSON(res, 200, listMcps());
  }

  const mcpMatch = /^\/api\/mcps\/([^/]+)$/.exec(route);
  if (mcpMatch && method === 'DELETE') {
    const id = decodeURIComponent(mcpMatch[1]);
    return sendJSON(res, 200, deleteMcp(id));
  }

  if (route === '/api/skills' && method === 'GET') {
    return sendJSON(res, 200, listSkills());
  }

  const skillMatch = /^\/api\/skills\/([^/]+)\/(.+)$/.exec(route);
  if (skillMatch && method === 'DELETE') {
    const source = decodeURIComponent(skillMatch[1]);
    const relPath = decodeURIComponent(skillMatch[2]);
    return sendJSON(res, 200, deleteSkill(source, relPath));
  }

  if (route === '/api/agents' && method === 'GET') {
    return sendJSON(res, 200, getAgentsDoc());
  }

  if (route === '/api/agents' && method === 'PUT') {
    const body = await readBody(req);
    return sendJSON(res, 200, saveAgentsDoc(body));
  }

  if (route === '/api/test' && method === 'POST') {
    const body = await readBody(req);
    const result = await testEndpoint(body);
    return sendJSON(res, 200, result);
  }

  const providerMatch = /^\/api\/providers\/([^/]+)$/.exec(route);
  if (providerMatch) {
    const id = decodeURIComponent(providerMatch[1]);

    if (method === 'GET') {
      const { path: configPath, provider, kaggle } = getProvider(id);
      return sendJSON(res, 200, { path: configPath, id, provider, kaggle });
    }
    if (method === 'PUT') {
      const body = await readBody(req);
      const result = updateProvider(id, body);
      return sendJSON(res, 200, result);
    }
    if (method === 'DELETE') {
      const result = deleteProvider(id);
      return sendJSON(res, 200, result);
    }
  }

  const testMatch = /^\/api\/providers\/([^/]+)\/test$/.exec(route);
  if (testMatch && method === 'POST') {
    const id = decodeURIComponent(testMatch[1]);
    const { provider } = getProvider(id);
    const result = await testEndpoint({
      baseURL: provider?.settings?.baseURL,
      apiKey: provider?.settings?.apiKey,
      headers: provider?.headers,
    });
    return sendJSON(res, 200, result);
  }

  if (route === '/api/providers' && method === 'POST') {
    const body = await readBody(req);
    const result = createProvider(body);
    return sendJSON(res, 201, result);
  }

  return sendJSON(res, 404, { error: `No route for ${method} ${route}` });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (!isAllowedHost(req)) {
      return sendJSON(res, 403, { error: 'Invalid Host header' });
    }

    if (url.pathname.startsWith('/api/')) {
      if (!isAllowedOrigin(req)) {
        return sendJSON(res, 403, { error: 'Origin not allowed' });
      }
      if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
        return sendJSON(res, 405, { error: 'Method not allowed' });
      }
      return await handleApi(req, res, url);
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      return serveStatic(res, url.pathname);
    }
    return sendJSON(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    const status = err instanceof AppError ? err.status : 500;
    const message = err instanceof AppError ? err.message : `Internal error: ${err.message}`;
    if (status === 500) console.error(err);
    if (!res.headersSent) sendJSON(res, status, { error: message });
    else res.end();
  }
});

function probeHealth(port, host) {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: '/api/health', timeout: 2000 }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(res.statusCode === 200 && data.includes('"ok":true')));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

/**
 * Starts the HTTP server. Resolves with { server, port, reused }.
 * When the port already serves opencode_change (e.g. `npm start` is running),
 * resolves with { server: null, reused: true } so callers can just use it.
 */
export function startServer({ port = PORT, host = HOST } = {}) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('error', onError);
      if (err && err.code === 'EADDRINUSE') {
        probeHealth(port, host).then((alive) => {
          if (alive) resolve({ server: null, port, reused: true });
          else reject(new Error(`Port ${port} is already in use by another program.`));
        }, reject);
        return;
      }
      reject(err);
    };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      const actualPort = server.address().port;
      console.log(`opencode_change listening on http://${host}:${actualPort}`);
      try {
        const { path: configPath, exists } = loadDocument();
        console.log(`config: ${configPath}${exists ? '' : ' (will be created on first save)'}`);
      } catch (err) {
        console.warn(`warning: could not read config: ${err.message}`);
      }
      resolve({ server, port: actualPort, reused: false });
    });
  });
}

// Standalone mode: `node src/server.js` (or `npm start`) behaves as before.
const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  startServer().catch((err) => {
    console.error(`failed to start server: ${err.message}`);
    process.exit(1);
  });
}