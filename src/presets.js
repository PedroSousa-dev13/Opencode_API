/**
 * presets.js — provider templates for the "new provider" flow.
 *
 * Every preset produces a provider entry in the same shape the global config
 * already uses (package + settings + models + headers). The user can always
 * edit the package/settings afterwards, so presets are starting points, not
 * contracts.
 */

const OPENAI_COMPATIBLE = '@opencode/ai/providers/openai-compatible';

export const PRESETS = [
  {
    id: 'openai-compatible',
    label: 'OpenAI Compatible',
    description: 'Generic OpenAI-compatible endpoint (LM Studio, LocalAI, custom gateways…)',
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: { provider: '', baseURL: '', apiKey: '' },
    },
  },
  {
    id: 'openai',
    label: 'OpenAI',
    description: 'api.openai.com',
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: { provider: 'openai', baseURL: 'https://api.openai.com/v1', apiKey: '' },
    },
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'api.anthropic.com',
    provider: {
      package: '@opencode/ai/providers/anthropic',
      settings: { provider: 'anthropic', baseURL: 'https://api.anthropic.com/v1', apiKey: '' },
    },
  },
  {
    id: 'google',
    label: 'Google',
    description: 'Gemini via the OpenAI-compatible endpoint',
    provider: {
      package: '@opencode/ai/providers/google',
      settings: { provider: 'google', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', apiKey: '' },
    },
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    description: 'openrouter.ai/api/v1',
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: { provider: 'openrouter', baseURL: 'https://openrouter.ai/api/v1', apiKey: '' },
    },
  },
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Local Ollama server',
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: { provider: 'ollama', baseURL: 'http://localhost:11434/v1', apiKey: 'ollama' },
    },
  },
  {
    id: 'vllm',
    label: 'vLLM',
    description: 'Local vLLM OpenAI-compatible server',
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: { provider: 'vllm', baseURL: 'http://localhost:8000/v1', apiKey: '' },
    },
  },
  {
    id: 'kaggle',
    label: 'Kaggle Notebook (proxy)',
    description: 'Kaggle notebook running an OpenAI-compatible server on port 8080',
    kaggle: true,
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: { provider: 'kaggle', baseURL: '', apiKey: 'kaggle' },
      headers: { 'Accept-Encoding': 'identity' },
    },
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Empty provider — edit the package, settings and headers yourself',
    provider: {
      package: OPENAI_COMPATIBLE,
      settings: {},
    },
  },
];

export function getPreset(id) {
  return PRESETS.find((p) => p.id === id) || null;
}