'use strict';

const crypto = require('crypto');
const axios = require('axios');
const { ovlcmd } = require('../lib/ovlcmd');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function argText(ctx) {
  if (Array.isArray(ctx.arg)) return ctx.arg.join(' ').trim();
  return String(ctx.arg || '').trim();
}

function num(v, dec = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('fr-FR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtSmart(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const dec = abs >= 100 ? 4 : abs >= 1 ? 6 : 8;
  return n.toLocaleString('fr-FR', { maximumFractionDigits: dec });
}

function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// ---------------------------------------------------------------------------
// .ip [adresse] — géolocalisation d'une IP (ipwho.is, sans clé)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'ip',
  classe: 'Utilitaires',
  react: '🌍',
  desc: 'Affiche les infos de ton IP ou d’une adresse IP (ex: .ip 8.8.8.8)',
  alias: ['monip', 'ipinfo'],
}, async (jid, sock, ctx) => {
  const target = argText(ctx).split(/\s+/)[0] || '';
  if (target && !/^[0-9a-fA-F:.]{3,45}$/.test(target)) {
    return ctx.repondre('🌍 Exemple : *.ip* (ton IP) ou *.ip 8.8.8.8*');
  }
  try {
    const r = await axios.get(target ? `https://ipwho.is/${encodeURIComponent(target)}` : 'https://ipwho.is/', {
      timeout: 10000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const d = r.data || {};
    if (d.success === false) {
      return ctx.repondre(`❌ Infos introuvables pour *${target}*${d.message ? ` (${d.message})` : ''}.`);
    }
    const loc = [d.city, d.region, d.country].filter(Boolean).join(', ');
    const lines = [
      `🌍 *Infos IP* : ${d.ip || target || 'inconnue'}`,
      loc ? `📍 Localisation : ${loc}${d.flag?.emoji ? ` ${d.flag.emoji}` : ''}` : '',
      d.connection?.isp ? `🏢 FAI : ${d.connection.isp}` : '',
      d.connection?.org && d.connection.org !== d.connection.isp ? `🏛️ Organisation : ${d.connection.org}` : '',
      d.connection?.asn ? `🔢 ASN : AS${d.connection.asn}` : '',
      d.timezone?.id ? `🕐 Fuseau : ${d.timezone.id} (UTC${d.timezone.utc && d.timezone.utc !== '+00:00' ? d.timezone.utc : ''})` : '',
      Number.isFinite(d.latitude) && Number.isFinite(d.longitude) ? `🧭 Coordonnées : ${Number(d.latitude).toFixed(4)}, ${Number(d.longitude).toFixed(4)}` : '',
    ].filter(Boolean);
    return ctx.repondre(lines.join('\n'));
  } catch (e) {
    return ctx.repondre(`❌ Service IP indisponible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .crypto [nom|symbole] — cours des cryptomonnaies (CoinGecko, sans clé)
// ---------------------------------------------------------------------------
const CG_HEADERS = { 'User-Agent': UA, Accept: 'application/json' };

function changeIcon(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return '➖';
  if (n > 0) return '📈';
  if (n < 0) return '📉';
  return '➖';
}

ovlcmd({
  nom_cmd: 'crypto',
  classe: 'Utilitaires',
  react: '🪙',
  desc: 'Cours d’une cryptomonnaie en EUR/USD (ex: .crypto bitcoin) ou top 10',
  alias: ['coin', 'cryptos'],
}, async (jid, sock, ctx) => {
  const q = argText(ctx);
  try {
    if (!q) {
      const r = await axios.get('https://api.coingecko.com/api/v3/coins/markets', {
        params: { vs_currency: 'eur', order: 'market_cap_desc', per_page: 10, page: 1, price_change_percentage: '24h' },
        timeout: 12000,
        headers: CG_HEADERS,
      });
      const list = Array.isArray(r.data) ? r.data : [];
      if (!list.length) return ctx.repondre('🪙 Aucune donnée crypto disponible.');
      const body = list.map((c, i) => {
        const chg = c.price_change_percentage_24h;
        return `${i + 1}. *${c.name}* (${String(c.symbol || '').toUpperCase()}) — ${num(c.current_price, c.current_price < 1 ? 4 : 2)} € ${changeIcon(chg)} ${chg == null ? '' : `${chg >= 0 ? '+' : ''}${num(chg, 1)} %`}`.trim();
      }).join('\n');
      return ctx.repondre(`🪙 *Top 10 cryptos (EUR)*\n\n${body}\n\n💡 \`.crypto <nom>* pour le détail.`);
    }
    const sr = await axios.get('https://api.coingecko.com/api/v3/search', {
      params: { query: q },
      timeout: 12000,
      headers: CG_HEADERS,
    });
    const coins = Array.isArray(sr.data?.coins) ? sr.data.coins : [];
    if (!coins.length) return ctx.repondre(`🪙 Cryptomonnaie introuvable : *${q}*.`);
    const ql = q.toLowerCase();
    const sorted = [...coins].sort((a, b) => {
      const ar = a.market_cap_rank == null ? 1e9 : a.market_cap_rank;
      const br = b.market_cap_rank == null ? 1e9 : b.market_cap_rank;
      return ar - br;
    });
    const coin = sorted.find((c) => String(c.symbol || '').toLowerCase() === ql || String(c.id || '').toLowerCase() === ql || String(c.name || '').toLowerCase() === ql) || sorted[0];
    const pr = await axios.get('https://api.coingecko.com/api/v3/simple/price', {
      params: { ids: coin.id, vs_currencies: 'eur,usd', include_24hr_change: 'true' },
      timeout: 12000,
      headers: CG_HEADERS,
    });
    const p = pr.data?.[coin.id];
    if (!p) return ctx.repondre(`🪙 Prix indisponible pour *${coin.name}*.`);
    const chg = p.eur_24h_change;
    const lines = [
      `🪙 *${coin.name}* (${String(coin.symbol || '').toUpperCase()})`,
      p.eur != null ? `💶 Prix : ${num(p.eur, p.eur < 1 ? 6 : 2)} €` : '',
      p.usd != null ? `💵 Prix : ${num(p.usd, p.usd < 1 ? 6 : 2)} $` : '',
      chg != null ? `${changeIcon(chg)} 24 h : ${chg >= 0 ? '+' : ''}${num(chg, 2)} %` : '',
      coin.market_cap_rank ? `🏆 Rang marché : #${coin.market_cap_rank}` : '',
      `\n🔗 https://www.coingecko.com/fr/coins/${coin.id}`,
    ].filter(Boolean);
    return ctx.repondre(lines.join('\n'));
  } catch (e) {
    const status = e?.response?.status;
    if (status === 429) return ctx.repondre('⏳ CoinGecko limite les requêtes, réessaie dans une minute.');
    return ctx.repondre(`❌ Cours crypto indisponible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .traduire <langue> <texte> — traduction (MyMemory, sans clé)
// ---------------------------------------------------------------------------
const LANGS = {
  anglais: 'en', english: 'en', francais: 'fr', french: 'fr', espagnol: 'es', spanish: 'es',
  allemand: 'de', german: 'de', italien: 'it', italian: 'it', portugais: 'pt', portuguese: 'pt',
  arabe: 'ar', arabic: 'ar', russe: 'ru', russian: 'ru', chinois: 'zh', chinese: 'zh',
  japonais: 'ja', japanese: 'ja', coreen: 'ko', korean: 'ko', neerlandais: 'nl', dutch: 'nl',
  turc: 'tr', turkish: 'tr', hindi: 'hi', polonais: 'pl', polish: 'pl', suedois: 'sv', swedish: 'sv',
  grec: 'el', greek: 'el', hebreu: 'he', hebrew: 'he', ukrainien: 'uk', ukrainian: 'uk',
  vietnamien: 'vi', vietnamese: 'vi', thai: 'th', indonesien: 'id', indonesian: 'id',
  roumain: 'ro', roumain: 'ro', tcheque: 'cs', czech: 'cs', esperanto: 'eo', catalan: 'ca',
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
    if (cut < maxLen * 0.5) cut = rest.lastIndexOf('.', maxLen);
    if (cut < maxLen * 0.5) cut = maxLen;
    chunks.push(rest.slice(0, cut + 1).trim());
    rest = rest.slice(cut + 1).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

ovlcmd({
  nom_cmd: 'traduire',
  classe: 'Utilitaires',
  react: '🌐',
  desc: 'Traduit un texte (ex: .traduire anglais Bonjour le monde)',
  alias: ['trad', 'traduction'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  const tokens = raw.split(/\s+/).filter(Boolean);
  const usage = '🌐 Exemple : *.traduire anglais Bonjour le monde* ou *.traduire en espagnol Comment ça va ?* (langues : anglais, français, espagnol, allemand, italien, portugais, arabe, russe, chinois, japonais, coréen, etc. ou codes fr/en/es…)';
  if (!tokens.length) return ctx.repondre(usage);
  let src = 'autodetect';
  let target = '';
  const norm = (s) => stripAccents(String(s).toLowerCase());
  if (/^[a-z]{2}>[a-z]{2}$/i.test(tokens[0])) {
    const [a, b] = tokens[0].toLowerCase().split('>');
    src = a;
    target = b;
    tokens.shift();
  } else {
    if (['en', 'vers', 'to', 'in', 'dans'].includes(norm(tokens[0])) && tokens.length > 1) {
      const t1 = norm(tokens[1]);
      if (LANGS[t1]) tokens.shift();
    }
    const t = norm(tokens[0]);
    if (LANGS[t]) {
      target = LANGS[t];
      tokens.shift();
    }
  }
  const text = tokens.join(' ').trim();
  if (!target || !text) return ctx.repondre(usage);
  if (text.length > 1400) return ctx.repondre('❌ Texte trop long pour la traduction (max ~1400 caractères).');
  try {
    const chunks = splitForTranslate(text, 450).slice(0, 3);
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
        return ctx.repondre(`❌ Traduction impossible : ${String(d.responseDetails || 'service indisponible').slice(0, 140)}`);
      }
      if (d.responseData?.detectedLanguage && !detected) detected = d.responseData.detectedLanguage;
      out.push(translated);
    }
    const from = src === 'autodetect' ? (detected || 'auto') : src;
    const fromLabel = LANG_NAMES[from] || from;
    const toLabel = LANG_NAMES[target] || target;
    const prefix = text.length > 450 ? '🌐 *Traduction*' : `🌐 *Traduction* (${fromLabel} → ${toLabel})`;
    return ctx.repondre(`${prefix}\n\n${out.join(' ').slice(0, 1800)}`);
  } catch (e) {
    return ctx.repondre(`❌ Service de traduction indisponible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .dns <domaine> [type] — résolution DNS via dns.google
// ---------------------------------------------------------------------------
const DNS_TYPES = { A: 1, AAAA: 28, CNAME: 5, MX: 15, TXT: 16, NS: 2, SOA: 6, PTR: 12, SRV: 33, CAA: 257 };

ovlcmd({
  nom_cmd: 'dns',
  classe: 'Utilitaires',
  react: '🧭',
  desc: 'Résout un domaine (ex: .dns example.com ou .dns example.com MX)',
  alias: ['resolve'],
}, async (jid, sock, ctx) => {
  const tokens = argText(ctx).split(/\s+/).filter(Boolean);
  if (!tokens.length) return ctx.repondre('🧭 Exemple : *.dns example.com* ou *.dns example.com MX* (types : A, AAAA, MX, TXT, NS, CNAME, SOA, CAA)');
  let domain = tokens[0];
  let type = 'A';
  if (DNS_TYPES[tokens[0].toUpperCase()] && tokens[1]) {
    type = tokens[0].toUpperCase();
    domain = tokens[1];
  } else if (tokens[1]) {
    const t = tokens[1].toUpperCase();
    if (!DNS_TYPES[t]) return ctx.repondre(`❌ Type DNS non supporté : *${tokens[1]}* (A, AAAA, MX, TXT, NS, CNAME, SOA, CAA)`);
    type = t;
  }
  domain = String(domain || '').replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$/.test(domain) || domain.length > 253) {
    return ctx.repondre('❌ Domaine invalide. Exemple : *.dns example.com MX*');
  }
  try {
    const r = await axios.get('https://dns.google/resolve', {
      params: { name: domain, type },
      timeout: 10000,
      headers: { 'User-Agent': UA, Accept: 'application/dns-json' },
    });
    const d = r.data || {};
    const answers = Array.isArray(d.Answer) ? d.Answer : [];
    if (!answers.length) {
      const msg = d.Status === 3 ? 'domaine introuvable (NXDOMAIN)' : 'aucun enregistrement trouvé';
      return ctx.repondre(`🧭 *DNS ${type} — ${domain}*\n\n❌ ${msg}.`);
    }
    const lines = answers.slice(0, 12).map((a) => `• ${String(a.data || '').replace(/^"|"$/g, '').slice(0, 180)}`);
    return ctx.repondre(`🧭 *DNS ${type} — ${domain}*\n\n${lines.join('\n')}${answers.length > 12 ? `\n… +${answers.length - 12} autre(s)` : ''}`);
  } catch (e) {
    return ctx.repondre(`❌ Requête DNS impossible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .morse — code Morse international (encodage / décodage)
// ---------------------------------------------------------------------------
const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
  5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '!': '-.-.--', "'": '.----.',
  '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...',
  ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-',
  '"': '.-..-.', '$': '...-..-', '@': '.--.-.',
};
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

ovlcmd({
  nom_cmd: 'morse',
  classe: 'Utilitaires',
  react: '📡',
  desc: 'Encode ou décode du code Morse (ex: .morse SOS ou .morse -d ... --- ...)',
  alias: ['morsecode'],
}, async (jid, sock, ctx) => {
  let raw = argText(ctx);
  if (!raw) return ctx.repondre('📡 Exemple : *.morse SOS* (encodage) ou *.morse -d ... --- ...* (décodage)');
  let decode = false;
  if (/^(-d|--decode)\s+/i.test(raw)) {
    decode = true;
    raw = raw.replace(/^(-d|--decode)\s+/i, '');
  } else if (/^[.\-/\s]+$/.test(raw)) {
    decode = true;
  }
  try {
    if (!decode) {
      const text = stripAccents(raw).toUpperCase();
      const out = [];
      for (const word of text.split(/\s+/)) {
        const letters = [];
        for (const ch of word) {
          if (MORSE[ch]) letters.push(MORSE[ch]);
        }
        if (letters.length) out.push(letters.join(' '));
      }
      if (!out.length) return ctx.repondre('❌ Aucun caractère encodable en Morse.');
      return ctx.repondre(`📡 *Morse*\n\n${out.join(' / ').slice(0, 1500)}`);
    }
    const words = raw.trim().split(/\s*\/\s*|\s{3,}/);
    const decoded = [];
    for (const w of words) {
      const tokens = w.trim().split(/\s+/).filter(Boolean);
      const letters = [];
      for (const t of tokens) letters.push(MORSE_REV[t] || '?');
      if (letters.length) decoded.push(letters.join(''));
    }
    if (!decoded.length) return ctx.repondre('❌ Code Morse invalide.');
    return ctx.repondre(`📡 *Morse décodé*\n\n${decoded.join(' ')}`);
  } catch (e) {
    return ctx.repondre(`❌ Erreur Morse : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .binaire — texte <-> binaire
// ---------------------------------------------------------------------------
function textToBinary(text) {
  return Array.from(Buffer.from(String(text), 'utf8'))
    .map((b) => b.toString(2).padStart(8, '0'))
    .join(' ');
}

function binaryToText(input) {
  const bits = String(input).replace(/[^01]/g, '');
  if (!bits) throw new Error('aucun bit trouvé');
  if (bits.length % 8 !== 0) throw new Error('nombre de bits non multiple de 8');
  const bytes = [];
  for (let i = 0; i < bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes).toString('utf8');
}

ovlcmd({
  nom_cmd: 'binaire',
  classe: 'Utilitaires',
  react: '💻',
  desc: 'Convertit du texte en binaire ou du binaire en texte (ex: .binaire salut, .binaire -d 01010011…)',
  alias: ['bin', 'binary'],
}, async (jid, sock, ctx) => {
  let raw = argText(ctx);
  if (!raw) return ctx.repondre('💻 Exemple : *.binaire salut* (encodage) ou *.binaire -d 01110011 01100001 01101100 01110101 01110100* (décodage)');
  let decode = false;
  if (/^(-d|--decode)\s+/i.test(raw)) {
    decode = true;
    raw = raw.replace(/^(-d|--decode)\s+/i, '');
  } else if (/^[01\s]+$/.test(raw)) {
    decode = true;
  }
  try {
    if (!decode) {
      if (raw.length > 500) return ctx.repondre('❌ Texte trop long (max 500 caractères).');
      return ctx.repondre(`💻 *Binaire*\n\n${textToBinary(raw)}`);
    }
    const out = binaryToText(raw);
    if (!out.replace(/[\u0000-\u001f]/g, '').length && raw.includes('00000000')) {
      return ctx.repondre('❌ Binaire invalide.');
    }
    return ctx.repondre(`💻 *Binaire décodé*\n\n${out.slice(0, 1500)}`);
  } catch (e) {
    return ctx.repondre(`❌ Binaire invalide : ${String(e?.message || e).slice(0, 100)}`);
  }
});

// ---------------------------------------------------------------------------
// .cesar / .rot13 — chiffre de César
// ---------------------------------------------------------------------------
function cesarShift(text, shift) {
  const s = ((shift % 26) + 26) % 26;
  return String(text).replace(/[a-z]/gi, (ch) => {
    const base = ch >= 'a' && ch <= 'z' ? 97 : 65;
    return String.fromCharCode(((ch.charCodeAt(0) - base + s) % 26) + base);
  });
}

ovlcmd({
  nom_cmd: 'cesar',
  classe: 'Utilitaires',
  react: '🔐',
  desc: 'Chiffre/déchiffre avec le code César (ex: .cesar 3 bonjour, .cesar -3 ireorxu)',
  alias: ['decalage'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  const m = raw.match(/^(-?\d{1,2})\s+(.+)$/s);
  if (!m) return ctx.repondre('🔐 Exemple : *.cesar 3 bonjour* (décalage de 3) ou *.cesar -3 ireorxu* (déchiffrer).');
  const shift = parseInt(m[1], 10);
  if (!Number.isFinite(shift) || Math.abs(shift) > 25) return ctx.repondre('❌ Décalage invalide (entre -25 et 25).');
  const text = m[2].slice(0, 1000);
  return ctx.repondre(`🔐 *César (${shift >= 0 ? '+' : ''}${shift})*\n\n${cesarShift(text, shift)}`);
});

ovlcmd({
  nom_cmd: 'rot13',
  classe: 'Utilitaires',
  react: '🔐',
  desc: 'Applique ROT13 à un texte (ex: .rot13 bonjour)',
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  if (!raw) return ctx.repondre('🔐 Exemple : *.rot13 bonjour*');
  return ctx.repondre(`🔐 *ROT13*\n\n${cesarShift(raw.slice(0, 1000), 13)}`);
});

// ---------------------------------------------------------------------------
// .base64 — encodage / décodage Base64
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'base64',
  classe: 'Utilitaires',
  react: '🔑',
  desc: 'Encode ou décode du Base64 (ex: .base64 salut ou .base64 -d c2FsdXQ=)',
  alias: ['b64'],
}, async (jid, sock, ctx) => {
  let raw = argText(ctx);
  if (!raw) return ctx.repondre('🔑 Exemple : *.base64 salut* (encoder) ou *.base64 -d c2FsdXQ=* (décoder).');
  let decode = false;
  if (/^(-d|--decode)\s+/i.test(raw)) {
    decode = true;
    raw = raw.replace(/^(-d|--decode)\s+/i, '');
  } else if (/^(-e|--encode)\s+/i.test(raw)) {
    raw = raw.replace(/^(-e|--encode)\s+/i, '');
  }
  try {
    if (!decode) {
      if (raw.length > 3000) return ctx.repondre('❌ Texte trop long (max 3000 caractères).');
      return ctx.repondre(`🔑 *Base64*\n\n${Buffer.from(raw, 'utf8').toString('base64')}`);
    }
    const clean = raw.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(clean)) return ctx.repondre('❌ Base64 invalide.');
    const normalized = clean.replace(/-/g, '+').replace(/_/g, '/');
    const buf = Buffer.from(normalized, 'base64');
    const out = buf.toString('utf8');
    if (out.includes('\uFFFD')) return ctx.repondre('❌ Base64 invalide ou contenu binaire non affichable.');
    return ctx.repondre(`🔑 *Base64 décodé*\n\n${out.slice(0, 1800)}`);
  } catch (e) {
    return ctx.repondre(`❌ Erreur Base64 : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .hash — empreintes MD5 / SHA-1 / SHA-256
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'hash',
  classe: 'Utilitaires',
  react: '🔎',
  desc: 'Calcule les empreintes MD5, SHA-1 et SHA-256 d’un texte (ex: .hash bonjour)',
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  if (!raw) return ctx.repondre('🔎 Exemple : *.hash bonjour*');
  if (raw.length > 5000) return ctx.repondre('❌ Texte trop long (max 5000 caractères).');
  const buf = Buffer.from(raw, 'utf8');
  const md5 = crypto.createHash('md5').update(buf).digest('hex');
  const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  return ctx.repondre(`🔎 *Empreintes* de « ${raw.slice(0, 60)}${raw.length > 60 ? '…' : ''} »\n\n*MD5* : ${md5}\n*SHA-1* : ${sha1}\n*SHA-256* : ${sha256}`);
});

// ---------------------------------------------------------------------------
// .uuid — génère des identifiants uniques v4
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'uuid',
  classe: 'Utilitaires',
  react: '🆔',
  desc: 'Génère 1 à 10 UUID v4 (ex: .uuid 3)',
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  const n = raw ? Math.min(10, Math.max(1, parseInt(raw, 10) || 1)) : 1;
  const list = [];
  for (let i = 0; i < n; i++) {
    if (typeof crypto.randomUUID === 'function') list.push(crypto.randomUUID());
    else {
      const b = crypto.randomBytes(16);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = b.toString('hex');
      list.push(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`);
    }
  }
  return ctx.repondre(`🆔 *UUID v4*\n\n${list.join('\n')}`);
});

// ---------------------------------------------------------------------------
// .motdepasse — générateur de mot de passe sécurisé
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'motdepasse',
  classe: 'Utilitaires',
  react: '🔒',
  desc: 'Génère un mot de passe sécurisé (ex: .motdepasse 20)',
  alias: ['passgen', 'password'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx).split(/\s+/)[0];
  let len = raw ? parseInt(raw, 10) : 16;
  if (!Number.isFinite(len)) len = 16;
  if (len < 8 || len > 64) return ctx.repondre('🔒 Choisis une longueur entre 8 et 64 (ex: *.motdepasse 20*).');
  const sets = [
    'abcdefghijkmnopqrstuvwxyz',
    'ABCDEFGHJKLMNPQRSTUVWXYZ',
    '23456789',
    '!@#$%^&*()-_=+[]{}?',
  ];
  const all = sets.join('');
  const chars = sets.map((s) => s[crypto.randomInt(0, s.length)]);
  while (chars.length < len) chars.push(all[crypto.randomInt(0, all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return ctx.repondre(`🔒 *Mot de passe (${len} caractères)*\n\n${chars.join('')}\n\n💡 Ne le partage avec personne.`);
});

// ---------------------------------------------------------------------------
// .imc — indice de masse corporelle
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'imc',
  classe: 'Utilitaires',
  react: '⚖️',
  desc: 'Calcule l’IMC (ex: .imc 70 175 ou .imc 70 1.75)',
  alias: ['bmi'],
}, async (jid, sock, ctx) => {
  const nums = argText(ctx).replace(/,/g, '.').split(/\s+/).map((x) => parseFloat(x)).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return ctx.repondre('⚖️ Exemple : *.imc 70 175* (poids en kg, taille en cm) ou *.imc 70 1.75* (taille en m).');
  const poids = nums[0];
  let taille = nums[1];
  if (taille > 3) taille = taille / 100;
  if (poids < 20 || poids > 400 || taille < 0.5 || taille > 2.5) return ctx.repondre('❌ Valeurs hors limites (poids 20-400 kg, taille 0,5-2,5 m).');
  const imc = poids / (taille * taille);
  let cat = '';
  if (imc < 18.5) cat = 'Insuffisance pondérale';
  else if (imc < 25) cat = 'Corpulence normale';
  else if (imc < 30) cat = 'Surpoids';
  else if (imc < 35) cat = 'Obésité modérée';
  else if (imc < 40) cat = 'Obésité sévère';
  else cat = 'Obésité morbide';
  return ctx.repondre(`⚖️ *IMC* : ${num(imc, 1)}\n\n📊 Catégorie : *${cat}*\n📏 Poids : ${num(poids, 1)} kg — Taille : ${num(taille, 2)} m\n\nℹ️ L’IMC est un indicateur général, pas un diagnostic médical.`);
});

// ---------------------------------------------------------------------------
// .tva — calcul TVA (HT ⇄ TTC)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'tva',
  classe: 'Utilitaires',
  react: '🧾',
  desc: 'Calcule la TVA (ex: .tva 100, .tva 120 ttc, .tva 100 5.5)',
}, async (jid, sock, ctx) => {
  const tokens = argText(ctx).replace(/,/g, '.').split(/\s+/).filter(Boolean);
  if (!tokens.length) return ctx.repondre('🧾 Exemple : *.tva 100* (HT → TTC à 20 %), *.tva 120 ttc* (TTC → HT), *.tva 100 5.5* (taux personnalisé).');
  const flag = (tokens.find((t) => /^(ttc|ht)$/i.test(t)) || '').toLowerCase();
  const nums = tokens.filter((t) => /^-?\d+(\.\d+)?%?$/.test(t)).map((t) => parseFloat(t));
  if (!nums.length) return ctx.repondre('❌ Montant invalide. Exemple : *.tva 100 ttc 20*');
  const montant = nums[0];
  let taux = nums.length > 1 ? nums[1] : 20;
  if (taux > 0 && taux < 1) taux *= 100;
  if (!Number.isFinite(montant) || !Number.isFinite(taux) || montant < 0 || taux < 0 || taux > 100) return ctx.repondre('❌ Montant ou taux invalide.');
  let ht, ttc;
  if (flag === 'ttc') {
    ttc = montant;
    ht = ttc / (1 + taux / 100);
  } else {
    ht = montant;
    ttc = ht * (1 + taux / 100);
  }
  const tva = ttc - ht;
  return ctx.repondre(`🧾 *Calcul TVA (${fmtSmart(taux)} %)*\n\nMontant HT : ${num(ht, 2)}\nTVA : ${num(tva, 2)}\nMontant TTC : ${num(ttc, 2)}${flag === 'ttc' ? '\n\n_(montant de départ = TTC)_' : ''}`);
});

// ---------------------------------------------------------------------------
// .pourcent — pourcentages
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'pourcent',
  classe: 'Utilitaires',
  react: '％',
  desc: 'Calculs de pourcentage (ex: .pourcent 20 150, .pourcent 30 sur 150, .pourcent de 100 à 150)',
  alias: ['pourcentage'],
}, async (jid, sock, ctx) => {
  const raw = stripAccents(argText(ctx)).replace(/,/g, '.').trim();
  if (!raw) return ctx.repondre('％ Exemples :\n• *.pourcent 20 150* → 20 % de 150\n• *.pourcent 30 sur 150* → part en %\n• *.pourcent de 100 à 150* → variation en %');
  const variation = raw.match(/^de\s+(-?\d+(?:\.\d+)?)\s+(?:a|à)\s+(-?\d+(?:\.\d+)?)$/i);
  if (variation) {
    const a = parseFloat(variation[1]);
    const b = parseFloat(variation[2]);
    if (a === 0) return ctx.repondre('❌ La valeur de départ ne peut pas être 0.');
    const pct = ((b - a) / Math.abs(a)) * 100;
    return ctx.repondre(`％ *Variation* : de ${fmtSmart(a)} à ${fmtSmart(b)}\n\n${pct >= 0 ? '📈 Hausse' : '📉 Baisse'} de *${num(Math.abs(pct), 2)} %*`);
  }
  const part = raw.match(/^(-?\d+(?:\.\d+)?)\s*(?:sur|\/)\s*(-?\d+(?:\.\d+)?)$/i);
  if (part) {
    const a = parseFloat(part[1]);
    const b = parseFloat(part[2]);
    if (b === 0) return ctx.repondre('❌ Division par zéro.');
    return ctx.repondre(`％ *Proportion* : ${fmtSmart(a)} sur ${fmtSmart(b)}\n\n= *${num((a / b) * 100, 2)} %*`);
  }
  const nums = raw.replace(/%/g, '').split(/\s+/).map((x) => parseFloat(x)).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return ctx.repondre('％ Exemple : *.pourcent 20 150* (20 % de 150).');
  const res = (nums[0] * nums[1]) / 100;
  return ctx.repondre(`％ *${fmtSmart(nums[0])} % de ${fmtSmart(nums[1])}* = *${fmtSmart(res)}*`);
});

