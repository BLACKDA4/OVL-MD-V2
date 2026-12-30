'use strict';

const axios = require('axios');
const fs = require('fs');
const path = require('path');
const { ovlcmd } = require('../lib/ovlcmd');
const { fbdl, ttdl, igdl, twitterdl, ytdl, ytdlFetch, apkdl } = require('../lib/dl');

const CAPTION = '```Powered by OVL-MD-V2```';

function extractLink(arg, msgRepondu) {
  let words = Array.isArray(arg) ? arg : [];
  if (!words.length && msgRepondu) {
    const txt = msgRepondu.conversation || msgRepondu.extendedTextMessage?.text || '';
    if (typeof txt === 'string') words = txt.split(/ +/);
  }
  return words.find((w) => w.startsWith('https')) || words.join(' ').trim();
}

async function sendYoutube(jid, sock, { arg, ms, repondre, msg_Repondu }, format) {
  const query = extractLink(arg, msg_Repondu);
  if (!query) {
    return repondre('Veuillez spécifier un titre ou un lien YouTube.');
  }
  try {
    const info = await ytdl(query, format);
    const meta = info.yts[0];
    const label = format === 'audio' ? '*AUDIO* 𝙊𝙑𝙇-𝙈𝘿' : '*VIDÉO* 𝙊𝙑𝙇-𝙈𝘿';
    const caption = `${label}\n\n🎼 *Titre* : ${meta.title}\n🕐 *Durée* : ${meta.duration}\n👁️ *Vues* : ${meta.views}\n🔗 *Lien* : ${meta.url}\n\n🔊 *Powered by OVL-MD-V2*`;
    try {
      await sock.sendMessage(jid, { image: { url: meta.thumbnail }, caption }, { quoted: ms });
    } catch {}

    await repondre(format === 'audio' ? '🎵 Téléchargement en cours...' : '🎬 Téléchargement en cours...');

    const altSource = ['soundcloud', 'peertube', 'dailymotion'].includes(info.source) ? info.source : '';
    const parseDuration = (d) => {
      if (typeof d === 'number' && Number.isFinite(d)) return d;
      const parts = String(d || '').split(':').map((x) => parseInt(x, 10));
      if (!parts.length || parts.some((x) => !Number.isFinite(x))) return 0;
      if (parts.length === 1) return parseFloat(String(d).replace(',', '.')) || 0;
      return parts.reduce((acc, n) => acc * 60 + n, 0);
    };
    const result = await ytdlFetch(meta.url || query, format, { title: meta.title, preferAlt: altSource, duration: parseDuration(meta.duration) });
    const sourceNames = { soundcloud: 'SoundCloud', peertube: 'PeerTube', dailymotion: 'Dailymotion' };
    const sourceLabel = sourceNames[result.source] || '';
    const extraCaption = sourceLabel ? `\n\n🌐 Source : ${sourceLabel}` : '';
    if (format === 'audio') {
      await sock.sendMessage(jid, { audio: result.buffer, mimetype: result.mimetype || 'audio/mpeg', ptt: false, caption: CAPTION + extraCaption }, { quoted: ms });
    } else {
      await sock.sendMessage(jid, { video: result.buffer, mimetype: result.mimetype || 'video/mp4', caption: CAPTION + extraCaption }, { quoted: ms });
    }
  } catch (err) {
    console.error('[YouTube]', err?.message || err);
    await repondre(`❌ Impossible de télécharger : ${String(err?.message || 'erreur inconnue').slice(0, 400)}`);
  }
}

// .play / .song : recherche YouTube et envoi de l'audio
ovlcmd({
  nom_cmd: 'song',
  classe: 'Telechargement',
  react: '🎵',
  desc: 'Télécharge une chanson depuis YouTube avec un terme de recherche',
  alias: ['play'],
}, async (jid, sock, ctx) => sendYoutube(jid, sock, ctx, 'audio'));

ovlcmd({
  nom_cmd: 'video',
  classe: 'Telechargement',
  react: '🎥',
  desc: 'Télécharge une vidéo depuis YouTube avec un terme de recherche',
}, async (jid, sock, ctx) => sendYoutube(jid, sock, ctx, 'video'));

ovlcmd({
  nom_cmd: 'yta',
  classe: 'Telechargement',
  react: '🎧',
  desc: "Télécharge l'audio d'une vidéo YouTube à l'aide d'un lien",
  alias: ['ytmp3'],
}, async (jid, sock, ctx) => {
  const url = extractLink(ctx.arg, ctx.msg_Repondu);
  if (!url.startsWith('https://')) return ctx.repondre('Exemple : *yta https://youtube.com/watch?v=xyz*');
  return sendYoutube(jid, sock, ctx, 'audio');
});

