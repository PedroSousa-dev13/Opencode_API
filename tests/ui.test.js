import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8');

test('every #id referenced by app.js exists in index.html', () => {
  const referenced = new Set();
  const re = /\$\$?\(\s*['"]#([A-Za-z0-9_-]+)['"]/g;
  let m;
  while ((m = re.exec(appJs))) referenced.add(m[1]);
  assert.ok(referenced.size >= 30, `expected many id references in app.js, found ${referenced.size}`);
  const htmlIds = new Set([...html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g)].map((x) => x[1]));
  const missing = [...referenced].filter((id) => !htmlIds.has(id));
  assert.deepEqual(missing, [], `app.js references ids missing from index.html: ${missing.join(', ')}`);
});

test('index.html provides the three keymode radios', () => {
  const count = (html.match(/name="keymode"/g) || []).length;
  assert.equal(count, 3);
});

test('app.js never passes event-handler functions through setAttribute', () => {
  // el() stringifies attribute values; an inline handler like "() => foo()"
  // compiles to a no-op. All handlers must use addEventListener.
  assert.ok(!/\bonclick\s*:/.test(appJs), 'found onclick passed through attrs — use addEventListener');
});

test('index.html has no duplicate ids', () => {
  const ids = [...html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g)].map((x) => x[1]);
  const seen = new Set();
  const dupes = ids.filter((id) => (seen.has(id) ? true : (seen.add(id), false)));
  assert.deepEqual(dupes, [], `duplicate ids in index.html: ${dupes.join(', ')}`);
});

test('sidebar exposes providers, MCPs, skills and AGENTS.md views', () => {
  for (const view of ['providers', 'mcps', 'skills', 'agents']) {
    assert.match(html, new RegExp(`data-view="${view}"`));
  }
  for (const id of ['view-mcps', 'view-skills', 'view-agents']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.ok(!/showView\('list'\)/.test(appJs), "stale showView('list') call — views are providers/mcps/skills/agents/editor");
});