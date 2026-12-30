'use strict';

/**
 * Lot 3 : correctifs de commandes existantes (météo, wiki, IMDb, paroles,
 * traduction) + nouvelles commandes utilitaires (whois, certificat TLS,
 * en-têtes HTTP, JWT, hex, URL, chiffres romains, nombres en lettres,
 * couleurs, fuseaux horaires, cocktails, Pokémon, pays).
 *
 * Toutes les API utilisées sont gratuites et sans clé.
 */

const crypto = require('crypto');
const tls = require('tls');
const zlib = require('zlib');
const axios = require('axios');
const { ovlcmd, cmd } = require('../lib/ovlcmd');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function argRaw(ctx) {
  if (Array.isArray(ctx.arg)) return ctx.arg.join(' ').trim();
  return String(ctx.arg || '').trim();
}

function argTokens(ctx) {
  return argRaw(ctx).split(/\s+/).filter(Boolean);
}

function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function cleanHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function errText(e) {
  return String((e && e.message) || e || 'erreur inconnue').slice(0, 140);
}

// ---------------------------------------------------------------------------
// Traduction MyMemory (sans clé) — partagée par .translate / .cocktail
// ---------------------------------------------------------------------------
const LANGS = {
  anglais: 'en', english: 'en', francais: 'fr', french: 'fr', espagnol: 'es', spanish: 'es',
  allemand: 'de', german: 'de', italien: 'it', italian: 'it', portugais: 'pt', portuguese: 'pt',
  arabe: 'ar', arabic: 'ar', russe: 'ru', russian: 'ru', chinois: 'zh', chinese: 'zh',
  japonais: 'ja', japanese: 'ja', coreen: 'ko', korean: 'ko', neerlandais: 'nl', dutch: 'nl',
  turc: 'tr', turkish: 'tr', hindi: 'hi', polonais: 'pl', polish: 'pl', suedois: 'sv', swedish: 'sv',
  grec: 'el', greek: 'el', hebreu: 'he', hebrew: 'he', ukrainien: 'uk', ukrainian: 'uk',
  vietnamien: 'vi', vietnamese: 'vi', thai: 'th', indonesien: 'id', indonesian: 'id',
  roumain: 'ro', tcheque: 'cs', czech: 'cs', esperanto: 'eo', catalan: 'ca',
  persan: 'fa', persian: 'fa', bengali: 'bn', norvegien: 'no', danois: 'da', finnois: 'fi',
};
const LANG_NAMES = {
  en: 'anglais', fr: 'français', es: 'espagnol', de: 'allemand', it: 'italien', pt: 'portugais',
  ar: 'arabe', ru: 'russe', zh: 'chinois', ja: 'japonais', ko: 'coréen', nl: 'néerlandais',
  tr: 'turc', hi: 'hindi', pl: 'polonais', sv: 'suédois', el: 'grec', he: 'hébreu', uk: 'ukrainien',
  vi: 'vietnamien', th: 'thaï', id: 'indonésien', ro: 'roumain', cs: 'tchèque', eo: 'espéranto',
  ca: 'catalan', fa: 'persan', bn: 'bengali', no: 'norvégien', da: 'danois', fi: 'finnois',
};
for (const code of Object.values(LANGS)) {
  if (!LANGS[code]) LANGS[code] = code;
}