// ---------------------------------------------------------------------------
// .age / .date — dates et âge
// ---------------------------------------------------------------------------
function parseFrDate(input) {
  const s = String(input || '').trim().replace(/,/g, ' ');
  let m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  let d, mo, y;
  if (m) {
    d = parseInt(m[1], 10);
    mo = parseInt(m[2], 10);
    y = parseInt(m[3], 10);
    if (y < 100) y += y > 30 ? 1900 : 2000;
  } else {
    m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
    if (!m) return null;
    y = parseInt(m[1], 10);
    mo = parseInt(m[2], 10);
    d = parseInt(m[3], 10);
  }
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

function diffYMD(from, to) {
  let y = to.getUTCFullYear() - from.getUTCFullYear();
  let m = to.getUTCMonth() - from.getUTCMonth();
  let d = to.getUTCDate() - from.getUTCDate();
  if (d < 0) {
    m--;
    const prevMonthDays = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 0)).getUTCDate();
    d += prevMonthDays;
  }
  if (m < 0) {
    y--;
    m += 12;
  }
  return { y, m, d };
}

function formatFrDate(dt) {
  return dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

ovlcmd({
  nom_cmd: 'age',
  classe: 'Utilitaires',
  react: '🎂',
  desc: 'Calcule un âge à partir d’une date de naissance (ex: .age 15/08/1995)',
  alias: ['naissance'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  if (!raw) return ctx.repondre('🎂 Exemple : *.age 15/08/1995* (ou *.age 1995-08-15*).');
  const birth = parseFrDate(raw);
  if (!birth) return ctx.repondre('❌ Date invalide. Format : *JJ/MM/AAAA* (ex: 15/08/1995).');
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (birth.getTime() > today.getTime()) return ctx.repondre('❌ La date de naissance est dans le futur.');
  const { y, m, d } = diffYMD(birth, today);
  const totalDays = Math.floor((today.getTime() - birth.getTime()) / 86400000);
  // Prochain anniversaire
  let next = new Date(Date.UTC(today.getUTCFullYear(), birth.getUTCMonth(), birth.getUTCDate()));
  if (next.getTime() < today.getTime()) next = new Date(Date.UTC(today.getUTCFullYear() + 1, birth.getUTCMonth(), birth.getUTCDate()));
  const daysToBirthday = Math.round((next.getTime() - today.getTime()) / 86400000);
  const bdayMsg = daysToBirthday === 0 ? '🎉 Joyeux anniversaire !' : `🎈 Prochain anniversaire dans ${daysToBirthday} jour(s)`;
  return ctx.repondre(`🎂 *Âge*\n\n📅 Né(e) le : ${formatFrDate(birth)}\n⏳ Âge : *${y} an(s), ${m} mois et ${d} jour(s)*\n📊 Total : ${totalDays.toLocaleString('fr-FR')} jours\n${bdayMsg}`);
});

ovlcmd({
  nom_cmd: 'date',
  classe: 'Utilitaires',
  react: '📅',
  desc: 'Affiche la date actuelle ou des infos sur une date (ex: .date ou .date 25/12/2026)',
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  if (!raw) {
    const now = new Date();
    return ctx.repondre(`📅 *Date et heure (UTC)*\n\n${formatFrDate(now)}\n🕐 ${now.toISOString().slice(11, 19)} UTC\n🔢 Timestamp : ${Math.floor(now.getTime() / 1000)}\n🗓️ ISO : ${now.toISOString().slice(0, 10)}`);
  }
  const dt = parseFrDate(raw);
  if (!dt) return ctx.repondre('❌ Date invalide. Format : *JJ/MM/AAAA* (ex: 25/12/2026).');
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const diff = Math.round((dt.getTime() - today.getTime()) / 86400000);
  let rel;
  if (diff === 0) rel = "C'est aujourd'hui !";
  else if (diff > 0) rel = `Dans ${diff} jour(s)`;
  else rel = `Il y a ${Math.abs(diff)} jour(s)`;
  return ctx.repondre(`📅 *${formatFrDate(dt)}*\n\n⏱️ ${rel}\n🗓️ ISO : ${dt.toISOString().slice(0, 10)}`);
});

// ---------------------------------------------------------------------------
// .unites — conversion d'unités
// ---------------------------------------------------------------------------
const UNITS = {
  // longueur (base : m)
  mm: ['longueur', 0.001], cm: ['longueur', 0.01], m: ['longueur', 1], km: ['longueur', 1000],
  in: ['longueur', 0.0254], pouce: ['longueur', 0.0254], ft: ['longueur', 0.3048], pied: ['longueur', 0.3048],
  yd: ['longueur', 0.9144], mi: ['longueur', 1609.344], mille: ['longueur', 1609.344], nmi: ['longueur', 1852],
  // masse (base : g)
  mg: ['masse', 0.001], g: ['masse', 1], kg: ['masse', 1000], t: ['masse', 1000000], tonne: ['masse', 1000000],
  oz: ['masse', 28.349523125], lb: ['masse', 453.59237], livre: ['masse', 453.59237],
  // volume (base : L)
  ml: ['volume', 0.001], cl: ['volume', 0.01], dl: ['volume', 0.1], l: ['volume', 1], m3: ['volume', 1000],
  gal: ['volume', 3.785411784], pinte: ['volume', 0.473176473],
  // vitesse (base : m/s)
  'm/s': ['vitesse', 1], 'km/h': ['vitesse', 1 / 3.6], kmh: ['vitesse', 1 / 3.6], mph: ['vitesse', 0.44704],
  kn: ['vitesse', 0.514444444], noeud: ['vitesse', 0.514444444],
  // données (base : octet, 1 Ko = 1024 o)
  o: ['donnees', 1], octet: ['donnees', 1], ko: ['donnees', 1024], mo: ['donnees', 1048576],
  go: ['donnees', 1073741824], to: ['donnees', 1099511627776],
  // temps (base : s)
  s: ['temps', 1], sec: ['temps', 1], seconde: ['temps', 1], min: ['temps', 60], mn: ['temps', 60],
  h: ['temps', 3600], heure: ['temps', 3600], j: ['temps', 86400], jour: ['temps', 86400], semaine: ['temps', 604800],
};
const TEMP_UNITS = { c: 'c', '°c': 'c', celsius: 'c', f: 'f', '°f': 'f', fahrenheit: 'f', k: 'k', '°k': 'k', kelvin: 'k' };

function convertTemp(v, from, to) {
  let c;
  if (from === 'c') c = v;
  else if (from === 'f') c = ((v - 32) * 5) / 9;
  else c = v - 273.15;
  if (to === 'c') return c;
  if (to === 'f') return (c * 9) / 5 + 32;
  return c + 273.15;
}

ovlcmd({
  nom_cmd: 'unites',
  classe: 'Utilitaires',
  react: '📐',
  desc: 'Convertit des unités (ex: .unites 10 km mi, .unites 100 f c)',
  alias: ['convertir', 'convert', 'conversion'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx).replace(/,/g, '.').trim();
  if (!raw) return ctx.repondre('📐 Exemple : *.unites 10 km mi*, *.unites 100 f c*, *.unites 2 go mo*, *.unites 90 km/h mph*\n\nUnités : longueur (mm, cm, m, km, in, ft, yd, mi, nmi), masse (mg, g, kg, t, oz, lb), volume (ml, cl, l, m3, gal), température (c, f, k), vitesse (m/s, km/h, mph, kn), données (o, ko, mo, go, to), temps (s, min, h, j, semaine).');
  const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*([a-z°][a-z0-9°²/]*)\s+(?:(?:en|to|vers|->)\s+)?([a-z°][a-z0-9°²/]*)$/i);
  if (!m) return ctx.repondre('📐 Format : *.unites <valeur> <unité de départ> <unité d’arrivée>* (ex: *.unites 10 km mi*).');
  const value = parseFloat(m[1]);
  const from = m[2].toLowerCase();
  const to = m[3].toLowerCase();
  if (!Number.isFinite(value)) return ctx.repondre('❌ Valeur invalide.');
  const tf = TEMP_UNITS[from];
  const tt = TEMP_UNITS[to];
  if (tf && tt) {
    const res = convertTemp(value, tf, tt);
    return ctx.repondre(`📐 *Conversion température*\n\n${fmtSmart(value)} ${from.toUpperCase()} = *${fmtSmart(res)} ${to.toUpperCase()}*`);
  }
  if (tf || tt) return ctx.repondre('❌ Impossible de convertir une température vers une autre grandeur.');
  const uf = UNITS[from];
  const ut = UNITS[to];
  if (!uf) return ctx.repondre(`❌ Unité inconnue : *${from}*. Tape *.unites* pour la liste.`);
  if (!ut) return ctx.repondre(`❌ Unité inconnue : *${to}*. Tape *.unites* pour la liste.`);
  if (uf[0] !== ut[0]) return ctx.repondre(`❌ Grandeurs incompatibles : *${from}* (${uf[0]}) → *${to}* (${ut[0]}).`);
  const res = (value * uf[1]) / ut[1];
  return ctx.repondre(`📐 *Conversion*\n\n${fmtSmart(value)} ${from} = *${fmtSmart(res)} ${to}*`);
});

// ---------------------------------------------------------------------------
// .hasard / .choix / .des / .pile — tirage aléatoire (crypto)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'hasard',
  classe: 'Utilitaires',
  react: '🎲',
  desc: 'Nombre aléatoire ou choix parmi une liste (ex: .hasard 1 100, .hasard a | b | c)',
  alias: ['random', 'choix', 'choisir'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  const usage = '🎲 Exemples :\n• *.hasard 1 100* → nombre entre 1 et 100\n• *.hasard 20* → entre 1 et 20\n• *.hasard pizza | sushi | burger* → choix aléatoire';
  if (!raw) return ctx.repondre(usage);
  if (raw.includes('|') || (raw.includes(',') && /[a-zÀ-ÿ]/i.test(raw))) {
    const opts = raw.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
    if (opts.length < 2) return ctx.repondre(usage);
    const pick = opts[crypto.randomInt(0, opts.length)];
    return ctx.repondre(`🎲 *Choix* : ${pick}`);
  }
  const clean = raw.replace(/,/g, '.').split(/\s+/).map(Number).filter((n) => Number.isFinite(n));
  if (!clean.length) return ctx.repondre(usage);
  let min, max;
  if (clean.length >= 2) {
    min = Math.ceil(Math.min(clean[0], clean[1]));
    max = Math.floor(Math.max(clean[0], clean[1]));
  } else {
    min = 1;
    max = Math.floor(clean[0]);
  }
  if (!Number.isFinite(min) || !Number.isFinite(max) || max < min || Math.abs(min) > 1e12 || Math.abs(max) > 1e12) return ctx.repondre('❌ Plage invalide.');
  if (max - min > 2 ** 48 - 1) return ctx.repondre('❌ Plage trop grande.');
  const n = max === min ? min : crypto.randomInt(min, max + 1);
  return ctx.repondre(`🎲 *Hasard* : entre ${min} et ${max} → *${n}*`);
});

