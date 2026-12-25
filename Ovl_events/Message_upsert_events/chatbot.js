'use strict';

/**
 * Chatbot "agent" OVL-MD-V2.
 *
 * Backends (AI_PROVIDER) :
 *   - openrouter (défaut, recommandé) : clé gratuite sur https://openrouter.ai/keys
 *     -> modèles :free rapides + recherche web (openrouter:web_search)
 *     -> permet aussi de déclencher les commandes du bot via function calling
 *   - gemini / openai : clé directe
 *   - pollinations : fallback sans clé (limité à 1 réponse / 45 s par IP)
 *
 * Variables d'env :
 *   AI_PROVIDER, AI_API_KEY, AI_MODEL, AI_SYSTEM_PROMPT, AI_ENABLE_TOOLS (défaut true)
 */
const axios = require('axios');
const { ChatbotConf } = require('../../DataBase/chatbot');
const { cmd } = require('../../lib/ovlcmd');

const PROVIDER = (process.env.AI_PROVIDER || 'openrouter').toLowerCase();
const API_KEY = process.env.AI_API_KEY || '';
const DEFAULT_MODEL = PROVIDER === 'openrouter'
  ? 'nvidia/nemotron-3.5-lightning:free'
  : PROVIDER === 'gemini' ? 'gemini-2.0-flash' : 'gpt-4o-mini';
const AI_MODEL = process.env.AI_MODEL || DEFAULT_MODEL;
// Modèles gratuits OpenRouter de secours (rapides, sans carte bancaire)
const FREE_FALLBACK_MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'liquid/lfm-3-1.7b:free',
  'openrouter/free',
];
const ENABLE_TOOLS = process.env.AI_ENABLE_TOOLS !== 'false';
const SYSTEM_PROMPT = process.env.AI_SYSTEM_PROMPT ||
  "Tu es OVL, l'assistant WhatsApp de OVL-MD-V2. Tu réponds en français, de façon naturelle, concise et rapide (2 à 5 phrases maximum).";

// Commandes que l'IA a le droit de lancer (jamais les commandes Owner/Admin/Système).
const ALLOWED_COMMANDS = new Set([
  'play', 'song', 'video', 'yta', 'ytv', 'tiktok', 'tiktokaudio', 'tiktokimage',
  'igdl', 'twitterdl', 'fbdl', 'app',
  'meteo', 'wiki', 'google', 'search', 'img', 'github', 'imdb', 'anime',
  'lyrics', 'shazam', 'translate', 'tts',
  'ping', 'uptime', 'system_status', 'tempmail', 'tempinbox',
  'menu', 'description', 'help', 'allmenu', 'support', 'repo', 'owner', 'developpeur',
  'rank', 'toprank', 'profile', 'myecon', 'tictactoe', 'slot', 'ship',
]);

const MAX_TOOL_ROUNDS = 3;

// Historique léger en mémoire (max 16 messages par conversation, 8 derniers envoyés)
const histories = new Map();
const HISTORY_LIMIT = 8;
const POLLINATIONS_COOLDOWN_MS = 46000;
let lastPollinationsAt = 0;

function historyKey(jid, userJid) {
  return `${jid}::${userJid}`;
}

function remember(key, role, content) {
  const list = histories.get(key) || [];
  list.push({ role, content: String(content).slice(0, 1500) });
  if (list.length > 16) list.splice(0, list.length - 16);
  histories.set(key, list);
}

function truncateToolResult(text) {
  const s = String(text || '');
  return s.length > 1800 ? s.slice(0, 1800) + '…' : s;
}

/**
 * Exécute une commande du bot au nom de l'utilisateur, via un faux "repondre"
 * qui capture la sortie au lieu de l'envoyer directement (l'IA la reformule).
 */
async function runBotCommand(jid, sock, ctx, commandName, argsText) {
  const name = String(commandName || '').toLowerCase().replace(/^\W+/, '');
  if (!ALLOWED_COMMANDS.has(name)) {
    return `Commande "${name}" non autorisée pour le chatbot.`;
  }
  const entry = cmd.find((c) =>
    c.nom_cmd?.toLowerCase() === name || c.alias?.some((a) => String(a).toLowerCase() === name)
  );
  if (!entry || typeof entry.fonction !== 'function') {
    return `Commande "${name}" introuvable ou non exécutable.`;
  }

  const outputs = [];
  const captureReply = async (text) => {
    outputs.push(typeof text === 'string' ? text : JSON.stringify(text));
  };
  const safeCtx = {
    ...ctx,
    arg: String(argsText || '').trim().split(/\s+/).filter(Boolean),
    repondre: captureReply,
    texte: `${ctx.prefixe || '.'}${name} ${argsText || ''}`.trim(),
  };

  try {
    await entry.fonction(jid, sock, safeCtx);
    return outputs.length ? truncateToolResult(outputs.join('\n')) : 'Commande exécutée (média envoyé ou aucune sortie texte).';
  } catch (e) {
    return `Erreur pendant la commande ${name} : ${e?.message || e}`;
  }
}