ovlcmd({
  nom_cmd: 'ytv',
  classe: 'Telechargement',
  react: '🎬',
  desc: "Télécharge une vidéo YouTube à l'aide d'un lien",
  alias: ['ytmp4'],
}, async (jid, sock, ctx) => {
  const url = extractLink(ctx.arg, ctx.msg_Repondu);
  if (!url.startsWith('https://')) return ctx.repondre('Exemple : *ytv https://youtube.com/watch?v=xyz*');
  return sendYoutube(jid, sock, ctx, 'video');
});

ovlcmd({
  nom_cmd: 'fbdl',
  classe: 'Telechargement',
  react: '📥',
  alias: ['facebook', 'facebockdl'],
  desc: 'Télécharger ou envoyer directement une vidéo depuis Facebook',
}, async (jid, sock, { arg, ms, msg_Repondu, repondre }) => {
  const url = extractLink(arg, msg_Repondu);
  if (!url) return sock.sendMessage(jid, { text: 'Veuillez fournir un lien vidéo, par exemple : fbdl https://www.facebook.com/video-link' }, { quoted: ms });
  try {
    const dl = await fbdl(url);
    const res = await axios.get(dl, { responseType: 'arraybuffer', headers: { Accept: 'application/octet-stream', 'Content-Type': 'application/octet-stream', 'User-Agent': 'GoogleBot' } });
    return sock.sendMessage(jid, { video: Buffer.from(res.data), caption: CAPTION }, { quoted: ms });
  } catch (e) {
    console.error('[fbdl]', e.message);
    return repondre('Erreur: ' + e.message);
  }
});

ovlcmd({
  nom_cmd: 'tiktok',
  classe: 'Telechargement',
  react: '📥',
  alias: ['ttdl', 'tiktokdl', 'ttvideo', 'tiktokvideo'],
  desc: 'Télécharger une vidéo TikTok sans filigrane',
}, async (jid, sock, { arg, ms, msg_Repondu, repondre }) => {
  const url = extractLink(arg, msg_Repondu);
  if (!url) return sock.sendMessage(jid, { text: 'Lien TikTok requis.' }, { quoted: ms });
  try {
    const data = await ttdl(url);
    if (!data.noWatermark) return sock.sendMessage(jid, { text: 'Vidéo non disponible.' }, { quoted: ms });
    const res = await axios.get(data.noWatermark, { responseType: 'arraybuffer', headers: { 'User-Agent': 'GoogleBot' } });
    await sock.sendMessage(jid, { video: Buffer.from(res.data), caption: CAPTION }, { quoted: ms });
  } catch (e) {
    return repondre('Erreur: ' + e.message);
  }
});

ovlcmd({
  nom_cmd: 'tiktokaudio',
  classe: 'Telechargement',
  react: '🎵',
  alias: ['ttaudio', 'ttmp3'],
  desc: "Télécharger l'audio TikTok en MP3",
}, async (jid, sock, { arg, ms, msg_Repondu, repondre }) => {
  const url = extractLink(arg, msg_Repondu);
  if (!url) return sock.sendMessage(jid, { text: 'Lien TikTok requis.' }, { quoted: ms });
  try {
    const data = await ttdl(url);
    if (!data.mp3) return sock.sendMessage(jid, { text: 'Audio non disponible.' }, { quoted: ms });
    const res = await axios.get(data.mp3, { responseType: 'arraybuffer', headers: { 'User-Agent': 'GoogleBot' } });
    await sock.sendMessage(jid, { audio: Buffer.from(res.data), mimetype: 'audio/mp4' }, { quoted: ms });
  } catch (e) {
    return repondre('Erreur: ' + e.message);
  }
});

ovlcmd({
  nom_cmd: 'tiktokimage',
  classe: 'Telechargement',
  react: '🖼️',
  alias: ['ttimg', 'ttslides'],
  desc: 'Télécharger les images (slides) TikTok',
}, async (jid, sock, { arg, ms, msg_Repondu, repondre }) => {
  const url = extractLink(arg, msg_Repondu);
  if (!url) return sock.sendMessage(jid, { text: 'Lien TikTok requis.' }, { quoted: ms });
  try {
    const data = await ttdl(url);
    if (!data.slides?.length) return sock.sendMessage(jid, { text: 'Aucune image trouvée.' }, { quoted: ms });
    for (const slide of data.slides) {
      const res = await axios.get(slide, { responseType: 'arraybuffer', headers: { 'User-Agent': 'GoogleBot' } });
      await sock.sendMessage(jid, { image: Buffer.from(res.data) }, { quoted: ms });
    }
  } catch (e) {
    return repondre('Erreur: ' + e.message);
  }
});

