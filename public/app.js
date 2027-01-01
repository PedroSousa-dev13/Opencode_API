/* app.js — opencode_change frontend (vanilla JS, no dependencies). */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const state = {
  config: null,
  presets: [],
  draft: null, // null = list view; object = editor view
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

/** Distinctive provider mark: family glyph when recognizable, else a toned monogram. */
function providerMark(p) {
  const hay = `${p.id || ''} ${p.name || ''} ${p.baseURL || ''}`.toLowerCase();
  const letter = ((p.name || p.id || '?').trim().charAt(0) || '?').toUpperCase();
  let tone = LOGO_TONES[stringHash(`${p.id || ''}${p.name || ''}`) % LOGO_TONES.length];
  let glyph = '';
  if (hay.includes('kaggle')) {
    tone = 'cyan';
    glyph = svgIcon('<path d="M9 5.5v13"/><path d="M18.5 5.5 11 12.2l7.5 6.3"/>');
  } else if (hay.includes('ollama') || hay.includes('vllm') || hay.includes('localhost') || hay.includes('127.0.0.1')) {
    tone = 'emerald';
    glyph = svgIcon('<polyline points="5.5 8 10 12 5.5 16"/><line x1="12.5" y1="16" x2="19" y2="16"/>');
  } else if (hay.includes('openai') || hay.includes('gpt')) {
    tone = 'violet';
    glyph = svgIcon('<path d="M12 3.5c.9 4.6 2.9 6.6 7.5 7.5-4.6.9-6.6 2.9-7.5 7.5-.9-4.6-2.9-6.6-7.5-7.5 4.6-.9 6.6-2.9 7.5-7.5Z"/><circle cx="18.4" cy="17.6" r="1.5"/>');
  } else if (hay.includes('anthropic') || hay.includes('claude')) {
    tone = 'amber';
    glyph = svgIcon('<path d="M12 4v16M4 12h16M6.3 6.3l11.4 11.4M17.7 6.3 6.3 17.7"/>');
  } else if (hay.includes('openrouter')) {
    tone = 'rose';
    glyph = svgIcon('<path d="M4 7h4l8 10h4"/><path d="M4 17h4l2.5-3.1"/><polyline points="17 4 20 7 17 10"/><polyline points="17 14 20 17 17 20"/>');
  }
  const mark = el('span', { class: `pcard-logo tone-${tone}`, 'aria-hidden': 'true' });
  if (glyph) mark.innerHTML = glyph;
  else mark.textContent = letter;
  return mark;
}

// ------------------------------------------------------------------ views

function showView(name) {
  $('#view-list').classList.toggle('hidden', name !== 'list');
  $('#view-editor').classList.toggle('hidden', name !== 'editor');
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
  if (!confirm(`Delete provider "${p.id}"?\nA timestamped backup of the config is kept before any write.`)) return;
  try {
    const result = await api(`/api/providers/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
    toast(`Deleted "${p.id}". Backup: ${result.backup || '—'}`, 'ok', 6000);
    await refreshConfig();
  } catch (err) {
    toast(`Delete failed: ${err.message}`, 'err', 6000);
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
    showView('list');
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
  $('#btn-refresh').addEventListener('click', () => refreshConfig().catch((e) => toast(e.message, 'err')));
  $('#search').addEventListener('input', renderList);
  $('#btn-new').addEventListener('click', newFromPreset);
  $('#btn-back').addEventListener('click', () => showView('list'));
  $('#btn-cancel').addEventListener('click', () => showView('list'));
  $('#btn-save').addEventListener('click', saveProvider);
  $('#btn-save-2').addEventListener('click', (e) => {
    e.preventDefault();
    saveProvider();
  });
  $('#editor-form').addEventListener('submit', (e) => e.preventDefault());
  $('#btn-test').addEventListener('click', testEndpoint);
  $('#btn-discover').addEventListener('click', discoverModels);
  $('#btn-delete').addEventListener('click', () => {
    const d = state.draft;
    if (d && !d.isNew) deleteProvider({ id: d.id }).then(() => showView('list'));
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
    await refreshConfig();
    showView('list');
  } catch (err) {
    toast(`Failed to start: ${err.message}`, 'err', 10000);
  }
}

init();