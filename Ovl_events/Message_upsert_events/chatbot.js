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
 *   AI_BASE_URL (optionnel, endpoint compatible OpenAI)
 */
const axios = require('axios');
const { ChatbotConf } = require('../../DataBase/chatbot');
const { cmd } = require('../../lib/ovlcmd');
const {
  cleanValue,
  getOpenRouterKey,
  getCandidateModels,
  classifyError,
  openRouterChat,
  chatText,
  pollinationsChat,
} = require('../../lib/ai');

const PROVIDER = (cleanValue(process.env.AI_PROVIDER) || 'openrouter').toLowerCase();
const DEFAULT_MODEL = PROVIDER === 'openrouter'
  ? 'nvidia/nemotron-3.5-lightning:free'
  : PROVIDER === 'gemini' ? 'gemini-2.0-flash' : 'gpt-4o-mini';
const AI_MODEL = cleanValue(process.env.AI_MODEL) || DEFAULT_MODEL;
const ENABLE_TOOLS = process.env.AI_ENABLE_TOOLS !== 'false';
const SYSTEM_PROMPT = process.env.AI_SYSTEM_PROMPT ||
  "Tu es OVL, l'assistant WhatsApp de OVL-MD-V2. Tu réponds en français, de façon naturelle, concise et rapide (2 à 5 phrases maximum). Utilise les outils disponibles quand c'est utile (recherche web pour l'actualité, commandes du bot pour la musique, la météo, etc.).";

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
const POLLINATIONS_COOLDOWN_MS = 46000;

// Historique léger en mémoire (max 16 messages par conversation, 8 derniers envoyés)
const histories = new Map();
const HISTORY_LIMIT = 8;
let lastPollinationsAt = 0;

console.log(`[Chatbot] Config: provider=${PROVIDER}, model=${AI_MODEL}, tools=${ENABLE_TOOLS ? 'on' : 'off'}, clé=${getOpenRouterKey() ? `oui (${getOpenRouterKey().length} car.)` : 'non'}`);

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
    texte: `${ctx?.prefixe || '.'}${name} ${argsText || ''}`.trim(),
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

function buildAgentTools({ useWeb = false, useTools = true } = {}) {
  const tools = [];
  if (useWeb) tools.push(WEB_TOOL);
  if (useTools && ENABLE_TOOLS) tools.push(BOT_TOOL);
  return tools;
}

/**
 * Boucle agent (function calling) sur un modèle OpenRouter.
 * Retourne le texte final ; lève une erreur classifiable (404 tool use, auth...).
 */
async function openRouterOnce(model, messages, jid, sock, ctx, { useWeb = false, useTools = true, maxTokens = 1200, timeout = 25000 } = {}) {
  const tools = buildAgentTools({ useWeb, useTools });
  const convo = [{ role: 'system', content: SYSTEM_PROMPT }, ...messages];
  let finalText = '';

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await openRouterChat({
      model,
      messages: convo,
      tools: tools.length ? tools : undefined,
      maxTokens,
      temperature: 0.7,
      timeout,
      key: getOpenRouterKey(),
    });
    const content = res.content;
    const reasoning = res.reasoning;
    const toolCalls = res.toolCalls;

    if (!toolCalls.length) {
      finalText = content || reasoning;
      break;
    }

    // Conserver le message assistant exact (avec ses tool_calls) dans la conversation
    convo.push({ ...res.message, role: 'assistant' });
    for (const call of toolCalls) {
      let result = '';
      const fnName = call.function?.name;
      if (fnName === 'run_bot_command') {
        let parsed = {};
        try { parsed = JSON.parse(call.function.arguments || '{}'); } catch {}
        result = await runBotCommand(jid, sock, ctx, parsed.command, parsed.args);
      } else {
        result = 'Outil inconnu.';
      }
      convo.push({ role: 'tool', tool_call_id: call.id, name: fnName, content: truncateToolResult(result) });
    }
  }

  // Dernier tour d'outils atteint sans texte final : demander une synthèse sans outils
  if (!finalText) {
    const res = await openRouterChat({
      model,
      messages: convo,
      maxTokens: 900,
      temperature: 0.7,
      timeout: 20000,
      key: getOpenRouterKey(),
    });
    finalText = res.text;
  }
  return finalText;
}