ovlcmd({
  nom_cmd: 'des',
  classe: 'Utilitaires',
  react: '🎲',
  desc: 'Lance des dés (ex: .des, .des 20, .des 2d6)',
  alias: ['dice', 'de'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx).toLowerCase().replace(/\s+/g, '');
  let n = 1;
  let faces = 6;
  if (!raw) {
    // 1d6 par défaut
  } else if (/^\d*d\d+$/.test(raw)) {
    const [a, b] = raw.split('d');
    n = a ? parseInt(a, 10) : 1;
    faces = parseInt(b, 10);
  } else if (/^\d+$/.test(raw)) {
    faces = parseInt(raw, 10);
  } else {
    return ctx.repondre('🎲 Exemples : *.des*, *.des 20*, *.des 2d6*, *.des 3d8*');
  }
  if (!Number.isFinite(n) || !Number.isFinite(faces) || n < 1 || n > 20 || faces < 2 || faces > 1000) {
    return ctx.repondre('❌ Utilise 1 à 20 dés et 2 à 1000 faces (ex: *.des 2d6*).');
  }
  const rolls = [];
  for (let i = 0; i < n; i++) rolls.push(crypto.randomInt(1, faces + 1));
  const total = rolls.reduce((a, b) => a + b, 0);
  const detail = n > 1 ? ` : [${rolls.join(', ')}]` : '';
  return ctx.repondre(`🎲 *${n}d${faces}*${detail} → *${total}*`);
});

