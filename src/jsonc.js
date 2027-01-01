/**
 * jsonc.js — JSONC parser + format/comment-preserving editor.
 *
 * Zero dependencies. Hand-written recursive-descent parser that records the
 * source span of every node, so edits can be applied as text splices and the
 * rest of the file (comments, indentation, key order) stays untouched.
 *
 * Supported: `//` and `/* *\/` comments, single-quoted strings, trailing
 * commas. Everything else follows strict JSON.
 */

export class JsoncError extends Error {
  constructor(message, text, index) {
    const { line, column } = positionOf(text, index);
    super(`${message} (line ${line}, column ${column})`);
    this.name = 'JsoncError';
    this.index = index;
    this.line = line;
    this.column = column;
  }
}

function positionOf(text, index) {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

const WS = new Set([' ', '\t', '\r', '\n', '\f', '\v', '\uFEFF']);

/** Advance past whitespace and comments starting at `i`. */
function skipTrivia(text, i) {
  while (i < text.length) {
    const c = text[i];
    if (WS.has(c)) {
      i++;
    } else if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
    } else {
      break;
    }
  }
  return i;
}

/**
 * Index of the first `//` comment start in [lineStart, j) that is outside of
 * strings, or -1. A `//` comment runs to the end of the line, so if one is
 * found, everything from it up to j is comment text.
 */
function findLineCommentStart(text, lineStart, j) {
  let inStr = false;
  for (let i = lineStart; i < j; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"' || c === "'") inStr = false;
    } else if (c === '"' || c === "'") {
      inStr = true;
    } else if (c === '/' && text[i + 1] === '/') {
      return i;
    }
  }
  return -1;
}

/**
 * Move backwards past whitespace and comments (used by the delete routine).
 * Returns j such that text[j-1] is the first non-trivia character.
 */
function skipTriviaBack(text, j) {
  for (;;) {
    while (j > 0 && WS.has(text[j - 1])) j--;
    if (j === 0) break;
    const c = text[j - 1];
    if (c === '/' && text[j - 2] === '*') {
      // end of a block comment: jump to its opening
      const open = text.lastIndexOf('/*', j - 2);
      j = open < 0 ? j : open;
      continue;
    }
    const lineStart = text.lastIndexOf('\n', j - 1) + 1;
    const commentStart = findLineCommentStart(text, lineStart, j);
    if (commentStart >= 0) {
      j = commentStart;
      continue;
    }
    break;
  }
  return j;
}