function summarizeAttempt(attempt) {
  return [
    attempt.model || attempt.provider || '?',
    attempt.tools === true ? 'outils' : attempt.tools === false ? 'sans-outils' : '',
    attempt.status ? `HTTP ${attempt.status}` : '',
    attempt.empty ? 'vide' : '',
    attempt.detail ? attempt.detail.slice(0, 120) : '',
  ].filter(Boolean).join(' | ');
}

/**
 * Chaîne OpenRouter :
 * 1) modèles avec outils autorisés + recherche web si nécessaire
 * 2) sur 404 "tool use", retente immédiatement le même modèle sans outils
 * 3) secours sans outils sur les autres modèles gratuits (liste live + statiques)
 * 4) fallback Pollinations (avec cooldown)
 */
async function askOpenRouter(messages, jid, sock, ctx) {
  const key = getOpenRouterKey();
  const attempts = [];
  let lastErr = null;
  let lastInfo = null;

  const candidates = await getCandidateModels(AI_MODEL);
  console.log('[Chatbot] Modèles candidats:', candidates.slice(0, 8).join(', '));

  const lastText = messages[messages.length - 1]?.content || '';
  const wantsWeb = ENABLE_TOOLS && WANTS_WEB.test(lastText);
  const triedPlain = [];

  // 1) Essai principal avec outils (3 premiers modèles)
  if (ENABLE_TOOLS) {
    for (const model of candidates.slice(0, 3)) {
      try {
        const text = await openRouterOnce(model, messages, jid, sock, ctx, { useWeb: wantsWeb });
        if (text) {
          console.log(`[Chatbot] Réponse via ${model} (outils${wantsWeb ? ' + web' : ''})`);
          return text;
        }
        attempts.push({ model, tools: true, empty: true });
        console.warn(`[Chatbot] Réponse vide avec ${model} (outils) -> modèle suivant`);
      } catch (e) {
        lastErr = e;
        lastInfo = classifyError(e);
        attempts.push({ model, tools: true, status: lastInfo.status, detail: lastInfo.detail.slice(0, 160) });
        console.warn(`[Chatbot] Échec agent ${model}: HTTP ${lastInfo.status || '?'} ${lastInfo.detail.slice(0, 200)}`);
        if (lastInfo.auth || lastInfo.quota) break;

        // 404 "No endpoints found that support tool use" : retenter le même modèle sans outils
        if (lastInfo.toolUnsupported) {
          triedPlain.push(model);
          try {
            const res = await openRouterChat({
              model,
              messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
              maxTokens: 900,
              temperature: 0.7,
              timeout: 20000,
              key,
            });
            if (res.text) {
              console.log(`[Chatbot] Réponse via ${model} (sans outils, après 404 tool use)`);
              return res.text;
            }
            attempts.push({ model, tools: false, empty: true });
          } catch (e2) {
            const info2 = classifyError(e2);
            lastErr = e2;
            lastInfo = info2;
            attempts.push({ model, tools: false, status: info2.status, detail: info2.detail.slice(0, 160) });
            console.warn(`[Chatbot] Échec ${model} sans outils: HTTP ${info2.status || '?'} ${info2.detail.slice(0, 180)}`);
            if (info2.auth || info2.quota) break;
          }
        }
      }
    }
  }

  // 2) Secours sans outils sur les autres modèles gratuits (liste live + statiques)
  if (!(lastInfo && (lastInfo.auth || lastInfo.quota))) {
    try {
      const res = await chatText([{ role: 'system', content: SYSTEM_PROMPT }, ...messages], {
        preferred: AI_MODEL,
        maxTokens: 900,
        temperature: 0.7,
        web: false,
        timeout: 20000,
        key,
        maxModels: 6,
        exclude: triedPlain,
        allowPollinations: false,
      });
      console.log(`[Chatbot] Réponse via ${res.model} (secours sans outils)`);
      return res.text;
    } catch (e) {
      if (Array.isArray(e.attempts)) attempts.push(...e.attempts);
      const info = classifyError(e);
      if (info.status) lastInfo = info;
      else if (!lastInfo) lastInfo = info;
      lastErr = e;
      console.warn(`[Chatbot] Secours sans outils épuisé: HTTP ${info.status || '?'} ${info.detail.slice(0, 180)}`);
    }
  }

  // 3) Dernier filet : Pollinations gratuit (respecte le cooldown de 45 s)
  if (!(lastInfo && (lastInfo.auth || lastInfo.quota))) {
    const wait = POLLINATIONS_COOLDOWN_MS - (Date.now() - lastPollinationsAt);
    if (wait <= 0) {
      try {
        const text = await pollinationsChat([{ role: 'system', content: SYSTEM_PROMPT }, ...messages], { timeout: 30000 });
        if (text) {
          lastPollinationsAt = Date.now();
          console.log('[Chatbot] Réponse via Pollinations (fallback)');
          return text;
        }
      } catch (e) {
        const info = classifyError(e);
        attempts.push({ provider: 'pollinations', status: info.status, detail: info.detail.slice(0, 160) });
        console.warn('[Chatbot] Fallback Pollinations échoué:', info.detail.slice(0, 180));
        if (!lastErr) { lastErr = e; lastInfo = info; }
      }
    } else {
      attempts.push({ provider: 'pollinations', detail: `cooldown ${Math.ceil(wait / 1000)}s` });
    }
  }

  const finalErr = new Error(lastErr?.message || 'Aucun modèle OpenRouter disponible');
  finalErr.attempts = attempts;
  finalErr.lastStatus = lastInfo?.status || classifyError(lastErr).status;
  finalErr.lastDetail = lastInfo?.detail || classifyError(lastErr).detail;
  finalErr.cause = lastErr;
  throw finalErr;
}

