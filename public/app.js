/* app.js — opencode_change frontend (vanilla JS, no dependencies). */

import { PROVIDER_BRANDS, detectBrand } from './brands.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  config: null,
  presets: [],
  draft: null, // null = list view; object = editor view
  currentView: 'providers',
  mcps: null,
  skills: null,
  agents: { loaded: false, path: '', exists: false, saved: '', eol: '\n', dirty: false, saving: false },
};

// ------------------------------------------------------------------ utils

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    method: options.method || (options.body ? 'POST' : 'GET'),
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* no body */
  }
  if (!res.ok) {
    const msg = (data && data.error) || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return data;
}

const TOAST_ICON = { ok: 'checkCircle', err: 'xCircle', warn: 'alert', info: 'info' };

function toast(message, kind = 'info', ms = 4000) {
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.appendChild(icon(TOAST_ICON[kind] || 'info'));
  const span = document.createElement('span');
  span.textContent = message;
  node.appendChild(span);
  $('#toasts').appendChild(node);
  setTimeout(() => node.remove(), ms);
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) node.appendChild(child);
  return node;
}

const ENV_RE = /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/;

// ------------------------------------------------------------- icons

const svgIcon = (paths) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONS = {
  link: svgIcon('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
  pencil: svgIcon('<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>'),
  trash: svgIcon('<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>'),
  checkCircle: svgIcon('<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'),
  xCircle: svgIcon('<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>'),
  alert: svgIcon('<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
  info: svgIcon('<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>'),
  activity: svgIcon('<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>'),
  plug: svgIcon('<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>'),
  sparkles: svgIcon('<path d="m12 3-1.9 5.8L4 10.7l6.1 1.9L12 18.4l1.9-5.8 6.1-1.9-6.1-1.9Z"/><path d="M5 3v4"/><path d="M3 5h4"/><path d="M19 17v4"/><path d="M17 19h4"/>'),
  fileText: svgIcon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'),
  folder: svgIcon('<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>'),
  terminal: svgIcon('<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>'),
};

function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = cls ? `icon ${cls}` : 'icon';
  span.innerHTML = ICONS[name] || '';
  return span;
}

const LOGO_TONES = ['indigo', 'violet', 'cyan', 'emerald', 'amber', 'rose'];

function stringHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Distinctive provider mark: vendor brand when recognized, local glyph, else monogram. */
function providerMark(p) {
  const letter = ((p.name || p.id || '?').trim().charAt(0) || '?').toUpperCase();
  const brandKey = detectBrand(p);
  let tone = LOGO_TONES[stringHash(`${p.id || ''}${p.name || ''}`) % LOGO_TONES.length];
  let glyph = '';
  let text = '';
  if (brandKey) {
    tone = brandKey;
    const brand = PROVIDER_BRANDS[brandKey];
    if (brand.icon) glyph = brand.icon;
    else text = brand.letter || letter;
  } else {
    const hay = `${p.id || ''} ${p.name || ''} ${p.baseURL || ''}`.toLowerCase();
    if (hay.includes('localhost') || hay.includes('127.0.0.1') || hay.includes('localai') || hay.includes('local ai')) {
      tone = 'emerald';
      glyph = svgIcon('<polyline points="5.5 8 10 12 5.5 16"/><line x1="12.5" y1="16" x2="19" y2="16"/>');
    }
  }
  const mark = el('span', { class: `pcard-logo tone-${tone}`, 'aria-hidden': 'true' });
  if (glyph) mark.innerHTML = glyph;
  else mark.textContent = text || letter;
  return mark;
}

// ------------------------------------------------------------------ views

const VIEW_IDS = {
  providers: 'view-list',
  editor: 'view-editor',
  mcps: 'view-mcps',
  skills: 'view-skills',
  agents: 'view-agents',
};

function showView(name) {
  const target = VIEW_IDS[name] || VIEW_IDS.providers;
  const navName = name === 'editor' ? 'providers' : name;
  state.currentView = navName;
  for (const id of Object.values(VIEW_IDS)) {
    $(`#${id}`).classList.toggle('hidden', id !== target);
  }
  $$('.side-link[data-view]').forEach((btn) => {
    const active = btn.dataset.view === navName;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

// ------------------------------------------------------------------ list

async function refreshConfig() {
  state.config = await api('/api/config');
  renderList();
}

function renderList() {
  const grid = $('#provider-grid');
  grid.textContent = '';
  const all = state.config?.providers || [];
  const filter = $('#search').value.trim().toLowerCase();
  const providers = all.filter(
    (p) =>
      !filter ||
      p.id.toLowerCase().includes(filter) ||
      p.name.toLowerCase().includes(filter) ||
      p.baseURL.toLowerCase().includes(filter)
  );

  for (const p of providers) grid.appendChild(providerCard(p));
  $('#list-empty').classList.toggle('hidden', providers.length > 0);
  $('#provider-count').textContent = String(providers.length);
  $('#side-count').textContent = String(all.length);

  const pathEl = $('#config-path');
  if (pathEl) {
    const full = state.config?.path || '…';
    pathEl.textContent = full.split(/[\\/]/).pop() || full;
    pathEl.title = full;
  }

  const totalModels = all.reduce((n, p) => n + p.modelCount, 0);
  const envCount = all.filter((p) => p.apiKeyKind === 'env').length;
  const inlineCount = all.filter((p) => p.apiKeyKind === 'inline').length;
  $('#stat-providers').textContent = String(all.length);
  $('#stat-models').textContent = String(totalModels);
  $('#stat-env').textContent = String(envCount);
  $('#stat-inline').textContent = String(inlineCount);

  const statusDot = $('#config-status-dot');
  const statusText = $('#config-status-text');
  if (state.config) {
    statusDot.className = `status-dot ${state.config.exists ? 'ok' : 'warn'}`;
    statusText.textContent = state.config.exists ? 'Config file active' : 'Not created yet';
  } else {
    statusDot.className = 'status-dot';
    statusText.textContent = 'Unavailable';
  }

  const keysEl = $('#top-keys');
  keysEl.textContent = '';
  const keys = state.config?.topKeys || [];
  if (keys.length === 0) keysEl.appendChild(el('span', { class: 'key-chip muted', text: 'none' }));
  for (const key of keys) keysEl.appendChild(el('span', { class: 'key-chip', text: key }));

  const meta = $('#config-meta');
  meta.textContent = state.config
    ? `${state.config.exists ? 'Reading global config' : 'Config will be created on first save'} · ${all.length} provider(s) · ${totalModels} model(s)${filter ? ` · ${providers.length} shown` : ''}`
    : '';
}

function providerCard(p) {
  const titles = el('div', { class: 'pcard-titles' }, [
    el('span', { class: 'pcard-name', text: p.name || p.id }),
    el('span', { class: 'pcard-id', text: p.id }),
  ]);

  const top = el('div', { class: 'pcard-top' }, [providerMark(p), titles]);

  const keyBadge =
    p.apiKeyKind === 'none'
      ? el('span', { class: 'badge', text: 'no key' })
      : el('span', { class: `badge ${p.apiKeyKind === 'env' ? 'ok' : 'accent'}`, text: p.apiKeyKind === 'env' ? 'key: {env}' : 'key: inline' });

  const badges = el('div', { class: 'badges' }, [
    keyBadge,
    el('span', { class: 'badge', text: `${p.modelCount} model${p.modelCount === 1 ? '' : 's'}` }),
  ]);
  if (p.headerCount) {
    badges.appendChild(el('span', { class: 'badge', text: `${p.headerCount} header${p.headerCount === 1 ? '' : 's'}` }));
  }
  if (p.kaggle) badges.appendChild(el('span', { class: 'badge warn', text: 'kaggle proxy' }));

  const urlBox = el('div', { class: 'pcard-url' }, [
    icon('link'),
    el('span', { class: p.baseURL ? '' : 'pcard-url-empty', text: p.baseURL || '(no baseURL)' }),
  ]);

  // Handlers go through addEventListener: passing a function via el() attrs
  // would stringify it into a dead inline onclick handler.
  const editBtn = el('button', { class: 'btn btn-sm btn-grow', type: 'button', title: `Edit ${p.id}` });
  editBtn.appendChild(icon('pencil'));
  editBtn.appendChild(el('span', { text: 'Edit' }));
  editBtn.addEventListener('click', () => openEditor(p.id));

  const delBtn = el('button', { class: 'btn btn-sm btn-danger btn-icon', type: 'button', title: `Delete ${p.id}` });
  delBtn.appendChild(icon('trash'));
  delBtn.addEventListener('click', () => deleteProvider(p));

  const actions = el('div', { class: 'pcard-actions' }, [editBtn, delBtn]);

  return el('div', { class: 'pcard' }, [top, urlBox, badges, actions]);
}

async function deleteProvider(p) {
  if (!confirm(`Delete provider "${p.id}"?\nA timestamped backup of the config is kept before any write.`)) return false;
  try {
    const result = await api(`/api/providers/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    toast(`Deleted "${p.id}". Backup: ${result.backup || '—'}`, 'ok', 6000);
    await refreshConfig();
    return true;
  } catch (err) {
    toast(`Delete failed: ${err.message}`, 'err', 6000);
    return false;
  }
}

// ------------------------------------------------------------------ MCPs

async function refreshMcps() {
  state.mcps = await api('/api/mcps');
  renderMcps();
}

function renderMcps() {
  const data = state.mcps;
  const all = data?.mcps || [];
  const grid = $('#mcp-grid');
  grid.textContent = '';
  for (const m of all) grid.appendChild(mcpCard(m));
  $('#mcp-empty').classList.toggle('hidden', all.length > 0);
  $('#mcp-count').textContent = String(all.length);
  $('#side-mcp-count').textContent = String(all.length);

  if (!data) {
    $('#mcp-meta').textContent = 'MCP servers could not be loaded.';
    return;
  }
  const local = all.filter((m) => m.type === 'local').length;
  const remote = all.length - local;
  const disabled = all.filter((m) => m.disabled).length;
  const fileName = (data.path || '').split(/[\\/]/).pop() || 'global config';
  $('#mcp-meta').textContent = all.length
    ? `${all.length} server${all.length === 1 ? '' : 's'} under mcp.servers in ${fileName} · ${local} local · ${remote} remote${disabled ? ` · ${disabled} disabled` : ''} · credentials stay hidden`
    : `${fileName} has no servers under mcp.servers.`;
}

function mcpCard(m) {
  const tone = m.type === 'remote' ? 'cyan' : 'amber';
  const mark = el('span', { class: `pcard-logo tone-${tone}`, 'aria-hidden': 'true' });
  mark.innerHTML = ICONS.plug;

  const titles = el('div', { class: 'pcard-titles' }, [
    el('span', { class: 'pcard-name', text: m.id }),
    el('span', { class: 'pcard-id', text: m.type === 'remote' ? 'remote MCP server' : 'local MCP server' }),
  ]);
  const top = el('div', { class: 'pcard-top' }, [mark, titles]);

  const detail =
    m.type === 'remote'
      ? m.url || '(no url)'
      : m.command && m.command.length
        ? m.command.join(' ')
        : '(no command)';
  const detailBox = el('div', { class: 'pcard-url', title: detail }, [
    icon(m.type === 'remote' ? 'link' : 'terminal'),
    el('span', { class: detail.startsWith('(') ? 'pcard-url-empty' : '', text: detail }),
  ]);

  const badges = el('div', { class: 'badges' }, [
    el('span', { class: `badge ${m.type === 'remote' ? 'accent' : ''}`.trim(), text: m.type }),
  ]);
  if (m.disabled) badges.appendChild(el('span', { class: 'badge warn', text: 'disabled' }));
  if (m.envCount) {
    badges.appendChild(el('span', { class: 'badge', text: `${m.envCount} env var${m.envCount === 1 ? '' : 's'}` }));
  }
  if (m.headerCount) {
    badges.appendChild(el('span', { class: 'badge', text: `${m.headerCount} header${m.headerCount === 1 ? '' : 's'}` }));
  }
  if (m.oauth) badges.appendChild(el('span', { class: 'badge ok', text: 'oauth' }));

  const delBtn = el('button', { class: 'btn btn-sm btn-danger', type: 'button', title: `Delete MCP server ${m.id}` });
  delBtn.appendChild(icon('trash'));
  delBtn.appendChild(el('span', { text: 'Delete server' }));
  delBtn.addEventListener('click', () => deleteMcpServer(m));
  const actions = el('div', { class: 'pcard-actions' }, [delBtn]);

  return el('div', { class: 'pcard' }, [top, detailBox, badges, actions]);
}

async function deleteMcpServer(m) {
  if (
    !confirm(
      `Delete MCP server "${m.id}"?\nIt will be removed from mcp.servers in the global config. A timestamped config backup is kept first.`
    )
  ) {
    return;
  }
  try {
    const result = await api(`/api/mcps/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
    toast(`Deleted MCP server "${m.id}". Backup: ${result.backup || '—'}`, 'ok', 6000);
    await refreshMcps();
  } catch (err) {
    toast(`Delete failed: ${err.message}`, 'err', 6000);
  }
}

// ---------------------------------------------------------------- skills

async function refreshSkills() {
  state.skills = await api('/api/skills');
  renderSkills();
}

function renderSkills() {
  const data = state.skills;
  const all = data?.skills || [];
  const grid = $('#skill-grid');
  grid.textContent = '';
  for (const s of all) grid.appendChild(skillCard(s));
  $('#skill-empty').classList.toggle('hidden', all.length > 0);
  $('#skill-count').textContent = String(all.length);
  $('#side-skill-count').textContent = String(all.length);

  if (!data) {
    $('#skill-meta').textContent = 'Skills could not be loaded.';
    return;
  }
  if (all.length === 0) {
    $('#skill-meta').textContent =
      'No global skills found in ~/.config/opencode/skills, ~/.claude/skills or ~/.agents/skills.';
    return;
  }
  const counts = { opencode: 0, claude: 0, agents: 0 };
  for (const s of all) counts[s.source] = (counts[s.source] || 0) + 1;
  $('#skill-meta').textContent = `${all.length} global skill${all.length === 1 ? '' : 's'} · ${counts.opencode} opencode · ${counts.claude} claude · ${counts.agents} agents · deleting keeps a hidden backup`;
}

function skillCard(s) {
  const tone = { opencode: 'amber', claude: 'rose', agents: 'cyan' }[s.source] || 'violet';
  const mark = el('span', { class: `pcard-logo tone-${tone}`, 'aria-hidden': 'true' });
  mark.innerHTML = ICONS.sparkles;

  const titles = el('div', { class: 'pcard-titles' }, [
    el('span', { class: 'pcard-name', text: s.name }),
    el('span', { class: 'pcard-id', text: s.relPath === '.' ? s.sourceLabel : `${s.sourceLabel}/${s.relPath}` }),
  ]);
  const top = el('div', { class: 'pcard-top' }, [mark, titles]);

  const locationBox = el('div', { class: 'pcard-url', title: s.path }, [
    icon('folder'),
    el('span', { text: s.location }),
  ]);
  const desc = el('div', { class: 'pcard-desc' }, [
    el('span', { text: s.description || 'No description in frontmatter.' }),
  ]);

  const badges = el('div', { class: 'badges' }, [
    el('span', { class: 'badge', text: s.sourceLabel }),
    el('span', { class: 'badge', text: s.kind === 'file' ? 'single file' : 'SKILL.md' }),
  ]);

  const delBtn = el('button', { class: 'btn btn-sm btn-danger', type: 'button', title: `Delete skill ${s.name}` });
  delBtn.appendChild(icon('trash'));
  delBtn.appendChild(el('span', { text: 'Delete skill' }));
  delBtn.addEventListener('click', () => deleteSkillItem(s));
  const actions = el('div', { class: 'pcard-actions' }, [delBtn]);

  return el('div', { class: 'pcard' }, [top, locationBox, desc, badges, actions]);
}

function skillDeleteUrl(s) {
  const rel = s.relPath.split('/').map(encodeURIComponent).join('/');
  return `/api/skills/${encodeURIComponent(s.source)}/${rel}`;
}

async function deleteSkillItem(s) {
  if (
    !confirm(
      `Delete skill "${s.name}"?\nIt will be moved out of ${s.location} into a hidden backup under ~/.config/opencode/.backups/skills so OpenCode stops loading it.`
    )
  ) {
    return;
  }
  try {
    const result = await api(skillDeleteUrl(s), { method: 'DELETE' });
    toast(`Deleted skill "${s.name}". Backup: ${result.backup}`, 'ok', 6000);
    await refreshSkills();
  } catch (err) {
    toast(`Delete failed: ${err.message}`, 'err', 6000);
  }
}

// -------------------------------------------------------------- AGENTS.md

async function loadAgents({ force = false } = {}) {
  if (state.agents.loaded && state.agents.dirty && !force) {
    updateAgentsUI();
    return;
  }
  const data = await api('/api/agents');
  const ta = $('#agents-content');
  ta.value = data.content;
  state.agents = {
    loaded: true,
    path: data.path,
    exists: data.exists,
    // Textareas normalize CRLF to LF, so keep the value the browser actually
    // holds for dirty checks and remember the file's original line endings.
    saved: ta.value,
    eol: data.content.includes('\r\n') ? '\r\n' : '\n',
    dirty: false,
    saving: false,
  };
  updateAgentsUI();
}

function updateAgentsUI() {
  const ta = $('#agents-content');
  const a = state.agents;
  const dirty = a.loaded && ta.value !== a.saved;
  a.dirty = dirty;

  const pathEl = $('#agents-path');
  pathEl.textContent = a.path || '…';
  pathEl.title = a.path || '';

  const stateEl = $('#agents-state');
  if (!a.loaded) {
    stateEl.textContent = 'Loading';
    stateEl.className = 'badge';
  } else if (a.exists) {
    stateEl.textContent = 'Existing file';
    stateEl.className = 'badge ok';
  } else {
    stateEl.textContent = 'Not created';
    stateEl.className = 'badge warn';
  }

  const onDisk = a.eol === '\r\n' ? ta.value.replace(/\r?\n/g, '\r\n') : ta.value;
  const bytes = new TextEncoder().encode(onDisk).length;
  const lines = ta.value === '' ? 0 : ta.value.split('\n').length;
  $('#agents-bytes').textContent = a.loaded
    ? `${bytes.toLocaleString()} bytes · ${lines} line${lines === 1 ? '' : 's'}`
    : '';

  const dirtyEl = $('#agents-dirty');
  dirtyEl.textContent = dirty ? 'Unsaved changes' : 'No unsaved changes';
  dirtyEl.classList.toggle('agents-dirty', dirty);

  const saveBtn = $('#btn-agents-save');
  saveBtn.disabled = !dirty || a.saving;
  saveBtn.textContent = a.saving ? 'Saving…' : 'Save';
}

async function saveAgents() {
  if (state.agents.saving) return;
  const draft = $('#agents-content').value;
  const content = state.agents.eol === '\r\n' ? draft.replace(/\r?\n/g, '\r\n') : draft;
  state.agents.saving = true;
  updateAgentsUI();
  try {
    const result = await api('/api/agents', { method: 'PUT', body: { content } });
    state.agents.saving = false;
    state.agents.exists = true;
    state.agents.path = result.path || state.agents.path;
    state.agents.saved = draft;
    updateAgentsUI();
    if (result.unchanged) toast('AGENTS.md is already up to date', 'info', 3000);
    else toast(`Saved AGENTS.md (${result.bytes.toLocaleString()} bytes). Backup: ${result.backup || '—'}`, 'ok', 6000);
  } catch (err) {
    state.agents.saving = false;
    updateAgentsUI();
    toast(`Save failed: ${err.message}`, 'err', 7000);
  }
}

async function refreshAll() {
  const results = await Promise.allSettled([refreshConfig(), refreshMcps(), refreshSkills(), loadAgents()]);
  for (const r of results) {
    if (r.status === 'rejected') toast(`Refresh failed: ${r.reason.message}`, 'err', 7000);
  }
}

// ---------------------------------------------------------------- presets

async function loadPresets() {
  const { presets } = await api('/api/presets');
  state.presets = presets;
  const select = $('#new-preset');
  select.textContent = '';
  for (const preset of presets) {
    select.appendChild(el('option', { value: preset.id, text: preset.label }));
  }
}

// ---------------------------------------------------------------- editor

function emptyDraft() {
  return {
    isNew: true,
    id: '',
    name: '',
    pkg: '@opencode/ai/providers/openai-compatible',
    providerId: '',
    kaggle: false,
    kaggleLink: '',
    baseURL: '',
    keyMode: 'none',
    apiKeyInline: '',
    apiKeyEnvVar: '',
    headers: [],
    models: [],
    extraSettings: [],
    compatDevRole: null,
    compatOriginal: null,
    compatExtra: {},
  };
}

async function openEditor(id) {
  try {
    const { provider, kaggle } = await api(`/api/providers/${encodeURIComponent(id)}`);
    const settings = provider.settings || {};
    const known = new Set(['baseURL', 'apiKey', 'provider']);

    let keyMode = 'none';
    let apiKeyInline = '';
    let apiKeyEnvVar = '';
    if (typeof settings.apiKey === 'string' && settings.apiKey !== '') {
      const m = ENV_RE.exec(settings.apiKey);
      if (m) {
        keyMode = 'env';
        apiKeyEnvVar = m[1];
      } else {
        keyMode = 'inline';
        apiKeyInline = settings.apiKey;
      }
    }

    const compatibility = provider.compatibility && typeof provider.compatibility === 'object' ? provider.compatibility : null;
    const compatValue = compatibility && typeof compatibility.supportsDeveloperRole === 'boolean' ? compatibility.supportsDeveloperRole : null;
    const compatExtra = compatibility
      ? Object.fromEntries(Object.entries(compatibility).filter(([k]) => k !== 'supportsDeveloperRole'))
      : {};

    state.draft = {
      isNew: false,
      id,
      name: provider.name || id,
      pkg: provider.package || '',
      providerId: typeof settings.provider === 'string' ? settings.provider : '',
      kaggle: kaggle || id.toLowerCase().includes('kaggle'),
      kaggleLink: '',
      baseURL: typeof settings.baseURL === 'string' ? settings.baseURL : '',
      keyMode,
      apiKeyInline,
      apiKeyEnvVar,
      headers: Object.entries(provider.headers || {}).map(([k, v]) => ({ k, v: String(v) })),
      models: Object.entries(provider.models || {}).map(([modelId, m]) => {
        const model = m && typeof m === 'object' ? m : {};
        const limit = model.limit && typeof model.limit === 'object' ? model.limit : {};
        return {
          id: modelId,
          name: typeof model.name === 'string' ? model.name : '',
          context: limit.context ?? '',
          output: limit.output ?? '',
          extra: Object.fromEntries(Object.entries(model).filter(([k]) => k !== 'name' && k !== 'limit')),
          limitExtra: Object.fromEntries(Object.entries(limit).filter(([k]) => k !== 'context' && k !== 'output')),
        };
      }),
      extraSettings: Object.entries(settings)
        .filter(([k]) => !known.has(k))
        .map(([k, v]) => ({ k, v: typeof v === 'string' ? v : JSON.stringify(v), json: typeof v !== 'string' })),
      compatDevRole: compatValue,
      compatOriginal: compatValue,
      compatExtra,
    };
    renderEditor();
    showView('editor');
  } catch (err) {
    toast(`Could not load provider: ${err.message}`, 'err');
  }
}

function newFromPreset() {
  const preset = state.presets.find((p) => p.id === $('#new-preset').value);
  if (!preset) return;
  const draft = emptyDraft();
  const src = preset.provider || {};
  draft.pkg = src.package || draft.pkg;
  draft.providerId = (src.settings && src.settings.provider) || '';
  draft.baseURL = (src.settings && src.settings.baseURL) || '';
  const key = src.settings && src.settings.apiKey;
  if (typeof key === 'string' && key !== '') {
    const m = ENV_RE.exec(key);
    if (m) {
      draft.keyMode = 'env';
      draft.apiKeyEnvVar = m[1];
    } else {
      draft.keyMode = 'inline';
      draft.apiKeyInline = key;
    }
  }
  draft.headers = Object.entries(src.headers || {}).map(([k, v]) => ({ k, v: String(v) }));
  draft.kaggle = Boolean(preset.kaggle);
  state.draft = draft;
  renderEditor();
  showView('editor');
}

function renderEditor() {
  const d = state.draft;
  $('#editor-title').textContent = d.isNew ? 'New provider' : `Edit "${d.id}"`;
  $('#field-id').classList.toggle('hidden', !d.isNew);
  $('#f-id').value = d.id;
  $('#f-name').value = d.name;
  $('#f-package').value = d.pkg;
  $('#f-provider-id').value = d.providerId;
  $('#f-kaggle-link').value = d.kaggleLink;
  $('#f-baseurl').value = d.baseURL;
  $('#f-key-inline').value = d.apiKeyInline;
  $('#f-key-env').value = d.apiKeyEnvVar;
  $('#f-compat-dev').checked = d.compatDevRole === false;
  $('#btn-delete').classList.toggle('hidden', d.isNew);
  $('#test-result').classList.add('hidden');
  $('#discover-note').classList.add('hidden');

  updateKeyModeUI();
  updateKaggleUI();
  renderKvList('#headers-list', d.headers, 'Header name', 'value', (row) => {
    d.headers = row;
  });
  renderModelsList();
  renderKvList('#settings-list', d.extraSettings, 'setting name', 'value', (row) => {
    d.extraSettings = row;
  });
}

function updateKeyModeUI() {
  const d = state.draft;
  $$('input[name="keymode"]').forEach((r) => {
    r.checked = r.value === d.keyMode;
  });
  $('#key-inline-box').classList.toggle('hidden', d.keyMode !== 'inline');
  $('#key-env-box').classList.toggle('hidden', d.keyMode !== 'env');
  $('#f-key-inline').type = 'password';
  $('#btn-reveal').textContent = 'Reveal';
}

function updateKaggleUI() {
  const d = state.draft;
  const showKaggle = d.kaggle || d.baseURL.includes('jupyter-proxy.kaggle.net');
  $('#kaggle-box').classList.toggle('hidden', !showKaggle);
  $('#baseurl-box').classList.toggle('hidden', showKaggle);
  if (showKaggle) {
    $('#kaggle-preview').textContent = d.kaggleLink.trim() ? previewKaggleURL(d.kaggleLink) : '—';
  }
}

/** Client-side mirror of the server normalization, for the live preview. */
function previewKaggleURL(link) {
  try {
    const base = link.trim().replace(/\/+$/, '');
    if (!base) return '—';
    if (/\/proxy\/(proxy\/)?8080\/v1$/.test(base)) return base;
    return base + '/proxy/8080/v1';
  } catch {
    return '—';
  }
}

function renderKvList(selector, rows, kPlaceholder, vPlaceholder, onChange) {
  const list = $(selector);
  list.textContent = '';
  if (rows.length === 0) {
    list.appendChild(el('p', { class: 'kv-empty', text: 'None — add with the button above.' }));
    return;
  }
  rows.forEach((row, i) => {
    const keyInput = el('input', { class: 'input mono', type: 'text', placeholder: kPlaceholder, value: row.k });
    const valInput = el('input', { class: 'input mono', type: 'text', placeholder: vPlaceholder, value: row.v });
    const del = el('button', { class: 'kv-del', type: 'button', text: '×', title: 'Remove' });
    keyInput.addEventListener('input', () => {
      rows[i].k = keyInput.value;
      onChange(rows);
    });
    valInput.addEventListener('input', () => {
      rows[i].v = valInput.value;
      onChange(rows);
    });
    del.addEventListener('click', () => {
      rows.splice(i, 1);
      onChange(rows);
      renderKvList(selector, rows, kPlaceholder, vPlaceholder, onChange);
    });
    list.appendChild(el('div', { class: 'kv-row' }, [keyInput, valInput, del]));
  });
}

function renderModelsList() {
  const d = state.draft;
  const list = $('#models-list');
  list.textContent = '';
  if (d.models.length === 0) {
    list.appendChild(el('p', { class: 'kv-empty', text: 'No models configured. Add one manually or discover from the endpoint.' }));
    return;
  }
  d.models.forEach((row, i) => {
    const idInput = el('input', { class: 'input mono', type: 'text', placeholder: 'model id', value: row.id });
    const nameInput = el('input', { class: 'input', type: 'text', placeholder: 'display name', value: row.name });
    const ctxInput = el('input', { class: 'input mono', type: 'number', placeholder: 'tokens', value: row.context });
    const outInput = el('input', { class: 'input mono', type: 'number', placeholder: 'tokens', value: row.output });
    const del = el('button', { class: 'kv-del', type: 'button', text: '×', title: 'Remove model' });
    idInput.addEventListener('input', () => {
      row.id = idInput.value;
    });
    nameInput.addEventListener('input', () => {
      row.name = nameInput.value;
    });
    ctxInput.addEventListener('input', () => {
      row.context = ctxInput.value;
    });
    outInput.addEventListener('input', () => {
      row.output = outInput.value;
    });
    del.addEventListener('click', () => {
      d.models.splice(i, 1);
      renderModelsList();
    });
    list.appendChild(
      el('div', { class: 'model-row' }, [idInput, nameInput, ctxInput, outInput, del])
    );
  });
}

// ------------------------------------------------------------- form -> body

function buildBody() {
  const d = state.draft;
  const body = {
    name: d.name.trim(),
    package: d.pkg.trim(),
    settings: {},
    headers: {},
    models: {},
  };

  const settings = body.settings;
  const useKaggle = d.kaggle && d.kaggleLink.trim() !== '';
  if (useKaggle) {
    body.kaggleLink = d.kaggleLink.trim();
  } else if (d.baseURL.trim()) {
    settings.baseURL = d.baseURL.trim();
  }
  if (d.providerId.trim()) settings.provider = d.providerId.trim();
  if (d.keyMode === 'inline' && d.apiKeyInline.trim()) settings.apiKey = d.apiKeyInline.trim();
  if (d.keyMode === 'env' && d.apiKeyEnvVar.trim()) settings.apiKey = `{env:${d.apiKeyEnvVar.trim()}}`;

  for (const { k, v, json } of d.extraSettings) {
    const key = k.trim();
    if (!key || key in settings) continue;
    if (json) {
      try {
        settings[key] = JSON.parse(v);
        continue;
      } catch {
        /* edited to plain text */
      }
    }
    settings[key] = v;
  }
  for (const { k, v } of d.headers) {
    const key = k.trim();
    if (key) body.headers[key] = v;
  }
  for (const m of d.models) {
    const id = m.id.trim();
    if (!id) continue;
    const entry = { ...(m.extra || {}) };
    if (m.name.trim()) entry.name = m.name.trim();
    const limit = { ...(m.limitExtra || {}) };
    if (m.context !== '' && Number(m.context) > 0) limit.context = Math.round(Number(m.context));
    if (m.output !== '' && Number(m.output) > 0) limit.output = Math.round(Number(m.output));
    if (Object.keys(limit).length) entry.limit = limit;
    body.models[id] = entry;
  }
  const compat = { ...(d.compatExtra || {}) };
  if (d.compatDevRole === true || d.compatDevRole === false) {
    compat.supportsDeveloperRole = d.compatDevRole;
  }
  if (Object.keys(compat).length > 0) {
    body.compatibility = compat;
  } else if (d.compatOriginal !== null || Object.keys(d.compatExtra || {}).length > 0) {
    body.compatibility = null;
  }

  if (d.isNew) body.id = d.id.trim();
  return body;
}

function collectFormIntoDraft() {
  const d = state.draft;
  if (d.isNew) d.id = $('#f-id').value;
  d.name = $('#f-name').value;
  d.pkg = $('#f-package').value;
  d.providerId = $('#f-provider-id').value;
  d.kaggleLink = $('#f-kaggle-link').value;
  d.baseURL = $('#f-baseurl').value;
  d.apiKeyInline = $('#f-key-inline').value;
  d.apiKeyEnvVar = $('#f-key-env').value;
  // Checkbox checked -> supportsDeveloperRole:false. Unchecked -> remove the
  // key if it was explicitly false, otherwise leave compatibility untouched.
  d.compatDevRole = $('#f-compat-dev').checked ? false : d.compatOriginal === false ? null : d.compatOriginal;
  const mode = $$('input[name="keymode"]').find((r) => r.checked);
  if (mode) d.keyMode = mode.value;
}

async function saveProvider() {
  collectFormIntoDraft();
  const d = state.draft;
  if (!d.name.trim()) return toast('Name is required', 'warn');
  if (!d.pkg.trim()) return toast('Package is required', 'warn');
  if (d.isNew && !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(d.id.trim())) {
    return toast('Provider id must start with a letter/digit and use only letters, digits, _ . -', 'warn');
  }
  if (d.keyMode === 'env' && d.apiKeyEnvVar.trim() && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(d.apiKeyEnvVar.trim())) {
    return toast('Environment variable name must start with a letter/_ and use only letters, digits, _', 'warn');
  }
  const body = buildBody();
  try {
    if (d.isNew) {
      const result = await api('/api/providers', { body });
      toast(`Created "${result.id}". Backup: ${result.backup || '—'}`, 'ok', 6000);
    } else {
      const result = await api(`/api/providers/${encodeURIComponent(d.id)}`, { method: 'PUT', body });
      toast(`Saved "${result.id}". Backup: ${result.backup || '—'}`, 'ok', 6000);
    }
    await refreshConfig();
    showView('providers');
  } catch (err) {
    toast(`Save failed: ${err.message}`, 'err', 7000);
  }
}

// ------------------------------------------------------------ test / discover

function currentTestTarget() {
  collectFormIntoDraft();
  const d = state.draft;
  const body = buildBody();
  const settings = body.settings || {};
  let baseURL = settings.baseURL || '';
  if (body.kaggleLink) baseURL = previewKaggleURL(body.kaggleLink);
  return { baseURL, apiKey: settings.apiKey || '', headers: body.headers };
}

function testPanelHead() {
  const head = el('div', { class: 'section-head' });
  head.appendChild(icon('activity'));
  head.appendChild(el('h3', { text: 'Connection test' }));
  return head;
}

function testStatusPanel(ok, message, chips = [], models = []) {
  const panel = el('div', { class: `test-panel ${ok ? 'ok' : 'err'}` });
  const status = el('div', { class: 'test-status' });
  status.appendChild(icon(ok ? 'checkCircle' : 'xCircle'));
  status.appendChild(el('span', { text: message }));
  panel.appendChild(status);
  if (chips.length) {
    panel.appendChild(
      el('div', { class: 'test-chips' }, chips.map((c) => el('span', { class: 'chip', text: c })))
    );
  }
  if (models.length) panel.appendChild(el('pre', { text: models.join('\n') }));
  return panel;
}

async function testEndpoint() {
  const target = currentTestTarget();
  if (!target.baseURL) return toast('Set a baseURL (or Kaggle link) first', 'warn');
  const box = $('#test-result');
  box.classList.remove('hidden');
  box.textContent = '';
  box.appendChild(testPanelHead());
  const pending = el('p', { class: 'hint', text: `Testing ${target.baseURL}/models …` });
  box.appendChild(pending);
  try {
    const result = await api('/api/test', { body: target });
    pending.remove();
    box.appendChild(
      testStatusPanel(
        result.ok,
        result.ok
          ? `Reachable — ${result.models.length} model(s) found`
          : `Failed — ${result.error || `HTTP ${result.status}`}`,
        [`HTTP ${result.status || 'n/a'}`, `${result.latencyMs} ms`],
        result.ok ? result.models : []
      )
    );
  } catch (err) {
    pending.remove();
    box.appendChild(testStatusPanel(false, err.message));
  }
}

async function discoverModels() {
  const target = currentTestTarget();
  if (!target.baseURL) return toast('Set a baseURL (or Kaggle link) first', 'warn');
  const note = $('#discover-note');
  note.classList.remove('hidden');
  note.textContent = 'Discovering models…';
  try {
    const result = await api('/api/test', { body: target });
    if (!result.ok) {
      note.textContent = `Discovery failed: ${result.error || `HTTP ${result.status}`}`;
      return;
    }
    const d = state.draft;
    const existing = new Set(d.models.map((m) => m.id.trim()));
    let added = 0;
    for (const id of result.models) {
      if (existing.has(id)) continue;
      d.models.push({ id, name: id, context: '', output: '' });
      added++;
    }
    renderModelsList();
    note.textContent =
      added > 0
        ? `Added ${added} model(s) from the endpoint. Review and Save to keep them.`
        : 'Endpoint reachable — no new models to add.';
  } catch (err) {
    note.textContent = `Discovery failed: ${err.message}`;
  }
}

// ------------------------------------------------------------------ wiring

function wire() {
  $('#btn-refresh').addEventListener('click', () => refreshAll());
  $('#search').addEventListener('input', renderList);
  $('#btn-new').addEventListener('click', newFromPreset);
  $('#btn-back').addEventListener('click', () => showView('providers'));
  $('#btn-cancel').addEventListener('click', () => showView('providers'));
  $('#btn-save').addEventListener('click', saveProvider);
  $('#btn-save-2').addEventListener('click', (e) => {
    e.preventDefault();
    saveProvider();
  });
  $('#editor-form').addEventListener('submit', (e) => e.preventDefault());
  $('#btn-test').addEventListener('click', testEndpoint);
  $('#btn-discover').addEventListener('click', discoverModels);
  $('#btn-delete').addEventListener('click', async () => {
    const d = state.draft;
    if (!d || d.isNew) return;
    const deleted = await deleteProvider({ id: d.id });
    if (deleted) showView('providers');
  });

  $$('.side-link[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.view;
      showView(view);
      const fail = (label) => (e) => toast(`${label}: ${e.message}`, 'err', 6000);
      if (view === 'providers') refreshConfig().catch(fail('Providers'));
      else if (view === 'mcps') refreshMcps().catch(fail('MCP servers'));
      else if (view === 'skills') refreshSkills().catch(fail('Skills'));
      else if (view === 'agents') loadAgents().catch(fail('AGENTS.md'));
    });
  });

  $('#agents-content').addEventListener('input', updateAgentsUI);
  $('#agents-content').addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const ta = e.target;
    e.preventDefault();
    ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
    updateAgentsUI();
  });
  $('#btn-agents-save').addEventListener('click', saveAgents);
  $('#btn-agents-reload').addEventListener('click', async () => {
    if (state.agents.dirty && !confirm('Discard unsaved changes and reload AGENTS.md from disk?')) return;
    try {
      await loadAgents({ force: true });
    } catch (err) {
      toast(`Could not reload AGENTS.md: ${err.message}`, 'err', 6000);
    }
  });
  window.addEventListener('beforeunload', (e) => {
    if (!state.agents.dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });

  $('#btn-reveal').addEventListener('click', () => {
    const input = $('#f-key-inline');
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    $('#btn-reveal').textContent = reveal ? 'Hide' : 'Reveal';
  });

  $$('input[name="keymode"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      state.draft.keyMode = radio.value;
      updateKeyModeUI();
    });
  });

  $('#f-kaggle-link').addEventListener('input', (e) => {
    state.draft.kaggleLink = e.target.value;
    updateKaggleUI();
  });
  $('#f-baseurl').addEventListener('input', (e) => {
    state.draft.baseURL = e.target.value;
    updateKaggleUI();
  });

  $('#btn-add-header').addEventListener('click', () => {
    state.draft.headers.push({ k: '', v: '' });
    renderKvList('#headers-list', state.draft.headers, 'Header name', 'value', () => {});
  });
  $('#btn-add-setting').addEventListener('click', () => {
    state.draft.extraSettings.push({ k: '', v: '' });
    renderKvList('#settings-list', state.draft.extraSettings, 'setting name', 'value', () => {});
  });
  $('#btn-add-model').addEventListener('click', () => {
    state.draft.models.push({ id: '', name: '', context: '', output: '' });
    renderModelsList();
  });

  // "/" focuses the filter box (like GitHub), unless already typing.
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if ($('#view-list').classList.contains('hidden')) return;
    e.preventDefault();
    $('#search').focus();
  });
}

async function init() {
  wire();
  try {
    await loadPresets();
  } catch (err) {
    toast(`Failed to load presets: ${err.message}`, 'err', 10000);
  }
  await refreshAll();
  showView('providers');
}

init();