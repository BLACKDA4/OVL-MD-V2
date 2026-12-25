'use strict';

/**
 * Helpers IA partagés (chatbot + commandes .gpt/.gemini/etc.).
 *
 * API compatibles OpenAI, choisies par AI_PROVIDER :
 *   - openrouter (défaut) : modèles gratuits :free + recherche web (openrouter:web_search)
 *   - gemini : API OpenAI-compatible de Google AI Studio (clé AI_API_KEY, gratuite)
 *       ex. AI_API_KEY=AQ... ou AIza... (https://aistudio.google.com/apikey)
 *   - openai / autre compatible : AI_BASE_URL + AI_API_KEY (+ AI_MODEL)
 *   - pollinations : gratuit sans clé (limité à ~1 réponse / 45 s par IP)
 *
 * Un dernier recours Pollinations est tenté automatiquement si le fournisseur
 * principal échoue (chatbot uniquement, pour respecter le quota).
 *
 * Variables d'env :
 *   AI_API_KEY, AI_BASE_URL, AI_PROVIDER, AI_MODEL
 *   POLLINATIONS_API_KEY (optionnel), POLLINATIONS_MODEL (défaut openai)
 */
const axios = require('axios');

const OPENROUTER_BASE = 'https://openrouter.ai/api/v1';
const GEMINI_OPENAI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
const OPENAI_BASE = 'https://api.openai.com/v1';
const POLLINATIONS_CHAT_URL = 'https://text.pollinations.ai/openai';
const WEB_SEARCH_TOOL = { type: 'openrouter:web_search' };

const HEADERS_BASE = {
  'Content-Type': 'application/json',
  'HTTP-Referer': 'https://github.com/BLACKDA4/OVL-MD-V2',
  'X-Title': 'OVL-MD-V2',
};

// Modèles gratuits OpenRouter connus (sans carte bancaire). Complétés par la liste live /models.
const STATIC_FREE_MODELS = [
  'openrouter/free',
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'liquid/lfm-3-1.7b:free',
  'z-ai/glm-5.3:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'scaledown/toolcall:free',
];

// Modèles Gemini de secours si la liste live /models est indisponible.
const STATIC_GEMINI_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-flash-lite',
  'gemini-pro-latest',
];

const STATIC_OPENAI_MODELS = ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'];

// Modèles non conversationnels à ignorer dans les listes live (embeddings, TTS, images, etc.).
const NON_CHAT_RE = /(embedding|embed|tts|audio|native-audio|live|transcribe|computer-use|robotics|deep-research|antigravity|genie|lyria|aqa|veo|imagen|image|nano-banana|sora|whisper|moderation|realtime|dall-e|codex|instruct|babbage|davinci|curie|ada|search-preview|omni)/i;

