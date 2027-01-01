import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  listProviders,
  getProvider,
  createProvider,
  updateProvider,
  deleteProvider,
  apiKeyKind,
  maskApiKey,
} from '../src/configStore.js';

const ORIGINAL = `{
  // managed by opencode_change tests
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "deepai": {
      "name": "DeepAI",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "https://api.deepai.org/deepai_code",
        "apiKey": "{env:DEEPAI_KEY}"
      },
      "models": {}
    }
  },
  "plugins": []
}`;

function withTempConfig(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-test-'));
  const file = path.join(dir, 'opencode.jsonc');
  fs.writeFileSync(file, ORIGINAL, 'utf8');
  process.env.OPENCODE_CHANGE_CONFIG = file;
  try {
    return fn(file, dir);
  } finally {
    delete process.env.OPENCODE_CHANGE_CONFIG;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function backups(dir) {
  return fs.readdirSync(dir).filter((f) => f.includes('.bak-'));
}

test('apiKeyKind / maskApiKey', () => {
  assert.equal(apiKeyKind('sk-123'), 'inline');
  assert.equal(apiKeyKind('{env:MY_KEY}'), 'env');
  assert.equal(apiKeyKind(''), 'none');
  assert.equal(maskApiKey('{env:MY_KEY}'), '{env:MY_KEY}');
  assert.notEqual(maskApiKey('sk-secret'), 'sk-secret');
});

test('listProviders summarizes and never exposes inline keys', () => {
  withTempConfig(() => {
    const info = listProviders();
    assert.equal(info.providers.length, 1);
    const p = info.providers[0];
    assert.equal(p.id, 'deepai');
    assert.equal(p.apiKeyKind, 'env');
    assert.equal(p.baseURL, 'https://api.deepai.org/deepai_code');
    assert.equal(JSON.stringify(info).includes('DEEPAI'), false);
    assert.deepEqual(info.topKeys, ['$schema', 'plugins']);
  });
});

test('createProvider inserts, preserves comments and writes a backup', () => {
  withTempConfig((file, dir) => {
    const result = createProvider({
      id: 'kaggle',
      name: 'Kaggle 32GB',
      package: '@opencode/ai/providers/openai-compatible',
      kaggleLink: 'https://kkb-production.jupyter-proxy.kaggle.net/k/1/TOKEN/proxy',
      settings: { provider: 'kaggle', apiKey: 'kaggle' },
      headers: { 'Accept-Encoding': 'identity' },
      models: { 'muse-glimmer-1.5': { name: 'Muse Glimmer 1.5', limit: { context: 65536, output: 16384 } } },
    });
    assert.equal(result.id, 'kaggle');
    assert.ok(result.backup && fs.existsSync(result.backup));
    assert.equal(backups(dir).length, 1);

    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /\/\/ managed by opencode_change tests/);
    assert.match(text, /"kaggle": \{/);
    assert.match(text, /https:\/\/kkb-production\.jupyter-proxy\.kaggle\.net\/k\/1\/TOKEN\/proxy\/proxy\/8080\/v1/);

    const full = getProvider('kaggle');
    assert.equal(full.kaggle, true);
    assert.equal(full.provider.settings.apiKey, 'kaggle');
    assert.equal(full.provider.models['muse-glimmer-1.5'].limit.context, 65536);
  });
});

test('createProvider rejects duplicate ids and bad input', () => {
  withTempConfig(() => {
    assert.throws(() => createProvider({ id: 'deepai', name: 'x', package: 'y' }), /already exists/);
    assert.throws(() => createProvider({ id: 'bad id!', name: 'x', package: 'y' }), /id must match/);
    assert.throws(() => createProvider({ id: 'ok', name: '', package: 'y' }), /name is required/);
    assert.throws(
      () => createProvider({ id: 'ok', name: 'x', package: 'y', settings: { apiKey: '{env:BAD-NAME}' } }),
      /malformed \{env:VAR\}/
    );
    assert.doesNotThrow(() =>
      createProvider({ id: 'ok2', name: 'x', package: 'y', settings: { apiKey: '{env:GOOD_NAME}' } })
    );
  });
});

test('updateProvider preserves unknown top-level fields', () => {
  withTempConfig((file) => {
    createProvider({ id: 'demo', name: 'Demo', package: '@opencode/ai/providers/openai-compatible', settings: { baseURL: 'https://a/v1' } });
    const text0 = fs.readFileSync(file, 'utf8');
    // inject an unknown top-level field into the provider
    const patched = text0.replace('"demo": {', '"demo": {\n      "customField": "keep-me",');
    fs.writeFileSync(file, patched, 'utf8');

    updateProvider('demo', { name: 'Demo v2', package: '@opencode/ai/providers/openai-compatible', settings: { baseURL: 'https://b/v1' } });
    const full = getProvider('demo');
    assert.equal(full.provider.name, 'Demo v2');
    assert.equal(full.provider.customField, 'keep-me');
    assert.equal(full.provider.settings.baseURL, 'https://b/v1');
  });
});

test('updateProvider keeps comments, types and key order in untouched subtrees', () => {
  withTempConfig((file) => {
    fs.writeFileSync(
      file,
      `{
  "providers": {
    "p1": {
      "name": "Old",
      // provider comment
      "package": "pkg",
      "settings": {
        // settings comment
        "timeout": 30,
        "baseURL": "https://a/v1",
        "flags": ["a", "b"]
      },
      "headers": { "X-A": "1" },
      "compatibility": { "supportsDeveloperRole": false }
    }
  }
}
`,
      'utf8'
    );
    updateProvider('p1', {
      name: 'New',
      package: 'pkg',
      settings: { flags: ['a', 'b'], timeout: 30, baseURL: 'https://b/v1' },
      headers: { 'X-A': '2' },
      compatibility: null,
    });
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /\/\/ provider comment/);
    assert.match(text, /\/\/ settings comment/);
    assert.equal(text.includes('compatibility'), false);
    const timeoutAt = text.indexOf('"timeout": 30');
    const baseUrlAt = text.indexOf('"baseURL": "https://b/v1"');
    assert.ok(timeoutAt > 0 && baseUrlAt > timeoutAt);
    const full = getProvider('p1');
    assert.equal(full.provider.name, 'New');
    assert.equal(full.provider.settings.timeout, 30);
    assert.deepEqual(full.provider.settings.flags, ['a', 'b']);
    assert.equal(full.provider.headers['X-A'], '2');
  });
});

test('deleteProvider removes the entry and keeps the rest', () => {
  withTempConfig((file, dir) => {
    createProvider({ id: 'temp', name: 'Temp', package: 'p', settings: {} });
    const result = deleteProvider('temp');
    assert.ok(result.backup);
    const text = fs.readFileSync(file, 'utf8');
    assert.equal(text.includes('"temp"'), false);
    assert.match(text, /"deepai"/);
    assert.equal(backups(dir).length >= 2, true);
    assert.equal(fs.readdirSync(dir).some((f) => f.includes('.tmp-')), false);
  });
});

test('kaggleLink normalization is applied on create', () => {
  withTempConfig(() => {
    createProvider({
      id: 'k2',
      name: 'K2',
      package: 'p',
      kaggleLink: 'https://kkb-production.jupyter-proxy.kaggle.net/k/2/TOKEN/proxy/',
      settings: {},
    });
    const full = getProvider('k2');
    assert.equal(full.provider.settings.baseURL, 'https://kkb-production.jupyter-proxy.kaggle.net/k/2/TOKEN/proxy/proxy/8080/v1');
  });
});