const BOT_TOOL = {
  type: 'function',
  function: {
    name: 'run_bot_command',
    description:
      "Exécute une commande du bot WhatsApp et renvoie son résultat. Utilise-la quand l'utilisateur demande une musique, une vidéo, la météo, une recherche, une traduction, un anime, des paroles, le statut du bot, etc. Ne lance jamais de commande d'administration.",
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Nom de la commande sans préfixe (ex: play, meteo, wiki, google, translate, img, lyrics, ping).',
        },
        args: {
          type: 'string',
          description: 'Arguments de la commande (ex: "never gonna give you up" ou "Abidjan").',
        },
      },
      required: ['command', 'args'],
    },
  },
};

const WEB_TOOL = { type: 'openrouter:web_search' };
const WANTS_WEB = /\b(actu|actualit[eé]|nouvelle|nouvelles|aujourd'?hui|hier|2025|2026|en direct|r[eé]sultat|score|cours|prix|m[eé]t[eé]o\s+de|qui\s+a\s+gagn[eé]|derni[eè]re|derni[eè]res|news|info|recherche\s+web)\b/i;

function buildAgentTools(provideWebSearch) {
  const tools = [];
  if (provideWebSearch) tools.push(WEB_TOOL);
  if (ENABLE_TOOLS) tools.push(BOT_TOOL);
  return tools;
}

async function openRouterOnce(model, messages, jid, sock, ctx, useWeb) {
  const tools = buildAgentTools(useWeb);
  let convo = [{ role: 'system', content: SYSTEM_PROMPT }, ...messages];
  let finalText = '';
  const bodyBase = { model, max_tokens: 1200, temperature: 0.7 };
  const headers = {
    Authorization: `Bearer ${API_KEY}`,
    'Content-Type': 'application/json',
    'HTTP-Referer': 'https://github.com/BLACKDA4/OVL-MD-V2',
    'X-Title': 'OVL-MD-V2',
  };

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const body = { ...bodyBase, messages: convo };
    if (tools.length) body.tools = tools;
    const res = await axios.post('https://openrouter.ai/api/v1/chat/completions', body, { headers, timeout: 25000 });
    const msg = res.data?.choices?.[0]?.message;
    const content = (msg?.content || '').trim();
    // Certains modèles renvoient le raisonnement dans reasoning et un content vide
    const reasoning = (msg?.reasoning || msg?.reasoning_content || '').trim();
    const toolCalls = msg?.tool_calls || [];

    if (!toolCalls.length) {
      finalText = content || reasoning;
      break;
    }

    convo.push(msg);
    for (const call of toolCalls) {
      let result = '';
      if (call.function?.name === 'run_bot_command') {
        let parsed = {};
        try { parsed = JSON.parse(call.function.arguments || '{}'); } catch {}
        result = await runBotCommand(jid, sock, ctx, parsed.command, parsed.args);
      } else {
        result = 'Outil inconnu.';
      }
      convo.push({ role: 'tool', tool_call_id: call.id, content: truncateToolResult(result) });
    }
  }
  return finalText;
}

async function askOpenRouter(messages, jid, sock, ctx) {
  const models = [...new Set([AI_MODEL, ...FREE_FALLBACK_MODELS])];
  const lastText = messages[messages.length - 1]?.content || '';
  const tryWeb = ENABLE_TOOLS && WANTS_WEB.test(lastText);
  let lastErr = null;

  // 1) Essai principal (avec outils, + web search si la question demande de l'actu)
  for (const model of models.slice(0, 3)) {
    try {
      const text = await openRouterOnce(model, messages, jid, sock, ctx, tryWeb);
      if (text) return text;
      console.warn('[Chatbot] Réponse vide avec', model, '-> nouvel essai');
    } catch (e) {
      lastErr = e;
      console.error('[Chatbot] Échec', model, e?.response?.status, e?.response?.data?.error?.message || e.message);
      if (e?.response?.status === 401 || e?.response?.status === 403) throw e;
      if (e?.response?.status === 402) throw e;
    }
  }

  // 2) Fallback sans outils ni web search (évite les erreurs de server tool beta)
  for (const model of models) {
    try {
      const body = {
        model,
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
        max_tokens: 800,
      };
      const res = await axios.post('https://openrouter.ai/api/v1/chat/completions', body, {
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://github.com/BLACKDA4/OVL-MD-V2',
          'X-Title': 'OVL-MD-V2',
        },
        timeout: 20000,
      });
      const msg = res.data?.choices?.[0]?.message;
      const text = (msg?.content || msg?.reasoning || '').trim();
      if (text) return text;
    } catch (e) {
      lastErr = e;
      console.error('[Chatbot] Fallback sans outils échoué', model, e?.response?.status || e.message);
      if (e?.response?.status === 401 || e?.response?.status === 403 || e?.response?.status === 402) throw e;
    }
  }

  throw lastErr || new Error('Aucun modèle OpenRouter disponible');
}