ovlcmd({
  nom_cmd: 'pile',
  classe: 'Utilitaires',
  react: '🪙',
  desc: 'Pile ou face',
  alias: ['piece', 'coinflip'],
}, async (jid, sock, ctx) => {
  const res = crypto.randomInt(0, 2) === 0 ? 'Pile' : 'Face';
  return ctx.repondre(`🪙 ${res} !`);
});

// ---------------------------------------------------------------------------
// .pendu — jeu du pendu (état en mémoire par discussion)
// ---------------------------------------------------------------------------
const HANGMAN_WORDS = {
  Animaux: ['CHAT', 'CHIEN', 'LION', 'TIGRE', 'ELEPHANT', 'GIRAFE', 'DAUPHIN', 'RENARD', 'LAPIN', 'CHEVAL', 'SINGE', 'LOUP', 'OURS', 'AIGLE', 'SERPENT', 'TORTUE', 'PAPILLON', 'REQUIN', 'BALEINE', 'HIBOU'],
  Pays: ['FRANCE', 'BRESIL', 'JAPON', 'CANADA', 'EGYPTE', 'MAROC', 'SENEGAL', 'MEXIQUE', 'ITALIE', 'ESPAGNE'],
  Fruits: ['BANANE', 'POMME', 'ORANGE', 'CERISE', 'FRAISE', 'MANGUE', 'CITRON', 'RAISIN', 'KIWI', 'PECHE'],
  Objets: ['TABLE', 'CHAISE', 'ORDINATEUR', 'TELEPHONE', 'LIVRE', 'STYLO', 'VOITURE', 'MAISON', 'FENETRE', 'MIROIR', 'LAMPE', 'MONTRE', 'VALISE', 'PARAPLUIE'],
  Nature: ['MONTAGNE', 'RIVIERE', 'FORET', 'DESERT', 'OCEAN', 'ETOILE', 'PLANETE', 'NUAGE', 'ORAGE', 'SOLEIL'],
  Metiers: ['DOCTEUR', 'PROFESSEUR', 'BOULANGER', 'POMPIER', 'CUISINIER', 'JARDINIER', 'PILOTE', 'AVOCAT'],
};
const hangmanGames = new Map();
const HANGMAN_TTL = 30 * 60 * 1000;

