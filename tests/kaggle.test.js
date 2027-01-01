import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeKaggleBaseURL, isKaggleBaseURL } from '../src/kaggle.js';

const LINK = 'https://kkb-production.jupyter-proxy.kaggle.net/k/389179677/TOKEN/proxy';

test('appends /proxy/8080/v1 to a raw proxy link', () => {
  assert.equal(normalizeKaggleBaseURL(LINK), `${LINK}/proxy/8080/v1`);
});

test('is idempotent for already-complete URLs', () => {
  const full = `${LINK}/proxy/8080/v1`;
  assert.equal(normalizeKaggleBaseURL(full), full);
  const double = `${LINK}/proxy/proxy/8080/v1`;
  assert.equal(normalizeKaggleBaseURL(double), double);
});

test('strips trailing slashes first', () => {
  assert.equal(normalizeKaggleBaseURL(`${LINK}///`), `${LINK}/proxy/8080/v1`);
});

test('rejects invalid input', () => {
  assert.throws(() => normalizeKaggleBaseURL(''), /empty/);
  assert.throws(() => normalizeKaggleBaseURL('not a url'), /valid URL/);
  assert.throws(() => normalizeKaggleBaseURL('ftp://example.com'), /http\(s\)/);
  assert.throws(() => normalizeKaggleBaseURL(42), /string/);
});

test('isKaggleBaseURL detects the proxy host', () => {
  assert.equal(isKaggleBaseURL(normalizeKaggleBaseURL(LINK)), true);
  assert.equal(isKaggleBaseURL('https://api.openai.com/v1'), false);
  assert.equal(isKaggleBaseURL(undefined), false);
});