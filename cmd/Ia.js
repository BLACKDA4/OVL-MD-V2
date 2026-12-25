'use strict';

const axios = require('axios');
const { ovlcmd } = require('../lib/ovlcmd');

const API_KEY = process.env.AI_API_KEY || '';
const OR_URL = 'https://openrouter.ai/api/v1/chat/completions';
const HEADERS = {
  'Content-Type': 'application/json',
  'HTTP-Referer': 'https://github.com/BLACKDA4/OVL-MD-V2',
  'X-Title': 'OVL-MD-V2',
};
if (API_KEY) HEADERS.Authorization = `Bearer ${API_KEY}`;

// Modèles gratuits OpenRouter (clé gratuite sur https://openrouter.ai/keys)
const MODELS = {
  gpt: process.env.AI_MODEL_GPT || 'nvidia/nemotron-3.5-lightning:free',
  copilot: process.env.AI_MODEL_COPILOT || 'google/gemma-4-31b-it:free',
  gemini: process.env.AI_MODEL_GEMINI || 'google/gemma-4-26b-a4b-it:free',
  llama: process.env.AI_MODEL_LLAMA || 'liquid/lfm-3-1.7b:free',
  claude: process.env.AI_MODEL_CLAUDE || 'z-ai/glm-5.3:free',
  blackbox: process.env.AI_MODEL_BLACKBOX || 'nvidia/nemotron-3-ultra-550b-a55b:free',
};
const FALLBACK_MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'google/gemma-4-31b-it:free',
  'liquid/lfm-3-1.7b:free',
  'openrouter/free',
];

const SYSTEM = 'Tu es OVL, un assistant francophone utile, précis et concis. Réponds en français.';

function getPrompt(ctx) {
  const arg = Array.isArray(ctx.arg) ? ctx.arg.join(' ') : String(ctx.arg || '').trim();
  const replied = ctx.msg_Repondu;
  const quoted = replied?.conversation || replied?.extendedTextMessage?.text || '';
  return [arg, quoted ? `(Contexte : ${quoted})` : ''].filter(Boolean).join(' ').trim();
}

async function askModel(model, prompt, extra = {}) {
  const body = {
    model,
    messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
    max_tokens: extra.max_tokens || 900,
    temperature: extra.temperature ?? 0.7,
  };
  if (extra.web) body.tools = [{ type: 'openrouter:web_search' }];
  const res = await axios.post(OR_URL, body, { headers: HEADERS, timeout: 30000 });
  const msg = res.data?.choices?.[0]?.message;
  return (msg?.content || '').trim();
}

async function generate(jid, sock, ctx, key, extra = {}) {
  const prompt = getPrompt(ctx);
  if (!prompt) return ctx.repondre(`❌ Donne un texte à envoyer à *${key}*.`);
  if (!API_KEY) {
    return ctx.repondre('⚠️ `AI_API_KEY` non configurée. Crée une clé gratuite sur https://openrouter.ai/keys et ajoute-la aux variables d’environnement Render.');
  }
  try {
    await ctx.repondre(`⏳ *${key}* réfléchit...`);
    const models = [...new Set([MODELS[key], ...FALLBACK_MODELS])];
    let text = '';
    let lastErr = null;
    for (const model of models.slice(0, 4)) {
      try {
        text = await askModel(model, prompt, extra);
        if (text) break;
      } catch (e) {
        lastErr = e;
        console.error('[Ia:' + key + ']', model, e?.response?.status, e?.message);
        if (e?.response?.status === 401 || e?.response?.status === 402 || e?.response?.status === 403) break;
      }
    }
    if (!text) throw lastErr || new Error('Aucun modèle disponible');
    return ctx.repondre(text.slice(0, 3000));
  } catch (e) {
    const status = e?.response?.status;
    console.error('[Ia:' + key + '] Erreur finale:', status || e.message);
    if (status === 402) return ctx.repondre('⚠️ Quota IA atteint (limite :free 50 req/jour ou solde OpenRouter).');
    if (status === 401 || status === 403) return ctx.repondre('⚠️ Clé AI_API_KEY invalide.');
    return ctx.repondre(`❌ Erreur IA (${status || 'réseau'}). Réessaie dans un instant.`);
  }
}

for (const [name, desc, extra] of [
  ['gpt', 'Génère une réponse avec un modèle GPT gratuit (OpenRouter)', {}],
  ['copilot', 'Pose une question à un modèle IA rapide (Gemma)', {}],
  ['gemini', 'Pose une question à Gemini (via OpenRouter)', {}],
  ['llama', 'Pose une question à Llama / LFM (via OpenRouter)', {}],
  ['claude', 'Génère une réponse détaillée avec un modèle avancé', { max_tokens: 1400 }],
  ['blackbox', 'Recherche et répond avec accès au web en direct', { web: true, max_tokens: 1200 }],
]) {
  ovlcmd({ nom_cmd: name, classe: 'Ia', react: '🤖', desc },
    async (jid, sock, ctx) => generate(jid, sock, ctx, name, extra));
}

// .dalle : génération d'image (Pollinations, sans clé requise)
ovlcmd({
  nom_cmd: 'dalle',
  classe: 'Ia',
  react: '🎨',
  desc: 'Génère une image à partir d’un texte',
}, async (jid, sock, ctx) => {
  const prompt = getPrompt(ctx);
  if (!prompt) return ctx.repondre('❌ Décris l’image à générer.');
  try {
    await ctx.repondre('🎨 Génération de l’image en cours...');
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=512&height=512&nologo=true`;
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 60000 });
    await sock.sendMessage(jid, { image: Buffer.from(res.data), caption: `🎨 *${prompt.slice(0, 120)}*` }, { quoted: ctx.ms });
  } catch (e) {
    console.error('[dalle]', e.message);
    return ctx.repondre('❌ Génération d’image indisponible pour le moment.');
  }
});