function hangmanMask(word, found) {
  return word.split('').map((c) => (found.has(c) ? c : '_')).join(' ');
}

ovlcmd({
  nom_cmd: 'pendu',
  classe: 'Jeux',
  react: '🎮',
  desc: 'Joue au pendu (ex: .pendu pour commencer, puis .pendu a pour proposer une lettre)',
}, async (jid, sock, ctx) => {
  const raw = argText(ctx).trim();
  const key = String(jid || '');
  const existing = hangmanGames.get(key);
  if (existing && Date.now() - existing.ts > HANGMAN_TTL) hangmanGames.delete(key);
  const game = hangmanGames.get(key);

  if (!raw) {
    const cats = Object.keys(HANGMAN_WORDS);
    const cat = cats[crypto.randomInt(0, cats.length)];
    const words = HANGMAN_WORDS[cat];
    const word = words[crypto.randomInt(0, words.length)];
    hangmanGames.set(key, { word, hint: cat, found: new Set(), wrong: new Set(), lives: 6, ts: Date.now() });
    return ctx.repondre(`🎮 *Pendu* — ${word.length} lettres\n💡 Indice : ${cat}\n❤️ Vies : 6\n\n${hangmanMask(word, new Set())}\n\nPropose une lettre avec *.pendu <lettre>* (ex: *.pendu a*) — *.pendu stop* pour abandonner.`);
  }
  if (/^(stop|abandon|abandonner|fin)$/i.test(raw)) {
    if (!game) return ctx.repondre('🎮 Aucune partie en cours. Tape *.pendu* pour commencer.');
    hangmanGames.delete(key);
    return ctx.repondre(`🛑 Partie abandonnée. Le mot était *${game.word}*.`);
  }
  if (!game) return ctx.repondre('🎮 Aucune partie en cours. Tape *.pendu* pour commencer.');
  const guess = stripAccents(raw).toUpperCase().replace(/[^A-Z]/g, '');
  if (guess.length !== 1) return ctx.repondre('🎮 Propose *une seule lettre* (ex: *.pendu e*) ou *.pendu stop*.');
  if (game.found.has(guess) || game.wrong.has(guess)) return ctx.repondre(`🎮 Tu as déjà proposé *${guess}*.\n\n${hangmanMask(game.word, game.found)}`);
  game.ts = Date.now();
  if (game.word.includes(guess)) {
    game.found.add(guess);
    const won = game.word.split('').every((c) => game.found.has(c));
    if (won) {
      hangmanGames.delete(key);
      return ctx.repondre(`🎉 *Gagné !* Le mot était *${game.word}* (${game.hint}) — il te restait ${game.lives} vie(s).`);
    }
    return ctx.repondre(`✅ *${guess}* est dans le mot !\n❤️ Vies : ${game.lives}\n\n${hangmanMask(game.word, game.found)}`);
  }
  game.wrong.add(guess);
  game.lives -= 1;
  if (game.lives <= 0) {
    hangmanGames.delete(key);
    return ctx.repondre(`💀 *Perdu !* Le mot était *${game.word}* (${game.hint}).\nTape *.pendu* pour rejouer.`);
  }
  return ctx.repondre(`❌ Pas de *${guess}*.\n❤️ Vies : ${game.lives}${' 🖤'.repeat(6 - game.lives)}\n🔤 Lettres ratées : ${[...game.wrong].join(', ')}\n\n${hangmanMask(game.word, game.found)}`);
});

