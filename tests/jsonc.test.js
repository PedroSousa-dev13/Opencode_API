import test from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonc, nodeToValue, JsoncDocument, setPath, deletePath, detectUnit } from '../src/jsonc.js';

const SAMPLE = `{
  // global comment
  "a": 1, /* inline */
  "b": {
    "c": "text",
    "d": [1, 2, 3],
  },
  "e": true,
}`;

test('parses JSONC with comments, single quotes and trailing commas', () => {
  const doc = new JsoncDocument(`{
    // comment
    'key': 'value', /* block */
    "n": 1.5e3,
    "arr": [1, 2,],
  }`);
  const value = nodeToValue(doc.root);
  assert.equal(value.key, 'value');
  assert.equal(value.n, 1500);
  assert.deepEqual(value.arr, [1, 2]);
});

test('parses the sample and round-trips values', () => {
  const doc = new JsoncDocument(SAMPLE);
  const value = nodeToValue(doc.root);
  assert.equal(value.a, 1);
  assert.equal(value.b.c, 'text');
  assert.deepEqual(value.b.d, [1, 2, 3]);
  assert.equal(value.e, true);
});

test('accepts a UTF-8 BOM and keeps it through edits', () => {
  const doc = new JsoncDocument('\uFEFF{\n  "a": 1\n}');
  assert.equal(nodeToValue(doc.root).a, 1);
  const out = setPath(doc, ['b'], 2);
  assert.equal(out[0], '\uFEFF');
  assert.equal(new JsoncDocument(out).get(['b']), 2);
});

test('detectUnit finds indentation', () => {
  assert.equal(detectUnit(SAMPLE), '  ');
  assert.equal(detectUnit('\t{\n\t\t"a": 1\n\t}'), '\t');
});

test('setPath replaces an existing scalar without touching comments', () => {
  const doc = new JsoncDocument(SAMPLE);
  const out = setPath(doc, ['a'], 42);
  assert.match(out, /"a": 42/);
  assert.match(out, /\/\/ global comment/);
  assert.match(out, /\/\* inline \*\//);
  const again = new JsoncDocument(out);
  assert.equal(again.get(['a']), 42);
  assert.equal(again.get(['b', 'c']), 'text');
});

test('setPath inserts a new key after the last entry', () => {
  const doc = new JsoncDocument(SAMPLE);
  const out = setPath(doc, ['f'], { nested: [1, 2] });
  const again = new JsoncDocument(out);
  assert.deepEqual(again.get(['f']), { nested: [1, 2] });
  assert.equal(again.get(['a']), 1);
  // inserted value is indented one level
  assert.match(out, /\n  "f": \{\n    "nested": \[\n      1,\n      2\n    \]\n  \}/);
});

test('setPath creates missing intermediate objects', () => {
  const doc = new JsoncDocument('{}');
  const out = setPath(doc, ['providers', 'demo', 'settings', 'baseURL'], 'https://x/v1');
  const again = new JsoncDocument(out);
  assert.equal(again.get(['providers', 'demo', 'settings', 'baseURL']), 'https://x/v1');
  assert.equal(out, out); // sanity
  assert.match(out, /"providers": \{/);
});

test('setPath into an empty multi-line object', () => {
  const doc = new JsoncDocument('{\n}\n');
  const out = setPath(doc, ['x'], 1);
  const again = new JsoncDocument(out);
  assert.equal(again.get(['x']), 1);
  assert.match(out, /\{\n  "x": 1\n\}/);
});

test('deletePath removes first, middle and last entries cleanly', () => {
  const src = `{
  "a": 1,
  "b": 2,
  "c": 3
}`;
  const afterA = deletePath(new JsoncDocument(src), ['a']);
  assert.equal(new JsoncDocument(afterA).get(['a']), undefined);
  assert.equal(new JsoncDocument(afterA).get(['b']), 2);
  assert.equal(afterA, `{\n  "b": 2,\n  "c": 3\n}`);

  const afterB = deletePath(new JsoncDocument(src), ['b']);
  assert.equal(afterB, `{\n  "a": 1,\n  "c": 3\n}`);

  const afterC = deletePath(new JsoncDocument(src), ['c']);
  assert.equal(afterC, `{\n  "a": 1,\n  "b": 2\n}`);
});

test('deletePath of the only entry yields an empty object', () => {
  const out = deletePath(new JsoncDocument('{\n  "a": 1\n}'), ['a']);
  assert.deepEqual(new JsoncDocument(out).get([]), {});
});

test('deletePath keeps surrounding comments', () => {
  const src = `{
  // keep me
  "a": 1,
  "b": 2 // drop me too
}`;
  const out = deletePath(new JsoncDocument(src), ['b']);
  assert.match(out, /\/\/ keep me/);
  assert.equal(new JsoncDocument(out).get(['a']), 1);
});

test('deletePath handles a trailing comment on the previous line', () => {
  const src = `{
  "a": 1, // why
  "b": 2
}`;
  const out = deletePath(new JsoncDocument(src), ['b']);
  // The separator comma, the trailing comment that sat between it and the
  // deleted key, and the entry itself are removed together; the result stays
  // valid, cleanly indented JSON.
  assert.equal(out, `{\n  "a": 1\n}`);
  assert.equal(new JsoncDocument(out).get(['a']), 1);
});

test('setPath rejects walking through non-objects', () => {
  const doc = new JsoncDocument('{"a": 1}');
  assert.throws(() => setPath(doc, ['a', 'b'], 2), /not an object/);
});