async function askGemini(messages) {
  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(AI_MODEL)}:generateContent?key=${encodeURIComponent(API_KEY)}`;
  const res = await axios.post(url, {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents,
  }, { timeout: 25000 });
  return (res.data?.candidates?.[0]?.content?.parts || [])
    .map((p) => p.text || '')
    .join('')
    .trim();
}

async function askOpenAI(messages) {
  const res = await axios.post(
    'https://api.openai.com/v1/chat/completions',
    { model: AI_MODEL, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages] },
    { headers: { Authorization: `Bearer ${API_KEY}` }, timeout: 25000 }
  );
  return (res.data?.choices?.[0]?.message?.content || '').trim();
}

async function askPollinations(messages) {
  const wait = POLLINATIONS_COOLDOWN_MS - (Date.now() - lastPollinationsAt);
  if (wait > 0) {
    return `⏳ Mode gratuit limité à 1 réponse / 45 s (${Math.ceil(wait / 1000)} s). Ajoute une clé OpenRouter gratuite (AI_API_KEY) pour un chatbot rapide et illimité-ish.`;
  }
  const headers = {};
  if (API_KEY) headers.Authorization = `Bearer ${API_KEY}`;
  const res = await axios.post(
    'https://text.pollinations.ai/openai',
    { model: 'openai', messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages] },
    { headers, timeout: 30000 }
  );
  lastPollinationsAt = Date.now();
  return (res.data?.choices?.[0]?.message?.content || res.data?.text || '').toString().trim();
}

async function generateReply(messages, jid, sock, ctx) {
  if (PROVIDER === 'openrouter' && API_KEY) return askOpenRouter(messages, jid, sock, ctx);
  if (PROVIDER === 'pollinations') return askPollinations(messages);
  if (API_KEY) {
    if (PROVIDER === 'openai') return askOpenAI(messages);
    return askGemini(messages);
  }
  return askPollinations(messages);
}

/**
 * Appelé depuis Ovl_events/message_upsert.js :
 * chatbot(jid, isGroup, text, repondre, participants, botJid, ownerJid, userJid, sock, ctx)
 */
async function chatbot(
  jid,
  isGroup,
  text,
  repondre,
  participants,
  botJid,
  ownerJid,
  userJid,
  sock,
  ctx
) {
  try {
    if (!text || typeof text !== 'string') return;
    const trimmed = text.trim();
    if (!trimmed) return;

    const conf = await ChatbotConf.findByPk('1');
    if (!conf) return;

    let enabledIds = [];
    try { enabledIds = JSON.parse(conf.enabled_ids || '[]'); } catch { enabledIds = []; }

    const activatedHere = enabledIds.includes(jid);
    const activatedGlobally = isGroup
      ? conf.chatbot_gc === 'oui'
      : conf.chatbot_pm === 'oui';
    if (!(activatedHere || activatedGlobally)) return;

    const key = historyKey(jid, userJid || 'unknown');
    const history = histories.get(key) || [];
    const messages = [
      ...history.slice(-HISTORY_LIMIT),
      { role: 'user', content: trimmed.slice(0, 1500) },
    ];

    const reply = await generateReply(messages, jid, sock, ctx);
    if (!reply) return;
    if (reply.startsWith('⏳')) return await repondre(reply);

    remember(key, 'user', trimmed.slice(0, 1500));
    remember(key, 'assistant', reply.slice(0, 2000));

    return await repondre(reply.slice(0, 3000));
  } catch (err) {
    const status = err?.response?.status;
    console.error('[Chatbot] Erreur (' + PROVIDER + ', ' + AI_MODEL + '):', status || '', err?.response?.data?.error?.message || err?.message || err);
    try {
      if (status === 402) return await repondre('⚠️ Quota IA atteint (OpenRouter). Vérifie le solde ou la limite gratuite :free (50 req/jour).');
      if (status === 401 || status === 403) return await repondre('⚠️ Clé IA invalide (AI_API_KEY) ou modèle non autorisé.');
      if (status === 429) return await repondre('⏳ Trop de requêtes IA, réessaie dans quelques secondes.');
      return await repondre('⚠️ Le chatbot IA est momentanément indisponible (' + (status || err?.code || 'erreur réseau') + '). Réessaie dans un instant.');
    } catch (sendErr) {
      console.error('[Chatbot] Impossible d’envoyer le message d’erreur:', sendErr?.message);
    }
  }
}

module.exports = chatbot;
