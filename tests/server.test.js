import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../src/server.js';

test('provider detail returns the real key without injecting synthetic fields', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-test-'));
  const file = path.join(dir, 'opencode.jsonc');
  fs.writeFileSync(
    file,
    `{\n  "providers": {\n    "p1": {\n      "name": "P1",\n      "package": "pkg",\n      "settings": {\n        "baseURL": "https://example.test/v1",\n        "apiKey": "sk-secret"\n      }\n    }\n  }\n}\n`,
    'utf8'
  );
  process.env.OPENCODE_CHANGE_CONFIG = file;
  const { server, port } = await startServer({ port: 0 });
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/providers/p1`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.provider.settings.apiKey, 'sk-secret');
    assert.equal('apiKeyMasked' in data.provider.settings, false);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    delete process.env.OPENCODE_CHANGE_CONFIG;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