// ---------------------------------------------------------------------------
// .serie — infos sur une série TV (TVMaze, sans clé)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'serie',
  classe: 'Utilitaires',
  react: '📺',
  desc: 'Donne des infos sur une série TV (ex: .serie breaking bad)',
  alias: ['series', 'tvmaze'],
}, async (jid, sock, ctx) => {
  const q = argText(ctx);
  if (!q) return ctx.repondre('📺 Exemple : *.serie breaking bad*');
  try {
    const r = await axios.get('https://api.tvmaze.com/search/shows', {
      params: { q },
      timeout: 12000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    const list = Array.isArray(r.data) ? r.data.map((x) => x?.show).filter(Boolean) : [];
    if (!list.length) return ctx.repondre(`📺 Aucune série trouvée pour *${q}*.`);
    const s = list[0];
    const summary = String(s.summary || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/gi, ' ').replace(/\s+/g, ' ').trim();
    const lines = [
      `📺 *${s.name}*${s.premiered ? ` (${s.premiered.slice(0, 4)})` : ''}`,
      s.genres?.length ? `🎭 Genres : ${s.genres.join(', ')}` : '',
      s.rating?.average ? `⭐ Note : ${s.rating.average}/10` : '',
      s.status ? `📡 Statut : ${s.status === 'Running' ? 'En cours' : s.status === 'Ended' ? 'Terminée' : s.status}` : '',
      s.network?.name ? `📡 Chaîne : ${s.network.name}` : s.webChannel?.name ? `💻 Plateforme : ${s.webChannel.name}` : '',
      s.runtime ? `⏱️ Durée : ~${s.runtime} min` : '',
      summary ? `\n📝 ${summary.slice(0, 420)}${summary.length > 420 ? '…' : ''}` : '',
      s.url ? `\n🔗 ${s.url}` : '',
      list.length > 1 ? `\n🔎 Autres résultats : ${list.slice(1, 4).map((x) => x.name).join(', ')}` : '',
    ].filter(Boolean);
    return ctx.repondre(lines.join('\n'));
  } catch (e) {
    return ctx.repondre(`❌ TVMaze indisponible : ${String(e?.message || e).slice(0, 120)}`);
  }
});
