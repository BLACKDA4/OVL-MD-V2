'use strict';

const axios = require('axios');
const cheerio = require('cheerio');
const { ovlcmd } = require('../lib/ovlcmd');

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function argText(ctx) {
  if (Array.isArray(ctx.arg)) return ctx.arg.join(' ').trim();
  return String(ctx.arg || '').trim();
}

// ---------------------------------------------------------------------------
// .calcul — évaluateur mathématique sûr (sans eval)
// ---------------------------------------------------------------------------
function evalMath(expr) {
  const s = String(expr || '')
    .toLowerCase()
    .replace(/,/g, '.')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/\s+/g, '');
  if (!s) throw new Error('expression vide');
  if (s.length > 120) throw new Error('expression trop longue');
  let i = 0;
  const eat = (c) => { if (s[i] === c) { i++; return true; } return false; };
  function parseExpr() {
    let v = parseTerm();
    while (i < s.length && (s[i] === '+' || s[i] === '-')) {
      const op = s[i++];
      const rhs = parseTerm();
      v = op === '+' ? v + rhs : v - rhs;
    }
    return v;
  }
  function parseTerm() {
    let v = parsePow();
    while (i < s.length && (s[i] === '*' || s[i] === '/' || s[i] === '%')) {
      const op = s[i++];
      const rhs = parsePow();
      if ((op === '/' || op === '%') && rhs === 0) throw new Error('division par zéro');
      v = op === '*' ? v * rhs : op === '/' ? v / rhs : v % rhs;
    }
    return v;
  }
  function parsePow() {
    let v = parseUnary();
    if (i < s.length && s[i] === '^') {
      i++;
      const rhs = parsePow();
      v = Math.pow(v, rhs);
    }
    return v;
  }
  function parseUnary() {
    if (eat('+')) return parseUnary();
    if (eat('-')) return -parseUnary();
    return parsePrimary();
  }
  function parsePrimary() {
    if (eat('(')) {
      const v = parseExpr();
      if (!eat(')')) throw new Error('parenthèse manquante');
      return v;
    }
    const num = s.slice(i).match(/^\d+(?:\.\d+)?|^\.\d+/);
    if (num) {
      i += num[0].length;
      return parseFloat(num[0]);
    }
    const nameM = s.slice(i).match(/^[a-z]+/);
    if (nameM) {
      const name = nameM[0];
      i += name.length;
      const consts = { pi: Math.PI, e: Math.E };
      if (name in consts) return consts[name];
      if (!eat('(')) throw new Error(`fonction ${name} sans parenthèses`);
      const arg = parseExpr();
      if (!eat(')')) throw new Error('parenthèse manquante');
      const fns = {
        sqrt: Math.sqrt, abs: Math.abs, sin: Math.sin, cos: Math.cos, tan: Math.tan,
        log: Math.log10, ln: Math.log, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round,
      };
      if (!fns[name]) throw new Error(`fonction inconnue : ${name}`);
      return fns[name](arg);
    }
    throw new Error('expression invalide');
  }
  const result = parseExpr();
  if (i < s.length) throw new Error('caractère inattendu : ' + s[i]);
  if (!Number.isFinite(result)) throw new Error('résultat invalide');
  return result;
}