async function askGemini(messages) {
  const key = getOpenRouterKey();
  const model = cleanValue(process.env.AI_MODEL) || 'gemini-2.0-flash';
  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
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
  const key = getOpenRouterKey();
  const model = cleanValue(process.env.AI_MODEL) || 'gpt-4o-mini';
  const res = await axios.post(
    'https://api.openai.com/v1/chat/completions',
    { model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages] },
    { headers: { Authorization: `Bearer ${key}` }, timeout: 25000 }
  );
  return (res.data?.choices?.[0]?.message?.content || '').trim();
}

async function askPollinations(messages) {
  const wait = POLLINATIONS_COOLDOWN_MS - (Date.now() - lastPollinationsAt);
  if (wait > 0) {
    return `⏳ Mode gratuit limité à 1 réponse / 45 s (${Math.ceil(wait / 1000)} s). Ajoute une clé OpenRouter gratuite (AI_API_KEY) pour un chatbot rapide et illimité-ish.`;
  }
  const text = await pollinationsChat([{ role: 'system', content: SYSTEM_PROMPT }, ...messages], { timeout: 30000 });
  lastPollinationsAt = Date.now();
  return text;
}

async function generateReply(messages, jid, sock, ctx) {
  if (PROVIDER === 'openrouter' && getOpenRouterKey()) return askOpenRouter(messages, jid, sock, ctx);
  if (PROVIDER === 'pollinations') return askPollinations(messages);
  if (getOpenRouterKey()) {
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
    const status = err?.response?.status || err?.lastStatus;
    const detail = String(
      err?.lastDetail ||
      err?.response?.data?.error?.message ||
      err?.message ||
      err || ''
    ).trim();
    console.error(`[Chatbot] Erreur (${PROVIDER}, ${AI_MODEL}):`, status || '', detail.slice(0, 400) || err);
    if (Array.isArray(err?.attempts) && err.attempts.length) {
      console.error('[Chatbot] Tentatives:', err.attempts.map(summarizeAttempt).join(' || ').slice(0, 1500));
    }
    try {
      if (status === 402) return await repondre('⚠️ Quota IA atteint (OpenRouter). Vérifie le solde ou la limite gratuite :free (50 req/jour).');
      if (status === 401 || status === 403) return await repondre('⚠️ Clé IA invalide (AI_API_KEY) ou modèle non autorisé.');
      if (status === 429) return await repondre('⏳ Trop de requêtes IA, réessaie dans quelques secondes.');
      if (status === 404) {
        return await repondre(
          `⚠️ Aucun modèle IA gratuit disponible pour le moment (404).${detail ? `\nDétail : ${detail.slice(0, 180)}` : ''}\nRéessaie dans un instant ou vérifie AI_MODEL / AI_API_KEY.`
        );
      }
      return await repondre(`⚠️ Le chatbot IA est momentanément indisponible (${status || err?.code || 'erreur réseau'}).${detail ? `\nDétail : ${detail.slice(0, 180)}` : ''} Réessaie dans un instant.`);
    } catch (sendErr) {
      console.error('[Chatbot] Impossible d’envoyer le message d’erreur:', sendErr?.message);
    }
  }
}

module.exports = chatbot;