function splitForTranslate(text, maxLen = 450) {
  const chunks = [];
  let rest = String(text).trim();
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf(' ', maxLen);
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf('\n', maxLen);
    if (cut < maxLen * 0.5) cut = maxLen;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

async function myMemory(text, src, target, maxChunks = 3) {
  const chunks = splitForTranslate(String(text).trim(), 450).slice(0, maxChunks);
  const out = [];
  let detected = '';
  for (const chunk of chunks) {
    const r = await axios.get('https://api.mymemory.translated.net/get', {
      params: { q: chunk, langpair: `${src}|${target}` },
      timeout: 12000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const d = r.data || {};
    const status = Number(d.responseStatus || 200);
    const translated = String(d.responseData?.translatedText ?? '').trim();
    if (status >= 400 || !translated) {
      const err = new Error(String(d.responseDetails || 'service indisponible').slice(0, 140));
      err.userFacing = true;
      throw err;
    }
    if (d.responseData?.detectedLanguage && !detected) detected = String(d.responseData.detectedLanguage).toLowerCase();
    out.push(translated);
    if (Number(d.quotaFinished)) break;
  }
  return { text: out.join(' '), detected };
}

// ---------------------------------------------------------------------------
// Remplacement d'une commande existante (les fichiers obfusqués sont chargés
// avant UtilitairesPlus3.js : on remplace juste la fonction dans le registre)
// ---------------------------------------------------------------------------
function patchCommand(name, fonction, newDesc) {
  let ok = false;
  for (const c of cmd || []) {
    if (c.nom_cmd === name) {
      c.fonction = fonction;
      if (newDesc) c.desc = newDesc;
      ok = true;
    }
  }
  if (!ok) {
    // Filet de sécurité si l'ordre de chargement change un jour.
    setImmediate(() => {
      for (const c of cmd || []) {
        if (c.nom_cmd === name) {
          c.fonction = fonction;
          if (newDesc) c.desc = newDesc;
        }
      }
    });
  }
  return ok;
}

// ===========================================================================
// CORRECTIFS DE COMMANDES EXISTANTES
// ===========================================================================

// ---------------------------------------------------------------------------
// .meteo <ville> — Open-Meteo (gratuit, sans clé) — remplace l'ancienne API 401
// ---------------------------------------------------------------------------
const WMO = {
  0: ['☀️', 'Ciel dégagé'], 1: ['🌤️', 'Plutôt dégagé'], 2: ['⛅', 'Partiellement nuageux'], 3: ['☁️', 'Couvert'],
  45: ['🌫️', 'Brouillard'], 48: ['🌫️', 'Brouillard givrant'],
  51: ['🌦️', 'Bruine légère'], 53: ['🌦️', 'Bruine modérée'], 55: ['🌦️', 'Bruine dense'],
  56: ['🌧️', 'Bruine verglaçante'], 57: ['🌧️', 'Bruine verglaçante forte'],
  61: ['🌦️', 'Pluie faible'], 63: ['🌧️', 'Pluie modérée'], 65: ['🌧️', 'Pluie forte'],
  66: ['🌧️', 'Pluie verglaçante'], 67: ['🌧️', 'Pluie verglaçante forte'],
  71: ['🌨️', 'Neige faible'], 73: ['🌨️', 'Neige modérée'], 75: ['❄️', 'Neige forte'], 77: ['🌨️', 'Grains de neige'],
  80: ['🌦️', 'Averses faibles'], 81: ['🌧️', 'Averses modérées'], 82: ['⛈️', 'Averses violentes'],
  85: ['🌨️', 'Averses de neige'], 86: ['❄️', 'Averses de neige fortes'],
  95: ['⛈️', 'Orage'], 96: ['⛈️', 'Orage avec grêle'], 99: ['⛈️', 'Orage avec forte grêle'],
};

function wmoInfo(code) {
  return WMO[Number(code)] || ['🌡️', 'Météo indéterminée'];
}

function cardinal(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  return dirs[Math.round((((Number(deg) || 0) % 360) + 360) % 360 / 45) % 8];
}

async function meteoHandler(jid, sock, ctx) {
  const q = argRaw(ctx);
  if (!q) return ctx.repondre('🌦️ Exemple : *.meteo Paris* (ou *.meteo Douala*)');
  try {
    const geo = await axios.get('https://geocoding-api.open-meteo.com/v1/search', {
      params: { name: q, count: 1, language: 'fr', format: 'json' },
      timeout: 10000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const place = geo.data?.results?.[0];
    if (!place) return ctx.repondre(`❌ Ville introuvable : *${q}*. Vérifie l’orthographe (ex: *.meteo Paris*).`);

    const r = await axios.get('https://api.open-meteo.com/v1/forecast', {
      params: {
        latitude: place.latitude,
        longitude: place.longitude,
        current: 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
        timezone: 'auto',
        forecast_days: 4,
      },
      timeout: 10000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const d = r.data || {};
    const cur = d.current || {};
    const day = d.daily || {};
    const [ico, label] = wmoInfo(cur.weather_code);
    const loc = [place.name, place.admin1 && place.admin1 !== place.name ? place.admin1 : '', place.country].filter(Boolean).join(', ');
    const time = String(cur.time || '').slice(11, 16);
    const lines = [
      `🌦️ *Météo — ${loc}*`,
      `${ico} ${label} · *${cur.temperature_2m}°C* (ressenti ${cur.apparent_temperature}°C)`,
      `💧 Humidité ${cur.relative_humidity_2m} % · 🌬️ Vent ${Math.round(Number(cur.wind_speed_10m) || 0)} km/h ${cardinal(cur.wind_direction_10m)}`,
      `☔ Précipitations ${cur.precipitation ?? 0} mm${time ? ` · 🕐 ${time} (heure locale)` : ''}`,
      '',
      '📅 *Prévisions*',
    ];
    const days = Array.isArray(day.time) ? day.time.slice(0, 4) : [];
    days.forEach((ds, i) => {
      const [di, dl] = wmoInfo((day.weather_code || [])[i]);
      const dt = new Date(`${ds}T12:00:00Z`);
      const wd = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'][dt.getUTCDay()];
      const md = `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      const name = i === 0 ? 'Aujourd’hui' : `${wd} ${md}`;
      const min = Math.round(Number(day.temperature_2m_min?.[i]));
      const max = Math.round(Number(day.temperature_2m_max?.[i]));
      lines.push(`${di} ${name} : ${min}° / ${max}° · 💧 ${day.precipitation_probability_max?.[i] ?? '—'} % — ${dl}`);
    });
    if (day.sunrise?.[0] && day.sunset?.[0]) {
      lines.push('', `🌅 Lever ${String(day.sunrise[0]).slice(11, 16)} · 🌇 Coucher ${String(day.sunset[0]).slice(11, 16)}`);
    }
    return ctx.repondre(lines.join('\n'));
  } catch (e) {
    return ctx.repondre(`❌ Météo indisponible : ${errText(e)}`);
  }
}

// ---------------------------------------------------------------------------
// .wiki <sujet> — Wikipédia FR (recherche + résumé REST, sans clé)
// ---------------------------------------------------------------------------
async function wikiHandler(jid, sock, ctx) {
  const q = argRaw(ctx);
  if (!q) return ctx.repondre('📖 Exemple : *.wiki Paris*');
  try {
    const sr = await axios.get('https://fr.wikipedia.org/w/api.php', {
      params: { action: 'query', list: 'search', srsearch: q, srlimit: 1, format: 'json' },
      timeout: 10000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const hit = sr.data?.query?.search?.[0];
    if (!hit) return ctx.repondre(`❌ Aucun article Wikipédia trouvé pour *${q}*.`);
    const title = hit.title;
    let sum = {};
    try {
      const r = await axios.get(`https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`, {
        timeout: 10000,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
      sum = r.data || {};
    } catch { sum = {}; }
    const page = sum.content_urls?.desktop?.page || `https://fr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
    const desc = sum.description ? `_${cleanHtml(sum.description)}_\n` : '';
    const header = `📖 *${cleanHtml(sum.title || title)}*\n\n${desc}`;
    const footer = `\n\n🔗 ${page}`;
    let extract = cleanHtml(sum.extract || hit.snippet || 'Aucun résumé disponible.');
    const hasImg = Boolean(sum.thumbnail?.source);
    const maxTotal = hasImg ? 1000 : 3800;
    const room = maxTotal - header.length - footer.length;
    if (extract.length > room) extract = `${extract.slice(0, Math.max(80, room - 2)).replace(/\s+\S*$/, '')}…`;
    const caption = `${header}${extract}${footer}`;
    if (hasImg) {
      try {
        await sock.sendMessage(jid, { image: { url: sum.thumbnail.source }, caption: caption.slice(0, 1024) }, { quoted: ctx.ms });
        return;
      } catch { /* on retombe sur le texte */ }
    }
    return ctx.repondre(caption.slice(0, 4000));
  } catch (e) {
    return ctx.repondre(`❌ Wikipédia indisponible : ${errText(e)}`);
  }
}

// ---------------------------------------------------------------------------
// .imdb <titre> — suggestions IMDb (sans clé) — remplace l'ancienne API 401
// ---------------------------------------------------------------------------
const IMDB_TYPES = {
  feature: 'Film', movie: 'Film', tvSeries: 'Série', tvMiniSeries: 'Mini-série',
  tvMovie: 'Téléfilm', tvSpecial: 'Émission', video: 'Vidéo', videoGame: 'Jeu vidéo',
  short: 'Court-métrage', tvShort: 'Court TV', tvEpisode: 'Épisode', tvPilot: 'Pilote',
  musicVideo: 'Clip', podcastSeries: 'Podcast', podcastEpisode: 'Épisode de podcast',
};

async function imdbHandler(jid, sock, ctx) {
  const q = argRaw(ctx);
  if (!q) return ctx.repondre('🎬 Exemple : *.imdb inception* ou *.imdb breaking bad*');
  try {
    const r = await axios.get(`https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(q.toLowerCase())}.json`, {
      timeout: 10000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const list = (Array.isArray(r.data?.d) ? r.data.d : []).filter((x) => x && x.id && /^tt\d+$/.test(x.id)).slice(0, 5);
    if (!list.length) return ctx.repondre(`❌ Aucun film ou série trouvé pour *${q}*.`);
    const lines = list.map((x, i) => {
      const type = IMDB_TYPES[x.qid] || IMDB_TYPES[x.q] || x.q || 'Titre';
      const yr = x.yr || x.y;
      const cast = x.s ? `\n   👥 ${x.s}` : '';
      return `${i + 1}. *${x.l}*${yr ? ` (${yr})` : ''} — ${type}${cast}\n   🔗 https://www.imdb.com/title/${x.id}/`;
    });
    const caption = `🎬 *Résultats IMDb — ${q}*\n\n${lines.join('\n')}`;
    const img = list[0].i?.imageUrl;
    if (img) {
      try {
        await sock.sendMessage(jid, { image: { url: img }, caption: caption.slice(0, 1024) }, { quoted: ctx.ms });
        return;
      } catch { /* fallback texte */ }
    }
    return ctx.repondre(caption.slice(0, 4000));
  } catch (e) {
    return ctx.repondre(`❌ IMDb indisponible : ${errText(e)}`);
  }
}

// ---------------------------------------------------------------------------
// .lyrics <titre | artiste - titre> — LRCLIB (sans clé)
// ---------------------------------------------------------------------------
async function lyricsHandler(jid, sock, ctx) {
  const q = argRaw(ctx);
  if (!q) return ctx.repondre('🎵 Exemple : *.lyrics queen - bohemian rhapsody* (ou *.lyrics bohemian rhapsody*)');
  try {
    const params = { q };
    const parts = q.split(/\s+-\s+/);
    if (parts.length === 2 && parts[0] && parts[1]) {
      delete params.q;
      params.artist_name = parts[0];
      params.track_name = parts[1];
    }
    const r = await axios.get('https://lrclib.net/api/search', {
      params,
      timeout: 12000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const arr = Array.isArray(r.data) ? r.data : [];
    let best = arr.find((x) => x && typeof x.plainLyrics === 'string' && x.plainLyrics.trim());
    if (!best) best = arr.find((x) => x && x.instrumental);
    if (!best) {
      if (parts.length === 1) {
        // Deuxième chance : reformuler « titre artiste » en recherche simple
        return ctx.repondre(`❌ Paroles introuvables pour *${q}*. Essaie avec l’artiste : *.lyrics artiste - titre*`);
      }
      return ctx.repondre(`❌ Paroles introuvables pour *${q}*.`);
    }
    const head = `🎵 *${best.trackName || best.name || q}*${best.artistName && !String(best.trackName || '').toLowerCase().includes(String(best.artistName).toLowerCase()) ? ` — ${best.artistName}` : ''}`;
    if (!best.plainLyrics || !best.plainLyrics.trim()) {
      return ctx.repondre(`${head}\n\n🎹 Morceau instrumental (pas de paroles).`);
    }
    let lyrics = String(best.plainLyrics).trim();
    const limit = 3800;
    if (lyrics.length > limit) lyrics = `${lyrics.slice(0, limit).replace(/\s+\S*$/, '')}\n\n… *(paroles tronquées)*`;
    return ctx.repondre(`${head}\n\n${lyrics}`.slice(0, 5600));
  } catch (e) {
    return ctx.repondre(`❌ Paroles indisponibles : ${errText(e)}`);
  }
}

// ---------------------------------------------------------------------------
// .translate <langue> <texte> — MyMemory (sans clé) — corrige l'ancienne commande
// (qui renvoyait le texte inchangé). L'alias historique « trt » est conservé.
// ---------------------------------------------------------------------------
async function translateHandler(jid, sock, ctx) {
  const raw = argRaw(ctx);
  const tokens = raw.split(/\s+/).filter(Boolean);
  const usage = '🌐 Exemple : *.translate en Bonjour le monde* ou *.translate anglais Bonjour* (langues : anglais, français, espagnol, allemand, italien, portugais, arabe, russe, chinois, japonais… ou codes fr/en/es)';
  if (!tokens.length) return ctx.repondre(usage);
  const norm = (s) => stripAccents(String(s).toLowerCase());
  let src = 'autodetect';
  let target = '';
  let text = '';
  const t0 = tokens[0];
  if (/^[a-z]{2}>[a-z]{2}$/i.test(t0)) {
    const [a, b] = t0.toLowerCase().split('>');
    src = a;
    target = b;
    text = tokens.slice(1).join(' ');
  } else if (LANGS[norm(t0)] || LANGS[t0.toLowerCase()]) {
    const first = LANGS[norm(t0)] || LANGS[t0.toLowerCase()];
    const secondRaw = tokens[1] ? (LANGS[norm(tokens[1])] || (tokens[1].length <= 3 ? LANGS[tokens[1].toLowerCase()] : '')) : '';
    if (secondRaw && tokens.length > 2) {
      src = first;
      target = secondRaw;
      text = tokens.slice(2).join(' ');
    } else {
      target = first;
      text = tokens.slice(1).join(' ');
    }
  } else {
    return ctx.repondre(usage);
  }
  if (!text) return ctx.repondre(usage);
  try {
    const res = await myMemory(text, src, target);
    const from = src === 'autodetect' ? (res.detected || 'auto') : src;
    const fromLabel = LANG_NAMES[from] || from;
    const toLabel = LANG_NAMES[target] || target;
    return ctx.repondre(`🌐 *Traduction* (${fromLabel} → ${toLabel})\n\n${res.text}`.slice(0, 3900));
  } catch (e) {
    return ctx.repondre(`❌ Traduction impossible : ${errText(e)}`);
  }
}

patchCommand('meteo', meteoHandler, 'Affiche la météo d’une ville (ex: .meteo Paris)');
patchCommand('wiki', wikiHandler, 'Recherche un article sur Wikipédia (ex: .wiki Paris)');
patchCommand('imdb', imdbHandler, 'Recherche un film ou une série sur IMDb (ex: .imdb inception)');
patchCommand('lyrics', lyricsHandler, 'Cherche les paroles d’une chanson (ex: .lyrics artiste - titre)');
patchCommand('translate', translateHandler, 'Traduit un texte (ex: .translate en Bonjour)');

// ===========================================================================
// NOUVELLES COMMANDES
// ===========================================================================

// ---------------------------------------------------------------------------
// .whois <domaine> — infos d'enregistrement via RDAP (rdap.org, sans clé)
// ---------------------------------------------------------------------------
const RDAP_STATUS = {
  active: 'actif',
  ok: 'ok',
  'client transfer prohibited': 'transfert interdit (client)',
  'client delete prohibited': 'suppression interdite (client)',
  'client update prohibited': 'modification interdite (client)',
  'client renew prohibited': 'renouvellement interdit (client)',
  'client hold': 'suspendu (clientHold)',
  'server transfer prohibited': 'transfert interdit (registre)',
  'server delete prohibited': 'suppression interdite (registre)',
  'server update prohibited': 'modification interdite (registre)',
  'server renew prohibited': 'renouvellement interdit (registre)',
  'server hold': 'suspendu (registre)',
  'pending delete': 'suppression en cours',
  'pending transfer': 'transfert en cours',
  'pending create': 'création en cours',
  'pending update': 'mise à jour en cours',
  'redemption period': 'période de rédemption',
  'auto renew grace period': 'période de grâce (renouvellement auto)',
  'add period': 'période d’ajout',
  'renew period': 'période de renouvellement',
  'transfer period': 'période de transfert',
};

function parseDomainInput(input) {
  let s = String(input || '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//i, '').replace(/^www\./, '').split(/[/?#:\s]/)[0];
  return s;
}

function eventDate(events, action) {
  const ev = (Array.isArray(events) ? events : []).find((x) => x && x.eventAction === action);
  if (!ev || !ev.eventDate) return null;
  const dt = new Date(ev.eventDate);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function fmtDateUtc(dt) {
  if (!dt || Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
}

function findRegistrar(entities) {
  for (const ent of Array.isArray(entities) ? entities : []) {
    if (!ent) continue;
    const roles = Array.isArray(ent.roles) ? ent.roles : [];
    if (roles.includes('registrar')) {
      const v = Array.isArray(ent.vcardArray?.[1]) ? ent.vcardArray[1] : [];
      const fn = v.find((x) => Array.isArray(x) && x[0] === 'fn' && x[3]);
      if (fn) return String(fn[3]);
      if (ent.handle) return String(ent.handle);
    }
    if (ent.entities) {
      const sub = findRegistrar(ent.entities);
      if (sub) return sub;
    }
  }
  return '';
}

ovlcmd({
  nom_cmd: 'whois',
  classe: 'Utilitaires',
  react: '🔎',
  desc: 'Infos d’enregistrement d’un nom de domaine via RDAP (ex: .whois github.com)',
  alias: ['rdap'],
}, async (jid, sock, ctx) => {
  const raw = argTokens(ctx)[0] || '';
  const domain = parseDomainInput(raw);
  if (!domain || !domain.includes('.') || /[^a-z0-9.\-à-ÿ]/i.test(domain) || domain.startsWith('.') || domain.endsWith('.')) {
    return ctx.repondre('🔎 Exemple : *.whois github.com*');
  }
  try {
    const r = await axios.get(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
      timeout: 12000,
      maxRedirects: 5,
      headers: { 'User-Agent': UA, Accept: 'application/rdap+json, application/json' },
    });
    const d = r.data || {};
    const events = d.events || [];
    const created = eventDate(events, 'registration');
    const updated = eventDate(events, 'last changed') || eventDate(events, 'last update of RDAP database');
    const expires = eventDate(events, 'expiration');
    const registrar = findRegistrar(d.entities) || 'non communiqué';
    const nameservers = (Array.isArray(d.nameservers) ? d.nameservers : []).map((n) => n.ldhName).filter(Boolean);
    const statuses = (Array.isArray(d.status) ? d.status : []).map((s) => RDAP_STATUS[String(s).toLowerCase()] || s);
    const lines = [
      `🔎 *WHOIS — ${d.ldhName ? String(d.ldhName).toLowerCase() : domain}*`,
      `🏢 Registraire : ${registrar}`,
      `📅 Créé : ${fmtDateUtc(created)}`,
      updated ? `🔁 Mis à jour : ${fmtDateUtc(updated)}` : '',
      `⏳ Expire : ${fmtDateUtc(expires)}`,
    ];
    if (expires) {
      const days = Math.ceil((expires.getTime() - Date.now()) / 86400000);
      lines.push(days >= 0 ? `   ↳ dans *${days}* jour${days > 1 ? 's' : ''}` : `   ↳ ⚠️ expiré depuis *${-days}* jour${-days > 1 ? 's' : ''}`);
    }
    if (statuses.length) lines.push(`🛡️ Statuts : ${statuses.slice(0, 6).join(', ')}`);
    if (nameservers.length) lines.push(`🌐 DNS : ${nameservers.slice(0, 4).join(', ')}`);
    if (d.secureDNS && typeof d.secureDNS.delegationSigned === 'boolean') {
      lines.push(`🔐 DNSSEC : ${d.secureDNS.delegationSigned ? 'signé' : 'non signé'}`);
    }
    return ctx.repondre(lines.filter(Boolean).join('\n').slice(0, 4000));
  } catch (e) {
    const status = e?.response?.status;
    if (status === 404) return ctx.repondre(`❌ Domaine *${domain}* introuvable dans RDAP (ou TLD non couvert).`);
    return ctx.repondre(`❌ WHOIS indisponible pour *${domain}* : ${status ? `HTTP ${status}` : errText(e)}`);
  }
});

// ---------------------------------------------------------------------------
// .certificat <domaine> — certificat TLS (module tls de Node, sans clé)
// ---------------------------------------------------------------------------
function fetchTlsInfo(host, port = 443) {
  return new Promise((resolve, reject) => {
    let done = false;
    const socket = tls.connect({ host, port, servername: host, timeout: 9000, rejectUnauthorized: false });
    const finish = (err, val) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch { /* rien */ }
      if (err) reject(err); else resolve(val);
    };
    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate(true) || {};
        finish(null, { cert, protocol: socket.getProtocol(), authorized: socket.authorized });
      } catch (e) { finish(e); }
    });
    socket.once('timeout', () => finish(new Error('délai dépassé (timeout)')));
    socket.once('error', (e) => finish(e));
  });
}

ovlcmd({
  nom_cmd: 'certificat',
  classe: 'Utilitaires',
  react: '🔐',
  desc: 'Affiche le certificat SSL/TLS et sa date d’expiration (ex: .certificat github.com)',
  alias: ['ssl', 'tls'],
}, async (jid, sock, ctx) => {
  let raw = argTokens(ctx)[0] || '';
  if (!raw) return ctx.repondre('🔐 Exemple : *.certificat github.com*');
  raw = raw.replace(/^[a-z]+:\/\//i, '').replace(/\/.*$/, '').replace(/^www\./, '');
  let host = raw;
  let port = 443;
  const m = raw.match(/^([^:]+):(\d{1,5})$/);
  if (m) { host = m[1]; port = Number(m[2]); }
  if (!host || !/^[a-z0-9.\-]+$/i.test(host)) return ctx.repondre('❌ Domaine invalide. Exemple : *.certificat github.com*');
  try {
    const info = await fetchTlsInfo(host, port);
    const c = info.cert || {};
    const from = c.valid_from ? new Date(c.valid_from) : null;
    const to = c.valid_to ? new Date(c.valid_to) : null;
    const days = to ? Math.ceil((to.getTime() - Date.now()) / 86400000) : null;
    const issuer = c.issuer?.O || c.issuer?.CN || '—';
    const subject = c.subject?.CN || host;
    const sans = String(c.subjectaltname || '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('DNS:'))
      .map((s) => s.slice(4));
    const extraSan = sans.length > 8 ? ` (+${sans.length - 8} autres)` : '';
    const lines = [
      `🔐 *Certificat TLS — ${host}${port !== 443 ? `:${port}` : ''}*`,
      info.authorized === false ? '⚠️ Chaîne de confiance non vérifiée' : `✅ Connexion sécurisée (${info.protocol || 'TLS'})`,
      `📛 Délivré à : ${subject}`,
      `🏛️ Autorité : ${issuer}`,
      from ? `📅 Valide du ${fmtDateUtc(from)} au ${fmtDateUtc(to)}` : '',
      days === null ? '' : days >= 0 ? `⏳ Expire dans *${days}* jour${days > 1 ? 's' : ''}` : `⚠️ Certificat expiré depuis *${-days}* jour${-days > 1 ? 's' : ''}`,
      sans.length ? `🌐 Domaines : ${sans.slice(0, 8).join(', ')}${extraSan}` : '',
    ];
    return ctx.repondre(lines.filter(Boolean).join('\n'));
  } catch (e) {
    return ctx.repondre(`❌ Certificat introuvable pour *${host}* : ${e?.code || errText(e)}`);
  }
});

// ---------------------------------------------------------------------------
// .entetes <url> — code HTTP, en-têtes et temps de réponse (axios, sans clé)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'entetes',
  classe: 'Utilitaires',
  react: '📡',
  desc: 'Vérifie une URL : code HTTP, en-têtes, redirections et temps de réponse (ex: .entetes https://example.com)',
  alias: ['headers', 'http'],
}, async (jid, sock, ctx) => {
  const raw = argTokens(ctx)[0] || '';
  if (!raw) return ctx.repondre('📡 Exemple : *.entetes https://example.com*');
  let url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) throw new Error('protocole');
  } catch {
    return ctx.repondre('❌ URL invalide. Exemple : *.entetes https://example.com*');
  }
  const started = Date.now();
  try {
    const r = await axios.get(url, {
      timeout: 12000,
      maxRedirects: 5,
      validateStatus: () => true,
      responseType: 'stream',
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8' },
    });
    const ms = Date.now() - started;
    const h = r.headers || {};
    try { if (r.data && typeof r.data.destroy === 'function') r.data.destroy(); } catch { /* rien */ }
    const finalUrl = r.request?.res?.responseUrl || r.request?._redirectable?._currentUrl || url;
    const redirects = Number(r.request?._redirectable?._redirectCount || 0);
    const status = Number(r.status || 0);
    const icon = status >= 500 ? '💥' : status >= 400 ? '⚠️' : status >= 300 ? '🔁' : '✅';
    const lines = [
      `${icon} *${status}${r.statusText ? ` ${r.statusText}` : ''}* — ${ms} ms`,
      `🔗 URL finale : ${finalUrl}`,
      redirects ? `↪️ Redirections : ${redirects}` : '',
      h['content-type'] ? `📄 Type : ${h['content-type']}` : '',
      h['content-length'] && Number.isFinite(Number(h['content-length'])) ? `📦 Taille : ${Number(h['content-length']).toLocaleString('fr-FR')} octets` : '',
      h.server ? `🖥️ Serveur : ${h.server}` : '',
      h['x-powered-by'] ? `⚙️ Techno : ${h['x-powered-by']}` : '',
      h['cache-control'] ? `🗄️ Cache : ${h['cache-control']}` : '',
      h['strict-transport-security'] ? '🔒 HSTS : activé' : '',
      h['content-security-policy'] ? '🛡️ CSP : présente' : '',
      h['x-frame-options'] ? `🖼️ X-Frame-Options : ${h['x-frame-options']}` : '',
      h['x-content-type-options'] ? `🛡️ X-Content-Type-Options : ${h['x-content-type-options']}` : '',
    ].filter(Boolean);
    return ctx.repondre(lines.join('\n').slice(0, 4000));
  } catch (e) {
    return ctx.repondre(`❌ Requête impossible : ${e?.code || errText(e)}`);
  }
});

// ---------------------------------------------------------------------------
// .jwt <token> — décode un JWT (local, aucun réseau)
// ---------------------------------------------------------------------------
function decodeJwtPart(part) {
  const pad = String(part).replace(/-/g, '+').replace(/_/g, '/');
  const b64 = pad + '='.repeat((4 - (pad.length % 4)) % 4);
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

ovlcmd({
  nom_cmd: 'jwt',
  classe: 'Utilitaires',
  react: '🪪',
  desc: 'Décode un token JWT : en-tête, payload et expiration (ex: .jwt eyJhbGciOi...)',
  alias: ['jwtdecode'],
}, async (jid, sock, ctx) => {
  const token = argTokens(ctx)[0] || '';
  const parts = token.split('.');
  if (parts.length < 2) return ctx.repondre('🪪 Exemple : *.jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...*');
  try {
    const head = decodeJwtPart(parts[0]);
    const body = decodeJwtPart(parts[1]);
    const lines = [
      '🪪 *JWT décodé*',
      '',
      '📌 *En-tête*',
      `\`\`\`${JSON.stringify(head, null, 2).slice(0, 600)}\`\`\``,
      '',
      '📦 *Payload*',
      `\`\`\`${JSON.stringify(body, null, 2).slice(0, 1400)}\`\`\``,
    ];
    if (typeof body.exp === 'number') {
      const exp = new Date(body.exp * 1000);
      const diff = body.exp * 1000 - Date.now();
      if (diff > 0) {
        const j = Math.floor(diff / 86400000);
        const h = Math.floor((diff % 86400000) / 3600000);
        const mn = Math.floor((diff % 3600000) / 60000);
        lines.push('', `⏳ Expire le ${exp.toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC (dans ${j} j ${h} h ${mn} min)`);
      } else {
        lines.push('', `⚠️ Token *expiré* depuis le ${exp.toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC`);
      }
    }
    if (typeof body.iat === 'number') lines.push(`📅 Émis le ${new Date(body.iat * 1000).toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC`);
    if (typeof body.nbf === 'number') lines.push(`🚦 Valide à partir du ${new Date(body.nbf * 1000).toLocaleString('fr-FR', { timeZone: 'UTC' })} UTC`);
    lines.push('', parts[2] ? '🔏 Signature : présente (non vérifiée)' : '⚠️ Aucune signature');
    return ctx.repondre(lines.join('\n').slice(0, 4200));
  } catch {
    return ctx.repondre('❌ JWT invalide (impossible de décoder l’en-tête ou le payload).');
  }
});

// ---------------------------------------------------------------------------
// .hex <texte> / .hex -d <hexa> — encodage hexadécimal
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'hex',
  classe: 'Utilitaires',
  react: '🔢',
  desc: 'Encode un texte en hexadécimal ou décode avec -d (ex: .hex salut, .hex -d 73616c7574)',
  alias: ['hexa'],
}, async (jid, sock, ctx) => {
  const raw = argRaw(ctx);
  if (!raw) return ctx.repondre('🔢 Exemples : *.hex salut* · *.hex -d 73616c7574*');
  if (/^(-d|--decode|decode)\b/i.test(raw)) {
    const hex = raw.replace(/^\S+\s*/, '').replace(/^0x/i, '').replace(/\s+/g, '');
    if (!hex) return ctx.repondre('🔢 Exemple : *.hex -d 73616c7574*');
    if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
      return ctx.repondre('❌ Hexadécimal invalide (chiffres 0-9 a-f uniquement, longueur paire).');
    }
    const txt = Buffer.from(hex, 'hex').toString('utf8');
    return ctx.repondre(`🔢 *Hex → Texte*\n\n${txt}`.slice(0, 3800));
  }
  const hex = Buffer.from(raw, 'utf8').toString('hex');
  return ctx.repondre(`🔢 *Texte → Hex*\n\n${hex}`.slice(0, 3800));
});

// ---------------------------------------------------------------------------
// .urlencode / .urldecode (avec -d pour inverser)
// ---------------------------------------------------------------------------
function makeUrlCodec(defaultEncode) {
  return async (jid, sock, ctx) => {
    const raw = argRaw(ctx);
    if (!raw) return ctx.repondre(defaultEncode
      ? '🔗 Exemple : *.urlencode https://exemple.com/a b?x=1&y=2*'
      : '🔗 Exemple : *.urldecode https%3A%2F%2Fexemple.com%2Fa%20b');
    let text = raw;
    let encode = defaultEncode;
    if (/^(-d|--decode)\b/i.test(text)) { encode = false; text = text.replace(/^\S+\s*/, ''); }
    else if (/^(-e|--encode)\b/i.test(text)) { encode = true; text = text.replace(/^\S+\s*/, ''); }
    if (!text) return ctx.repondre('❌ Texte manquant.');
    if (encode) return ctx.repondre(`🔗 *Encodage URL*\n\n${encodeURIComponent(text)}`.slice(0, 3800));
    try {
      return ctx.repondre(`🔗 *Décodage URL*\n\n${decodeURIComponent(text.replace(/\+/g, ' '))}`.slice(0, 3800));
    } catch {
      return ctx.repondre('❌ Chaîne URL encodée invalide.');
    }
  };
}

ovlcmd({
  nom_cmd: 'urlencode',
  classe: 'Utilitaires',
  react: '🔗',
  desc: 'Encode un texte pour une URL (ex: .urlencode salut les amis ! ; -d pour décoder)',
  alias: ['urlenc', 'encodeurl'],
}, makeUrlCodec(true));

ovlcmd({
  nom_cmd: 'urldecode',
  classe: 'Utilitaires',
  react: '🔗',
  desc: 'Décode une chaîne encodée pour URL (ex: .urldecode salut%20les%20amis%20%21)',
  alias: ['urldec', 'decodeurl'],
}, makeUrlCodec(false));

// ---------------------------------------------------------------------------
// .romain <nombre> / .romain -d <romain> — chiffres romains
// ---------------------------------------------------------------------------
const ROMAN_TABLE = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
  [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
];

function toRoman(n) {
  if (!Number.isInteger(n) || n < 1 || n > 3999) return null;
  let out = '';
  for (const [v, s] of ROMAN_TABLE) {
    while (n >= v) { out += s; n -= v; }
  }
  return out;
}

function fromRoman(str) {
  const s = String(str || '').toUpperCase();
  if (!/^[MDCLXVI]+$/.test(s)) return null;
  const val = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const a = val[s[i]];
    const b = val[s[i + 1]] || 0;
    if (a < b) { total += b - a; i++; } else total += a;
  }
  return toRoman(total) === s ? total : null;
}

ovlcmd({
  nom_cmd: 'romain',
  classe: 'Utilitaires',
  react: '🏛️',
  desc: 'Convertit un nombre en chiffres romains (1-3999) ou l’inverse avec -d (ex: .romain 1994)',
  alias: ['chiffreromain'],
}, async (jid, sock, ctx) => {
  const raw = argRaw(ctx);
  if (!raw) return ctx.repondre('🏛️ Exemples : *.romain 1994* · *.romain -d MCMXCIV*');
  if (/^(-d|--decode)\b/i.test(raw)) {
    const s = raw.replace(/^\S+\s*/, '').trim();
    const n = fromRoman(s);
    if (n === null) return ctx.repondre('❌ Chiffre romain invalide (ex: MCMXCIV).');
    return ctx.repondre(`🏛️ *${String(s).toUpperCase()}* = *${n}*`);
  }
  const n = Number(raw.replace(/\s+/g, ''));
  const r = toRoman(n);
  if (!r) return ctx.repondre('❌ Nombre invalide (entier entre 1 et 3999). Exemple : *.romain 1994*');
  return ctx.repondre(`🏛️ *${n}* = *${r}*`);
});

// ---------------------------------------------------------------------------
// .lettres <nombre> — écrit un nombre en toutes lettres (français)
// ---------------------------------------------------------------------------
const FR_UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix',
  'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
const FR_TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

function frUnder100(n, final) {
  if (n < 20) return FR_UNITS[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  if (t === 7) {
    if (u === 0) return 'soixante-dix';
    if (u === 1) return 'soixante-et-onze';
    return `soixante-${FR_UNITS[10 + u]}`;
  }
  if (t === 8) {
    if (u === 0) return final ? 'quatre-vingts' : 'quatre-vingt';
    return `quatre-vingt-${FR_UNITS[u]}`;
  }
  if (t === 9) return `quatre-vingt-${FR_UNITS[10 + u]}`;
  if (u === 0) return FR_TENS[t];
  if (u === 1) return `${FR_TENS[t]}-et-un`;
  return `${FR_TENS[t]}-${FR_UNITS[u]}`;
}

function frUnder1000(n, final) {
  const c = Math.floor(n / 100);
  const r = n % 100;
  if (!c) return frUnder100(r, final);
  if (!r) return c === 1 ? 'cent' : `${FR_UNITS[c]}-${final ? 'cents' : 'cent'}`;
  return `${c === 1 ? 'cent' : `${FR_UNITS[c]}-cent`}-${frUnder100(r, final)}`;
}

function frenchNumber(n) {
  if (n === 0) return 'zéro';
  if (n < 0) return `moins ${frenchNumber(-n)}`;
  const milliards = Math.floor(n / 1e9);
  const millions = Math.floor((n % 1e9) / 1e6);
  const milliers = Math.floor((n % 1e6) / 1000);
  const reste = n % 1000;
  const parts = [];
  if (milliards) parts.push(milliards === 1 ? 'un-milliard' : `${frUnder1000(milliards, true)}-milliards`);
  if (millions) parts.push(millions === 1 ? 'un-million' : `${frUnder1000(millions, true)}-millions`);
  if (milliers) parts.push(milliers === 1 ? 'mille' : `${frUnder1000(milliers, false)}-mille`);
  if (reste) parts.push(frUnder1000(reste, true));
  return parts.join(' ');
}

ovlcmd({
  nom_cmd: 'lettres',
  classe: 'Utilitaires',
  react: '🔤',
  desc: 'Écrit un nombre en toutes lettres en français (ex: .lettres 1234)',
  alias: ['enlettres'],
}, async (jid, sock, ctx) => {
  const raw = argRaw(ctx).replace(/\s+/g, '');
  if (!raw) return ctx.repondre('🔤 Exemple : *.lettres 1234*');
  const m = raw.match(/^(-?)(\d+)(?:[.,](\d+))?$/);
  if (!m) return ctx.repondre('❌ Nombre invalide. Exemple : *.lettres 1234*');
  const n = Number(m[2]);
  if (!Number.isFinite(n) || n > 999999999999) return ctx.repondre('❌ Nombre trop grand (max 999 999 999 999).');
  let out = frenchNumber(m[1] === '-' ? -n : n);
  if (m[3]) out += ` virgule ${[...m[3]].map((d) => FR_UNITS[Number(d)]).join(' ')}`;
  return ctx.repondre(`🔤 *En lettres* :\n${out}`);
});

// ---------------------------------------------------------------------------
// .couleur <hex | rgb(...) | hsl(...) | nom> — conversions + aperçu PNG
// ---------------------------------------------------------------------------
const COLOR_NAMES = {
  rouge: '#FF0000', bleu: '#0000FF', vert: '#008000', jaune: '#FFFF00', orange: '#FFA500',
  violet: '#800080', rose: '#FFC0CB', noir: '#000000', blanc: '#FFFFFF', gris: '#808080',
  marron: '#8B4513', cyan: '#00FFFF', magenta: '#FF00FF', turquoise: '#40E0D0', or: '#FFD700',
  argent: '#C0C0C0', beige: '#F5F5DC', corail: '#FF7F50', indigo: '#4B0082', lavande: '#E6E6FA',
  bordeaux: '#800020', kaki: '#C3B091', saumon: '#FA8072', ciel: '#87CEEB', menthe: '#98FF98',
  olive: '#808000', pourpre: '#800080', creme: '#FFFDD0', dore: '#FFD700', bronze: '#CD7F32',
};

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [Math.round(h * 360), Math.round(s * 100), Math.round(l * 100)];
}

function hslToRgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  s /= 100; l /= 100;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue2 = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(hue2(h + 1 / 3) * 255), Math.round(hue2(h) * 255), Math.round(hue2(h - 1 / 3) * 255)];
}

function rgbToHex([r, g, b]) {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function rgbToCmyk([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const k = 1 - Math.max(r, g, b);
  if (k === 1) return [0, 0, 0, 100];
  return [
    Math.round(((1 - r - k) / (1 - k)) * 100),
    Math.round(((1 - g - k) / (1 - k)) * 100),
    Math.round(((1 - b - k) / (1 - k)) * 100),
    Math.round(k * 100),
  ];
}

function parseColor(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const low = stripAccents(s.toLowerCase());
  if (COLOR_NAMES[low]) return parseColor(COLOR_NAMES[low]);
  let m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let hex = m[1];
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  m = s.match(/^rgba?\(\s*(\d{1,3})\s*[,; ]\s*(\d{1,3})\s*[,; ]\s*(\d{1,3})/i);
  if (m) {
    const rgb = [Number(m[1]), Number(m[2]), Number(m[3])];
    return rgb.every((v) => v >= 0 && v <= 255) ? rgb : null;
  }
  m = s.match(/^hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?\s*[,; ]\s*(\d+(?:\.\d+)?)%?\s*[,; ]\s*(\d+(?:\.\d+)?)%?/i);
  if (m) {
    const h = Number(m[1]); const sat = Number(m[2]); const l = Number(m[3]);
    if (![h, sat, l].every(Number.isFinite)) return null;
    return hslToRgb(h, Math.max(0, Math.min(100, sat)), Math.max(0, Math.min(100, l)));
  }
  m = s.match(/^(\d{1,3})\s*[,; ]\s*(\d{1,3})\s*[,; ]\s*(\d{1,3})$/);
  if (m) {
    const rgb = [Number(m[1]), Number(m[2]), Number(m[3])];
    return rgb.every((v) => v >= 0 && v <= 255) ? rgb : null;
  }
  return null;
}

const PNG_CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = PNG_CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function makeColorPng(rgb, rgb2, w = 240, h = 240) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    const col = y < h / 2 ? rgb : rgb2;
    for (let x = 0; x < w; x++) {
      const p = row + 1 + x * 3;
      raw[p] = col[0]; raw[p + 1] = col[1]; raw[p + 2] = col[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

ovlcmd({
  nom_cmd: 'couleur',
  classe: 'Utilitaires',
  react: '🎨',
  desc: 'Convertit une couleur HEX/RGB/HSL/nom et affiche un aperçu (ex: .couleur #ff6600, .couleur rouge)',
  alias: ['color'],
}, async (jid, sock, ctx) => {
  const raw = argRaw(ctx);
  if (!raw) return ctx.repondre('🎨 Exemples : *.couleur #ff6600* · *.couleur rgb(255,102,0)* · *.couleur hsl(24,100%,50%)* · *.couleur rouge*');
  const rgb = parseColor(raw);
  if (!rgb) return ctx.repondre('❌ Couleur non reconnue. Exemples : *.couleur #ff6600*, *.couleur rouge*, *.couleur rgb(255,102,0)*');
  const hex = rgbToHex(rgb);
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  const cmyk = rgbToCmyk(rgb);
  const comp = hslToRgb((h + 180) % 360, s, l);
  const compHex = rgbToHex(comp);
  const caption = [
    `🎨 *${hex}*`,
    `HEX : ${hex}`,
    `RGB : rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`,
    `HSL : hsl(${h}, ${s}%, ${l}%)`,
    `CMJN : ${cmyk[0]} %, ${cmyk[1]} %, ${cmyk[2]} %, ${cmyk[3]} %`,
    `🔄 Complémentaire : ${compHex} · rgb(${comp[0]}, ${comp[1]}, ${comp[2]})`,
  ].join('\n');
  try {
    const png = makeColorPng(rgb, comp);
    await sock.sendMessage(jid, { image: png, caption }, { quoted: ctx.ms });
    return;
  } catch {
    return ctx.repondre(caption);
  }
});

// ---------------------------------------------------------------------------
// .fuseau — horloge mondiale et conversion de fuseaux (Intl, sans réseau)
// ---------------------------------------------------------------------------
const CITY_TZ = {
  paris: 'Europe/Paris', france: 'Europe/Paris', londres: 'Europe/London', london: 'Europe/London',
  lisbonne: 'Europe/Lisbon', madrid: 'Europe/Madrid', barcelone: 'Europe/Madrid', berlin: 'Europe/Berlin',
  rome: 'Europe/Rome', amsterdam: 'Europe/Amsterdam', bruxelles: 'Europe/Brussels', geneve: 'Europe/Zurich',
  zurich: 'Europe/Zurich', vienne: 'Europe/Vienna', athenes: 'Europe/Athens', stockholm: 'Europe/Stockholm',
  oslo: 'Europe/Oslo', copenhague: 'Europe/Copenhagen', helsinki: 'Europe/Helsinki', varsovie: 'Europe/Warsaw',
  prague: 'Europe/Prague', budapest: 'Europe/Budapest', bucarest: 'Europe/Bucharest', istanbul: 'Europe/Istanbul',
  moscou: 'Europe/Moscow', kyiv: 'Europe/Kyiv', 'new york': 'America/New_York', newyork: 'America/New_York',
  washington: 'America/New_York', boston: 'America/New_York', miami: 'America/New_York',
  chicago: 'America/Chicago', dallas: 'America/Chicago', houston: 'America/Chicago', denver: 'America/Denver',
  'los angeles': 'America/Los_Angeles', losangeles: 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles',
  sanfrancisco: 'America/Los_Angeles', seattle: 'America/Los_Angeles', lasvegas: 'America/Los_Angeles',
  toronto: 'America/Toronto', montreal: 'America/Toronto', ottawa: 'America/Toronto',
  mexico: 'America/Mexico_City', bogota: 'America/Bogota', lima: 'America/Lima', santiago: 'America/Santiago',
  'buenos aires': 'America/Argentina/Buenos_Aires', buenosaires: 'America/Argentina/Buenos_Aires',
  'sao paulo': 'America/Sao_Paulo', saopaulo: 'America/Sao_Paulo', rio: 'America/Sao_Paulo',
  'rio de janeiro': 'America/Sao_Paulo', caracas: 'America/Caracas', dakar: 'Africa/Dakar',
  abidjan: 'Africa/Abidjan', accra: 'Africa/Accra', lagos: 'Africa/Lagos', douala: 'Africa/Douala',
  yaounde: 'Africa/Douala', kinshasa: 'Africa/Kinshasa', nairobi: 'Africa/Nairobi', addis: 'Africa/Addis_Ababa',
  'le caire': 'Africa/Cairo', caire: 'Africa/Cairo', alger: 'Africa/Algiers', tunis: 'Africa/Tunis',
  rabat: 'Africa/Casablanca', casablanca: 'Africa/Casablanca', marrakech: 'Africa/Casablanca',
  bamako: 'Africa/Bamako', ouagadougou: 'Africa/Ouagadougou', niamey: 'Africa/Niamey', conakry: 'Africa/Conakry',
  libreville: 'Africa/Libreville', djibouti: 'Africa/Djibouti', dubai: 'Asia/Dubai', doha: 'Asia/Qatar',
  riyad: 'Asia/Riyadh', ryad: 'Asia/Riyadh', tehran: 'Asia/Tehran', karachi: 'Asia/Karachi',
  delhi: 'Asia/Kolkata', mumbai: 'Asia/Kolkata', bangalore: 'Asia/Kolkata', dacca: 'Asia/Dhaka',
  bangkok: 'Asia/Bangkok', hanoi: 'Asia/Ho_Chi_Minh', 'ho chi minh': 'Asia/Ho_Chi_Minh',
  singapour: 'Asia/Singapore', singapore: 'Asia/Singapore', kualalumpur: 'Asia/Kuala_Lumpur',
  jakarta: 'Asia/Jakarta', manille: 'Asia/Manila', manila: 'Asia/Manila', hongkong: 'Asia/Hong_Kong',
  'hong kong': 'Asia/Hong_Kong', pekin: 'Asia/Shanghai', beijing: 'Asia/Shanghai', shanghai: 'Asia/Shanghai',
  seoul: 'Asia/Seoul', tokyo: 'Asia/Tokyo', osaka: 'Asia/Tokyo', sydney: 'Australia/Sydney',
  melbourne: 'Australia/Melbourne', brisbane: 'Australia/Brisbane', perth: 'Australia/Perth',
  auckland: 'Pacific/Auckland', honolulu: 'Pacific/Honolulu', reykjavik: 'Atlantic/Reykjavik', utc: 'UTC',
  gmt: 'UTC',
};

function validTimeZone(tz) {
  try {
    new Intl.DateTimeFormat('fr-FR', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function resolveZone(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (t.includes('/')) return validTimeZone(t) ? t : null;
  const key = stripAccents(t).toLowerCase().replace(/\s+/g, ' ').trim();
  if (CITY_TZ[key]) return CITY_TZ[key];
  const compact = key.replace(/\s+/g, '');
  if (CITY_TZ[compact]) return CITY_TZ[compact];
  return null;
}

function parseZones(rest) {
  const toks = String(rest || '').split(/\s+/).filter(Boolean);
  const zones = [];
  let i = 0;
  while (i < toks.length) {
    let matched = null;
    let len = 0;
    for (let l = Math.min(3, toks.length - i); l >= 1; l--) {
      const cand = toks.slice(i, i + l).join(' ');
      const tz = resolveZone(cand);
      if (tz) { matched = tz; len = l; break; }
    }
    if (!matched) return null;
    zones.push({ label: toks.slice(i, i + len).join(' '), tz: matched });
    i += len;
  }
  return zones;
}

function tzOffsetMs(date, tz) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  const asUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute), Number(p.second));
  return asUTC - date.getTime();
}

function zonedWallToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  const off1 = tzOffsetMs(new Date(guess), tz);
  let utc = guess - off1;
  const off2 = tzOffsetMs(new Date(utc), tz);
  utc = guess - off2;
  return new Date(utc);
}

function zoneParts(date, tz) {
  const dtf = new Intl.DateTimeFormat('fr-FR', {
    timeZone: tz, weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const p = {};
  for (const part of dtf.formatToParts(date)) p[part.type] = part.value;
  return p;
}

function fmtOffset(ms) {
  const totalMin = Math.round(ms / 60000);
  const sign = totalMin >= 0 ? '+' : '-';
  const abs = Math.abs(totalMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

ovlcmd({
  nom_cmd: 'fuseau',
  classe: 'Utilitaires',
  react: '🕰️',
  desc: 'Heure actuelle dans une ou plusieurs villes, ou conversion (ex: .fuseau Paris Tokyo · .fuseau 18:30 Paris Tokyo)',
  alias: ['timezone'],
}, async (jid, sock, ctx) => {
  const raw = argRaw(ctx);
  if (!raw) return ctx.repondre('🕰️ Exemples : *.fuseau Paris Tokyo* · *.fuseau 18:30 Paris Tokyo* · *.fuseau new york, londres*');
  const normalized = raw.replace(/,/g, ' ');
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const timeMatch = tokens[0].match(/^(\d{1,2})[:hH](\d{2})$/);
  const now = new Date();
  if (timeMatch) {
    const hh = Number(timeMatch[1]);
    const mm = Number(timeMatch[2]);
    if (hh > 23 || mm > 59) return ctx.repondre('❌ Heure invalide (format HH:MM, ex: 18:30).');
    const zones = parseZones(tokens.slice(1).join(' '));
    if (!zones || zones.length !== 2) {
      return ctx.repondre('❌ Indique deux villes/zones. Exemple : *.fuseau 18:30 Paris Tokyo*');
    }
    const [from, to] = zones;
    // Date du jour dans le fuseau de départ
    const dtf = new Intl.DateTimeFormat('en-US', { timeZone: from.tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const p = {};
    for (const part of dtf.formatToParts(now)) p[part.type] = part.value;
    const utc = zonedWallToUtc(Number(p.year), Number(p.month), Number(p.day), hh, mm, from.tz);
    const tp = zoneParts(utc, to.tz);
    const hhmm = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    return ctx.repondre(`🕰️ *${hhmm}* à *${from.label}* (${from.tz})\n= *${tp.hour}:${tp.minute}* ${tp.weekday} ${tp.day}/${tp.month}/${tp.year} à *${to.label}* (${to.tz})`);
  }
  const zones = parseZones(normalized);
  if (!zones || !zones.length) {
    return ctx.repondre('❌ Ville ou fuseau non reconnu. Exemples : *.fuseau Paris Tokyo* · *.fuseau Europe/Paris America/New_York*');
  }
  const lines = zones.slice(0, 6).map((z) => {
    const p = zoneParts(now, z.tz);
    const off = fmtOffset(tzOffsetMs(now, z.tz));
    return `• *${z.label}* (${z.tz}) : ${p.hour}:${p.minute} · ${p.weekday} ${p.day}/${p.month} · ${off}`;
  });
  return ctx.repondre(`🕰️ *Horloge mondiale*\n${lines.join('\n')}`);
});

// ---------------------------------------------------------------------------
// .cocktail [nom] — TheCocktailDB (sans clé) + traduction FR de la recette
// ---------------------------------------------------------------------------
const cocktailCache = new Map();

async function cocktailRecipe(drink) {
  const id = String(drink.idDrink || drink.strDrink || 'x');
  if (cocktailCache.has(id)) return cocktailCache.get(id);
  const ing = [];
  for (let i = 1; i <= 15; i++) {
    const n = String(drink[`strIngredient${i}`] || '').trim();
    const m = String(drink[`strMeasure${i}`] || '').trim();
    if (n) ing.push(`${m ? `${m} ` : ''}${n}`);
  }
  let instr = String(drink.strInstructionsFR || '').trim();
  if (!instr) {
    const en = String(drink.strInstructions || '').trim();
    if (en) {
      try {
        const tr = await myMemory(en, 'en', 'fr', 2);
        instr = tr.text;
      } catch { instr = en; }
    }
  }
  let ings = ing;
  if (ing.length) {
    try {
      const tr = await myMemory(ing.join('\n'), 'en', 'fr', 2);
      if (tr.text && tr.text.split('\n').length >= Math.min(ing.length, 2)) ings = tr.text.split('\n').map((x) => x.trim()).filter(Boolean);
    } catch { /* on garde la version anglaise */ }
  }
  const recipe = { ing: ings, instr };
  if (cocktailCache.size > 200) cocktailCache.clear();
  cocktailCache.set(id, recipe);
  return recipe;
}

ovlcmd({
  nom_cmd: 'cocktail',
  classe: 'Utilitaires',
  react: '🍹',
  desc: 'Recette de cocktail (ex: .cocktail mojito ; sans nom = au hasard)',
  alias: ['cocktails'],
}, async (jid, sock, ctx) => {
  const q = argRaw(ctx);
  try {
    let drink = null;
    let variants = 0;
    if (!q || /^(-r|--random|hasard)$/i.test(q)) {
      const r = await axios.get('https://www.thecocktaildb.com/api/json/v1/1/random.php', { timeout: 10000, headers: { 'User-Agent': UA } });
      drink = r.data?.drinks?.[0] || null;
    } else {
      const r = await axios.get('https://www.thecocktaildb.com/api/json/v1/1/search.php', {
        params: { s: q },
        timeout: 10000,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
      const list = Array.isArray(r.data?.drinks) ? r.data.drinks : [];
      drink = list[0] || null;
      variants = Math.max(0, list.length - 1);
    }
    if (!drink) return ctx.repondre(`❌ Aucun cocktail trouvé pour *${q}*. Essaie en anglais (ex: *.cocktail mojito*, *.cocktail margarita*) ou *.cocktail* pour un hasard.`);
    const { ing, instr } = await cocktailRecipe(drink);
    const alc = /^non/i.test(String(drink.strAlcoholic || '')) ? 'Sans alcool' : (drink.strAlcoholic || '—');
    const lines = [
      `🍹 *${drink.strDrink}*${variants ? ` _(${variants} autre${variants > 1 ? 's' : ''} variante${variants > 1 ? 's' : ''})_` : ''}`,
      `📂 ${drink.strCategory || '—'} · 🍸 ${alc} · 🥃 ${drink.strGlass || '—'}`,
      '',
      '🧾 *Ingrédients*',
      ...ing.map((x) => `• ${x}`),
      '',
      '📝 *Préparation*',
      instr || '—',
    ];
    return ctx.repondre(lines.join('\n').slice(0, 4000));
  } catch (e) {
    return ctx.repondre(`❌ Cocktails indisponibles : ${errText(e)}`);
  }
});

// ---------------------------------------------------------------------------
// .pokemon [nom/id] — PokeAPI (sans clé), fiche en français + image
// ---------------------------------------------------------------------------
const PK_TYPES = {
  normal: 'Normal', fire: 'Feu', water: 'Eau', electric: 'Électrik', grass: 'Plante', ice: 'Glace',
  fighting: 'Combat', poison: 'Poison', ground: 'Sol', flying: 'Vol', psychic: 'Psy', bug: 'Insecte',
  rock: 'Roche', ghost: 'Spectre', dragon: 'Dragon', dark: 'Ténèbres', steel: 'Acier', fairy: 'Fée',
  stellar: 'Stellaire', unknown: 'Inconnu',
};
const PK_STATS = {
  hp: 'PV', attack: 'Attaque', defense: 'Défense', 'special-attack': 'Att. Spé.',
  'special-defense': 'Déf. Spé.', speed: 'Vitesse',
};
const PK_TYPE_EMOJI = {
  Feu: '🔥', Eau: '💧', Plante: '🌿', Électrik: '⚡', Glace: '❄️', Combat: '🥊', Poison: '☠️', Sol: '⛰️',
  Vol: '🪶', Psy: '🔮', Insecte: '🐛', Roche: '🪨', Spectre: '👻', Dragon: '🐉', Ténèbres: '🌑',
  Acier: '⚙️', Fée: '✨', Normal: '⭐',
};

async function frAbilityName(entry) {
  try {
    const url = entry?.ability?.url;
    if (!url) return entry?.ability?.name || '';
    const r = await axios.get(url, { timeout: 8000, headers: { 'User-Agent': UA, Accept: 'application/json' } });
    const names = Array.isArray(r.data?.names) ? r.data.names : [];
    const fr = names.find((n) => n.language?.name === 'fr');
    return (fr && fr.name) || entry.ability.name;
  } catch {
    return entry?.ability?.name || '';
  }
}

ovlcmd({
  nom_cmd: 'pokemon',
  classe: 'Utilitaires',
  react: '⚡',
  desc: 'Fiche Pokémon en français avec image (ex: .pokemon pikachu ou .pokemon 25 ; sans argument = aléatoire)',
  alias: ['pokedex'],
}, async (jid, sock, ctx) => {
  const arg = argRaw(ctx);
  try {
    let key = stripAccents(arg).toLowerCase().replace(/\s+/g, '-');
    if (!key) {
      const list = await axios.get('https://pokeapi.co/api/v2/pokemon-species', { params: { limit: 1 }, timeout: 10000, headers: { 'User-Agent': UA } });
      const count = Number(list.data?.count) || 1025;
      key = String(crypto.randomInt(1, count + 1));
    }
    let poke;
    try {
      const r = await axios.get(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(key)}`, { timeout: 12000, headers: { 'User-Agent': UA, Accept: 'application/json' } });
      poke = r.data;
    } catch (e) {
      if (e?.response?.status === 404) return ctx.repondre(`❌ Pokémon introuvable : *${arg}*. Essaie un nom anglais (pikachu, charizard…) ou un numéro (1 à 1025).`);
      throw e;
    }
    let species = {};
    try {
      const sp = await axios.get(`https://pokeapi.co/api/v2/pokemon-species/${poke.species?.name || key}`, { timeout: 10000, headers: { 'User-Agent': UA, Accept: 'application/json' } });
      species = sp.data || {};
    } catch { species = {}; }
    const frName = (species.names || []).find((n) => n.language?.name === 'fr')?.name || poke.name;
    const genus = (species.genera || []).find((g) => g.language?.name === 'fr')?.genus || '';
    const flavor = cleanHtml((species.flavor_text_entries || []).find((f) => f.language?.name === 'fr')?.flavor_text
      || (species.flavor_text_entries || []).find((f) => f.language?.name === 'en')?.flavor_text || '');
    const types = (poke.types || []).map((t) => PK_TYPES[t.type?.name] || t.type?.name);
    const typeStr = types.map((t) => `${PK_TYPE_EMOJI[t] || '🔹'} ${t}`).join(' · ');
    const stats = (poke.stats || []).map((s) => ({ label: PK_STATS[s.stat?.name] || s.stat?.name, val: s.base_stat }));
    const total = stats.reduce((a, b) => a + (Number(b.val) || 0), 0);
    const abilities = await Promise.all((poke.abilities || []).slice(0, 3).map(async (x) => `${await frAbilityName(x)}${x.is_hidden ? ' (caché)' : ''}`));
    const num = `#${String(poke.id).padStart(3, '0')}`;
    const height = `${(Number(poke.height) / 10).toFixed(1).replace('.', ',')} m`;
    const weight = `${(Number(poke.weight) / 10).toFixed(1).replace('.', ',')} kg`;
    const statLine = stats.map((s) => `${s.label} ${s.val}`).join(' · ');
    const head = [
      `${PK_TYPE_EMOJI[types[0]] || '⚡'} *${frName}* (${num})`,
      genus ? `🏷️ ${genus}` : '',
      `Type : ${typeStr || '—'}`,
      `📏 ${height} · ⚖️ ${weight}`,
      `📊 ${statLine} (total ${total})`,
      abilities.length ? `✨ Talents : ${abilities.join(', ')}` : '',
    ].filter(Boolean).join('\n');
    const img = poke.sprites?.other?.['official-artwork']?.front_default
      || poke.sprites?.other?.home?.front_default
      || poke.sprites?.front_default || '';
    let caption = head;
    if (flavor) {
      const room = 1000 - head.length - 16;
      if (room > 60) {
        const txt = flavor.length > room ? `${flavor.slice(0, room).replace(/\s+\S*$/, '')}…` : flavor;
        caption = `${head}\n\n📖 ${txt}`;
      }
    }
    if (img) {
      try {
        await sock.sendMessage(jid, { image: { url: img }, caption: caption.slice(0, 1024) }, { quoted: ctx.ms });
        return;
      } catch { /* fallback texte */ }
    }
    return ctx.repondre((flavor ? `${head}\n\n📖 ${flavor}` : head).slice(0, 4000));
  } catch (e) {
    return ctx.repondre(`❌ PokéAPI indisponible : ${errText(e)}`);
  }
});

// ---------------------------------------------------------------------------
// .pays <nom/code> — fiche pays (Banque mondiale + drapeau flagcdn, sans clé)
// ---------------------------------------------------------------------------
const FR_COUNTRIES = {
  france: 'FR', allemagne: 'DE', espagne: 'ES', italie: 'IT', portugal: 'PT', belgique: 'BE',
  'pays-bas': 'NL', paysbas: 'NL', suisse: 'CH', autriche: 'AT', 'royaume-uni': 'GB', angleterre: 'GB',
  irlande: 'IE', suede: 'SE', norvege: 'NO', danemark: 'DK', finlande: 'FI', islande: 'IS', pologne: 'PL',
  tchequie: 'CZ', slovaquie: 'SK', hongrie: 'HU', roumanie: 'RO', bulgarie: 'BG', grece: 'GR',
  croatie: 'HR', serbie: 'RS', ukraine: 'UA', russie: 'RU', bielorussie: 'BY', lituanie: 'LT',
  lettonie: 'LV', estonie: 'EE', slovenie: 'SI', 'bosnie-herzegovine': 'BA', albanie: 'AL', moldavie: 'MD',
  luxembourg: 'LU', malte: 'MT', chypre: 'CY', turquie: 'TR', georgie: 'GE', armenie: 'AM',
  azerbaidjan: 'AZ', 'etats-unis': 'US', etatsunis: 'US', usa: 'US', canada: 'CA', mexique: 'MX',
  bresil: 'BR', argentine: 'AR', chili: 'CL', colombie: 'CO', perou: 'PE', venezuela: 'VE', equateur: 'EC',
  bolivie: 'BO', paraguay: 'PY', uruguay: 'UY', cuba: 'CU', haiti: 'HT', 'republique-dominicaine': 'DO',
  jamaique: 'JM', guatemala: 'GT', honduras: 'HN', panama: 'PA', 'costa-rica': 'CR', salvador: 'SV',
  nicaragua: 'NI', maroc: 'MA', algerie: 'DZ', tunisie: 'TN', libye: 'LY', egypte: 'EG', senegal: 'SN',
  "cote-d'ivoire": 'CI', cotedivoire: 'CI', mali: 'ML', 'burkina-faso': 'BF', burkina: 'BF', niger: 'NE',
  guinee: 'GN', togo: 'TG', benin: 'BJ', cameroun: 'CM', gabon: 'GA', congo: 'CG',
  'republique-democratique-du-congo': 'CD', rdc: 'CD', centrafrique: 'CF', tchad: 'TD', mauritanie: 'MR',
  gambie: 'GM', 'guinee-bissau': 'GW', 'sierra-leone': 'SL', liberia: 'LR', ghana: 'GH', nigeria: 'NG',
  kenya: 'KE', ouganda: 'UG', tanzanie: 'TZ', rwanda: 'RW', burundi: 'BI', ethiopie: 'ET', somalie: 'SO',
  djibouti: 'DJ', madagascar: 'MG', maurice: 'MU', seychelles: 'SC', angola: 'AO', zambie: 'ZM',
  zimbabwe: 'ZW', mozambique: 'MZ', botswana: 'BW', namibie: 'NA', 'afrique-du-sud': 'ZA', lesotho: 'LS',
  eswatini: 'SZ', malawi: 'MW', soudan: 'SD', 'soudan-du-sud': 'SS', erythree: 'ER', comores: 'KM',
  chine: 'CN', japon: 'JP', 'coree-du-sud': 'KR', 'coree-du-nord': 'KP', inde: 'IN', pakistan: 'PK',
  bangladesh: 'BD', 'sri-lanka': 'LK', nepal: 'NP', bhoutan: 'BT', birmanie: 'MM', thailande: 'TH',
  laos: 'LA', cambodge: 'KH', vietnam: 'VN', malaisie: 'MY', singapour: 'SG', indonesie: 'ID',
  philippines: 'PH', mongolie: 'MN', kazakhstan: 'KZ', ouzbekistan: 'UZ', turkmenistan: 'TM',
  kirghizistan: 'KG', tadjikistan: 'TJ', afghanistan: 'AF', iran: 'IR', irak: 'IQ', syrie: 'SY',
  liban: 'LB', jordanie: 'JO', israel: 'IL', 'arabie-saoudite': 'SA', yemen: 'YE', oman: 'OM',
  'emirats-arabes-unis': 'AE', qatar: 'QA', koweit: 'KW', bahrein: 'BH', australie: 'AU',
  'nouvelle-zelande': 'NZ', fidji: 'FJ', 'papouasie-nouvelle-guinee': 'PG',
};

const WB_REGIONS_FR = {
  'Europe & Central Asia': 'Europe et Asie centrale',
  'Sub-Saharan Africa': 'Afrique subsaharienne',
  'Latin America & Caribbean': 'Amérique latine et Caraïbes',
  'North America': 'Amérique du Nord',
  'South Asia': 'Asie du Sud',
  'East Asia & Pacific': 'Asie de l’Est et Pacifique',
  'Middle East & North Africa': 'Moyen-Orient et Afrique du Nord',
  'Middle East, North Africa, Afghanistan & Pakistan': 'Moyen-Orient, Afrique du Nord, Afghanistan et Pakistan',
};
const WB_INCOME_FR = {
  'High income': 'Revenu élevé',
  'Low income': 'Revenu faible',
  'Lower middle income': 'Revenu intermédiaire inférieur',
  'Upper middle income': 'Revenu intermédiaire supérieur',
  'Not classified': 'Non classé',
};
const FR_DISPLAY_OVERRIDES = {
  'etats-unis': 'États-Unis', etatsunis: 'États-Unis', usa: 'États-Unis', rdc: 'République démocratique du Congo',
  burkina: 'Burkina Faso', paysbas: 'Pays-Bas', cotedivoire: "Côte d'Ivoire", "cote-d'ivoire": "Côte d'Ivoire",
  'republique-democratique-du-congo': 'République démocratique du Congo',
  'coree-du-sud': 'Corée du Sud', 'coree-du-nord': 'Corée du Nord', 'royaume-uni': 'Royaume-Uni',
  'emirats-arabes-unis': 'Émirats arabes unis', 'nouvelle-zelande': 'Nouvelle-Zélande',
  'arabie-saoudite': 'Arabie saoudite', 'afrique-du-sud': 'Afrique du Sud', suede: 'Suède',
  norvege: 'Norvège', grece: 'Grèce', tchequie: 'Tchéquie', slovenie: 'Slovénie', georgie: 'Géorgie',
  armenie: 'Arménie', azerbaidjan: 'Azerbaïdjan', bresil: 'Brésil', perou: 'Pérou', jamaique: 'Jamaïque',
  algerie: 'Algérie', egypte: 'Égypte', ethiopie: 'Éthiopie', guinee: 'Guinée', 'guinee-bissau': 'Guinée-Bissau',
  thailande: 'Thaïlande', erythree: 'Érythrée', 'republique-dominicaine': 'République dominicaine',
  'pays-bas': 'Pays-Bas', 'bosnie-herzegovine': 'Bosnie-Herzégovine', 'soudan-du-sud': 'Soudan du Sud',
  'papouasie-nouvelle-guinee': 'Papouasie-Nouvelle-Guinée', 'sierra-leone': 'Sierra Leone',
  'burkina-faso': 'Burkina Faso', 'costa-rica': 'Costa Rica', senegal: 'Sénégal', benin: 'Bénin',
  'le-caire': 'Le Caire', syrie: 'Syrie',
};

function frenchCountryLabel(iso2, fallback, matchedKey) {
  const key = matchedKey || Object.keys(FR_COUNTRIES).find((k) => FR_COUNTRIES[k] === iso2 && k.length > 2) || '';
  if (!key) return fallback;
  if (FR_DISPLAY_OVERRIDES[key]) return FR_DISPLAY_OVERRIDES[key];
  return key.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

let wbCache = null;
let wbCacheAt = 0;

async function wbCountries() {
  if (wbCache && Date.now() - wbCacheAt < 86400000) return wbCache;
  const r = await axios.get('https://api.worldbank.org/v2/country', {
    params: { format: 'json', per_page: 400 },
    timeout: 12000,
    headers: { 'User-Agent': UA, Accept: 'application/json' },
  });
  const arr = Array.isArray(r.data) && Array.isArray(r.data[1]) ? r.data[1] : [];
  wbCache = arr.filter((c) => c && c.id && c.region && c.region.id && c.region.id !== 'NA');
  wbCacheAt = Date.now();
  return wbCache;
}

function flagEmoji(iso2) {
  const code = String(iso2 || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map((ch) => 0x1F1E6 + ch.charCodeAt(0) - 65));
}

ovlcmd({
  nom_cmd: 'pays',
  classe: 'Utilitaires',
  react: '🌍',
  desc: 'Fiche d’un pays : capitale, population, région, drapeau (ex: .pays France, .pays japon, .pays sn)',
  alias: ['country'],
}, async (jid, sock, ctx) => {
  const raw = argRaw(ctx);
  if (!raw) return ctx.repondre('🌍 Exemples : *.pays France* · *.pays japon* · *.pays sn*');
  const norm = stripAccents(raw).toLowerCase().replace(/\s+/g, '-').replace(/^-+|-+$/g, '');
  const compact = norm.replace(/-/g, '');
  try {
    const list = await wbCountries();
    const matchedKey = FR_COUNTRIES[norm] ? norm : (FR_COUNTRIES[compact] ? compact : '');
    let iso2 = matchedKey ? FR_COUNTRIES[matchedKey] : '';
    let entry = null;
    if (iso2) {
      entry = list.find((c) => String(c.iso2Code || '').toUpperCase() === iso2) || null;
    }
    if (!entry && /^[a-z]{2}$/.test(norm)) {
      entry = list.find((c) => String(c.iso2Code || '').toLowerCase() === norm) || null;
    }
    if (!entry && /^[a-z]{3}$/.test(norm)) {
      entry = list.find((c) => String(c.id || '').toLowerCase() === norm) || null;
    }
    if (!entry) {
      entry = list.find((c) => stripAccents(String(c.name || '')).toLowerCase().includes(stripAccents(norm).replace(/-/g, ' '))) || null;
    }
    if (!entry) return ctx.repondre(`❌ Pays introuvable : *${raw}*. Essaie le nom français (*.pays Japon*), anglais (*.pays Japan*) ou le code ISO (*.pays jp*).`);
    iso2 = String(entry.iso2Code || '').toUpperCase();
    const iso3 = String(entry.id || '').toUpperCase();
    let pop = null;
    let popYear = '';
    try {
      const pr = await axios.get(`https://api.worldbank.org/v2/country/${iso3}/indicator/SP.POP.TOTL`, {
        params: { format: 'json', mrnev: 1, per_page: 1 },
        timeout: 12000,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
      });
      const row = Array.isArray(pr.data?.[1]) ? pr.data[1][0] : null;
      if (row && row.value != null) { pop = Number(row.value); popYear = row.date || ''; }
    } catch { /* population facultative */ }
    const regionRaw = String(entry.region?.value || '').trim();
    const incomeRaw = String(entry.incomeLevel?.value || '').trim();
    const region = WB_REGIONS_FR[regionRaw] || regionRaw || '—';
    const income = WB_INCOME_FR[incomeRaw] || incomeRaw || '';
    const emoji = flagEmoji(iso2);
    const lines = [
      `🌍 *${frenchCountryLabel(iso2, entry.name || raw, matchedKey)}* ${emoji} (${iso2}${iso3 && iso3 !== iso2 ? ` / ${iso3}` : ''})`,
      `🏛️ Capitale : ${entry.capitalCity || '—'}`,
      pop != null ? `👥 Population : ${Math.round(pop).toLocaleString('fr-FR')}${popYear ? ` (${popYear})` : ''}` : '',
      `🗺️ Région : ${region}`,
      income ? `💰 Niveau de revenu : ${income}` : '',
    ].filter(Boolean);
    const caption = lines.join('\n');
    if (iso2.length === 2) {
      try {
        await sock.sendMessage(jid, { image: { url: `https://flagcdn.com/w320/${iso2.toLowerCase()}.png` }, caption }, { quoted: ctx.ms });
        return;
      } catch { /* fallback texte */ }
    }
    return ctx.repondre(caption);
  } catch (e) {
    return ctx.repondre(`❌ Infos pays indisponibles : ${errText(e)}`);
  }
});