ovlcmd({
  nom_cmd: 'igdl',
  classe: 'Telechargement',
  react: '📥',
  alias: ['insta', 'instadl', 'instagram', 'instagramdl'],
  desc: 'Télécharger ou envoyer directement une vidéo depuis Instagram',
}, async (jid, sock, { arg, ms, msg_Repondu, repondre }) => {
  const url = extractLink(arg, msg_Repondu);
  if (!url) return sock.sendMessage(jid, { text: 'Veuillez fournir un lien vidéo Instagram, par exemple : igdl https://www.instagram.com/reel/...' }, { quoted: ms });
  try {
    const data = await igdl(url);
    const res = await axios.get(data.result.video, { responseType: 'arraybuffer', headers: { Accept: 'application/octet-stream', 'Content-Type': 'application/octet-stream', 'User-Agent': 'GoogleBot' } });
    return sock.sendMessage(jid, { video: Buffer.from(res.data), caption: CAPTION }, { quoted: ms });
  } catch (e) {
    console.error('[igdl]', e.message);
    return repondre('Erreur: ' + e.message);
  }
});

ovlcmd({
  nom_cmd: 'twitterdl',
  classe: 'Telechargement',
  react: '📥',
  alias: ['twitter', 'twitdl'],
  desc: 'Télécharger ou envoyer directement une vidéo depuis Twitter',
}, async (jid, sock, { arg, ms, msg_Repondu, repondre }) => {
  const url = extractLink(arg, msg_Repondu);
  if (!url) return sock.sendMessage(jid, { text: 'Veuillez fournir un lien vidéo Twitter, par exemple : twitterdl https://twitter.com/...' }, { quoted: ms });
  try {
    const data = await twitterdl(url);
    const res = await axios.get(data.result.video, { responseType: 'arraybuffer', headers: { Accept: 'application/octet-stream', 'Content-Type': 'application/octet-stream', 'User-Agent': 'GoogleBot' } });
    return sock.sendMessage(jid, { video: Buffer.from(res.data), caption: CAPTION }, { quoted: ms });
  } catch (e) {
    console.error('[twitterdl]', e.message);
    return repondre('Erreur: ' + e.message);
  }
});

ovlcmd({
  nom_cmd: 'app',
  classe: 'Telechargement',
  react: '📥',
  desc: 'Télécharger une application depuis Aptoide',
}, async (jid, sock, { repondre, arg, ms }) => {
  try {
    const query = (arg || []).join(' ');
    if (!query) return repondre('*Entrer le nom de l\'application à rechercher*');
    const list = await apkdl(query, 1);
    if (!list.length) return repondre('*Application non existante, veuillez entrer un autre nom*');
    const app = list[0];
    if (parseFloat(app.size) > 300) return repondre('Le fichier dépasse 300 Mo, impossible de le télécharger.');
    const fileName = `${(app.name || 'Download').replace(/[^a-zA-Z0-9_-]/g, '_')}.apk`;
    const res = await axios.get(app.dllink, { responseType: 'stream' });
    const writer = fs.createWriteStream(fileName);
    res.data.pipe(writer);
    await new Promise((ok, fail) => { writer.on('finish', ok); writer.on('error', fail); });
    await sock.sendMessage(jid, { image: { url: app.icon }, caption: `『 *ᴏᴠʟ-ᴍᴅ-ᴠ𝟸 ᴀᴘᴋ-ᴅʟ* 』\n\n*📱ɴᴏᴍ :* ${app.name}\n*🆔ɪᴅ :* ${app.package}\n*📅ᴍɪsᴇ ᴀ̀ ᴊᴏᴜʀ:* ${app.lastup}\n*📦ᴛᴀɪʟʟᴇ :* ${app.size}` }, { quoted: ms });
    await sock.sendMessage(jid, { document: fs.readFileSync(fileName), mimetype: 'application/vnd.android.package-archive', fileName }, { quoted: ms });
    fs.unlinkSync(fileName);
  } catch (e) {
    console.error('[apkdl]', e.message);
    return repondre('*Erreur lors du traitement de la commande apk*');
  }
});