function parseString(text, i) {
  const quote = text[i];
  const start = i;
  i++;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === quote) {
      i++;
      let raw = text.slice(start, i);
      let value;
      if (quote === '"') {
        try {
          value = JSON.parse(raw);
        } catch {
          throw new JsoncError('Invalid string escape', text, start);
        }
      } else {
        value = raw.slice(1, -1).replace(/\\(['"\\])/g, '$1');
      }
      return { node: { type: 'string', start, end: i, raw, value }, next: i };
    }
    i++;
  }
  throw new JsoncError('Unterminated string', text, start);
}

function parseNumber(text, i) {
  const m = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/.exec(text.slice(i));
  if (!m) throw new JsoncError('Invalid number', text, i);
  const raw = m[0];
  return { node: { type: 'number', start: i, end: i + raw.length, raw, value: Number(raw) }, next: i + raw.length };
}

function parseLiteral(text, i) {
  for (const [word, value] of [['true', true], ['false', false], ['null', null]]) {
    if (text.startsWith(word, i)) {
      return {
        node: { type: value === null ? 'null' : 'boolean', start: i, end: i + word.length, raw: word, value },
        next: i + word.length,
      };
    }
  }
  throw new JsoncError('Unexpected character', text, i);
}

function parseValue(text, i) {
  i = skipTrivia(text, i);
  if (i >= text.length) throw new JsoncError('Unexpected end of input', text, i);
  const c = text[i];
  if (c === '"' || c === "'") return parseString(text, i);
  if (c === '{') return parseObject(text, i);
  if (c === '[') return parseArray(text, i);
  if (c === '-' || (c >= '0' && c <= '9')) return parseNumber(text, i);
  return parseLiteral(text, i);
}

function parseObject(text, i) {
  // text[i] === '{'
  const start = i;
  i++;
  const entries = [];
  for (;;) {
    i = skipTrivia(text, i);
    if (i >= text.length) throw new JsoncError('Unterminated object', text, start);
    if (text[i] === '}') {
      i++;
      return { node: { type: 'object', start, end: i, entries }, next: i };
    }
    if (text[i] !== '"' && text[i] !== "'") {
      throw new JsoncError('Expected object key', text, i);
    }
    const keyRes = parseString(text, i);
    const keyNode = keyRes.node;
    i = skipTrivia(text, keyRes.next);
    if (text[i] !== ':') throw new JsoncError('Expected ":"', text, i);
    i++;
    const valRes = parseValue(text, i);
    i = valRes.next;
    entries.push({
      key: keyNode.value,
      keyStart: keyNode.start,
      keyEnd: keyNode.end,
      value: valRes.node,
      start: keyNode.start,
      end: valRes.node.end,
    });
    i = skipTrivia(text, i);
    if (text[i] === ',') {
      i++;
      continue;
    }
  }
}

function parseArray(text, i) {
  const start = i;
  i++;
  const items = [];
  for (;;) {
    i = skipTrivia(text, i);
    if (i >= text.length) throw new JsoncError('Unterminated array', text, start);
    if (text[i] === ']') {
      i++;
      return { node: { type: 'array', start, end: i, items }, next: i };
    }
    const valRes = parseValue(text, i);
    i = valRes.next;
    items.push({ value: valRes.node, start: valRes.node.start, end: valRes.node.end });
    i = skipTrivia(text, i);
    if (text[i] === ',') {
      i++;
      continue;
    }
  }
}

export function parseJsonc(text) {
  const { node, next } = parseValue(text, 0);
  const end = skipTrivia(text, next);
  if (end < text.length) throw new JsoncError('Unexpected trailing content', text, end);
  return node;
}

/** Convert an AST node to a plain JS value. Duplicate keys: last one wins. */
export function nodeToValue(node) {
  switch (node.type) {
    case 'object': {
      const out = {};
      for (const e of node.entries) out[e.key] = nodeToValue(e.value);
      return out;
    }
    case 'array':
      return node.items.map((it) => nodeToValue(it.value));
    default:
      return node.value;
  }
}

/** Detect the indentation unit used by the file ("  ", "    ", "\t", ...). */
export function detectUnit(text) {
  for (const line of text.split('\n')) {
    const m = /^([ \t]+)\S/.exec(line);
    if (m) {
      if (m[1][0] === '\t') return '\t';
      return ' '.repeat(Math.min(m[1].length, 4));
    }
  }
  return '  ';
}

/** Indentation string of the line containing `index`. */
export function levelIndent(text, index) {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  const m = /^[ \t]*/.exec(text.slice(lineStart, index));
  return m[0];
}

function unitsOf(indent, unit) {
  if (!indent) return 0;
  if (unit === '\t') return indent.length;
  return Math.round(indent.length / unit.length);
}

/** Serialize a JS value at the given nesting level, matching the file's unit. */
export function serializeValue(value, unit, level) {
  const json = JSON.stringify(value === undefined ? null : value, null, unit);
  if (json === undefined) return 'null';
  const prefix = unit.repeat(level);
  return json
    .split('\n')
    .map((line, i) => (i === 0 ? line : prefix + line))
    .join('\n');
}

function applyEdits(text, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = text;
  for (const e of sorted) {
    out = out.slice(0, e.start) + e.newText + out.slice(e.end);
  }
  return out;
}

function insertPropIntoObject(objNode, key, value, edits, text) {
  const unit = detectUnit(text);
  const parentIndent = levelIndent(text, objNode.start);
  const childIndent = parentIndent + unit;
  const keyText = JSON.stringify(key) + ': ' + serializeValue(value, unit, unitsOf(parentIndent, unit) + 1);

  if (objNode.entries.length === 0) {
    const inner = text.slice(objNode.start + 1, objNode.end - 1);
    const trimmed = inner.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '').trim();
    if (trimmed === '') {
      // Fully empty object: build it multi-line.
      const whole = text.slice(objNode.start, objNode.end);
      if (!/\n/.test(whole)) {
        edits.push({
          start: objNode.start,
          end: objNode.end,
          newText: `{\n${childIndent}${keyText}\n${parentIndent}}`,
        });
      } else {
        edits.push({ start: objNode.start + 1, end: objNode.start + 1, newText: `\n${childIndent}${keyText}` });
      }
      return;
    }
    // Only comments inside: insert before the closing brace.
    edits.push({ start: objNode.end - 1, end: objNode.end - 1, newText: `\n${childIndent}${keyText}` });
    return;
  }

  const last = objNode.entries[objNode.entries.length - 1];
  edits.push({ start: last.end, end: last.end, newText: `,\n${childIndent}${keyText}` });
}