ovlcmd({
  nom_cmd: 'calcul',
  classe: 'Utilitaires',
  react: '🧮',
  desc: 'Calcule une expression mathématique (ex: .calcul 12*(3+4)/2, sqrt(2), sin(pi/2))',
  alias: ['calc', 'math'],
}, async (jid, sock, ctx) => {
  const expr = argText(ctx);
  if (!expr) return ctx.repondre('🧮 Exemple : *.calcul 12*(3+4)/2* (fonctions : sqrt, abs, sin, cos, tan, log, ln, exp, pi, e)');
  try {
    const result = evalMath(expr);
    const shown = Number.isInteger(result) ? String(result) : String(Number(result.toPrecision(12)));
    return ctx.repondre(`🧮 *Calcul*\n\n\`${expr}\` = *${shown}*`);
  } catch (e) {
    return ctx.repondre(`❌ Calcul impossible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .devise — conversion de devises (Frankfurter / open.er-api, sans clé)
// ---------------------------------------------------------------------------
function formatMoney(amount, currency) {
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency }).format(amount);
  } catch {
    return `${Number(amount).toFixed(2)} ${currency}`;
  }
}

async function convertCurrency(amount, from, to) {
  let rate = null;
  let date = '';
  try {
    const r = await axios.get('https://api.frankfurter.dev/v1/latest', {
      params: { base: from, symbols: to },
      timeout: 10000,
    });
    if (r.data?.rates?.[to] != null) {
      rate = Number(r.data.rates[to]);
      date = r.data.date || '';
    }
  } catch {}
  if (rate == null) {
    const r = await axios.get(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`, { timeout: 10000 });
    if (r.data?.result === 'success' && r.data?.rates?.[to] != null) {
      rate = Number(r.data.rates[to]);
      date = r.data.time_last_update_utc || '';
    }
  }
  if (rate == null) throw new Error('taux de change introuvable');
  return { rate, date };
}

ovlcmd({
  nom_cmd: 'devise',
  classe: 'Utilitaires',
  react: '💱',
  desc: 'Convertit un montant entre deux devises (ex: .devise 100 EUR USD)',
  alias: ['devises'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  if (!raw) return ctx.repondre('💱 Exemple : *.devise 100 EUR USD* ou *.devise 50 USD en EUR*');
  const tokens = raw.split(/\s+/).filter(Boolean).filter((t) => !/^(en|to|vers|->|=>)$/i.test(t));
  let amount = 1;
  const codes = [];
  for (const t of tokens) {
    if (/^\d+(?:[.,]\d+)?$/.test(t)) amount = parseFloat(t.replace(',', '.'));
    else if (/^[a-zA-Z]{3}$/.test(t)) codes.push(t.toUpperCase());
  }
  let from;
  let to;
  if (codes.length >= 2) { from = codes[0]; to = codes[1]; }
  else if (codes.length === 1) { from = 'EUR'; to = codes[0]; }
  else return ctx.repondre('💱 Exemple : *.devise 100 EUR USD*');
  if (!(amount > 0)) return ctx.repondre('❌ Montant invalide.');
  if (from === to) return ctx.repondre(`💱 ${formatMoney(amount, from)} = ${formatMoney(amount, to)} (même devise).`);
  try {
    const { rate, date } = await convertCurrency(amount, from, to);
    const converted = amount * rate;
    const dateStr = date ? `\n📅 Taux du ${String(date).slice(0, 10)}` : '';
    return ctx.repondre(`💱 *Conversion*\n\n${formatMoney(amount, from)} = *${formatMoney(converted, to)}*\n1 ${from} = ${Number(rate.toPrecision(8))} ${to}${dateStr}`);
  } catch (e) {
    return ctx.repondre(`❌ Conversion impossible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .heure — heure locale d'une ville (géocodage Open-Meteo, sans clé)
// ---------------------------------------------------------------------------
async function geocodeCity(name) {
  const r = await axios.get('https://geocoding-api.open-meteo.com/v1/search', {
    params: { name, count: 1, language: 'fr', format: 'json' },
    timeout: 10000,
  });
  return r.data?.results?.[0] || null;
}

ovlcmd({
  nom_cmd: 'heure',
  classe: 'Utilitaires',
  react: '🕒',
  desc: 'Affiche l’heure locale d’une ville (ex: .heure Paris)',
  alias: ['horloge'],
}, async (jid, sock, ctx) => {
  const city = argText(ctx);
  if (!city) {
    const utc = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', dateStyle: 'full', timeStyle: 'medium' }).format(new Date());
    return ctx.repondre(`🕒 *Heure UTC* : ${utc}\n\nAjoute une ville : *.heure Paris*`);
  }
  try {
    const place = await geocodeCity(city);
    if (!place?.timezone) return ctx.repondre(`❌ Ville introuvable : *${city}*`);
    const now = new Intl.DateTimeFormat('fr-FR', {
      timeZone: place.timezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).format(new Date());
    const country = place.country ? ` (${place.country})` : '';
    return ctx.repondre(`🕒 *${place.name}${country}*\n\n📅 ${now}\n🌍 Fuseau : ${place.timezone}`);
  } catch (e) {
    return ctx.repondre(`❌ Heure indisponible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .rappel / .rappels / .annulerrappel — rappels programmés
// ---------------------------------------------------------------------------
const reminders = new Map();
let reminderSeq = 0;

function parseReminderDelay(text) {
  const normalized = String(text || '')
    .replace(/(\d+(?:[.,]\d+)?)\s*h\s*(\d{1,2})(?!\s*(?:h|m|s|min|sec))/i, '$1h $2m');
  const re = /(\d+(?:[.,]\d+)?)\s*(heures?|hrs?|h|minutes?|mins?|min|m|secondes?|secs?|s)\b/gi;
  let total = 0;
  let firstStart = -1;
  let lastEnd = 0;
  let m;
  while ((m = re.exec(normalized))) {
    if (firstStart < 0) firstStart = m.index;
    lastEnd = re.lastIndex;
    const val = parseFloat(m[1].replace(',', '.'));
    const unit = m[2].toLowerCase();
    if (unit.startsWith('h')) total += val * 3600000;
    else if (unit.startsWith('m')) total += val * 60000;
    else total += val * 1000;
  }
  if (firstStart < 0 || !total) return null;
  const label = normalized.slice(firstStart, lastEnd).trim();
  const rest = (normalized.slice(0, firstStart) + ' ' + normalized.slice(lastEnd)).replace(/\s+/g, ' ').trim();
  return { ms: Math.round(total), label, rest };
}

function formatDelay(ms) {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return [h ? `${h} h` : '', m ? `${m} min` : '', r ? `${r} s` : ''].filter(Boolean).join(' ') || '0 s';
}

ovlcmd({
  nom_cmd: 'rappel',
  classe: 'Utilitaires',
  react: '⏰',
  desc: 'Programme un rappel (ex: .rappel 10m Sortir le poulet)',
  alias: ['minuteur'],
}, async (jid, sock, ctx) => {
  const raw = argText(ctx);
  const parsed = parseReminderDelay(raw);
  if (!parsed) return ctx.repondre('⏰ Exemple : *.rappel 10m Sortir le poulet* (unités : s, m, h ; max 24 h)');
  if (parsed.ms < 1000) return ctx.repondre('❌ Durée minimale : 1 seconde.');
  if (parsed.ms > 24 * 3600 * 1000) return ctx.repondre('❌ Durée maximale : 24 heures.');
  const text = parsed.rest || '⏰ Rappel !';
  const id = ++reminderSeq;
  const due = Date.now() + parsed.ms;
  const timer = setTimeout(async () => {
    reminders.delete(id);
    try {
      await sock.sendMessage(jid, { text: `⏰ *Rappel* : ${text}` });
    } catch (e) {
      console.error('[rappel]', e?.message || e);
    }
  }, parsed.ms);
  reminders.set(id, { jid, text, due, timer });
  return ctx.repondre(`⏰ *Rappel programmé* (#${id})\n\n⏳ Dans ${formatDelay(parsed.ms)}\n📝 ${text}`);
});

ovlcmd({
  nom_cmd: 'rappels',
  classe: 'Utilitaires',
  react: '📋',
  desc: 'Liste les rappels programmés dans cette discussion',
}, async (jid, sock, ctx) => {
  const list = [...reminders.entries()].filter(([, r]) => r.jid === jid);
  if (!list.length) return ctx.repondre('📋 Aucun rappel actif dans cette discussion.');
  const lines = list.map(([id, r]) => `#${id} — dans ${formatDelay(Math.max(0, r.due - Date.now()))} : ${r.text}`);
  return ctx.repondre(`📋 *Rappels actifs*\n\n${lines.join('\n')}`);
});

ovlcmd({
  nom_cmd: 'annulerrappel',
  classe: 'Utilitaires',
  react: '🗑️',
  desc: 'Annule un rappel programmé (ex: .annulerrappel 1)',
  alias: ['delrappel'],
}, async (jid, sock, ctx) => {
  const id = parseInt(argText(ctx).replace(/[^0-9]/g, ''), 10);
  if (!Number.isFinite(id)) return ctx.repondre('🗑️ Exemple : *.annulerrappel 1* (voir *.rappels*)');
  const rem = reminders.get(id);
  if (!rem || rem.jid !== jid) return ctx.repondre(`❌ Rappel #${id} introuvable dans cette discussion.`);
  clearTimeout(rem.timer);
  reminders.delete(id);
  return ctx.repondre(`✅ Rappel #${id} annulé.`);
});

// ---------------------------------------------------------------------------
// .raccourcir — raccourcisseur d'URL (is.gd / TinyURL, sans clé)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'raccourcir',
  classe: 'Utilitaires',
  react: '🔗',
  desc: 'Raccourcit un lien (ex: .raccourcir https://exemple.com/...)',
  alias: ['short', 'raccourci'],
}, async (jid, sock, ctx) => {
  const url = argText(ctx).split(/\s+/).find((w) => /^https?:\/\//i.test(w)) || '';
  if (!url) return ctx.repondre('🔗 Exemple : *.raccourcir https://exemple.com/page*');
  try {
    try {
      const r = await axios.get('https://is.gd/create.php', {
        params: { format: 'json', url },
        timeout: 10000,
        headers: { 'User-Agent': UA },
      });
      if (r.data?.shorturl) return ctx.repondre(`🔗 *Lien raccourci*\n\n${r.data.shorturl}`);
      if (r.data?.errormessage) throw new Error(r.data.errormessage);
    } catch (e) {
      if (e?.response?.data?.errormessage) throw new Error(e.response.data.errormessage);
    }
    const r2 = await axios.get('https://tinyurl.com/api-create.php', {
      params: { url },
      timeout: 10000,
      responseType: 'text',
      headers: { 'User-Agent': UA },
    });
    const short = String(r2.data || '').trim();
    if (/^https?:\/\//i.test(short)) return ctx.repondre(`🔗 *Lien raccourci*\n\n${short}`);
    throw new Error('service indisponible');
  } catch (e) {
    return ctx.repondre(`❌ Impossible de raccourcir ce lien : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .dico — définition française depuis le Wiktionnaire
// ---------------------------------------------------------------------------
const WIKI_UA = 'OVL-MD-V2/1.0 (https://github.com/BLACKDA4/OVL-MD-V2)';

async function wikiExtract(host, word) {
  const r = await axios.get(`https://${host}/w/api.php`, {
    params: {
      action: 'query', prop: 'extracts', explaintext: 1, exsectionformat: 'plain',
      titles: word, format: 'json', redirects: 1, origin: '*',
    },
    timeout: 12000,
    headers: { 'User-Agent': WIKI_UA, 'Accept-Language': 'fr' },
  });
  const pages = r.data?.query?.pages || {};
  const page = Object.values(pages)[0];
  if (!page || page.missing !== undefined) return null;
  return { title: page.title || word, extract: String(page.extract || '').trim() };
}

ovlcmd({
  nom_cmd: 'dico',
  classe: 'Utilitaires',
  react: '📖',
  desc: 'Donne la définition française d’un mot (Wiktionnaire)',
  alias: ['definition'],
}, async (jid, sock, ctx) => {
  const word = argText(ctx);
  if (!word) return ctx.repondre('📖 Exemple : *.dico ordinateur*');
  try {
    let page = null;
    try {
      page = await wikiExtract('fr.wiktionary.org', word);
    } catch (e) {
      console.warn('[dico] Wiktionnaire indisponible :', String(e?.message || e).slice(0, 120));
    }
    let extract = page?.extract || '';
    let shownTitle = page?.title || word;
    let fromWikipedia = false;
    if (!extract) {
      // Repli : résumé Wikipédia si le Wiktionnaire limite les requêtes (HTTP 429).
      try {
        const alt = await wikiExtract('fr.wikipedia.org', word);
        if (alt?.extract) {
          extract = alt.extract;
          shownTitle = alt.title;
          fromWikipedia = true;
        }
      } catch {}
    }
    if (!extract) return ctx.repondre(`❌ Aucune définition trouvée pour *${word}*.`);
    if (!fromWikipedia) {
      const frIdx = extract.indexOf('Français');
      if (frIdx >= 0) extract = extract.slice(frIdx + 'Français'.length).trim();
      const stop = extract.search(/\n(?:Anglais|Allemand|Espagnol|Italien|Russe|Arabe|Chinois|Japonais|Néerlandais|Portugais|Suédois|Latin|Grec|Polonais|Turc|Coréen|Vietnamien|Finnois|Norvégien|Danois|Tchèque|Roumain|Hongrois|Ukrainien|Hébreu|Persan|Hindi|Indonésien|Thaï|Swahili|Occitan|Breton)\n/);
      if (stop > 0) extract = extract.slice(0, stop);
      const posIdx = extract.search(/\n(?:Nom commun|Verbe|Adjectif|Adverbe|Nom propre|Interjection|Préposition|Conjonction|Pronom|Déterminant|Onomatopée|Locution)\b/);
      if (posIdx > 0) extract = extract.slice(posIdx);
    }
    extract = extract.replace(/\n{3,}/g, '\n\n').trim();
    if (!extract) return ctx.repondre(`❌ Aucune définition française trouvée pour *${word}*.`);
    return ctx.repondre(`📖 *${shownTitle}*${fromWikipedia ? ' (Wikipédia)' : ''}\n\n${extract.slice(0, 1400)}`);
  } catch (e) {
    return ctx.repondre(`❌ Recherche impossible : ${String(e?.message || e).slice(0, 120)}`);
  }
});

// ---------------------------------------------------------------------------
// .actu — titres d'actualité (Google News RSS, sans clé)
// ---------------------------------------------------------------------------
ovlcmd({
  nom_cmd: 'actu',
  classe: 'Utilitaires',
  react: '📰',
  desc: 'Affiche les dernières actualités sur un sujet (ex: .actu technologie)',
  alias: ['actualites', 'news'],
}, async (jid, sock, ctx) => {
  const q = argText(ctx) || 'actualités France';
  try {
    const r = await axios.get('https://news.google.com/rss/search', {
      params: { q, hl: 'fr', gl: 'FR', ceid: 'FR:fr' },
      timeout: 12000,
      responseType: 'text',
      headers: { 'User-Agent': UA, Accept: 'application/rss+xml,application/xml,text/xml,*/*' },
    });
    const $ = cheerio.load(String(r.data || ''), { xmlMode: true });
    const items = $('item').slice(0, 5).toArray()
      .map((el) => ({
        title: $(el).find('title').first().text().trim(),
        link: $(el).find('link').first().text().trim(),
        date: $(el).find('pubDate').first().text().trim(),
      }))
      .filter((it) => it.title && it.link);
    if (!items.length) return ctx.repondre(`📰 Aucune actualité trouvée pour *${q}*.`);
    const body = items.map((it, idx) => {
      const dt = it.date ? new Date(it.date) : null;
      const when = dt && !Number.isNaN(dt.getTime()) ? ` (${dt.toLocaleDateString('fr-FR')})` : '';
      return `${idx + 1}. *${it.title.slice(0, 120)}*${when}\n${it.link}`;
    }).join('\n\n');
    return ctx.repondre(`📰 *Actus — ${q}*\n\n${body}`.slice(0, 3500));
  } catch (e) {
    return ctx.repondre(`❌ Actualités indisponibles : ${String(e?.message || e).slice(0, 120)}`);
  }
});
