'use strict';

/**
 * Helpers IA partagés (chatbot + commandes .gpt/.gemini/etc.).
 *
 * - OpenRouter avec modèles gratuits (:free) : liste dynamique + liste statique de secours.
 * - Gère l'erreur 404 "No endpoints found that support tool use" en retentant sans outils.
 * - Bascule automatique vers Pollinations (gratuit, sans clé) si OpenRouter échoue.
 *
 * Variables d'env :
 *   AI_API_KEY, AI_BASE_URL (défaut https://openrouter.ai/api/v1)
 *   POLLINATIONS_API_KEY (optionnel), POLLINATIONS_MODEL (défaut openai)
 */
const axios = require('axios');

const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const POLLINATIONS_CHAT_URL = 'https://text.pollinations.ai/openai';
const WEB_SEARCH_TOOL = { type: 'openrouter:web_search' };

const HEADERS_BASE = {
  'Content-Type': 'application/json',
  'HTTP-Referer': 'https://github.com/BLACKDA4/OVL-MD-V2',
  'X-Title': 'OVL-MD-V2',
};

// Modèles gratuits connus (sans carte bancaire). Complétés par la liste live /models.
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

function cleanValue(v) {
  return String(v ?? '').trim().replace(/^["']|["']$/g, '').trim();
}

function getOpenRouterKey() {
  return cleanValue(process.env.AI_API_KEY);
}

function getApiBase() {
  return (cleanValue(process.env.AI_BASE_URL) || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
}

function chatCompletionsUrl() {
  return `${getApiBase()}/chat/completions`;
}

function modelsUrl() {
  return `${getApiBase()}/models`;
}

let modelsCache = { at: 0, models: [], failedAt: 0 };
const MODELS_TTL_MS = 30 * 60 * 1000;
const MODELS_FAIL_TTL_MS = 5 * 60 * 1000;

async function fetchFreeModels() {
  if (modelsCache.models.length && Date.now() - modelsCache.at < MODELS_TTL_MS) {
    return modelsCache.models;
  }
  if (Date.now() - modelsCache.failedAt < MODELS_FAIL_TTL_MS) return modelsCache.models;
  try {
    const res = await axios.get(modelsUrl(), {
      headers: { 'HTTP-Referer': HEADERS_BASE['HTTP-Referer'], 'X-Title': HEADERS_BASE['X-Title'] },
      timeout: 12000,
    });
    const list = (res.data?.data || [])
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
    if (list.length) {
      modelsCache = { at: Date.now(), models: list, failedAt: modelsCache.failedAt };
    } else {
      modelsCache.failedAt = Date.now();
    }
  } catch (e) {
    modelsCache.failedAt = Date.now();
    console.warn('[AI] Liste des modèles OpenRouter indisponible :', classifyError(e).detail.slice(0, 160));
  }
  return modelsCache.models;
}

/**
 * Ordre des modèles à essayer : modèle demandé, routeur auto "openrouter/free",
 * modèles gratuits live compatibles outils, autres modèles live, puis statiques.
 */
async function getCandidateModels(preferred) {
  const dynamic = await fetchFreeModels();
  const dynTools = dynamic.filter((m) => m.tools && m.id !== 'openrouter/free').map((m) => m.id);
  const dynAll = dynamic.filter((m) => m.id !== 'openrouter/free').map((m) => m.id);
  const wanted = cleanValue(preferred);
  const list = [wanted, 'openrouter/free', ...dynTools, ...dynAll, ...STATIC_FREE_MODELS].filter(Boolean);
  return [...new Set(list)];
}

function classifyError(err) {
  const status = Number(err?.response?.status || err?.status || err?.lastStatus || 0) || null;
  const data = err?.response?.data;
  let detail = '';
  if (data) {
    if (typeof data === 'string') detail = data;
    else detail = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message || '';
  }
  if (!detail) detail = err?.lastDetail || err?.message || String(err || '');
  detail = cleanValue(detail).slice(0, 500);
  const lower = detail.toLowerCase();
  const toolPhrase = /support tool use|tool use|tool calling|does not support tools?|tools? (?:are|is) not supported|function calling/i.test(lower);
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
 * Un appel OpenRouter / compatible OpenAI (sans boucle d'outils).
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
  key = getOpenRouterKey(),
}) {
  if (!key) throw new Error('AI_API_KEY manquante');
  const body = { model, messages, max_tokens: maxTokens, temperature };
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
  }
  const res = await axios.post(chatCompletionsUrl(), body, {
    headers: { ...HEADERS_BASE, Authorization: `Bearer ${key}` },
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
 * Essaie plusieurs modèles gratuits OpenRouter puis bascule sur Pollinations.
 * Retourne { text, model, provider, attempts }.
 */
async function chatText(messages, {
  preferred,
  maxTokens = 900,
  temperature = 0.7,
  web = false,
  timeout = 30000,
  key = getOpenRouterKey(),
  maxModels = 6,
  exclude = [],
  allowPollinations = true,
} = {}) {
  const excluded = new Set([...exclude].map((m) => cleanValue(m)).filter(Boolean));
  const attempts = [];
  let lastErr = null;

  if (key) {
    const candidates = (await getCandidateModels(preferred)).filter((m) => !excluded.has(m));
    const models = candidates.slice(0, Math.max(1, maxModels));
    for (const model of models) {
      let r;
      try {
        r = await openRouterChat({
          model,
          messages,
          tools: web ? [WEB_SEARCH_TOOL] : undefined,
          maxTokens,
          temperature,
          timeout,
          key,
        });
      } catch (e) {
        const info = classifyError(e);
        lastErr = e;
        attempts.push({ model, tools: web, status: info.status, detail: info.detail.slice(0, 160) });
        console.warn(`[AI] Échec ${model}${web ? ' (web)' : ''}${info.status ? ' HTTP ' + info.status : ''} : ${info.detail.slice(0, 160)}`);
        if (info.auth || info.quota) break;
        // La recherche web / les outils ne sont pas supportés par ce modèle : retenter sans.
        if (web && (info.toolUnsupported || info.status === 400 || info.status === 404)) {
          try {
            r = await openRouterChat({ model, messages, maxTokens, temperature, timeout, key });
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
        return { text: r.text, model: r.model || model, provider: 'openrouter', attempts };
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
  OPENROUTER_CHAT_URL,
  OPENROUTER_MODELS_URL,
  STATIC_FREE_MODELS,
  WEB_SEARCH_TOOL,
  cleanValue,
  getOpenRouterKey,
  getCandidateModels,
  classifyError,
  errorInfo: classifyError,
  extractContent,
  openRouterChat,
  pollinationsChat,
  chatText,
};