/**
 * JsoncDocument keeps the source text and its AST in sync. Every mutation
 * returns a NEW document built from the edited text, so a parse failure can
 * never corrupt the previous state.
 */
export class JsoncDocument {
  constructor(text) {
    this.text = text;
    this.root = parseJsonc(text);
  }

  getNode(path) {
    let node = this.root;
    for (const key of path) {
      if (!node) return null;
      if (node.type === 'object') {
        const entry = node.entries.find((e) => e.key === key);
        if (!entry) return null;
        node = entry.value;
      } else if (node.type === 'array' && /^\d+$/.test(String(key))) {
        const item = node.items[Number(key)];
        if (!item) return null;
        node = item.value;
      } else {
        return null;
      }
    }
    return node;
  }

  get(path) {
    const node = this.getNode(path);
    return node ? nodeToValue(node) : undefined;
  }
}

/** Set (or insert) the value at `path`; returns the new source text. */
export function setPath(doc, path, value) {
  if (!Array.isArray(path) || path.length === 0) throw new JsoncError('path must be a non-empty array', doc.text, 0);
  let text = doc.text;

  // Ensure every intermediate segment exists as an object.
  for (let i = 1; i <= path.length - 1; i++) {
    const d = new JsoncDocument(text);
    const node = d.getNode(path.slice(0, i));
    if (!node) {
      const parent = i === 1 ? d.root : d.getNode(path.slice(0, i - 1));
      if (!parent || parent.type !== 'object') {
        throw new JsoncError(`cannot create path segment "${path[i - 1]}"`, text, 0);
      }
      const edits = [];
      insertPropIntoObject(parent, path[i - 1], {}, edits, text);
      text = applyEdits(text, edits);
      continue;
    }
    if (node.type !== 'object') {
      throw new JsoncError(`path segment "${path[i - 1]}" is not an object`, text, 0);
    }
  }

  const d = new JsoncDocument(text);
  const parent = d.getNode(path.slice(0, -1));
  if (!parent || parent.type !== 'object') {
    throw new JsoncError('parent is not an object', text, 0);
  }
  const key = path[path.length - 1];
  const entry = parent.entries.find((e) => e.key === key);
  const edits = [];
  if (entry) {
    const unit = detectUnit(text);
    const indent = levelIndent(text, entry.value.start);
    edits.push({
      start: entry.value.start,
      end: entry.value.end,
      newText: serializeValue(value, unit, unitsOf(indent, unit)),
    });
  } else {
    insertPropIntoObject(parent, key, value, edits, text);
  }
  const out = applyEdits(text, edits);
  parseJsonc(out); // validate before returning
  return out;
}

/** Delete the property/item at `path`; returns the new source text. */
export function deletePath(doc, path) {
  if (!Array.isArray(path) || path.length === 0) throw new JsoncError('path must be a non-empty array', doc.text, 0);
  const d = new JsoncDocument(doc.text);
  const parent = d.getNode(path.slice(0, -1));
  if (!parent || parent.type !== 'object') throw new JsoncError('parent is not an object', doc.text, 0);
  const key = path[path.length - 1];
  const entry = parent.entries.find((e) => e.key === key);
  if (!entry) throw new JsoncError(`key "${key}" not found`, doc.text, 0);

  const text = d.text;
  let s = entry.start;
  let e = entry.end;

  const j = skipTrivia(text, e);
  if (text[j] === ',') {
    // Entry has a trailing comma: remove the comma and the trivia after it
    // (keeps the indentation that precedes the NEXT entry intact).
    e = skipTrivia(text, j + 1);
    if (parent.entries.length === 1) {
      // Sole entry: also swallow the trivia before it so `{}` stays clean.
      s = skipTriviaBack(text, s);
    }
  } else {
    // Last entry: look for a preceding comma (comment-aware).
    const b = skipTriviaBack(text, s);
    if (b > 0 && text[b - 1] === ',') {
      s = b - 1;
    } else {
      // Only entry in the object: swallow the trivia on both sides.
      s = b;
      e = skipTrivia(text, e);
    }
  }

  const out = applyEdits(text, [{ start: s, end: e, newText: '' }]);
  parseJsonc(out); // validate before returning
  return out;
}