function cleanValue(v) {
  return String(v ?? '').trim().replace(/^["']|["']$/g, '').trim();
}

/** Nom du fournisseur normalisé : openrouter, gemini, openai, pollinations, ou autre. */
function getProvider() {
  const raw = cleanValue(process.env.AI_PROVIDER).toLowerCase();
  if (!raw) return 'openrouter';
  if (['gemini', 'google', 'google-ai', 'googleai', 'google_ai'].includes(raw)) return 'gemini';
  return raw;
}

function getApiKey() {
  return cleanValue(process.env.AI_API_KEY);
}

// Alias historique conservé pour compatibilité.
const getOpenRouterKey = getApiKey;

function getApiBase(provider = getProvider()) {
  const override = cleanValue(process.env.AI_BASE_URL).replace(/\/+$/, '');
  if (override) return override;
  if (provider === 'gemini') return GEMINI_OPENAI_BASE;
  if (provider === 'openai') return OPENAI_BASE;
  return OPENROUTER_BASE;
}

function chatCompletionsUrl(provider = getProvider()) {
  return `${getApiBase(provider)}/chat/completions`;
}

function modelsUrl(provider = getProvider()) {
  return `${getApiBase(provider)}/models`;
}

function authHeaders(key = getApiKey(), provider = getProvider()) {
  const headers = { Authorization: `Bearer ${key}` };
  // L'API Gemini accepte aussi la clé via x-goog-api-key.
  if (provider === 'gemini' || /generativelanguage\.googleapis\.com/i.test(getApiBase(provider))) {
    headers['x-goog-api-key'] = key;
  }
  return headers;
}

function defaultModelFor(provider = getProvider()) {
  if (provider === 'gemini') return 'gemini-flash-lite-latest';
  if (provider === 'openai') return 'gpt-4o-mini';
  if (provider === 'openrouter') return 'nvidia/nemotron-3.5-lightning:free';
  return '';
}

/** Modèle demandé (AI_MODEL) ou modèle par défaut du fournisseur. */
function getConfiguredModel() {
  const provider = getProvider();
  return cleanValue(process.env.AI_MODEL) || defaultModelFor(provider);
}

function isChatModelId(id, provider) {
  const s = String(id || '').toLowerCase();
  if (!s) return false;
  if (NON_CHAT_RE.test(s)) return false;
  if (provider === 'gemini') return s.startsWith('gemini');
  return true;
}

function rankModel(id, provider) {
  const s = String(id || '').toLowerCase();
  if (provider !== 'gemini') return 0;
  if (s === 'gemini-flash-lite-latest') return 0;
  const stableLite = s.match(/^gemini-(\d+(?:\.\d+)?)-flash-lite$/);
  if (stableLite) {
    const ver = parseFloat(stableLite[1]);
    // Les versions 2.5 peuvent être fermées aux nouveaux comptes : on les essaie après les >= 3.
    return 10 - ver + (ver < 3 ? 8 : 0);
  }
  const stableFlash = s.match(/^gemini-(\d+(?:\.\d+)?)-flash$/);
  if (stableFlash) return 20 - parseFloat(stableFlash[1]);
  if (s === 'gemini-flash-latest') return 25;
  if (s.includes('-flash') && !s.includes('preview')) return 30;
  if (s.includes('-flash')) return 40;
  if (s.includes('-pro')) return 50;
  return 70;
}

let modelsCache = { at: 0, models: [], failedAt: 0, key: '' };
const MODELS_TTL_MS = 30 * 60 * 1000;
const MODELS_FAIL_TTL_MS = 5 * 60 * 1000;

/** Liste live des modèles (format interne { id, tools }). */
async function fetchModels() {
  const provider = getProvider();
  const cacheKey = `${provider}|${getApiBase(provider)}`;
  if (modelsCache.key !== cacheKey) {
    modelsCache = { at: 0, models: [], failedAt: 0, key: cacheKey };
  }
  if (modelsCache.models.length && Date.now() - modelsCache.at < MODELS_TTL_MS) {
    return modelsCache.models;
  }
  if (Date.now() - modelsCache.failedAt < MODELS_FAIL_TTL_MS) return modelsCache.models;

  try {
    const headers = { 'HTTP-Referer': HEADERS_BASE['HTTP-Referer'], 'X-Title': HEADERS_BASE['X-Title'] };
    if (getApiKey()) Object.assign(headers, authHeaders(getApiKey(), provider));
    const res = await axios.get(modelsUrl(provider), { headers, timeout: 12000 });
    const raw = Array.isArray(res.data?.data)
      ? res.data.data
      : Array.isArray(res.data?.models) ? res.data.models : [];

    let list = [];
    if (provider === 'openrouter') {
      list = raw
        .filter((m) => m && typeof m.id === 'string')
        .filter((m) => m.id === 'openrouter/free' || /:free$/.test(m.id))
        .filter((m) => !m.id.startsWith('~'))
        .filter((m) => {
          const modality = String(m.architecture?.modality || 'text');
          return modality.includes('text');
        })
        .map((m) => ({
          id: m.id,
          tools: Array.isArray(m.supported_parameters) && m.supported_parameters.includes('tools'),
        }));
    } else {
      const seen = new Set();
      list = raw
        .filter((m) => m && typeof m.id === 'string')
        .map((m) => (provider === 'gemini' || /googleapis\.com/i.test(getApiBase(provider)))
          ? String(m.id).replace(/^models\//, '')
          : m.id)
        .filter((id) => isChatModelId(id, provider))
        .filter((id) => {
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        })
        .map((id) => ({ id, tools: true }));
    }

    if (list.length) {
      modelsCache = { at: Date.now(), models: list, failedAt: modelsCache.failedAt, key: cacheKey };
    } else {
      modelsCache.failedAt = Date.now();
    }
  } catch (e) {
    modelsCache.failedAt = Date.now();
    console.warn('[AI] Liste des modèles indisponible :', classifyError(e).detail.slice(0, 160));
  }
  return modelsCache.models;
}

// Alias rétrocompatible.
const fetchFreeModels = fetchModels;

/**
 * Ordre des modèles à essayer : modèle demandé, puis liste live, puis secours statiques.
 */
async function getCandidateModels(preferred) {
  const provider = getProvider();
  const dynamic = await fetchModels();
  const wanted = cleanValue(preferred);

  if (provider === 'openrouter') {
    const dynTools = dynamic.filter((m) => m.tools && m.id !== 'openrouter/free').map((m) => m.id);
    const dynAll = dynamic.filter((m) => m.id !== 'openrouter/free').map((m) => m.id);
    return [...new Set([wanted, 'openrouter/free', ...dynTools, ...dynAll, ...STATIC_FREE_MODELS].filter(Boolean))];
  }

  const ids = dynamic
    .map((m) => m.id)
    .sort((a, b) => rankModel(a, provider) - rankModel(b, provider));
  const statics = provider === 'gemini'
    ? STATIC_GEMINI_MODELS
    : provider === 'openai' ? STATIC_OPENAI_MODELS : [];
  return [...new Set([wanted, ...ids, ...statics].filter(Boolean))];
}

function classifyError(err) {
  const status = Number(err?.response?.status || err?.status || err?.lastStatus || 0) || null;
  const data = err?.response?.data;
  let detail = '';
  if (data) {
    if (typeof data === 'string') detail = data;
    else if (Array.isArray(data) && data[0]?.error?.message) detail = data[0].error.message;
    else detail = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message || '';
  }
  if (!detail) detail = err?.lastDetail || err?.message || String(err || '');
  detail = cleanValue(String(detail).replace(/\s+/g, ' ')).slice(0, 500);
  const lower = detail.toLowerCase();
  const toolPhrase = /support tool use|tool use|tool calling|function calling|does not support tools?|tools? (?:are|is) not supported/i.test(lower);
  const noEndpoints = status === 404 && lower.includes('no endpoints found');
  // OpenRouter renvoie 404 "No endpoints found that support tool use" quand aucun
  // provider du modèle gratuit n'accepte les outils à cet instant.
  const toolUnsupported = Boolean(toolPhrase && [400, 404, 422].includes(status)) || (noEndpoints && toolPhrase);
  return {
    status,
    detail,
    code: err?.code || null,
    toolUnsupported,
    noEndpoints,
    auth: status === 401 || status === 403,
    quota: status === 402,
    rate: status === 429,
  };
}

function extractContent(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

/**
 * Un appel API compatible OpenAI (sans boucle d'outils).
 * Retourne { text, content, reasoning, toolCalls, message, finish, model }.
 */
async function openRouterChat({
  model,
  messages,
  tools,
  toolChoice,
  maxTokens = 1200,
  temperature = 0.7,
  timeout = 30000,
  key = getApiKey(),
  provider = getProvider(),
}) {
  if (!key) throw new Error('AI_API_KEY manquante');
  const body = { model, messages, max_tokens: maxTokens, temperature };
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
  }
  const res = await axios.post(chatCompletionsUrl(provider), body, {
    headers: { ...HEADERS_BASE, ...authHeaders(key, provider) },
    timeout,
  });
  const choice = res.data?.choices?.[0];
  const msg = choice?.message || {};
  const content = extractContent(msg.content);
  const reasoning = extractContent(msg.reasoning || msg.reasoning_content);
  return {
    text: content || reasoning,
    content,
    reasoning,
    toolCalls: Array.isArray(msg.tool_calls) ? msg.tool_calls : [],
    message: msg,
    finish: choice?.finish_reason,
    model: res.data?.model || model,
  };
}

/**
 * Pollinations (gratuit, sans clé, limité à ~1 requête/45 s par IP).
 */
async function pollinationsChat(messages, { timeout = 30000, model } = {}) {
  const url = cleanValue(process.env.POLLINATIONS_API_URL) || POLLINATIONS_CHAT_URL;
  const key = cleanValue(process.env.POLLINATIONS_API_KEY);
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await axios.post(
    url,
    { model: cleanValue(model) || cleanValue(process.env.POLLINATIONS_MODEL) || 'openai', messages },
    { headers, timeout }
  );
  const msg = res.data?.choices?.[0]?.message;
  const text = extractContent(msg?.content) || extractContent(res.data?.text) || extractContent(res.data);
  if (!text) throw new Error('Réponse Pollinations vide');
  return text;
}

/**
 * Réponse texte simple (sans outils) pour les commandes IA et secours chatbot.
 * Essaie plusieurs modèles du fournisseur configuré puis bascule sur Pollinations.
 * Retourne { text, model, provider, attempts }.
 */
async function chatText(messages, {
  preferred,
  maxTokens = 900,
  temperature = 0.7,
  web = false,
  timeout = 30000,
  key = getApiKey(),
  maxModels = 6,
  exclude = [],
  allowPollinations = true,
  provider = getProvider(),
} = {}) {
  const excluded = new Set([...exclude].map((m) => cleanValue(m)).filter(Boolean));
  const attempts = [];
  let lastErr = null;

  if (key && provider !== 'pollinations') {
    const candidates = (await getCandidateModels(preferred)).filter((m) => !excluded.has(m));
    const models = candidates.slice(0, Math.max(1, maxModels));
    // La recherche web OpenRouter n'a de sens que sur OpenRouter ; les autres fournisseurs répondent sans.
    const useWebTool = Boolean(web) && provider === 'openrouter';
    for (const model of models) {
      let r;
      try {
        r = await openRouterChat({
          model,
          messages,
          tools: useWebTool ? [WEB_SEARCH_TOOL] : undefined,
          maxTokens,
          temperature,
          timeout,
          key,
          provider,
        });
      } catch (e) {
        const info = classifyError(e);
        lastErr = e;
        attempts.push({ model, tools: useWebTool, status: info.status, detail: info.detail.slice(0, 160) });
        console.warn(`[AI] Échec ${model}${useWebTool ? ' (web)' : ''}${info.status ? ' HTTP ' + info.status : ''} : ${info.detail.slice(0, 160)}`);
        if (info.auth || info.quota) break;
        // Les outils ne sont pas supportés par ce modèle : retenter sans.
        if (useWebTool && [400, 404, 422].includes(info.status)) {
          try {
            r = await openRouterChat({ model, messages, maxTokens, temperature, timeout, key, provider });
            attempts.push({ model, tools: false, ok: true });
          } catch (e2) {
            const info2 = classifyError(e2);
            lastErr = e2;
            attempts.push({ model, tools: false, status: info2.status, detail: info2.detail.slice(0, 160) });
            console.warn(`[AI] Échec ${model} (sans outils)${info2.status ? ' HTTP ' + info2.status : ''} : ${info2.detail.slice(0, 160)}`);
            if (info2.auth || info2.quota) break;
            continue;
          }
        } else {
          continue;
        }
      }
      if (r?.text) {
        return { text: r.text, model: r.model || model, provider, attempts };
      }
      attempts.push({ model, empty: true });
      lastErr = lastErr || new Error(`Réponse vide de ${model}`);
    }
  }

  if (allowPollinations) {
    try {
      const text = await pollinationsChat(messages, { timeout });
      if (text) {
        console.warn('[AI] Réponse fournie par Pollinations (fallback)');
        return { text, model: 'pollinations', provider: 'pollinations', attempts };
      }
    } catch (e) {
      const info = classifyError(e);
      lastErr = lastErr || e;
      attempts.push({ provider: 'pollinations', status: info.status, detail: info.detail.slice(0, 160) });
      console.warn('[AI] Fallback Pollinations échoué :', info.detail.slice(0, 160));
    }
  }

  const err = new Error(lastErr?.message || 'Aucun fournisseur IA disponible');
  err.attempts = attempts;
  err.cause = lastErr;
  err.lastStatus = classifyError(lastErr).status;
  err.lastDetail = classifyError(lastErr).detail;
  throw err;
}

module.exports = {
  OPENROUTER_CHAT_URL: `${OPENROUTER_BASE}/chat/completions`,
  OPENROUTER_MODELS_URL: `${OPENROUTER_BASE}/models`,
  GEMINI_OPENAI_BASE,
  STATIC_FREE_MODELS,
  STATIC_GEMINI_MODELS,
  WEB_SEARCH_TOOL,
  cleanValue,
  getProvider,
  getApiKey,
  getOpenRouterKey,
  getApiBase,
  getConfiguredModel,
  defaultModelFor,
  getCandidateModels,
  fetchModels,
  fetchFreeModels,
  classifyError,
  errorInfo: classifyError,
  extractContent,
  openRouterChat,
  pollinationsChat,
  chatText,
};
