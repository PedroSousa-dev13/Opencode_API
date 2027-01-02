/**
 * extras.js — global OpenCode extras managed alongside providers:
 *  - Skills found in the global skill folders (OpenCode + compatibility).
 *  - The universal `~/.config/opencode/AGENTS.md`.
 *
 * Only global locations are read. Project skill folders are never scanned.
 * Deleting a skill moves it to a hidden timestamped backup folder under
 * `~/.config/opencode/.backups/skills/` (never straight to oblivion).
 */

import fs from 'node:fs';
import path from 'node:path';
import { AppError, resolveHome, resolveOpencodeDir, saveFileWithBackup } from './configStore.js';

const MAX_SKILL_DEPTH = 6;
const IGNORED_DIRS = new Set(['node_modules']);

export function getSkillRoots() {
  const home = resolveHome();
  return [
    { id: 'opencode', label: 'opencode', display: '~/.config/opencode/skills', dir: path.join(home, '.config', 'opencode', 'skills') },
    { id: 'claude', label: 'claude', display: '~/.claude/skills', dir: path.join(home, '.claude', 'skills') },
    { id: 'agents', label: 'agents', display: '~/.agents/skills', dir: path.join(home, '.agents', 'skills') },
  ];
}

// ------------------------------------------------------------------ skills

function parseFrontmatter(text) {
  const out = {};
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return out;
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      end = i;
      break;
    }
  }
  if (end < 0) return out;
  for (let i = 1; i < end; i++) {
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const key = m[1];
    let value = m[2].trim();
    if (value === '|' || value === '>') {
      const parts = [];
      while (i + 1 < end && /^\s+/.test(lines[i + 1])) {
        parts.push(lines[++i].trim());
      }
      value = parts.join(value === '|' ? '\n' : ' ').trim();
    } else if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function readSkillMeta(filePath) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    return parseFrontmatter(text);
  } catch {
    return {};
  }
}

function scanRoot(root) {
  const found = [];
  const queue = [{ dir: root.dir, depth: 0 }];
  while (queue.length > 0) {
    const item = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(item.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const children = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) continue;
      if (entry.isSymbolicLink()) continue;
      const target = path.join(item.dir, entry.name);
      if (entry.isFile()) children.push({ name: entry.name, path: target, type: 'file' });
      else if (entry.isDirectory()) children.push({ name: entry.name, path: target, type: 'dir' });
    }

    const skillFile = children.find((c) => c.type === 'file' && c.name === 'SKILL.md');
    const relBase = path.relative(root.dir, item.dir).split(path.sep).join('/');

    if (skillFile) {
      const meta = readSkillMeta(skillFile.path);
      const relPath = relBase || '.';
      const fallback = path.basename(item.dir);
      found.push({
        id: `${root.id}:${relPath}`,
        source: root.id,
        sourceLabel: root.label,
        relPath,
        name: meta.name || fallback,
        description: meta.description || '',
        kind: 'directory',
        path: item.dir,
        location: `${root.display}/${relPath === '.' ? '' : relPath}`,
      });
      continue; // a directory with SKILL.md is one skill; don't scan inside it
    }

    if (item.depth === 0) {
      for (const child of children) {
        if (child.type !== 'file' || !child.name.endsWith('.md')) continue;
        const meta = readSkillMeta(child.path);
        found.push({
          id: `${root.id}:${child.name}`,
          source: root.id,
          sourceLabel: root.label,
          relPath: child.name,
          name: meta.name || child.name.replace(/\.md$/i, ''),
          description: meta.description || '',
          kind: 'file',
          path: child.path,
          location: `${root.display}/${child.name}`,
        });
      }
    }

    if (item.depth < MAX_SKILL_DEPTH) {
      for (const child of children) {
        if (child.type === 'dir') queue.push({ dir: child.path, depth: item.depth + 1 });
      }
    }
  }
  return found;
}

export function listSkills() {
  const skills = getSkillRoots().flatMap(scanRoot);
  skills.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
  return { skills };
}

function uniqueBackupDir(base) {
  let candidate = base;
  for (let n = 1; fs.existsSync(candidate); n++) candidate = `${base}-${n}`;
  return candidate;
}

export function deleteSkill(source, relPath) {
  const root = getSkillRoots().find((r) => r.id === source);
  if (!root) throw new AppError(404, `Unknown skill source "${source}"`);
  if (typeof relPath !== 'string' || relPath === '') throw new AppError(400, 'Skill path is required');
  const normalized = relPath.replace(/\\/g, '/');
  const segments = normalized.split('/');
  if (segments.some((s) => !s || s === '.' || s === '..' || s.includes('\0'))) {
    throw new AppError(400, 'Invalid skill path');
  }
  const skill = scanRoot(root).find((s) => s.relPath === normalized);
  if (!skill) throw new AppError(404, `Skill "${normalized}" not found in ${source}`);

  const backupRoot = uniqueBackupDir(
    path.join(resolveOpencodeDir(), '.backups', 'skills', String(Date.now()), source)
  );
  const backup = path.join(backupRoot, ...segments);
  fs.mkdirSync(path.dirname(backup), { recursive: true });
  try {
    fs.renameSync(skill.path, backup);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    fs.cpSync(skill.path, backup, { recursive: true });
    fs.rmSync(skill.path, { recursive: true, force: true });
  }
  return { source, relPath: normalized, backup };
}

// --------------------------------------------------------------- AGENTS.md

function agentsPath() {
  return path.join(resolveOpencodeDir(), 'AGENTS.md');
}

export function getAgentsDoc() {
  const file = agentsPath();
  let exists = false;
  let content = '';
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) throw new AppError(500, 'AGENTS.md path is not a regular file');
    exists = true;
    content = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err.code !== 'ENOENT') throw new AppError(500, `Could not read AGENTS.md: ${err.message}`);
  }
  return { path: file, exists, content };
}

export function saveAgentsDoc(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body) || typeof body.content !== 'string') {
    throw new AppError(400, 'content must be a string');
  }
  if (body.content.length > 512 * 1024) throw new AppError(413, 'AGENTS.md is too large (max 512 KB)');
  const file = agentsPath();
  const current = getAgentsDoc();
  const bytes = Buffer.byteLength(body.content, 'utf8');
  if (current.exists && current.content === body.content) {
    return { path: file, backup: null, unchanged: true, bytes };
  }
  const { backup } = saveFileWithBackup(file, body.content);
  return { path: file, backup, unchanged: false, bytes };
}
