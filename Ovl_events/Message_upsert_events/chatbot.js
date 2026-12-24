'use strict';

/**
 * Moteur de chatbot OVL-MD-V2 (remplace l'API WebAI 2023 hors service).
 *
 * Backends (variable d'environnement AI_PROVIDER) :
 *   - pollinations (défaut) : gratuit, sans clé, https://text.pollinations.ai
 *   - gemini  : nécessite AI_API_KEY (Google Generative Language API)
 *   - openai  : nécessite AI_API_KEY (+ AI_MODEL optionnel)
 *
 * La configuration on/off reste gérée par la commande `.chatbot` via ChatbotConf.
 */
const axios = require('axios');
const { ChatbotConf } = require('../../DataBase/chatbot');

const PROVIDER = (process.env.AI_PROVIDER || 'gemini').toLowerCase();
const API_KEY = process.env.AI_API_KEY || '';
const AI_MODEL = process.env.AI_MODEL || (PROVIDER === 'gemini' ? 'gemini-2.0-flash' : 'gpt-4o-mini');
const SYSTEM_PROMPT = process.env.AI_SYSTEM_PROMPT ||
  "Tu es OVL, un assistant WhatsApp francophone, sympa, concis et utile. Réponds en français, en maximum 4 phrases, sans markdown lourd.";

// Historique léger en mémoire (max 20 messages par utilisateur, 6 derniers envoyés à l'IA)
const histories = new Map();
const HISTORY_LIMIT = 6;

// Pollinations gratuit : max 1 réponse / 45 s par IP
const POLLINATIONS_COOLDOWN_MS = 46000;
let lastPollinationsAt = 0;

function historyKey(jid, userJid) {
  return `${jid}::${userJid}`;
}

function remember(key, role, content) {
  const list = histories.get(key) || [];
  list.push({ role, content });
  if (list.length > 20) list.splice(0, list.length - 20);
  histories.set(key, list);
}

async function askPollinations(messages) {
  const wait = POLLINATIONS_COOLDOWN_MS - (Date.now() - lastPollinationsAt);
  if (wait > 0) {
    return `⏳ Le mode gratuit est limité à une réponse toutes les 45 secondes. Réessaie dans ${Math.ceil(wait / 1000)} s (ou ajoute AI_API_KEY pour un accès illimité).`;
  }
  const headers = {};
  const pKey = API_KEY || process.env.POLLINATIONS_API_KEY || '';
  if (pKey) headers.Authorization = `Bearer ${pKey}`;
  const res = await axios.post(
    'https://text.pollinations.ai/openai',
    {
      model: process.env.AI_MODEL || 'openai',
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
    },
    { headers, timeout: 30000 }
  );
  lastPollinationsAt = Date.now();
  const data = res.data;
  if (typeof data === 'string') return data.trim();
  return (data?.choices?.[0]?.message?.content || data?.text || '').toString().trim();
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

async function generateReply(messages) {
  if (PROVIDER === 'pollinations') return askPollinations(messages);
  if (API_KEY) {
    if (PROVIDER === 'openai') return askOpenAI(messages);
    return askGemini(messages);
  }
  return askPollinations(messages);
}

/**
 * Appelé depuis Ovl_events/message_upsert.js :
 * chatbot(jid, isGroup, text, repondre, participants, botJid, ownerJid, userJid)
 */
async function chatbot(
  jid,
  isGroup,
  text,
  repondre,
  participants,
  botJid,
  ownerJid,
  userJid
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

    const reply = await generateReply(messages);
    if (!reply) return;

    remember(key, 'user', trimmed.slice(0, 1500));
    remember(key, 'assistant', reply.slice(0, 2000));

    return await repondre(reply.slice(0, 3000));
  } catch (err) {
    console.error('[Chatbot] Erreur:', err?.message || err);
  }
}

module.exports = chatbot;
