'use strict';

const axios = require('axios');
const { ovlcmd } = require('../lib/ovlcmd');
const { chatText, classifyError, cleanValue, getProvider, defaultModelFor } = require('../lib/ai');

// Modèles par défaut selon le fournisseur configuré (surchargables via AI_MODEL_<COMMANDE>).
const PROVIDER = getProvider();
const FAST = PROVIDER === 'gemini'
  ? defaultModelFor('gemini')
  : PROVIDER === 'openai' ? defaultModelFor('openai') : 'nvidia/nemotron-3.5-lightning:free';
const SMART = PROVIDER === 'gemini'
  ? 'gemini-3.8-flash'
  : PROVIDER === 'openai' ? 'gpt-4o' : 'z-ai/glm-5.3:free';
const MODELS = {
  gpt: cleanValue(process.env.AI_MODEL_GPT) || FAST,
  copilot: cleanValue(process.env.AI_MODEL_COPILOT) || (PROVIDER === 'gemini' ? FAST : 'google/gemma-4-31b-it:free'),
  gemini: cleanValue(process.env.AI_MODEL_GEMINI) || (PROVIDER === 'gemini' ? FAST : 'google/gemma-4-26b-a4b-it:free'),
  llama: cleanValue(process.env.AI_MODEL_LLAMA) || (PROVIDER === 'gemini' ? FAST : 'liquid/lfm-3-1.7b:free'),
  claude: cleanValue(process.env.AI_MODEL_CLAUDE) || SMART,
  blackbox: cleanValue(process.env.AI_MODEL_BLACKBOX) || (PROVIDER === 'gemini' ? SMART : 'nvidia/nemotron-3-ultra-550b-a55b:free'),
};

const SYSTEM = 'Tu es OVL, un assistant francophone utile, précis et concis. Réponds en français.';

function getPrompt(ctx) {
  const arg = Array.isArray(ctx.arg) ? ctx.arg.join(' ') : String(ctx.arg || '').trim();
  const replied = ctx.msg_Repondu;
  const quoted = replied?.conversation || replied?.extendedTextMessage?.text || '';
  return [arg, quoted ? `(Contexte : ${quoted})` : ''].filter(Boolean).join(' ').trim();
}

async function generate(jid, sock, ctx, key, extra = {}) {
  const prompt = getPrompt(ctx);
  if (!prompt) return ctx.repondre(`❌ Donne un texte à envoyer à *${key}*.`);
  if (!cleanValue(process.env.AI_API_KEY)) {
    const aide = PROVIDER === 'gemini'
      ? 'Crée une clé gratuite sur https://aistudio.google.com/apikey'
      : 'Crée une clé gratuite sur https://openrouter.ai/keys';
    return ctx.repondre(`⚠️ \`AI_API_KEY\` non configurée. ${aide} et ajoute-la aux variables d’environnement Render.`);
  }
  try {
    await ctx.repondre(`⏳ *${key}* réfléchit...`);
    const res = await chatText(
      [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
      {
        preferred: MODELS[key],
        maxTokens: extra.max_tokens || 900,
        temperature: extra.temperature ?? 0.7,
        web: Boolean(extra.web),
        timeout: 30000,
        maxModels: 6,
      }
    );
    if (!res.text) throw new Error('Réponse IA vide');
    return ctx.repondre(res.text.slice(0, 3000));
  } catch (e) {
    const info = classifyError(e);
    console.error('[Ia:' + key + '] Erreur finale:', info.status || e.code || e.message, info.detail.slice(0, 300));
    if (Array.isArray(e?.attempts) && e.attempts.length) {
      console.error('[Ia:' + key + '] Tentatives:', JSON.stringify(e.attempts).slice(0, 1200));
    }
    if (info.status === 402) return ctx.repondre('⚠️ Quota IA atteint. Vérifie le solde ou la limite gratuite de ton fournisseur IA.');
    if (info.status === 401 || info.status === 403) return ctx.repondre('⚠️ Clé AI_API_KEY invalide.');
    if (info.status === 429) return ctx.repondre('⏳ Trop de requêtes IA, réessaie dans quelques secondes.');
    return ctx.repondre(`❌ Erreur IA (${info.status || e.code || 'réseau'}). Réessaie dans un instant.`);
  }
}

for (const [name, desc, extra] of [
  ['gpt', 'Génère une réponse avec un modèle IA rapide', {}],
  ['copilot', 'Pose une question à un modèle IA rapide', {}],
  ['gemini', 'Pose une question à Gemini / au modèle IA configuré', {}],
  ['llama', 'Pose une question à un modèle IA léger', {}],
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
