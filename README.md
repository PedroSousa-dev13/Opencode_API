# opencode_change

Desktop app (Electron) + local web mode to **view and manage OpenCode providers**
in the global config (`~/.config/opencode/opencode.jsonc`, fallback `opencode.json`).

- Fully local: the server binds to `127.0.0.1:4317` and never exposes the network.
- Desktop mode (`npm run desktop`): a standalone Electron window — no browser tabs
  or address bar. Electron is the only runtime dependency (electron-builder is a
  devDependency used only to build the Windows installer); the server itself uses
  only Node built-ins.
- Web mode (`npm start`): zero dependencies — Node's built-in HTTP server +
  vanilla HTML/CSS/JS.
- JSONC-safe edits: comments, indentation and key order are preserved; writes are
  atomic (temp file + rename) with a timestamped backup of the old file.
- Only the **global** config is ever touched — project configs are ignored.

## Screenshots

All screenshots use a sanitized demo config with dummy keys — the real global
config is never captured.

Provider list with vendor brand icons:

![Provider list with vendor brand icons](docs/screenshots/providers.png)

Provider editor:

![Provider editor](docs/screenshots/editor.png)

## Run

```powershell
cd C:\Users\pedri\Desktop\opencode_change
npm run desktop  # desktop app: standalone Electron window
```

Web mode instead (no window; open it in your browser):

```powershell
npm start        # or: node src/server.js
```

Open http://127.0.0.1:4317

If a server is already listening on the port, desktop mode reuses it instead of
starting a second one.

```powershell
npm test         # unit tests (node:test, no dependencies)
npm run dist     # build the Windows installer into dist/ (electron-builder)
```

The release installer is `opencode_change-setup-<version>.exe` (NSIS, per-user,
lets you pick the install folder). Download the latest build from
[GitHub Releases](https://github.com/PedroSousa-dev13/Opencode_API/releases/latest).

Point the app at a different file (e.g. a copy, for safe experiments):

```powershell
$env:OPENCODE_CHANGE_CONFIG = "C:\path\to\copy.jsonc"
npm start
```

## Features

- **Provider list** with search, key-type badges (`inline` / `{env:VAR}` / none),
  model counts and Kaggle-proxy detection.
- **Vendor brand marks**: each provider card shows the vendor icon detected from
  the id, name, baseURL or package (NVIDIA, Google/Gemini, OpenAI, Anthropic,
  OpenRouter, Ollama, vLLM, Kaggle, DeepSeek, Groq, Mistral, xAI/Grok, Qwen,
  Kimi, Perplexity, Hugging Face, Azure, AWS Bedrock, LM Studio, Copilot,
  MiniMax, Together, Fireworks, DeepInfra, Cohere, Cerebras, SambaNova, …),
  with a local-server glyph or toned monogram fallback.
- **Add from preset**: OpenAI Compatible, OpenAI, Anthropic, Google, OpenRouter,
  Ollama, vLLM, Kaggle Notebook (proxy), or fully custom.
- **Editor** for name, package, `settings.baseURL`, `settings.provider`, API key
  (inline, hidden with reveal, or `{env:VAR}`), headers, models (with context /
  output limits), extra settings and `compatibility.supportsDeveloperRole`.
- **Kaggle helper**: paste the notebook link; the app appends (and preserves)
  the `/proxy/8080/v1` suffix and previews the resulting baseURL. Without the
  suffix the client would hit `/proxy/chat/completions` and get a 404.
- **Test endpoint**: `GET <baseURL>/models` with latency, status and model list;
  **Discover** adds found models to the form (you still decide to save).
- **Delete** with confirmation; every write keeps a backup like
  `opencode.jsonc.bak-<timestamp>`.

## Safety notes

- API keys are masked in list responses; the detail endpoint returns the real
  value only over localhost. Malformed `{env:...}` placeholders are rejected.
- Mutating requests must come from a `127.0.0.1`/`localhost` origin and a
  matching Host header (DNS-rebinding guard); bodies are capped at 1 MB.
- The new file content is re-parsed as JSONC before it is written.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | liveness |
| GET | `/api/config` | config path + provider summaries (keys masked) |
| GET | `/api/presets` | provider presets |
| GET | `/api/providers/:id` | full provider (real key, localhost only) |
| POST | `/api/providers` | create (`id` required) |
| PUT | `/api/providers/:id` | update (unknown provider fields preserved) |
| DELETE | `/api/providers/:id` | delete (backup kept) |
| POST | `/api/providers/:id/test` | test the stored provider |
| POST | `/api/test` | ad-hoc test `{baseURL, apiKey, headers}` |

## Structure

```
electron/
  main.js          # desktop shell: runs the server in-process, opens the window
src/
  server.js        # HTTP server, routing, static files, guards (exports startServer)
  configStore.js   # global config scope, validation, CRUD, atomic writes
  jsonc.js         # JSONC parser + format/comment-preserving editor
  presets.js       # provider templates
  kaggle.js        # Kaggle proxy URL normalization
  endpointTest.js  # /models connectivity test + discovery
public/
  index.html / app.js / brands.js / style.css
build/
  icon.png         # app/installer icon (512x512)
docs/
  screenshots/     # README screenshots (sanitized demo config)
tests/
  jsonc.test.js / kaggle.test.js / configStore.test.js / server.test.js /
  brands.test.js / ui.test.js
```