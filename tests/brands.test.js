import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROVIDER_BRANDS, detectBrand } from '../public/brands.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'style.css'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('detects the vendor from endpoint, id, name or package', () => {
  assert.equal(detectBrand({ id: 'nim', baseURL: 'https://integrate.api.nvidia.com/v1' }), 'nvidia');
  assert.equal(detectBrand({ id: 'gem', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai' }), 'google');
  assert.equal(detectBrand({ id: 'g', package: '@ai-sdk/google' }), 'google');
  assert.equal(detectBrand({ id: 'oa', baseURL: 'https://api.openai.com/v1' }), 'openai');
  assert.equal(detectBrand({ id: 'az', baseURL: 'https://demo.openai.azure.com/openai/v1' }), 'azure');
  assert.equal(detectBrand({ id: 'gq', baseURL: 'https://api.groq.com/openai/v1' }), 'groq');
  assert.equal(detectBrand({ id: 'ds', baseURL: 'https://api.deepseek.com/v1' }), 'deepseek');
  assert.equal(detectBrand({ id: 'q', baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1' }), 'qwen');
  assert.equal(detectBrand({ id: 'x', baseURL: 'https://api.x.ai/v1' }), 'xai');
  assert.equal(detectBrand({ id: 'local', name: 'Ollama', baseURL: 'http://localhost:11434/v1' }), 'ollama');
  assert.equal(detectBrand({ id: 'local2', name: 'vLLM', baseURL: 'http://localhost:8000/v1' }), 'vllm');
  assert.equal(detectBrand({ id: 'local3', baseURL: 'http://localhost:1234/v1' }), 'lmstudio');
  assert.equal(detectBrand({ id: 'bedrock', baseURL: 'https://bedrock-runtime.us-east-1.amazonaws.com' }), 'aws');
  assert.equal(detectBrand({ id: 'kg', baseURL: 'https://kkb.jupyter-proxy.kaggle.net/k/1/t/proxy/proxy/8080/v1' }), 'kaggle');
});

test('generic openai-compatible package or name does not trigger OpenAI', () => {
  assert.equal(
    detectBrand({
      id: 'my-gateway',
      name: 'My Gateway',
      package: '@opencode/ai/providers/openai-compatible',
      baseURL: 'https://example.test/v1',
    }),
    null
  );
  assert.equal(
    detectBrand({
      id: 'openai-compatible',
      name: 'OpenAI Compatible',
      package: '@opencode/ai/providers/openai-compatible',
      baseURL: 'https://example.test/v1',
    }),
    null
  );
});

test('every brand has an icon or monogram and a matching tone class', () => {
  assert.ok(Object.keys(PROVIDER_BRANDS).length >= 20);
  for (const [key, brand] of Object.entries(PROVIDER_BRANDS)) {
    assert.ok(brand.icon || brand.letter, `${key} has neither icon nor letter`);
    assert.ok(css.includes(`.pcard-logo.tone-${key}`), `missing CSS tone for ${key}`);
    assert.equal(brand.match instanceof RegExp, true, `${key} match must be a RegExp`);
  }
});

test('app.js imports brand detection and uses it for provider cards', () => {
  assert.match(appJs, /import\s+\{[^}]*detectBrand[^}]*\}\s+from\s+['"]\.\/brands\.js['"]/);
  assert.match(appJs, /detectBrand\(p\)/);
});
