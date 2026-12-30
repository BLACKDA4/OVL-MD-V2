const axios = require('axios');
const https = require('https');
const cheerio = require('cheerio');
const cookie = require('cookie');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);

// ---------------------------------------------------------------------------
// YouTube : yt-dlp + cookies/proxy optionnels + rotation player_client + Piped/Cobalt
// ---------------------------------------------------------------------------

const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
const YTDLP_FALLBACK = path.join(os.tmpdir(), 'ovl-yt-dlp', 'yt-dlp');
const YTDLP_BLOCK_COOLDOWN_MS = 60 * 60 * 1000;
const PIPED_DEFAULT_BASES = ['https://api.piped.private.coffee', 'https://api.piped.yt'];
// invidious.darkness.services est l'instance joignable depuis les serveurs Render
// (verifie par test reseau) ; yt.chocolatemoo53.com reste en second choix.
const INVIDIOUS_DEFAULT_BASES = ['https://invidious.darkness.services', 'https://yt.chocolatemoo53.com'];
const BROWSER_UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// Certaines instances Invidious bloquent les User-Agents trop anciens.
const INVIDIOUS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';

let ytdlpReady = false;
let resolvedYtdlpCmd = null;
let ytdlpCaps = null;
let cookiesResolved = false;
let cookiesPath = null;
let ytdlpBlockedUntil = 0;
let lastYtdlpErr = null;
let preferredStrategyName = null;
let preferredStrategyAt = 0;
let pipedPreferredBase = null;
let pipedPreferredAt = 0;

function cleanEnv(v) {
  return String(v ?? '').trim().replace(/^["']|["']$/g, '').trim();
}

function dlCommand() {
  const parts = YTDLP.trim().split(/\s+/);
  return { bin: parts.shift(), prefix: parts };
}

async function probeYtdlp(cmd) {
  if (ytdlpCaps) return ytdlpCaps;
  try {
    const { stdout } = await execFileAsync(cmd.bin, [...cmd.prefix, '--help'], {
      maxBuffer: 4 * 1024 * 1024,
      timeout: 10000,
    });
    const help = String(stdout || '');
    ytdlpCaps = {
      jsRuntimes: help.includes('--js-runtimes'),
      remoteComponents: help.includes('--remote-components'),
      cookies: help.includes('--cookies'),
    };
  } catch {
    ytdlpCaps = { jsRuntimes: false, remoteComponents: false, cookies: true };
  }
  return ytdlpCaps;
}

async function ensureYtdlp() {
  if (ytdlpReady && resolvedYtdlpCmd) return resolvedYtdlpCmd;
  const cmd = dlCommand();
  try {
    await execFileAsync(cmd.bin, [...cmd.prefix, '--version'], { timeout: 10000 });
    ytdlpReady = true;
    resolvedYtdlpCmd = cmd;
    return cmd;
  } catch (err) {
    if (err.code !== 'ENOENT' && !String(err.message).includes('ENOENT')) throw err;
  }
  // Binaire absent : téléchargement automatique du standalone yt-dlp
  fs.mkdirSync(path.dirname(YTDLP_FALLBACK), { recursive: true });
  if (!fs.existsSync(YTDLP_FALLBACK)) {
    console.log('[yt-dlp] Binaire absent, téléchargement automatique...');
    const download = (url, redirects = 0) => new Promise((resolve, reject) => {
      if (redirects > 5) return reject(new Error('Trop de redirections yt-dlp'));
      https.get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return download(res.headers.location, redirects + 1).then(resolve, reject);
        }
        if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
        const file = fs.createWriteStream(YTDLP_FALLBACK, { mode: 0o755 });
        res.pipe(file).on('finish', () => file.close(resolve));
      }).on('error', reject);
    });
    await download('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp');
  }
  // Sur Android/Termux, /usr/bin/env peut manquer : exécuter via python3 si besoin
  try {
    await execFileAsync(YTDLP_FALLBACK, ['--version'], { timeout: 10000 });
    ytdlpReady = true;
    resolvedYtdlpCmd = { bin: YTDLP_FALLBACK, prefix: [] };
    return resolvedYtdlpCmd;
  } catch {
    ytdlpReady = true;
    resolvedYtdlpCmd = { bin: 'python3', prefix: [YTDLP_FALLBACK] };
    return resolvedYtdlpCmd;
  }
}

function runYtdlp(args, timeout = 90000) {
  return ensureYtdlp().then(({ bin, prefix }) =>
    execFileAsync(bin, [...prefix, ...args], { maxBuffer: 20 * 1024 * 1024, timeout })
  );
}

/**
 * Cookies YouTube pour les serveurs (Render/cloud) bloqués par la vérification anti-bot.
 *   YTDLP_COOKIES_FILE : chemin vers un cookies.txt Netscape
 *   YTDLP_COOKIES      : contenu Netscape (ou base64) collé dans les variables d'env
 */
function resolveCookiesFile() {
  if (cookiesResolved) return cookiesPath;
  cookiesResolved = true;
  const fileEnv = cleanEnv(process.env.YTDLP_COOKIES_FILE);
  if (fileEnv && fs.existsSync(fileEnv)) {
    cookiesPath = fileEnv;
    return cookiesPath;
  }
  let raw = cleanEnv(process.env.YTDLP_COOKIES);
  if (!raw) return null;
  if (!raw.includes('\n') && raw.includes('\\n')) {
    raw = raw.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  }
  if (!/Netscape HTTP Cookie File|HTTP Cookie File/i.test(raw) && !raw.includes('\t')) {
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8').trim();
      if (decoded.includes('\t') || /Netscape|HTTP Cookie File/i.test(decoded)) raw = decoded;
    } catch {}
  }
  if (!/Netscape HTTP Cookie File|HTTP Cookie File/i.test(raw)) {
    raw = '# Netscape HTTP Cookie File\n' + raw;
  }
  const target = path.join(os.tmpdir(), 'ovl-ytdlp-cookies.txt');
  try {
    fs.writeFileSync(target, raw.endsWith('\n') ? raw : raw + '\n', { mode: 0o600 });
    try { fs.chmodSync(target, 0o600); } catch {}
    cookiesPath = target;
  } catch (e) {
    console.warn('[yt-dlp] Impossible d’écrire le fichier de cookies :', e.message);
  }
  return cookiesPath;
}

function ytdlpErrorText(err) {
  const stderr = typeof err?.stderr === 'string' ? err.stderr : Buffer.isBuffer(err?.stderr) ? err.stderr.toString() : '';
  const stdout = typeof err?.stdout === 'string' ? err.stdout : Buffer.isBuffer(err?.stdout) ? err.stdout.toString() : '';
  return `${stderr}\n${stdout}\n${err?.message || ''}`.replace(/\x1b\[[0-9;]*m/g, '').trim();
}

function isBotCheck(text) {
  return /sign in to confirm.{0,4}(?:you.?re|you are)? ?not a bot|not a bot|confirm you.?re not a bot/i.test(String(text || ''));
}

function isPermanentYoutubeError(text) {
  if (isBotCheck(text)) return false;
  return /video unavailable|private video|this video is unavailable|has been removed|members-only|confirm your age|age-restricted|not available in your country|blocked it in your country/i.test(text);
}

function shortYtdlpError(err) {
  const text = ytdlpErrorText(err);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const errLines = lines.filter((l) => /^ERROR:|Video unavailable|HTTP Error|Sign in|no such option|unrecognized arguments/i.test(l));
  const picked = errLines.length ? errLines[errLines.length - 1] : lines[lines.length - 1];
  if (picked) return picked.slice(0, 400);
  if (err?.killed || err?.signal === 'SIGTERM') return 'délai dépassé';
  return String(err?.code || err?.message || 'erreur yt-dlp').slice(0, 300);
}

// Stratégies de player_client à essayer si le client par défaut est bloqué par YouTube.
const YOUTUBE_STRATEGIES = [
  { name: 'default', clients: null, skipWebpage: false },
  { name: 'web+android_vr+tv_downgraded', clients: 'web,android_vr,tv_downgraded', skipWebpage: true },
  { name: 'android_vr+android+ios', clients: 'android_vr,android,ios', skipWebpage: true },
  { name: 'tv+web_embedded+tv_simply', clients: 'tv,web_embedded,tv_simply', skipWebpage: false },
  { name: 'ios+web_safari+mweb', clients: 'ios,web_safari,mweb', skipWebpage: true },
];

function orderedStrategies() {
  const list = YOUTUBE_STRATEGIES.slice();
  if (preferredStrategyName && Date.now() - preferredStrategyAt < 30 * 60 * 1000) {
    const idx = list.findIndex((s) => s.name === preferredStrategyName);
    if (idx > 0) list.unshift(...list.splice(idx, 1));
  }
  return list;
}

function markStrategySuccess(strategy) {
  preferredStrategyName = strategy.name;
  preferredStrategyAt = Date.now();
}

async function buildRuntimeArgs() {
  const cmd = await ensureYtdlp();
  const caps = await probeYtdlp(cmd);
  const args = [];
  if (caps.jsRuntimes) {
    args.push('--js-runtimes', `node:${process.execPath}`);
    if (caps.remoteComponents) args.push('--remote-components', 'ejs:github');
  }
  if (cleanEnv(process.env.YTDLP_FORCE_IPV4) === 'true') args.push('--force-ipv4');
  const proxy = cleanEnv(process.env.YTDLP_PROXY);
  if (proxy) args.push('--proxy', proxy);
  const cookies = resolveCookiesFile();
  if (cookies && caps.cookies !== false) args.push('--cookies', cookies);
  return args;
}

function strategyArgs(strategy) {
  if (!strategy.clients) return [];
  let spec = `youtube:player_client=${strategy.clients}`;
  if (strategy.skipWebpage) spec += ';player_skip=webpage';
  return ['--extractor-args', spec];
}

function buildTarget(query) {
  const q = String(query || '').trim();
  if (/^https?:\/\//i.test(q)) return q;
  return 'ytsearch1:' + q;
}

function extractYouTubeId(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      return /^[A-Za-z0-9_-]{6,}$/.test(id || '') ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') {
        const id = u.searchParams.get('v');
        return /^[A-Za-z0-9_-]{6,}$/.test(id || '') ? id : null;
      }
      const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/);
      return m ? m[1] : null;
    }
  } catch {}
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  const m = s.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/embed\/|\/live\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

function isYoutubeTarget(target) {
  const s = String(target || '').trim();
  if (!/^https?:\/\//i.test(s)) return true; // recherche ytsearch1:
  try {
    const host = new URL(s).hostname.replace(/^www\./i, '').toLowerCase();
    return host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com';
  } catch {
    return false;
  }
}

function parseInfo(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

function formatDuration(dur) {
  const n = Number(dur);
  if (!Number.isFinite(n) || n <= 0) return 'N/A';
  const mins = Math.floor(n / 60);
  const secs = String(Math.floor(n % 60)).padStart(2, '0');
  return mins > 0 ? `${mins}:${secs}` : `${secs}s`;
}

function formatInfo(info) {
  const id = info.id || extractYouTubeId(info.webpage_url || info.url || '');
  const viewsRaw = info.view_count ?? info.views ?? info.viewCount;
  const views = viewsRaw != null && Number(viewsRaw) >= 0 ? String(viewsRaw) : 'N/A';
  return {
    title: info.title || 'Titre inconnu',
    duration: formatDuration(info.duration ?? info.lengthSeconds),
    views,
    url: info.webpage_url || info.url || (id ? `https://www.youtube.com/watch?v=${id}` : ''),
    thumbnail: info.thumbnail || info.thumbnailUrl || (id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ''),
  };
}

function buildInfoResult(raw, source) {
  const meta = formatInfo(raw);
  return {
    yts: [meta],
    ytdl: {
      download: meta.url,
      title: meta.title,
      duration: meta.duration,
      views: meta.views,
      thumbnail: meta.thumbnail,
    },
    _raw: raw,
    source,
  };
}

async function runYoutubeWithStrategies(buildExtraArgs, timeout = 90000, { maxStrategies = 2 } = {}) {
  if (ytdlpBlockedUntil > Date.now()) {
    const err = new Error(lastYtdlpErr?.message || 'YouTube bloque temporairement les téléchargements depuis ce serveur');
    err.isBotCheck = true;
    throw err;
  }
  const runtimeArgs = await buildRuntimeArgs();
  const strategies = orderedStrategies().slice(0, Math.max(1, Number(maxStrategies) || 1));
  let lastErr = null;
  let sawBotCheck = false;

  for (let i = 0; i < strategies.length; i++) {
    const strategy = strategies[i];
    try {
      const args = [...runtimeArgs, ...strategyArgs(strategy), ...buildExtraArgs()];
      const res = await runYtdlp(args, timeout);
      markStrategySuccess(strategy);
      if (i > 0) console.log(`[yt-dlp] Stratégie YouTube OK : ${strategy.name}`);
      return res;
    } catch (e) {
      lastErr = e;
      const text = ytdlpErrorText(e);
      const short = shortYtdlpError(e);
      if (isBotCheck(text)) sawBotCheck = true;
      console.warn(`[yt-dlp] Stratégie "${strategy.name}" échouée : ${short}`);
      if (cleanEnv(process.env.YTDLP_DEBUG) === 'true') console.warn('[yt-dlp] Détail :', text.slice(-800));
      if (isPermanentYoutubeError(text)) break;
    }
  }

  const wrapped = new Error(lastErr ? shortYtdlpError(lastErr) : 'yt-dlp a échoué');
  wrapped.cause = lastErr;
  wrapped.isBotCheck = sawBotCheck || isBotCheck(wrapped.message);
  if (sawBotCheck) {
    ytdlpBlockedUntil = Date.now() + YTDLP_BLOCK_COOLDOWN_MS;
    lastYtdlpErr = wrapped;
  }
  throw wrapped;
}

async function runSimpleYtdlp(extraArgs, timeout = 90000) {
  const runtimeArgs = await buildRuntimeArgs();
  return runYtdlp([...runtimeArgs, ...extraArgs], timeout);
}

function wrapYoutubeError(err) {
  const msg = String(err?.message || err || '');
  if (err?.isBotCheck || isBotCheck(msg)) {
    return new Error(
      "YouTube bloque les téléchargements depuis l'IP de ce serveur (vérification anti-bot). " +
      "Ajoute des cookies YouTube dans YTDLP_COOKIES (voir README), définis YTDLP_PROXY, ou configure INVIDIOUS_API_URL / PIPED_API_URL / COBALT_API_URL."
    );
  }
  if (/délai dépassé|ETIMEDOUT/i.test(msg)) return new Error('YouTube ne répond pas (délai dépassé). Réessaie plus tard.');
  return new Error(msg || 'Téléchargement YouTube impossible.');
}

// ------------------------------- Piped --------------------------------------

function pipedBases() {
  const env = cleanEnv(process.env.PIPED_API_URL);
  const bases = [];
  if (env) {
    for (const part of env.split(',')) {
      const b = cleanEnv(part).replace(/\/+$/, '');
      if (/^https?:\/\//i.test(b)) bases.push(b);
    }
  }
  bases.push(...PIPED_DEFAULT_BASES);
  return [...new Set(bases)];
}

function orderedPipedBases() {
  const bases = pipedBases();
  if (pipedPreferredBase && Date.now() - pipedPreferredAt < 15 * 60 * 1000) {
    const idx = bases.indexOf(pipedPreferredBase);
    if (idx > 0) bases.unshift(...bases.splice(idx, 1));
  }
  return bases;
}

function markPipedBase(base) {
  pipedPreferredBase = base;
  pipedPreferredAt = Date.now();
}

function pipedErrorText(err) {
  const data = err?.response?.data;
  let msg = '';
  if (typeof data === 'string') msg = data;
  else if (data && typeof data === 'object') msg = data.error || data.message || '';
  if (!msg) msg = err?.message || String(err || '');
  return String(msg).replace(/\s+/g, ' ').trim().slice(0, 180);
}

async function pipedGet(base, endpoint, timeout = 12000) {
  const res = await axios.get(`${base}${endpoint}`, {
    timeout,
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    maxContentLength: 50 * 1024 * 1024,
  });
  return res.data;
}

const pipedSearchCache = new Map();
async function pipedSearch(query, filter = 'videos') {
  const q = String(query || '').trim();
  if (!q) return [];
  const cacheKey = `${filter}|${q}`;
  const cached = pipedSearchCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) return cached.items;

  for (const base of orderedPipedBases()) {
    try {
      const data = await pipedGet(base, `/search?q=${encodeURIComponent(q)}&filter=${encodeURIComponent(filter)}`, 12000);
      const items = (data?.items || [])
        .filter((it) => it && it.type === 'stream' && it.url)
        .map((it) => {
          const id = extractYouTubeId(it.url);
          if (!id) return null;
          return {
            id,
            title: it.title || 'Titre inconnu',
            duration: Number(it.duration) > 0 ? Number(it.duration) : null,
            views: it.views,
            url: `https://www.youtube.com/watch?v=${id}`,
            thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
            isShort: Boolean(it.isShort),
          };
        })
        .filter(Boolean)
        .sort((a, b) => Number(a.isShort) - Number(b.isShort));
      if (items.length) {
        pipedSearchCache.set(cacheKey, { exp: Date.now() + 5 * 60 * 1000, items });
        markPipedBase(base);
        return items;
      }
    } catch (e) {
      console.warn(`[Piped] recherche via ${base} : ${pipedErrorText(e)}`);
    }
  }
  pipedSearchCache.set(cacheKey, { exp: Date.now() + 60 * 1000, items: [] });
  return [];
}

const pipedStreamsCache = new Map();
async function getPipedStreams(id) {
  const cached = pipedStreamsCache.get(id);
  if (cached && cached.exp > Date.now()) {
    if (cached.error) throw cached.error;
    return cached.data;
  }
  let lastErr = null;
  for (const base of orderedPipedBases()) {
    try {
      const data = await pipedGet(base, `/streams/${encodeURIComponent(id)}`, 15000);
      if (!data || data.error || (!data.title && !(data.audioStreams || []).length && !(data.videoStreams || []).length)) {
        throw new Error(pipedErrorText({ response: { data: data || {} } }) || 'flux invalides');
      }
      pipedStreamsCache.set(id, { exp: Date.now() + 5 * 60 * 1000, data });
      markPipedBase(base);
      return data;
    } catch (e) {
      if (!lastErr) lastErr = e;
      console.warn(`[Piped] streams ${id} via ${base} : ${pipedErrorText(e)}`);
    }
  }
  const err = new Error(`Piped indisponible (${pipedErrorText(lastErr) || 'erreur'})`);
  pipedStreamsCache.set(id, { exp: Date.now() + 90 * 1000, error: err });
  throw err;
}

const ytOembedCache = new Map();
async function youtubeOembed(id) {
  const cached = ytOembedCache.get(id);
  if (cached && cached.exp > Date.now()) {
    if (cached.data) return cached.data;
    throw new Error(cached.error || 'oEmbed indisponible');
  }
  try {
    const res = await axios.get('https://www.youtube.com/oembed', {
      params: { url: `https://www.youtube.com/watch?v=${id}`, format: 'json' },
      headers: { 'User-Agent': BROWSER_UA },
      timeout: 10000,
    });
    if (!res.data?.title) throw new Error('oEmbed vide');
    const data = {
      id,
      title: res.data.title,
      duration: null,
      views: null,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: res.data.thumbnail_url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
    ytOembedCache.set(id, { exp: Date.now() + 30 * 60 * 1000, data });
    return data;
  } catch (e) {
    ytOembedCache.set(id, { exp: Date.now() + 30 * 1000, error: String(e?.message || e).slice(0, 120) });
    throw e;
  }
}

// Métadonnées d'une vidéo YouTube lues dans la page watch HTML (non bloquée
// par le bot-check de l'API player depuis les IP de datacenter comme Render).
const ytWatchCache = new Map();
async function youtubeHtmlWatchMeta(id) {
  if (!id) return null;
  const cached = ytWatchCache.get(id);
  if (cached && cached.exp > Date.now()) return cached.data;
  try {
    const res = await axios.get('https://www.youtube.com/watch', {
      params: { v: id, hl: 'fr', gl: 'FR' },
      timeout: 8000,
      responseType: 'text',
      headers: {
        'User-Agent': YT_HTML_UA,
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      maxContentLength: 8 * 1024 * 1024,
      validateStatus: (s) => s >= 200 && s < 500,
    });
    const html = typeof res.data === 'string' ? res.data : '';
    if (res.status !== 200 || !html) throw new Error(`HTTP ${res.status}`);
    let title = '';
    const og = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/);
    if (og && og[1]) {
      try { title = JSON.parse(`"${og[1].replace(/"/g, '\\"')}"`); } catch { title = og[1]; }
    }
    if (!title) {
      const vm = html.match(/"videoDetails":\{[\s\S]{0,800}?"title":"((?:[^"\\]|\\.)*)"/);
      if (vm) { try { title = JSON.parse(`"${vm[1]}"`); } catch {} }
    }
    const len = (html.match(/"lengthSeconds":"(\d+)"/) || [])[1];
    const views = (html.match(/"viewCount":"(\d+)"/) || [])[1];
    if (!title) throw new Error('titre introuvable dans la page watch');
    const data = {
      id,
      title,
      duration: len ? Number(len) : null,
      views: views || null,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
    ytWatchCache.set(id, { exp: Date.now() + 5 * 60 * 1000, data });
    return data;
  } catch (e) {
    ytWatchCache.set(id, { exp: Date.now() + 30 * 1000, data: null });
    console.warn('[YouTube] Page watch HTML :', String(e?.message || e).slice(0, 130));
    return null;
  }
}

async function pipedMetadata(query, target) {
  const id = extractYouTubeId(target) || extractYouTubeId(query);
  if (id) {
    try {
      const data = await getPipedStreams(id);
      return buildInfoResult({
        id,
        title: data.title,
        duration: data.duration,
        views: data.views,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      }, 'piped');
    } catch (e) {
      console.warn('[YouTube] Métadonnées Piped indisponibles :', e.message.slice(0, 130));
    }
    try {
      return buildInfoResult(await youtubeOembed(id), 'oembed');
    } catch (e) {
      console.warn('[YouTube] oEmbed indisponible :', String(e?.message || e).slice(0, 130));
    }
    const htmlMeta = await youtubeHtmlWatchMeta(id);
    if (htmlMeta) return buildInfoResult(htmlMeta, 'youtube-html');
    const found = (await pipedSearch(`https://www.youtube.com/watch?v=${id}`, 'videos').catch(() => []))
      .find((it) => it.id === id);
    if (found) return buildInfoResult(found, 'piped-search');
    return null;
  }
  const items = await pipedSearch(String(query || ''), 'videos').catch(() => []);
  if (!items.length) return null;
  return buildInfoResult(items[0], 'piped-search');
}

// ------------------------------ Invidious -----------------------------------
// Secours gratuit sans clé ni cookies : les instances Invidious résolvent la
// vidéo YouTube et fournissent des flux (directs ou relayés via /latest_version).

function invidiousBases() {
  const env = cleanEnv(process.env.INVIDIOUS_API_URL);
  const bases = [];
  if (env) {
    for (const part of env.split(',')) {
      const b = cleanEnv(part).replace(/\/+$/, '');
      if (/^https?:\/\//i.test(b)) bases.push(b);
    }
  }
  bases.push(...INVIDIOUS_DEFAULT_BASES);
  return [...new Set(bases)];
}

let invidiousPreferredBase = null;
let invidiousPreferredAt = 0;

function orderedInvidiousBases() {
  const bases = invidiousBases();
  if (invidiousPreferredBase && Date.now() - invidiousPreferredAt < 15 * 60 * 1000) {
    const idx = bases.indexOf(invidiousPreferredBase);
    if (idx > 0) bases.unshift(...bases.splice(idx, 1));
  }
  return bases;
}

function markInvidiousBase(base) {
  invidiousPreferredBase = base;
  invidiousPreferredAt = Date.now();
}

function invidiousErrorText(err) {
  const data = err?.response?.data;
  let msg = '';
  if (typeof data === 'string') msg = data;
  else if (data && typeof data === 'object') msg = data.error || data.message || '';
  if (!msg) msg = err?.message || String(err || '');
  return String(msg).replace(/\s+/g, ' ').trim().slice(0, 180);
}

async function invidiousGet(base, endpoint, params, timeout = 15000) {
  const res = await axios.get(`${base}${endpoint}`, {
    params,
    timeout,
    headers: { 'User-Agent': INVIDIOUS_UA, Accept: 'application/json' },
    maxContentLength: 50 * 1024 * 1024,
  });
  return res.data;
}

// Recherche YouTube directement via la page de resultats HTML : contrairement a
// l'API player, cette page n'est pas bloquee par le bot-check depuis Render.
const YT_HTML_UA = INVIDIOUS_UA;
let youtubeHtmlSearchDisabledUntil = 0;
const ytHtmlSearchCache = new Map();

function parseClockDuration(text) {
  const parts = String(text || '').split(':').map((n) => parseInt(n, 10));
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((acc, n) => acc * 60 + n, 0) || null;
}

async function youtubeHtmlSearch(query) {
  if (Date.now() < youtubeHtmlSearchDisabledUntil) return [];
  const cacheKey = String(query || '').trim().toLowerCase().slice(0, 160);
  const cached = ytHtmlSearchCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) return cached.items;
  const res = await axios.get('https://www.youtube.com/results', {
    params: { search_query: query, hl: 'fr', gl: 'FR' },
    timeout: 10000,
    responseType: 'text',
    headers: {
      'User-Agent': YT_HTML_UA,
      'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    maxContentLength: 8 * 1024 * 1024,
    validateStatus: (s) => s >= 200 && s < 500,
  });
  const html = typeof res.data === 'string' ? res.data : '';
  if (res.status !== 200 || !html) throw new Error(`HTTP ${res.status}`);
  const items = [];
  const seen = new Set();
  for (const chunk of html.split('"videoRenderer":{').slice(1, 16)) {
    const id = (chunk.match(/^"videoId":"([A-Za-z0-9_-]{11})"/) || [])[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    let title = 'Titre inconnu';
    const tm = chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    if (tm) {
      try { title = JSON.parse(`"${tm[1]}"`); } catch {}
    }
    const lm = chunk.match(/"lengthText":\{[\s\S]{0,240}?"simpleText":"([0-9:]+)"/);
    const vt = chunk.match(/"viewCountText":\{"simpleText":"([^"]+)"/);
    items.push({
      id,
      title: title || 'Titre inconnu',
      duration: lm ? parseClockDuration(lm[1]) : null,
      views: vt ? vt[1] : undefined,
      url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    });
    if (items.length >= 8) break;
  }
  if (!items.length) throw new Error('aucun résultat dans la page YouTube');
  ytHtmlSearchCache.set(cacheKey, { exp: Date.now() + 5 * 60 * 1000, items });
  return items;
}

const invidiousSearchCache = new Map();
async function invidiousSearch(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const cached = invidiousSearchCache.get(q);
  if (cached && cached.exp > Date.now()) return cached.items;

  try {
    const htmlItems = await youtubeHtmlSearch(q);
    if (htmlItems.length) {
      console.log(`[YouTube] recherche HTML « ${q.slice(0, 40)} » : ${htmlItems.length} résultat(s), 1er=${htmlItems[0].id}`);
      invidiousSearchCache.set(q, { exp: Date.now() + 5 * 60 * 1000, items: htmlItems });
      return htmlItems;
    }
  } catch (e) {
    console.warn('[YouTube] recherche HTML échouée :', String(e?.message || e).slice(0, 140));
    if (/HTTP 429/.test(String(e?.message || ''))) youtubeHtmlSearchDisabledUntil = Date.now() + 5 * 60 * 1000;
  }

  for (const base of orderedInvidiousBases()) {
    try {
      const data = await invidiousGet(base, '/api/v1/search', { q, type: 'video' }, 12000);
      const items = (Array.isArray(data) ? data : [])
        .filter((it) => it && it.type !== 'channel' && it.type !== 'playlist' && (it.videoId || extractYouTubeId(it.url || '')))
        .map((it) => {
          const id = it.videoId || extractYouTubeId(it.url || '');
          if (!id || !/^[A-Za-z0-9_-]{6,}$/.test(id)) return null;
          return {
            id,
            title: it.title || 'Titre inconnu',
            duration: Number(it.lengthSeconds) > 0 ? Number(it.lengthSeconds) : null,
            views: it.viewCount,
            url: `https://www.youtube.com/watch?v=${id}`,
            thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
          };
        })
        .filter(Boolean);
      if (items.length) {
        invidiousSearchCache.set(q, { exp: Date.now() + 5 * 60 * 1000, items });
        markInvidiousBase(base);
        return items;
      }
      throw new Error('aucun résultat');
    } catch (e) {
      console.warn(`[Invidious] recherche via ${base} : ${invidiousErrorText(e)}`);
    }
  }
  invidiousSearchCache.set(q, { exp: Date.now() + 60 * 1000, items: [] });
  return [];
}

const invidiousVideoCache = new Map();
async function getInvidiousVideo(id) {
  const cached = invidiousVideoCache.get(id);
  if (cached && cached.exp > Date.now()) {
    if (cached.error) throw cached.error;
    return cached.data;
  }
  let lastErr = null;
  for (const base of orderedInvidiousBases()) {
    try {
      const data = await invidiousGet(base, `/api/v1/videos/${encodeURIComponent(id)}`, undefined, 15000);
      const formats = (data?.adaptiveFormats || []).length + (data?.formatStreams || []).length;
      if (!data || data.error || !data.title || !formats) {
        throw new Error(invidiousErrorText({ response: { data: data || {} } }) || 'vidéo sans flux');
      }
      data._base = base;
      invidiousVideoCache.set(id, { exp: Date.now() + 5 * 60 * 1000, data });
      markInvidiousBase(base);
      return data;
    } catch (e) {
      lastErr = e;
      console.warn(`[Invidious] vidéo ${id} via ${base} : ${invidiousErrorText(e)}`);
    }
  }
  const err = new Error(`Invidious indisponible (${invidiousErrorText(lastErr) || 'erreur'})`);
  invidiousVideoCache.set(id, { exp: Date.now() + 90 * 1000, error: err });
  throw err;
}

function invidiousInfoFromVideo(id, data) {
  const thumbs = Array.isArray(data.videoThumbnails) ? data.videoThumbnails : [];
  const high = thumbs.find((t) => t && t.quality === 'high') || thumbs.find((t) => t && t.url);
  return buildInfoResult({
    id,
    title: data.title,
    duration: data.lengthSeconds,
    views: data.viewCount,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnail: high?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  }, 'invidious');
}

async function invidiousMetadata(query, target) {
  const id = extractYouTubeId(target) || extractYouTubeId(query);
  if (id) {
    try {
      const data = await getInvidiousVideo(id);
      return invidiousInfoFromVideo(id, data);
    } catch (e) {
      console.warn('[YouTube] Métadonnées Invidious indisponibles :', String(e?.message || e).slice(0, 130));
    }
    const htmlMeta = await youtubeHtmlWatchMeta(id);
    if (htmlMeta) return buildInfoResult(htmlMeta, 'youtube-html');
    return null;
  }
  const items = await invidiousSearch(String(query || '')).catch(() => []);
  if (!items.length) return null;
  return buildInfoResult(items[0], 'invidious-search');
}

// Métadonnées YouTube ultra-rapides (sans lancer yt-dlp) : recherche HTML /
// oEmbed / page watch. Utilisé en priorité pour que .play/.video/.song ne
// perdent plus plusieurs minutes dans les tentatives yt-dlp bloquées.
async function fastYoutubeMetadata(query, target) {
  const rawQuery = String(query || '').replace(/^ytsearch\d*:/i, '').trim();
  const id = extractYouTubeId(target) || extractYouTubeId(query);
  if (id) {
    const [ob, html] = await Promise.all([
      youtubeOembed(id).catch(() => null),
      youtubeHtmlWatchMeta(id).catch(() => null),
    ]);
    let found = null;
    if (!html && !ob) {
      const items = await youtubeHtmlSearch(id).catch(() => []);
      found = items.find((it) => it.id === id) || items[0] || null;
    }
    const title = html?.title || ob?.title || found?.title || '';
    if (title && title !== 'Titre inconnu') {
      return buildInfoResult({
        id,
        title,
        duration: html?.duration ?? found?.duration ?? null,
        views: html?.views ?? found?.views ?? null,
        url: `https://www.youtube.com/watch?v=${id}`,
        thumbnail: html?.thumbnail || ob?.thumbnail || found?.thumbnail || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      }, html ? 'youtube-html' : ob ? 'oembed' : 'youtube-search');
    }
    return null;
  }
  if (!rawQuery) return null;
  try {
    const items = await youtubeHtmlSearch(rawQuery);
    if (items?.length) return buildInfoResult(items[0], 'youtube-search');
  } catch (e) {
    console.warn('[YouTube] Métadonnées rapides (recherche HTML) échouées :', String(e?.message || e).slice(0, 140));
  }
  return null;
}

// ------------------------- Téléchargement des flux ---------------------------

function parseQuality(q) {
  const m = String(q || '').match(/(\d{3,4})\s*p?/i);
  return m ? Number(m[1]) : null;
}

function choosePipedPlan(data, format) {
  const audioStreams = (Array.isArray(data?.audioStreams) ? data.audioStreams : [])
    .filter((s) => s && s.url && /^https?:\/\//i.test(s.url) && !/mpegurl/i.test(String(s.mimeType || '')));
  const videoStreams = (Array.isArray(data?.videoStreams) ? data.videoStreams : [])
    .filter((s) => s && s.url && /^https?:\/\//i.test(s.url))
    .filter((s) => !/mpegurl|HLS|LBRY/i.test(`${s.mimeType || ''} ${s.format || ''} ${s.quality || ''}`));

  if (format === 'audio') {
    if (audioStreams.length) {
      const sorted = audioStreams.slice().sort((a, b) => Math.abs((Number(b.bitrate) || 128) - 160) - Math.abs((Number(a.bitrate) || 128) - 160));
      return { kind: 'audio-stream', stream: sorted[0] };
    }
    const muxed = videoStreams.filter((s) => s.videoOnly !== true);
    if (muxed.length) {
      const sorted = muxed.slice().sort((a, b) => (parseQuality(a.quality) ?? 9999) - (parseQuality(b.quality) ?? 9999));
      return { kind: 'extract-audio', stream: sorted[0] };
    }
    return null;
  }

  const mp4 = videoStreams
    .filter((s) => s.videoOnly !== true)
    .filter((s) => /mp4/i.test(String(s.mimeType || '')) || /MPEG_4/i.test(String(s.format || '')));
  if (!mp4.length) return null;
  const under720 = mp4.filter((s) => {
    const q = parseQuality(s.quality);
    return q && q <= 720;
  });
  const pool = under720.length ? under720 : mp4;
  const sorted = pool.slice().sort((a, b) => (parseQuality(b.quality) || 0) - (parseQuality(a.quality) || 0));
  return { kind: 'video-stream', stream: sorted[0] };
}

async function downloadBuffer(url, timeout = 150000) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout,
    maxContentLength: 150 * 1024 * 1024,
    maxBodyLength: 150 * 1024 * 1024,
    headers: { 'User-Agent': BROWSER_UA, Accept: '*/*' },
  });
  const buffer = Buffer.from(res.data);
  const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
  if (buffer.length < 512) throw new Error('flux vide');
  if (/^(text\/|application\/json)/i.test(contentType)) {
    throw new Error(`flux invalide (${contentType}) : ${buffer.toString('utf8', 0, 100).replace(/\s+/g, ' ')}`);
  }
  return { buffer, contentType };
}

async function convertToMp3(buffer, inputExt = '.mp4', bitrate = '192k') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-ffmpeg-'));
  const input = path.join(dir, 'input' + inputExt);
  const output = path.join(dir, 'output.mp3');
  try {
    fs.writeFileSync(input, buffer);
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-i', input, '-vn', '-ar', '44100', '-ac', '2', '-b:a', bitrate,
      '-f', 'mp3', output,
    ], { timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
    if (!fs.existsSync(output)) return null;
    const mp3 = fs.readFileSync(output);
    return mp3.length > 1000 ? mp3 : null;
  } catch (e) {
    console.warn('[ffmpeg] Conversion audio échouée :', String(e?.stderr || e?.message || e).slice(0, 200));
    return null;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

function mimeExt(mime) {
  const m = String(mime || '').toLowerCase();
  if (/webm/.test(m)) return '.webm';
  if (/mp4|m4a|aac/.test(m)) return '.m4a';
  if (/mpeg|mp3/.test(m)) return '.mp3';
  if (/ogg|opus/.test(m)) return '.ogg';
  return '.bin';
}

async function mergeVideoAudio(videoBuffer, audioBuffer, audioMime = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-merge-'));
  const videoIn = path.join(dir, 'video.mp4');
  const audioExt = /webm|ogg|opus/i.test(audioMime) ? '.webm' : '.m4a';
  const audioIn = path.join(dir, 'audio' + audioExt);
  const output = path.join(dir, 'output.mp4');
  try {
    fs.writeFileSync(videoIn, videoBuffer);
    fs.writeFileSync(audioIn, audioBuffer);
    const baseArgs = ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoIn, '-i', audioIn];
    try {
      await execFileAsync('ffmpeg', [
        ...baseArgs, '-map', '0:v:0', '-map', '1:a:0', '-c', 'copy',
        '-movflags', '+faststart', '-shortest', output,
      ], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
    } catch (copyErr) {
      await execFileAsync('ffmpeg', [
        ...baseArgs, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy',
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-shortest', output,
      ], { timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
    }
    if (!fs.existsSync(output)) throw new Error('sortie ffmpeg absente');
    const buffer = fs.readFileSync(output);
    if (buffer.length < 1000) throw new Error('vidéo fusionnée vide');
    return buffer;
  } catch (e) {
    const detail = String(e?.stderr || e?.message || e).slice(0, 200);
    throw new Error(`fusion vidéo/audio impossible (ffmpeg) : ${detail}`);
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

function invQualityHeight(f) {
  const m = String(f?.qualityLabel || f?.quality || '').match(/(\d{3,4})p/i);
  if (m) return Number(m[1]);
  const itagHeights = { 160: 144, 133: 240, 134: 360, 135: 480, 136: 720, 137: 1080, 18: 360, 22: 720, 43: 360, 44: 480 };
  return itagHeights[Number(f?.itag)] || 0;
}

function invEstimatedSize(f, durationSec) {
  const bytes = Number(f?.clen ?? f?.contentLength ?? f?.size ?? 0);
  if (bytes > 0) return bytes;
  const bitrate = Number(f?.bitrate) || 0;
  const dur = Number(durationSec) || 0;
  return bitrate > 0 && dur > 0 ? (bitrate * dur) / 8 : 0;
}

function isInvidiousAudio(f) {
  return /^audio\//i.test(String(f?.type || '')) || /^(m4a|webm)$/i.test(String(f?.container || ''));
}

function isInvidiousM4a(f) {
  return /mp4|m4a|aac/i.test(`${f?.type || ''} ${f?.container || ''} ${f?.encoding || ''}`);
}

function chooseInvidiousPlan(data, format) {
  const adaptive = (Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [])
    .filter((f) => f && typeof f.url === 'string' && /^https?:\/\//i.test(f.url) && !/mpegurl/i.test(String(f.type || '')));
  const muxed = (Array.isArray(data?.formatStreams) ? data.formatStreams : [])
    .filter((f) => f && typeof f.url === 'string' && /^https?:\/\//i.test(f.url) && !/mpegurl|hls/i.test(`${f.type || ''} ${f.container || ''}`));
  const duration = Number(data?.lengthSeconds) || 0;

  if (format === 'audio') {
    const audios = adaptive.filter(isInvidiousAudio);
    if (!audios.length) return null;
    const m4a = audios.filter(isInvidiousM4a);
    const pool = m4a.length ? m4a : audios;
    const sorted = pool.slice().sort((a, b) => {
      const a140 = Number(a.itag) === 140 ? 1 : 0;
      const b140 = Number(b.itag) === 140 ? 1 : 0;
      return (b140 - a140) || ((Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
    });
    return { kind: 'audio', audio: sorted[0] };
  }

  const muxedMp4 = muxed.filter((f) => /mp4/i.test(`${f.type || ''} ${f.container || ''}`) && !/av01/i.test(String(f.type || '')));
  if (muxedMp4.length) {
    const under720 = muxedMp4.filter((f) => { const h = invQualityHeight(f); return !h || h <= 720; });
    const pool = under720.length ? under720 : muxedMp4;
    const sorted = pool.slice().sort((a, b) => {
      const sizeOkA = invEstimatedSize(a, duration) <= 14 * 1024 * 1024 ? 1 : 0;
      const sizeOkB = invEstimatedSize(b, duration) <= 14 * 1024 * 1024 ? 1 : 0;
      return (sizeOkB - sizeOkA) || (invQualityHeight(b) - invQualityHeight(a));
    });
    return { kind: 'muxed', video: sorted[0] };
  }

  const h264Videos = adaptive.filter((f) => /^video\//i.test(String(f.type || ''))
    && (/mp4/i.test(`${f.type || ''} ${f.container || ''}`))
    && (/h264|avc1/i.test(`${f.encoding || ''} ${f.type || ''}`)));
  if (!h264Videos.length) return null;
  const under720 = h264Videos.filter((f) => { const h = invQualityHeight(f); return h && h <= 720; });
  const eligible = under720.length ? under720 : h264Videos;
  const underLimit = eligible.filter((f) => invEstimatedSize(f, duration) <= 14 * 1024 * 1024);
  const pool = underLimit.length ? underLimit : eligible.slice().sort((a, b) => (invEstimatedSize(a, duration) || Infinity) - (invEstimatedSize(b, duration) || Infinity)).slice(0, 1);
  const video = pool.slice().sort((a, b) => (invQualityHeight(b) - invQualityHeight(a)) || ((Number(b.bitrate) || 0) - (Number(a.bitrate) || 0)))[0];
  const audios = adaptive.filter((f) => isInvidiousAudio(f) && (isInvidiousM4a(f) || /opus|webm/i.test(`${f.encoding || ''} ${f.type || ''}`)));
  const m4a = audios.filter(isInvidiousM4a);
  const audioPool = m4a.length ? m4a : audios;
  const audio = audioPool.slice().sort((a, b) => {
    const a140 = Number(a.itag) === 140 ? 1 : 0;
    const b140 = Number(b.itag) === 140 ? 1 : 0;
    return (b140 - a140) || ((Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
  })[0] || null;
  return { kind: 'adaptive', video, audio };
}

// Suit les redirections en corrigeant le bug de certaines instances Invidious
// qui renvoient "//videoplayback?...&host=rrX---....googlevideo.com" (protocole
// relatif sans nom d'hote, que fetch/axios interpretent comme host "videoplayback").
async function invidiousDownloadRequest(url, headers, timeout) {
  let current = url;
  for (let i = 0; i < 6; i++) {
    const res = await axios.get(current, {
      responseType: 'arraybuffer',
      timeout,
      maxRedirects: 0,
      validateStatus: (s) => s >= 200 && s < 400,
      maxContentLength: 200 * 1024 * 1024,
      maxBodyLength: 200 * 1024 * 1024,
      headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*', ...headers },
    });
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      let loc = String(res.headers.location);
      if (loc.startsWith('//')) {
        let host = '';
        try {
          const qs = loc.replace(/^\/+/, '').split('?')[1] || '';
          host = new URLSearchParams(qs).get('host') || '';
        } catch {}
        if (!host) throw new Error('redirection companion sans hôte');
        loc = `https://${host}/${loc.replace(/^\/+/, '')}`;
      }
      current = new URL(loc, current).href;
      continue;
    }
    return res;
  }
  throw new Error('trop de redirections');
}

async function downloadInvidiousMedia(base, id, format, timeout = 180000) {
  const itag = format.itag;
  const attempts = [];
  // URL directe googlevideo d'abord : elle est signee pour l'IP qui a demande
  // les metadonnees (donc celle du bot) et evite les redirections /companion
  // defectueuses de certaines instances (//videoplayback?host=...).
  if (format.url) {
    attempts.push({
      label: 'direct',
      url: format.url,
      headers: { Referer: `${base}/`, Origin: base },
      companion: false,
    });
  }
  if (itag != null) {
    attempts.push({
      label: 'proxy',
      url: `${base}/latest_version?id=${encodeURIComponent(id)}&itag=${encodeURIComponent(itag)}&local=true`,
      headers: {},
      companion: true,
    });
  }
  let lastErr = null;
  for (const attempt of attempts) {
    const started = Date.now();
    try {
      const res = attempt.companion
        ? await invidiousDownloadRequest(attempt.url, attempt.headers, timeout)
        : await axios.get(attempt.url, {
            responseType: 'arraybuffer',
            timeout,
            maxContentLength: 200 * 1024 * 1024,
            maxBodyLength: 200 * 1024 * 1024,
            headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*', ...attempt.headers },
          });
      const buffer = Buffer.from(res.data);
      const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
      if (buffer.length < 512) throw new Error('flux vide');
      if (/^(text\/|application\/json)/i.test(contentType)) {
        throw new Error(`flux invalide (${contentType}) : ${buffer.toString('utf8', 0, 100).replace(/\s+/g, ' ')}`);
      }
      const secs = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`[Invidious] ${id} itag=${itag} (${attempt.label}) : ${(buffer.length / 1048576).toFixed(2)} Mo en ${secs}s`);
      markInvidiousBase(base);
      return { buffer, contentType };
    } catch (e) {
      lastErr = e;
      console.warn(`[Invidious] ${id} itag=${itag} (${attempt.label}) échoué après ${((Date.now() - started) / 1000).toFixed(1)}s :`, String(e?.message || e).slice(0, 130));
    }
  }
  throw lastErr || new Error('téléchargement Invidious impossible');
}

async function downloadFromInvidiousVideo(data, format, id) {
  const base = data._base || orderedInvidiousBases()[0];
  const plan = chooseInvidiousPlan(data, format);
  if (!plan) throw new Error('aucun flux Invidious compatible');
  const rawMeta = {
    id,
    title: data.title,
    duration: data.lengthSeconds,
    views: data.viewCount,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
  const info = buildInfoResult(rawMeta, 'invidious');

  if (format === 'audio') {
    const { buffer, contentType } = await downloadInvidiousMedia(base, id, plan.audio);
    const mime = String(plan.audio.type || plan.audio.container || contentType || '').toLowerCase();
    if (/mpeg|mp3/.test(mime)) {
      return { buffer, ext: '.mp3', mimetype: 'audio/mpeg', source: 'invidious', info };
    }
    const inputExt = mimeExt(mime || contentType);
    const ffmpegExt = inputExt === '.mp3' ? '.mp3' : inputExt === '.m4a' ? '.m4a' : '.webm';
    const mp3 = await convertToMp3(buffer, ffmpegExt);
    if (mp3) {
      return { buffer: mp3, ext: '.mp3', mimetype: 'audio/mpeg', source: 'invidious', info };
    }
    if (inputExt === '.m4a') {
      return { buffer, ext: '.m4a', mimetype: 'audio/mp4', source: 'invidious', info };
    }
    throw new Error('ffmpeg requis pour convertir le flux audio');
  }

  if (plan.kind === 'muxed') {
    const { buffer, contentType } = await downloadInvidiousMedia(base, id, plan.video);
    const mime = String(plan.video.type || contentType || '').toLowerCase();
    if (/webm/.test(mime)) {
      return { buffer, ext: '.webm', mimetype: 'video/webm', source: 'invidious', info };
    }
    return { buffer, ext: '.mp4', mimetype: 'video/mp4', source: 'invidious', info };
  }

  const [video, audio] = await Promise.all([
    downloadInvidiousMedia(base, id, plan.video),
    plan.audio ? downloadInvidiousMedia(base, id, plan.audio) : Promise.resolve(null),
  ]);
  if (!audio) {
    return { buffer: video.buffer, ext: '.mp4', mimetype: 'video/mp4', source: 'invidious', info };
  }
  const audioMime = String(plan.audio.type || audio.contentType || '');
  const merged = await mergeVideoAudio(video.buffer, audio.buffer, audioMime);
  return { buffer: merged, ext: '.mp4', mimetype: 'video/mp4', source: 'invidious', info };
}

async function invidiousFetch(id, format) {
  const data = await getInvidiousVideo(id);
  return downloadFromInvidiousVideo(data, format, id);
}

async function downloadFromPipedStreams(data, format, id) {
  const plan = choosePipedPlan(data, format);
  if (!plan) throw new Error('aucun flux compatible');
  const { buffer, contentType } = await downloadBuffer(plan.stream.url);
  const mime = String(plan.stream.mimeType || contentType || '').toLowerCase();
  const rawMeta = {
    id,
    title: data.title,
    duration: data.duration,
    views: data.views,
    url: `https://www.youtube.com/watch?v=${id}`,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };

  if (format === 'audio') {
    if (plan.kind === 'audio-stream' && /mpeg|mp3/.test(mime)) {
      return { buffer, ext: '.mp3', mimetype: 'audio/mpeg', source: 'piped', info: buildInfoResult(rawMeta, 'piped') };
    }
    const inputExt = mimeExt(mime || contentType);
    const mp3 = await convertToMp3(buffer, inputExt === '.mp3' ? '.mp3' : inputExt === '.m4a' ? '.m4a' : '.mp4');
    if (mp3) {
      return { buffer: mp3, ext: '.mp3', mimetype: 'audio/mpeg', source: 'piped', info: buildInfoResult(rawMeta, 'piped') };
    }
    if (plan.kind === 'audio-stream' && inputExt === '.m4a') {
      return { buffer, ext: '.m4a', mimetype: 'audio/mp4', source: 'piped', info: buildInfoResult(rawMeta, 'piped') };
    }
    throw new Error('ffmpeg requis pour convertir le flux audio');
  }

  return { buffer, ext: '.mp4', mimetype: 'video/mp4', source: 'piped', info: buildInfoResult(rawMeta, 'piped') };
}

async function cobaltFetch(id, format) {
  const base = cleanEnv(process.env.COBALT_API_URL).replace(/\/+$/, '');
  if (!base) throw new Error('COBALT_API_URL non configuré');
  const key = cleanEnv(process.env.COBALT_API_KEY);
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': BROWSER_UA,
  };
  if (key) headers.Authorization = /\s/.test(key) ? key : `Api-Key ${key}`;
  const body = {
    url: `https://www.youtube.com/watch?v=${id}`,
    downloadMode: format === 'audio' ? 'audio' : 'auto',
    filenameStyle: 'basic',
    videoQuality: '720',
  };
  if (format === 'audio') body.audioFormat = 'mp3';

  const res = await axios.post(`${base}/`, body, { headers, timeout: 30000, validateStatus: () => true });
  const data = res.data || {};
  if (res.status >= 400 || data.status === 'error') {
    const code = data?.error?.code || data?.error?.message || `HTTP ${res.status}`;
    throw new Error(`Cobalt : ${code}`);
  }
  const url = data.url || data.picker?.[0]?.url;
  if (!url) throw new Error('Cobalt : réponse sans URL');
  const { buffer, contentType } = await downloadBuffer(url);
  const mime = String(contentType || '').toLowerCase();

  if (format === 'audio') {
    if (/mpeg|mp3/.test(mime)) return { buffer, ext: '.mp3', mimetype: 'audio/mpeg', source: 'cobalt', info: null };
    const ext = mimeExt(mime);
    const mp3 = await convertToMp3(buffer, ext === '.bin' ? '.mp4' : ext);
    if (mp3) return { buffer: mp3, ext: '.mp3', mimetype: 'audio/mpeg', source: 'cobalt', info: null };
    if (ext === '.m4a') return { buffer, ext, mimetype: 'audio/mp4', source: 'cobalt', info: null };
    throw new Error('ffmpeg requis pour convertir le flux Cobalt');
  }
  const ext = /webm/.test(mime) ? '.webm' : '.mp4';
  return { buffer, ext, mimetype: ext === '.mp4' ? 'video/mp4' : 'video/webm', source: 'cobalt', info: null };
}

// ------------------- Sources alternatives (hors YouTube) -------------------
// L'IP de Render est bloquée par YouTube (bot-check + HTTP 403 sur l'API
// player). Quand yt-dlp échoue, on récupère l'audio sur SoundCloud et la vidéo
// sur Dailymotion via yt-dlp : ces services ne bloquent pas les serveurs.

function normalizeText(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

const TITLE_STOPWORDS = new Set(['the', 'les', 'des', 'une', 'pour', 'avec', 'official', 'officiel', 'video', 'clip', 'music', 'audio', 'lyrics', 'paroles', 'ft', 'feat']);
function titleTokens(s) {
  return normalizeText(s).split(/\s+/).filter((t) => t.length > 1 && !TITLE_STOPWORDS.has(t));
}

function scoreTitleMatch(candidateTitle, terms) {
  const ct = new Set(titleTokens(candidateTitle));
  const tt = titleTokens(terms);
  if (!tt.length) return 0;
  let hits = 0;
  for (const t of tt) {
    if (ct.has(t)) { hits += 1; continue; }
    for (const c of ct) {
      if (c.startsWith(t) || t.startsWith(c)) { hits += 0.7; break; }
    }
  }
  return hits / tt.length;
}

function rankCandidates(list, terms, { minDuration = 45, maxDuration = 1200, targetDuration = 0 } = {}) {
  const target = Number(targetDuration) || 0;
  return (Array.isArray(list) ? list : [])
    .map((item) => {
      const dur = Number(item.duration) || 0;
      let score = scoreTitleMatch(item.title, terms) * 60;
      if (dur >= minDuration && dur <= maxDuration) score += 15;
      else if (dur > maxDuration && dur <= 3600) score += 3;
      else if (dur > 0 && dur < 30) score -= 25;
      if (target > 0 && dur > 0) {
        const diff = Math.abs(dur - target);
        if (diff <= Math.max(15, target * 0.08)) score += 32;
        else if (diff <= Math.max(30, target * 0.2)) score += 14;
        else if (diff > Math.max(60, target * 0.5)) score -= Math.min(20, 8 + (diff / Math.max(60, target)) * 4);
      }
      score += Math.min(10, Math.log10((Number(item.views) || 0) + 10) * 2);
      return { item, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

function pickBestCandidate(list, terms, opts = {}) {
  return rankCandidates(list, terms, opts)[0] || null;
}

const soundcloudSearchCache = new Map();
const SC_API = 'https://api-v2.soundcloud.com';
let scClientId = null;
let scClientAt = 0;
let scClientPromise = null;

async function fetchSoundcloudClientId(force = false) {
  if (!force && scClientId && Date.now() - scClientAt < 12 * 3600 * 1000) return scClientId;
  if (!force && scClientPromise) return scClientPromise;
  scClientPromise = (async () => {
    const home = await axios.get('https://soundcloud.com/', {
      timeout: 10000,
      responseType: 'text',
      headers: { 'User-Agent': INVIDIOUS_UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
    });
    const html = String(home.data || '');
    const assets = [...new Set((html.match(/https:\/\/a-v2\.sndcdn\.com\/assets\/[A-Za-z0-9._-]+\.js/g) || []))].slice(0, 14);
    if (!assets.length) throw new Error('assets SoundCloud introuvables');
    const scripts = await Promise.all(assets.map((u) =>
      axios.get(u, { timeout: 8000, responseType: 'text', headers: { 'User-Agent': INVIDIOUS_UA } })
        .then((r) => String(r.data || '')).catch(() => '')
    ));
    for (const txt of scripts) {
      const m = txt.match(/client_id\s*[:=]\s*["']([A-Za-z0-9]{20,40})["']/) || txt.match(/client_id=([A-Za-z0-9]{20,40})/);
      if (m) {
        scClientId = m[1];
        scClientAt = Date.now();
        return scClientId;
      }
    }
    throw new Error('client_id SoundCloud introuvable');
  })();
  try {
    return await scClientPromise;
  } finally {
    scClientPromise = null;
  }
}

async function soundcloudApiGet(pathname, params = {}, { timeout = 12000, retry = true } = {}) {
  const cid = await fetchSoundcloudClientId();
  const res = await axios.get(`${SC_API}${pathname}`, {
    params: { ...params, client_id: cid },
    timeout,
    headers: { 'User-Agent': INVIDIOUS_UA, Accept: 'application/json' },
    validateStatus: (s) => s < 500,
  });
  if ((res.status === 401 || res.status === 403) && retry) {
    await fetchSoundcloudClientId(true);
    return soundcloudApiGet(pathname, params, { timeout, retry: false });
  }
  if (res.status < 200 || res.status >= 300) throw new Error(`SoundCloud HTTP ${res.status}`);
  return res.data;
}

function scTrackToItem(t) {
  const art = t.artwork_url || t.user?.avatar_url || '';
  return {
    id: t.id || t.urn || '',
    title: t.title || 'Titre inconnu',
    duration: Math.round((Number(t.duration) || 0) / 1000),
    url: t.permalink_url || '',
    uploader: t.user?.username || '',
    views: t.playback_count ?? null,
    thumbnail: String(art).replace('-large', '-t500'),
  };
}

async function soundcloudApiSearch(q, limit = 8) {
  const data = await soundcloudApiGet('/search/tracks', { q, limit, app_locale: 'fr' }, { timeout: 12000 });
  return (Array.isArray(data?.collection) ? data.collection : [])
    .filter((t) => t && t.title && t.permalink_url && t.streamable !== false)
    .map(scTrackToItem)
    .filter((i) => i.url);
}

async function downloadHlsAudio(m3uUrl, depth = 0) {
  if (depth > 2) throw new Error('playlist HLS imbriquée');
  const res = await axios.get(m3uUrl, {
    timeout: 15000,
    responseType: 'text',
    headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*' },
    validateStatus: (s) => s < 500,
  });
  if (res.status !== 200) throw new Error(`playlist HLS HTTP ${res.status}`);
  const text = String(res.data || '');
  if (!text.includes('#EXTM3U')) throw new Error('playlist HLS invalide');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const mapLine = lines.find((l) => l.startsWith('#EXT-X-MAP:'));
  let initUrl = '';
  if (mapLine) {
    const m = mapLine.match(/URI="([^"]+)"/);
    if (m) initUrl = new URL(m[1], m3uUrl).href;
  }
  const segUrls = lines.filter((l) => !l.startsWith('#')).map((l) => new URL(l, m3uUrl).href);
  if (!segUrls.length) throw new Error('segments HLS introuvables');
  if (segUrls.length === 1 && /\.m3u8(\?|$)/i.test(segUrls[0])) return downloadHlsAudio(segUrls[0], depth + 1);

  const fetchOne = async (u) => {
    const r = await axios.get(u, {
      timeout: 20000,
      responseType: 'arraybuffer',
      headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*' },
      maxContentLength: 50 * 1024 * 1024,
    });
    return Buffer.from(r.data);
  };
  const initBuf = initUrl ? await fetchOne(initUrl) : null;
  const parts = new Array(segUrls.length);
  let next = 0;
  const worker = async () => {
    while (true) {
      const i = next++;
      if (i >= segUrls.length) return;
      parts[i] = await fetchOne(segUrls[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, segUrls.length) }, worker));
  const buffer = Buffer.concat([...(initBuf ? [initBuf] : []), ...parts]);
  if (buffer.length < 512) throw new Error('flux HLS vide');
  return { buffer, contentType: initBuf ? 'audio/mp4' : 'audio/mpeg', isFmp4: Boolean(initBuf) };
}

async function downloadSoundcloudStream(track) {
  const id = track.id;
  if (!id) throw new Error('identifiant SoundCloud manquant');
  const data = await soundcloudApiGet(`/tracks/${encodeURIComponent(id)}`, {}, { timeout: 12000 });
  const transcodings = Array.isArray(data?.media?.transcodings) ? data.media.transcodings : [];
  const auth = data?.track_authorization || '';
  const hls = transcodings.filter((t) => t && t.url && t.format?.protocol === 'hls');
  const progressive = transcodings.filter((t) => t && t.url && t.format?.protocol === 'progressive');
  const ordered = [...hls, ...progressive].slice(0, 4);
  if (!ordered.length) throw new Error('aucun flux SoundCloud');
  let lastErr = null;
  for (const tr of ordered) {
    try {
      let streamUrl = '';
      for (let attempt = 0; attempt < 2 && !streamUrl; attempt++) {
        const cid = await fetchSoundcloudClientId(attempt > 0);
        const sres = await axios.get(tr.url, {
          params: { client_id: cid, track_authorization: auth },
          timeout: 12000,
          headers: {
            'User-Agent': INVIDIOUS_UA,
            Origin: 'https://soundcloud.com',
            Referer: 'https://soundcloud.com/',
            Accept: '*/*',
          },
          validateStatus: (s) => s < 500,
        });
        if (sres.status === 200 && sres.data?.url) {
          streamUrl = sres.data.url;
        } else if (sres.status === 401 || sres.status === 403) {
          continue;
        } else {
          throw new Error(`flux SoundCloud HTTP ${sres.status}`);
        }
      }
      if (!streamUrl) throw new Error('URL de flux SoundCloud absente');
      if (tr.format?.protocol === 'progressive') {
        const { buffer, contentType } = await downloadBuffer(streamUrl, 90000);
        return { buffer, contentType, isFmp4: false };
      }
      return await downloadHlsAudio(streamUrl);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('flux SoundCloud indisponible');
}

async function soundcloudSearch(terms, limit = 8) {
  const q = String(terms || '').trim();
  const key = normalizeText(q).slice(0, 100);
  if (!key) return [];
  const cached = soundcloudSearchCache.get(key);
  if (cached && cached.exp > Date.now()) return cached.items;
  // 1) API SoundCloud officielle (rapide : ~0,5 s), client_id public extrait du site.
  try {
    const items = await soundcloudApiSearch(q, limit);
    if (items.length) {
      soundcloudSearchCache.set(key, { exp: Date.now() + 10 * 60 * 1000, items });
      return items;
    }
    throw new Error('aucun résultat SoundCloud (API)');
  } catch (apiErr) {
    console.warn('[SoundCloud] Recherche API échouée :', String(apiErr?.message || apiErr).slice(0, 150));
  }
  // 2) Repli yt-dlp scsearch.
  try {
    const { stdout } = await runSimpleYtdlp([
      '--flat-playlist', '--dump-single-json', '--no-warnings', '--skip-download',
      `scsearch${limit}:${q}`,
    ], 30000);
    const raw = String(stdout || '').trim().split('\n').filter(Boolean).pop();
    const data = raw ? parseInfo(raw) : null;
    const items = (Array.isArray(data?.entries) ? data.entries : [])
      .filter((e) => e && e.webpage_url && e.title)
      .map((e) => ({
        id: e.id || '',
        title: e.title,
        duration: Number(e.duration) || 0,
        url: e.webpage_url,
        uploader: e.uploader || '',
        views: e.view_count ?? null,
        thumbnail: e.thumbnail || e.thumbnails?.[0]?.url || '',
      }));
    if (!items.length) throw new Error('aucun résultat SoundCloud');
    soundcloudSearchCache.set(key, { exp: Date.now() + 5 * 60 * 1000, items });
    return items;
  } catch (e) {
    soundcloudSearchCache.set(key, { exp: Date.now() + 60 * 1000, items: [] });
    throw e;
  }
}

async function soundcloudFetch(terms, format = 'audio', { targetDuration = 0 } = {}) {
  if (format !== 'audio') throw new Error('SoundCloud ne fournit que de l’audio');
  const items = await soundcloudSearch(terms, 8);
  if (!items.length) throw new Error('aucun résultat SoundCloud');
  const track = pickBestCandidate(items, terms, { minDuration: 45, maxDuration: 900, targetDuration });
  if (!track) throw new Error('aucun morceau SoundCloud exploitable');
  const started = Date.now();
  let dl = null;
  let viaApi = false;
  if (track.id) {
    try {
      const stream = await downloadSoundcloudStream(track);
      const ct = String(stream.contentType || '').toLowerCase();
      if (stream.isFmp4 || /mp4|m4a|aac/.test(ct)) {
        // AAC/MP4 est accepté directement par WhatsApp (audio/mp4) : on évite
        // une conversion ffmpeg qui prend ~6 s sur le CPU partagé de Render.
        dl = { buffer: stream.buffer, ext: '.m4a', mimetype: 'audio/mp4' };
      } else if (/mpeg|mp3/.test(ct)) {
        dl = { buffer: stream.buffer, ext: '.mp3', mimetype: 'audio/mpeg' };
      } else {
        const mp3 = await convertToMp3(stream.buffer, '.ts', '128k');
        if (!mp3) throw new Error('conversion MP3 SoundCloud échouée');
        dl = { buffer: mp3, ext: '.mp3', mimetype: 'audio/mpeg' };
      }
      viaApi = true;
    } catch (e) {
      console.warn('[SoundCloud] Téléchargement direct API échoué :', String(e?.message || e).slice(0, 160));
    }
  }
  if (!dl) {
    const y = await downloadWithYtdlp(track.url, 'audio', false);
    dl = { buffer: y.buffer, ext: y.ext || '.mp3', mimetype: y.mimetype || 'audio/mpeg' };
  }
  console.log(`[SoundCloud] ${viaApi ? 'API directe' : 'yt-dlp'} « ${track.title.slice(0, 50)} » (${track.duration || '?'}s) : ${(dl.buffer.length / 1048576).toFixed(2)} Mo en ${((Date.now() - started) / 1000).toFixed(1)}s`);
  const info = buildInfoResult({
    id: null,
    title: track.title,
    duration: track.duration,
    views: track.views,
    url: track.url,
    thumbnail: track.thumbnail || '',
  }, 'soundcloud');
  return {
    buffer: dl.buffer,
    ext: dl.ext || '.mp3',
    mimetype: dl.mimetype || 'audio/mpeg',
    source: 'soundcloud',
    info,
  };
}

// PeerTube via SepiaSearch : seule source vidéo confirmée accessible depuis
// l'IP Render (Dailymotion renvoie HTTP 403 sur son CDN m3u8/MP4).
const peertubeSearchCache = new Map();
async function peertubeSearch(terms, limit = 12) {
  const q = String(terms || '').trim();
  const key = normalizeText(q).slice(0, 100);
  if (!key) return [];
  const cached = peertubeSearchCache.get(key);
  if (cached && cached.exp > Date.now()) return cached.items;
  try {
    const res = await axios.get('https://sepiasearch.org/api/v1/search/videos', {
      params: { search: q, count: limit },
      timeout: 20000,
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      validateStatus: (s) => s >= 200 && s < 500,
    });
    if (res.status !== 200 || !res.data) throw new Error(`HTTP ${res.status}`);
    const items = (Array.isArray(res.data.data) ? res.data.data : [])
      .filter((v) => v && (v.embedUrl || v.url))
      .map((v) => {
        const embedUrl = v.embedUrl || v.url;
        let origin = '';
        try { origin = new URL(embedUrl).origin; } catch {}
        const uuid = String(embedUrl).replace(/\/+$/, '').split('/').pop();
        return {
          id: uuid,
          title: v.name || 'Titre inconnu',
          duration: Number(v.duration) || 0,
          url: v.url || embedUrl,
          embedUrl,
          origin,
          views: v.views ?? null,
          thumbnail: v.thumbnailUrl || v.previewUrl || '',
        };
      })
      .filter((i) => i.origin && i.id);
    if (!items.length) throw new Error('aucun résultat PeerTube');
    peertubeSearchCache.set(key, { exp: Date.now() + 5 * 60 * 1000, items });
    return items;
  } catch (e) {
    peertubeSearchCache.set(key, { exp: Date.now() + 60 * 1000, items: [] });
    throw e;
  }
}

async function peertubeFetchOne(video, terms, format, started, deadline) {
  const remaining = () => deadline - Date.now();
  if (remaining() < 2000) throw new Error('délai PeerTube dépassé');
  const api = await axios.get(`${video.origin}/api/v1/videos/${encodeURIComponent(video.id)}`, {
    timeout: Math.min(10000, remaining()),
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    validateStatus: (s) => s >= 200 && s < 500,
  });
  if (api.status !== 200 || !api.data) throw new Error(`API PeerTube HTTP ${api.status}`);
  const files = [];
  for (const p of (api.data.streamingPlaylists || [])) for (const f of (p.files || [])) files.push(f);
  for (const f of (api.data.files || [])) files.push(f);
  const WA_LIMIT = 13.5 * 1024 * 1024;
  const usable = files
    .filter((f) => f && (f.fileDownloadUrl || f.fileUrl))
    .filter((f) => !f.mimeType || /mp4/i.test(String(f.mimeType)));
  // Privilégie un fichier ~360p déjà sous la limite WhatsApp (pour éviter une
  // recompression ffmpeg lente), sinon le plus petit fichier disponible.
  const picked = usable
    .map((f) => {
      const h = Number(f.height || f.resolution?.id) || 0;
      const size = Number(f.size) || 0;
      let score = Math.abs(h - 360);
      if (size && size <= WA_LIMIT) score -= 40;
      else if (size > WA_LIMIT) score += 500 + (size / WA_LIMIT) * 10;
      return { f, h, size, score };
    })
    .sort((a, b) => a.score - b.score)[0];
  if (!picked) throw new Error('aucun fichier PeerTube téléchargeable');
  const url = picked.f.fileDownloadUrl || picked.f.fileUrl;
  const left = remaining();
  if (left < 3000) throw new Error('délai PeerTube dépassé');
  const { buffer: raw } = await downloadBuffer(url, Math.min(25000, left));
  let buffer = raw;
  let ext = '.mp4';
  let mimetype = 'video/mp4';
  if (format === 'audio') {
    const mp3 = await convertToMp3(raw, '.mp4');
    if (!mp3) throw new Error('conversion MP3 PeerTube échouée');
    buffer = mp3;
    ext = '.mp3';
    mimetype = 'audio/mpeg';
  } else {
    buffer = await shrinkVideoForWhatsapp(raw);
  }
  console.log(`[PeerTube] « ${String(video.title).slice(0, 50)} » (${video.duration || '?'}s, ${picked.h || '?'}p) : ${(buffer.length / 1048576).toFixed(2)} Mo en ${((Date.now() - started) / 1000).toFixed(1)}s`);
  const info = buildInfoResult({
    id: null,
    title: api.data.name || video.title,
    duration: Number(api.data.duration) || video.duration,
    views: api.data.views ?? video.views,
    url: video.url,
    thumbnail: video.thumbnail || (api.data.thumbnailPath ? `${video.origin}${api.data.thumbnailPath}` : ''),
  }, 'peertube');
  return { buffer, ext, mimetype, source: 'peertube', info };
}

async function peertubeFetch(terms, format = 'video', { targetDuration = 0 } = {}) {
  const items = await peertubeSearch(terms, 12);
  if (!items.length) throw new Error('aucun résultat PeerTube');
  // Plusieurs essais : certaines instances PeerTube répondent 403/404 sur
  // l'API ou le fichier, on enchaîne alors sur le résultat suivant.
  const candidates = rankCandidates(items.slice(0, 10), terms, { minDuration: 20, maxDuration: 1800, targetDuration }).slice(0, 3);
  if (!candidates.length) throw new Error('aucune vidéo PeerTube exploitable');
  const started = Date.now();
  // Délai global : même si une instance PeerTube est lente ou renvoie un
  // fichier bloqué, on bascule rapidement sur Dailymotion / le secours.
  const deadline = started + 25000;
  let lastErr = null;
  for (const video of candidates) {
    if (Date.now() >= deadline) break;
    try {
      return await peertubeFetchOne(video, terms, format, started, deadline);
    } catch (e) {
      lastErr = e;
      console.warn(`[PeerTube] « ${String(video.title || '').slice(0, 50)} » (${video.origin}) échoué :`, String(e?.message || e).slice(0, 120));
    }
  }
  throw lastErr || new Error('PeerTube indisponible');
}

const dailymotionSearchCache = new Map();
async function dailymotionSearch(terms, limit = 10) {
  const q = String(terms || '').trim();
  const key = normalizeText(q).slice(0, 100);
  if (!key) return [];
  const cached = dailymotionSearchCache.get(key);
  if (cached && cached.exp > Date.now()) return cached.items;
  try {
    const res = await axios.get('https://api.dailymotion.com/videos', {
      params: {
        search: q,
        fields: 'id,title,duration,url,thumbnail_360_url,views_total',
        limit,
        sort: 'relevance',
      },
      timeout: 15000,
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      validateStatus: (s) => s >= 200 && s < 500,
    });
    if (res.status !== 200 || !res.data) throw new Error(`HTTP ${res.status}`);
    const items = (Array.isArray(res.data.list) ? res.data.list : [])
      .filter((v) => v && v.id && v.title)
      .map((v) => ({
        id: v.id,
        title: v.title,
        duration: Number(v.duration) || 0,
        url: v.url || `https://www.dailymotion.com/video/${v.id}`,
        views: v.views_total ?? null,
        thumbnail: v.thumbnail_360_url || '',
      }));
    if (!items.length) throw new Error('aucun résultat Dailymotion');
    dailymotionSearchCache.set(key, { exp: Date.now() + 5 * 60 * 1000, items });
    return items;
  } catch (e) {
    dailymotionSearchCache.set(key, { exp: Date.now() + 60 * 1000, items: [] });
    throw e;
  }
}

async function shrinkVideoForWhatsapp(buffer, maxBytes = 13.5 * 1024 * 1024) {
  if (buffer.length <= maxBytes) return buffer;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-shrink-'));
  const input = path.join(dir, 'in.mp4');
  const output = path.join(dir, 'out.mp4');
  try {
    fs.writeFileSync(input, buffer);
    await execFileAsync('ffmpeg', [
      '-y', '-hide_banner', '-loglevel', 'error', '-i', input,
      '-vf', 'scale=-2:min(480\\,ih)', '-c:v', 'libx264', '-preset', 'veryfast',
      '-crf', '32', '-maxrate', '700k', '-bufsize', '1400k',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output,
    ], { timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
    if (!fs.existsSync(output)) return buffer;
    const out = fs.readFileSync(output);
    if (out.length > 1000 && out.length < buffer.length) {
      console.log(`[ffmpeg] Vidéo compressée pour WhatsApp : ${(buffer.length / 1048576).toFixed(2)} -> ${(out.length / 1048576).toFixed(2)} Mo`);
      return out;
    }
    return buffer;
  } catch (e) {
    console.warn('[ffmpeg] Compression vidéo échouée :', String(e?.stderr || e?.message || e).slice(0, 160));
    return buffer;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

async function dailymotionFetch(terms, format = 'video', { targetDuration = 0 } = {}) {
  const items = await dailymotionSearch(terms, 10);
  if (!items.length) throw new Error('aucun résultat Dailymotion');
  const video = pickBestCandidate(items, terms, { minDuration: 45, maxDuration: 1800, targetDuration });
  if (!video) throw new Error('aucune vidéo Dailymotion exploitable');
  const started = Date.now();
  const dl = await downloadWithYtdlp(video.url, format === 'audio' ? 'audio' : 'video', false, { lowVideo: true });
  let buffer = dl.buffer;
  if (format !== 'audio') buffer = await shrinkVideoForWhatsapp(buffer);
  console.log(`[Dailymotion] « ${video.title.slice(0, 50)} » (${video.duration || '?'}s) : ${(buffer.length / 1048576).toFixed(2)} Mo en ${((Date.now() - started) / 1000).toFixed(1)}s`);
  const info = buildInfoResult({
    id: null,
    title: video.title,
    duration: video.duration,
    views: video.views,
    url: video.url,
    thumbnail: video.thumbnail || '',
  }, 'dailymotion');
  return {
    buffer,
    ext: dl.ext || (format === 'audio' ? '.mp3' : '.mp4'),
    mimetype: dl.mimetype || (format === 'audio' ? 'audio/mpeg' : 'video/mp4'),
    source: 'dailymotion',
    info,
  };
}

function cleanSearchTitle(title) {
  return String(title || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\b(official|officiel|officielle|clip|vidéo|video|lyrics|paroles|audio|hd|4k)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveAlternativeTerms(query, title = '') {
  if (title && String(title).trim()) return cleanSearchTitle(title) || String(title).trim();
  const id = extractYouTubeId(query);
  if (id) {
    const meta = (await youtubeOembed(id).catch(() => null)) || (await youtubeHtmlWatchMeta(id));
    if (meta?.title) return cleanSearchTitle(meta.title) || meta.title;
  }
  return cleanSearchTitle(String(query || '').replace(/^ytsearch\d*:/i, '')) || String(query || '').replace(/^ytsearch\d*:/i, '').trim();
}

// Cache mémoire des téléchargements alternatifs (même morceau redemandé).
const altDownloadCache = new Map();
let altCacheBytes = 0;
const ALT_CACHE_TTL = 15 * 60 * 1000;
const ALT_CACHE_MAX_BYTES = 80 * 1024 * 1024;
function altCacheKey(terms, format) {
  return `${format}|${normalizeText(terms).slice(0, 120)}`;
}
function getAltCache(key) {
  const hit = altDownloadCache.get(key);
  if (!hit) return null;
  if (hit.exp > Date.now()) return hit.res;
  altDownloadCache.delete(key);
  altCacheBytes -= hit.res.buffer.length;
  return null;
}
function setAltCache(key, res) {
  try {
    const size = res?.buffer?.length || 0;
    if (!size || size > 20 * 1024 * 1024) return;
    while (altCacheBytes + size > ALT_CACHE_MAX_BYTES && altDownloadCache.size) {
      const [oldKey, old] = altDownloadCache.entries().next().value;
      altDownloadCache.delete(oldKey);
      altCacheBytes -= old.res.buffer.length;
    }
    altDownloadCache.set(key, { exp: Date.now() + ALT_CACHE_TTL, res });
    altCacheBytes += size;
  } catch {}
}

async function alternativeFetch(query, format = 'audio', { title = '', preferAlt = '', duration = 0 } = {}) {
  const terms = await resolveAlternativeTerms(query, title);
  if (!terms) throw new Error('terme de recherche introuvable');
  const cacheKey = altCacheKey(terms, format);
  const cached = getAltCache(cacheKey);
  if (cached) {
    console.log(`[Alt] Cache ${format} « ${terms.slice(0, 40)} » (${cached.source})`);
    return cached;
  }
  const errors = [];
  let order = format === 'audio' ? ['soundcloud', 'peertube', 'dailymotion'] : ['peertube', 'dailymotion'];
  if (preferAlt && order.includes(preferAlt)) order = [preferAlt, ...order.filter((s) => s !== preferAlt)];
  const runners = {
    soundcloud: () => soundcloudFetch(terms, format, { targetDuration: duration }),
    peertube: () => peertubeFetch(terms, format, { targetDuration: duration }),
    dailymotion: () => dailymotionFetch(terms, format, { targetDuration: duration }),
  };
  const labels = { soundcloud: 'SoundCloud', peertube: 'PeerTube', dailymotion: 'Dailymotion' };
  for (const src of order) {
    try {
      const res = await runners[src]();
      if (res) {
        setAltCache(cacheKey, res);
        return res;
      }
    } catch (e) {
      errors.push(`${labels[src]}: ${String(e?.message || e).slice(0, 120)}`);
      console.warn(`[Alt] ${labels[src]} échoué :`, String(e?.message || e).slice(0, 140));
    }
  }
  throw new Error(`sources alternatives indisponibles (${errors.join(' | ')})`);
}

// Métadonnées seules depuis une source alternative (sans télécharger), utilisées
// quand YouTube (yt-dlp, Invidious, Piped) est totalement inaccessible.
async function alternativeMetadata(query, format = 'audio') {
  const terms = await resolveAlternativeTerms(query);
  if (!terms) return null;
  if (format === 'audio') {
    try {
      const items = await soundcloudSearch(terms, 8);
      const track = pickBestCandidate(items, terms, { minDuration: 45, maxDuration: 900 });
      if (track) {
        return buildInfoResult({
          id: track.id || null,
          title: track.title,
          duration: track.duration,
          views: track.views,
          url: track.url,
          thumbnail: track.thumbnail || '',
        }, 'soundcloud');
      }
    } catch (e) {
      console.warn('[Alt] Métadonnées SoundCloud échouées :', String(e?.message || e).slice(0, 140));
    }
  }
  try {
    const items = await peertubeSearch(terms, 12);
    const video = pickBestCandidate(items.slice(0, 10), terms, { minDuration: 20, maxDuration: 1800 });
    if (video) {
      return buildInfoResult({
        id: null,
        title: video.title,
        duration: video.duration,
        views: video.views,
        url: video.url,
        thumbnail: video.thumbnail || '',
      }, 'peertube');
    }
  } catch (e) {
    console.warn('[Alt] Métadonnées PeerTube échouées :', String(e?.message || e).slice(0, 140));
  }
  try {
    const items = await dailymotionSearch(terms, 10);
    const video = pickBestCandidate(items, terms, { minDuration: 45, maxDuration: 1800 });
    if (video) {
      return buildInfoResult({
        id: video.id || null,
        title: video.title,
        duration: video.duration,
        views: video.views,
        url: video.url,
        thumbnail: video.thumbnail || '',
      }, 'dailymotion');
    }
  } catch (e) {
    console.warn('[Alt] Métadonnées Dailymotion échouées :', String(e?.message || e).slice(0, 140));
  }
  return null;
}

function altHostKind(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (/(^|\.)soundcloud\.com$/.test(host)) return 'soundcloud';
    if (/(^|\.)dailymotion\.com$/.test(host)) return 'dailymotion';
  } catch {}
  return '';
}

let fallbackDisabledUntil = 0;
let ytdlpProbeActive = false;
async function fallbackFetch(query, target, format) {
  if (Date.now() < fallbackDisabledUntil) {
    throw new Error('Services de secours (Invidious/Piped/Cobalt) temporairement ignorés');
  }
  const work = fallbackFetchInner(query, target, format);
  work.catch(() => {});
  let timer = null;
  try {
    return await Promise.race([
      work,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('services de secours expirés (15 s)')), 15000);
        if (typeof timer.unref === 'function') timer.unref();
      }),
    ]);
  } catch (e) {
    fallbackDisabledUntil = Date.now() + 30 * 60 * 1000;
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fallbackFetchInner(query, target, format) {
  const directId = extractYouTubeId(target) || extractYouTubeId(query);
  let ids = directId ? [directId] : [];
  if (!ids.length) {
    const [invItems, pipedItems] = await Promise.all([
      invidiousSearch(String(query || '')).catch(() => []),
      pipedSearch(String(query || ''), 'videos').catch(() => []),
    ]);
    const seen = new Set();
    ids = [...invItems, ...pipedItems]
      .map((it) => it.id)
      .filter((id) => id && !seen.has(id) && seen.add(id))
      .slice(0, 1);
  }
  if (!ids.length) throw new Error('Aucune vidéo trouvée via les services de secours (Invidious/Piped)');

  let lastErr = null;
  for (const id of ids) {
    try {
      return await invidiousFetch(id, format);
    } catch (e) {
      lastErr = e;
      console.warn(`[Invidious] Téléchargement ${id} échoué : ${String(e?.message || e).slice(0, 140)}`);
    }
    try {
      const data = await getPipedStreams(id);
      return await downloadFromPipedStreams(data, format, id);
    } catch (e) {
      lastErr = e;
      console.warn(`[Piped] Téléchargement ${id} échoué : ${String(e?.message || e).slice(0, 140)}`);
    }
  }
  if (cleanEnv(process.env.COBALT_API_URL)) {
    for (const id of ids.slice(0, 1)) {
      try {
        return await cobaltFetch(id, format);
      } catch (e) {
        lastErr = e;
        console.warn(`[Cobalt] Téléchargement ${id} échoué : ${String(e?.message || e).slice(0, 140)}`);
      }
    }
  }
  throw lastErr || new Error('Services de secours indisponibles');
}

/**
 * Récupère les métadonnées YouTube (recherche ou URL) via yt-dlp,
 * avec repli Piped/oEmbed si l'IP du serveur est bloquée.
 * Interface compatible avec l'ancien ytdl(): { yts: [formatInfo], ytdl: { download, ... } }
 */
async function ytdl(query, format = 'audio') {
  const target = buildTarget(query);
  if (!isYoutubeTarget(target)) {
    const { stdout } = await runSimpleYtdlp([
      '--dump-single-json', '--no-playlist', '--no-warnings', '--skip-download', target,
    ], 60000);
    const raw = stdout.trim().split('\n').filter(Boolean).pop();
    const info = parseInfo(raw);
    return buildInfoResult(info.entries?.[0] || info, 'yt-dlp');
  }
  const fast = await fastYoutubeMetadata(query, target);
  if (fast) return fast;
  try {
    const { stdout } = await runYoutubeWithStrategies(() => [
      '--dump-single-json', '--no-playlist', '--no-warnings', '--skip-download', target,
    ], 45000, { maxStrategies: 1 });
    const raw = stdout.trim().split('\n').filter(Boolean).pop();
    const info = parseInfo(raw);
    const entry = info.entries?.[0] || info;
    if (!entry || (!entry.id && !entry.title)) throw new Error('Métadonnées YouTube vides');
    return buildInfoResult(entry, 'yt-dlp');
  } catch (e) {
    console.warn('[YouTube] yt-dlp métadonnées échoué :', String(e?.message || e).slice(0, 180));
    const inv = await invidiousMetadata(query, target).catch(() => null);
    if (inv) {
      console.warn('[YouTube] Métadonnées récupérées via le secours :', inv.source);
      return inv;
    }
    const fallback = await pipedMetadata(query, target);
    if (fallback) {
      console.warn('[YouTube] Métadonnées récupérées via le secours :', fallback.source);
      return fallback;
    }
    const alt = await alternativeMetadata(query, format).catch(() => null);
    if (alt) {
      console.warn('[YouTube] Métadonnées récupérées via source alternative :', alt.source);
      return alt;
    }
    throw wrapYoutubeError(e);
  }
}

async function downloadWithYtdlp(target, format, useYoutubeStrategies, { lowVideo = false, maxStrategies = 2 } = {}) {
  const isAudio = format === 'audio';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-yt-'));
  const outTpl = path.join(tmpDir, 'media.%(ext)s');
  try {
    const buildArgs = () => {
      const args = ['--no-playlist', '--no-warnings', '--no-part', '-o', outTpl];
      if (isAudio) {
        args.push('-x', '--audio-format', 'mp3', '--audio-quality', '192K', '-f', 'bestaudio/best');
      } else if (lowVideo) {
        // Dailymotion propose des flux 1080p énormes (>100 Mo) : on force la
        // plus petite qualité MP4 (≤ 480p) pour rester sous la limite WhatsApp.
        args.push('-f', 'worst[height<=480][ext=mp4]/worst[height<=480]/worst[ext=mp4]/worst', '--merge-output-format', 'mp4');
      } else {
        args.push('-f', 'bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best', '--merge-output-format', 'mp4');
      }
      args.push('--print', 'after_move:filepath', target);
      return args;
    };
    let stdout;
    try {
      ({ stdout } = useYoutubeStrategies
        ? await runYoutubeWithStrategies(buildArgs, 180000, { maxStrategies })
        : await runSimpleYtdlp(buildArgs(), 180000));
    } catch (e) {
      const fullText = ytdlpErrorText(e);
      const text = fullText.split('\n').map((l) => l.trim()).filter(Boolean);
      const detail = (text.find((l) => /^ERROR:/.test(l)) || text[text.length - 1] || e.message || '').slice(0, 220);
      const wrapped = new Error(detail || 'yt-dlp a échoué');
      wrapped.isBotCheck = Boolean(e?.isBotCheck) || isBotCheck(fullText);
      throw wrapped;
    }
    const lines = stdout.trim().split('\n').filter(Boolean);
    const filePath = lines[lines.length - 1];
    let finalPath = filePath;
    if (!finalPath || !fs.existsSync(finalPath)) {
      const found = fs.readdirSync(tmpDir).find((f) => !f.endsWith('.part'));
      if (!found) throw new Error('Aucun fichier téléchargé par yt-dlp');
      finalPath = path.join(tmpDir, found);
    }
    const buffer = fs.readFileSync(finalPath);
    const ext = path.extname(finalPath).toLowerCase();
    if (!buffer.length) throw new Error('Fichier téléchargé vide');
    return {
      buffer,
      ext,
      mimetype: isAudio ? (ext === '.mp3' ? 'audio/mpeg' : 'audio/mp4') : (ext === '.mp4' ? 'video/mp4' : 'video/webm'),
      source: 'yt-dlp',
      info: null,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Télécharge réellement l'audio (mp3) ou la vidéo (mp4) depuis YouTube.
 * Essaie yt-dlp (plusieurs player_client + cookies éventuels) puis Piped/Cobalt.
 * Retourne { buffer, ext, mimetype, info, source }.
 */
async function ytdlFetch(query, format = 'audio', { includeInfo = false, title = '', preferAlt = '', duration = 0 } = {}) {
  const finish = async (res) => {
    if (includeInfo && !res.info) {
      try { res.info = await ytdl(title || query, format); } catch {}
    }
    return res;
  };
  // La recherche de métadonnées a déjà identifié une source alternative :
  // on télécharge directement depuis celle-ci sans repasser par YouTube.
  if (preferAlt) {
    try {
      const res = await alternativeFetch(query, format, { title, preferAlt, duration });
      if (res) return finish(res);
    } catch (e) {
      console.warn(`[Alt] Téléchargement direct ${preferAlt} échoué :`, String(e?.message || e).slice(0, 160));
    }
  }
  const target = buildTarget(query);
  const youtube = isYoutubeTarget(target);

  if (!youtube) {
    const altKind = altHostKind(target);
    const res = await downloadWithYtdlp(target, format, false, { lowVideo: altKind === 'dailymotion' && format !== 'audio' });
    if (altKind === 'dailymotion' && format !== 'audio') res.buffer = await shrinkVideoForWhatsapp(res.buffer);
    if (altKind) res.source = altKind;
    return finish(res);
  }

  // YouTube : course entre la source alternative (SoundCloud/PeerTube, très
  // rapide) et yt-dlp (une seule stratégie, mis en pause 1 h après un blocage
  // anti-bot). Le premier résultat réussi est renvoyé, sans attendre l'autre.
  let altErr = null;
  let ytdlpErr = null;
  const altTask = alternativeFetch(query, format, { title, duration })
    .then((res) => ({ name: 'alt', ok: true, res }))
    .catch((e) => {
      altErr = e;
      console.warn('[YouTube] Sources alternatives échouées :', String(e?.message || altErr).slice(0, 200));
      return { name: 'alt', ok: false, err: e };
    });
  let ytTask;
  if (ytdlpBlockedUntil > Date.now()) {
    ytdlpErr = new Error(lastYtdlpErr?.message || 'YouTube bloque temporairement les téléchargements depuis ce serveur');
    ytdlpErr.isBotCheck = true;
    ytTask = Promise.resolve({ name: 'yt', ok: false, err: ytdlpErr });
  } else if (ytdlpProbeActive) {
    // Un seul test yt-dlp en arrière-plan à la fois : sur une IP bloquée, on
    // évite de lancer plusieurs processus yt-dlp en parallèle pour rien.
    ytdlpErr = new Error('yt-dlp déjà en cours de test');
    ytTask = Promise.resolve({ name: 'yt', ok: false, err: ytdlpErr });
  } else {
    ytdlpProbeActive = true;
    ytTask = downloadWithYtdlp(target, format, true, { maxStrategies: 1 })
      .then((res) => ({ name: 'yt', ok: true, res }))
      .catch((e) => {
        ytdlpErr = e;
        if (e?.isBotCheck || isBotCheck(e?.message)) {
          ytdlpBlockedUntil = Date.now() + YTDLP_BLOCK_COOLDOWN_MS;
          lastYtdlpErr = e;
        }
        console.warn('[YouTube] yt-dlp téléchargement échoué :', String(e?.message || e).slice(0, 180));
        return { name: 'yt', ok: false, err: e };
      })
      .finally(() => { ytdlpProbeActive = false; });
  }

  const first = await Promise.race([altTask, ytTask]);
  if (first.ok) {
    if (first.name === 'alt') console.warn(`[YouTube] Téléchargement réussi via source alternative : ${first.res.source}`);
    return finish(first.res);
  }
  const second = await (first.name === 'alt' ? ytTask : altTask);
  if (second.ok) {
    if (second.name === 'alt') console.warn(`[YouTube] Téléchargement réussi via source alternative : ${second.res.source}`);
    return finish(second.res);
  }

  // Dernier recours : Invidious / Piped / Cobalt (utile si une instance est configurée).
  try {
    const res = await fallbackFetch(query, target, format);
    console.warn(`[YouTube] Téléchargement réussi via ${res.source || 'secours'}`);
    return finish(res);
  } catch (fallbackErr) {
    console.warn('[YouTube] Secours Invidious/Piped/Cobalt échoué :', String(fallbackErr?.message || fallbackErr).slice(0, 180));
    const base = !ytdlpErr || ytdlpErr.isBotCheck || isBotCheck(ytdlpErr.message)
      ? (ytdlpErr || fallbackErr)
      : (fallbackErr || ytdlpErr);
    const wrapped = wrapYoutubeError(base);
    wrapped.message = `${wrapped.message} (Secours : ${String(altErr?.message || 'indisponible').slice(0, 160)})`;
    throw wrapped;
  }
}

// Diagnostic des sources alternatives pour le selftest runtime (YTDLP_SELFTEST=1).
async function selftestAlternatives() {
  const out = [];
  let t = Date.now();
  try {
    const res = await alternativeFetch('fally ipupa', 'audio', { title: 'Fally Ipupa - Amore' });
    out.push(`ALT audio ${res.source} OK ${(res.buffer.length / 1048576).toFixed(2)}Mo ext=${res.ext} en ${((Date.now() - t) / 1000).toFixed(1)}s titre=${String(res.info?.yts?.[0]?.title || '').slice(0, 50)}`);
  } catch (e) {
    out.push(`ALT audio ECHEC ${String(e?.message || e).slice(0, 200)}`);
  }
  t = Date.now();
  try {
    const res = await alternativeFetch('genshin viva la vida', 'video', { title: 'Genshin Impact - Viva La Vida' });
    out.push(`ALT video ${res.source} OK ${(res.buffer.length / 1048576).toFixed(2)}Mo ext=${res.ext} en ${((Date.now() - t) / 1000).toFixed(1)}s titre=${String(res.info?.yts?.[0]?.title || '').slice(0, 50)}`);
  } catch (e) {
    out.push(`ALT video ECHEC ${String(e?.message || e).slice(0, 200)}`);
  }
  t = Date.now();
  const meta = await youtubeHtmlWatchMeta('NHl9r30B6_c');
  out.push(meta ? `ALT watch-HTML OK "${String(meta.title).slice(0, 50)}" ${meta.duration}s en ${((Date.now() - t) / 1000).toFixed(1)}s` : `ALT watch-HTML ECHEC`);
  return out;
}


async function fbdl(_0x371f35){const _0x3175ca=_0x32e9ed,_0x4ad0f6={'cMahQ':'https://getmyfb.com/process','DGiJX':"application/x-www-form-urlencoded",'ZJhSo':'GoogleBot','ewOps':function(_0x3c3a61,_0x2ea9c3){return _0x3c3a61(_0x2ea9c3);},'Zpkas':"href",'ItkZJ':"Aucun lien de téléchargement trouvé."};try{const _0x471625={'id':_0x371f35,'locale':'en'},_0x1ecd1c=await axios["post"](_0x4ad0f6["cMahQ"],new URLSearchParams(_0x471625),{'headers':{'Content-Type':_0x4ad0f6["DGiJX"],'user-agent':_0x4ad0f6['ZJhSo']}}),_0x42ecfb=cheerio['load'](_0x1ecd1c['data']),_0x37738b=_0x4ad0f6["ewOps"](_0x42ecfb,".results-list-item a")['first']()["attr"](_0x4ad0f6["Zpkas"]);return _0x37738b?_0x37738b:_0x4ad0f6['ItkZJ'];}catch(_0x5451d0){return "Erreur : "+_0x5451d0["message"];}}async function ttdl(_0x46f313){const _0xf41fb8=_0x32e9ed,_0x450ef4={'orfmo':function(_0x22d83e,_0x52daff){return _0x22d83e<_0x52daff;},'OPthz':"https://ssstik.io/fr",'WmJpN':"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",'UpQCl':"fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",'cUJuD':"GoogleBot",'nVqIk':'set-cookie','XprRo':function(_0x24d161,_0x5ee078){return _0x24d161(_0x5ee078);},'dvjmr':'#token','BEArl':"value",'ipqBo':"https://ssstik.io/abc?url=dl",'rbBTy':function(_0x4ff0c3,_0x2106a7){return _0x4ff0c3(_0x2106a7);},'cADhL':"a.download_link.without_watermark",'pHYZK':"href",'LrnBV':function(_0x4b0c70,_0x1cc106){return _0x4b0c70(_0x1cc106);},'aewDe':"a.download_link.music",'nhKaS':function(_0x2bf6a7,_0x329e81){return _0x2bf6a7(_0x329e81);}};let _0x352326=0x0,_0x152524;while(_0x450ef4["orfmo"](_0x352326,0x5)){try{const _0x27448c=await axios["get"](_0x450ef4["OPthz"],{'headers':{'accept':_0x450ef4["WmJpN"],'accept-language':_0x450ef4["UpQCl"],'user-agent':_0x450ef4["cUJuD"]},'maxRedirects':0x5}),_0x22dd19=_0x27448c["headers"][_0x450ef4["nVqIk"]]||[],_0x7e752d=_0x22dd19['map'](_0x1bcb93=>cookie["parse"](_0x1bcb93))["reduce"]((_0x57606e,_0x4103f6)=>({..._0x57606e,..._0x4103f6}),{}),_0xf1ba57=cheerio['load'](_0x27448c["data"]),_0x40570a=_0x450ef4["XprRo"](_0xf1ba57,_0x450ef4['dvjmr'])['attr'](_0x450ef4["BEArl"]),_0x535cea=Object["entries"]({'__cfduid':_0x7e752d["__cfduid"]||'','PHPSESSID':_0x7e752d["PHPSESSID"]||''})["map"](([_0x2f8e83,_0x55dee3])=>cookie["serialize"](_0x2f8e83,_0x55dee3))["join"](';\x20'),{data:_0x274b8e}=await axios["post"](_0x450ef4['ipqBo'],new URLSearchParams({'id':_0x46f313,'locale':'fr','tt':_0x40570a}),{'headers':{'Content-Type':"application/x-www-form-urlencoded",'accept-language':_0x450ef4["UpQCl"],'cookie':_0x535cea,'User-Agent':_0x450ef4["cUJuD"]}}),_0x32d08b=cheerio["load"](_0x274b8e),_0x226651=_0x450ef4["rbBTy"](_0x32d08b,_0x450ef4['cADhL'])["attr"]("href")||_0x450ef4["rbBTy"](_0x32d08b,'a.slides_video')["attr"](_0x450ef4["pHYZK"])||null,_0x6243c=_0x450ef4["LrnBV"](_0x32d08b,_0x450ef4["aewDe"])["attr"]("href")||null,_0x1793f3=[];_0x450ef4["nhKaS"](_0x32d08b,"a.download_link.slide")["each"]((_0x55c912,_0x1c74c8)=>{const _0xb1a48d=_0xf41fb8,_0x51a2d4=_0x32d08b(_0x1c74c8)['attr']("href");if(_0x51a2d4)_0x1793f3["push"](_0x51a2d4);});const _0xa41f13={'noWatermark':_0x226651,'mp3':_0x6243c,'slides':_0x1793f3};return console["log"](_0xa41f13),_0xa41f13;}catch(_0x2b6e44){_0x152524=_0x2b6e44,_0x352326++;if(_0x450ef4['orfmo'](_0x352326,0x5))await new Promise(_0x4120d2=>setTimeout(_0x4120d2,0x3e8));}}throw new Error('Échec\x20après\x205\x20tentatives\x20:\x20'+_0x152524);}async function igdl(_0x536cc1,_0x24fa5a=0x5){const _0x4caae0=_0x32e9ed,_0x435015={'miRei':function(_0x1ba0c9,_0x3718fc){return _0x1ba0c9<_0x3718fc;},'djGoF':"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9",'IPUMa':"en-US,en;q=0.9,id;q=0.8",'lZwdZ':"GoogleBot",'SFIjk':"set-cookie",'FihFo':function(_0x10a33a,_0x11b09e){return _0x10a33a(_0x11b09e);},'nMokz':'value','hUcNU':'https://api.downloadgram.org/media','UHxFY':"application/x-www-form-urlencoded; charset=UTF-8",'JzoAE':function(_0x2d24cd,_0x102ccd){return _0x2d24cd(_0x102ccd);},'oIMyT':"video source",'mnNim':'src','SnZps':function(_0x4ff229,_0x55191a){return _0x4ff229>=_0x55191a;}};let _0x32c8a0=0x0;while(_0x435015["miRei"](_0x32c8a0,_0x24fa5a)){try{_0x32c8a0++;const _0x45f59c=await axios["get"]("https://downloadgram.org/",{'headers':{'accept':_0x435015['djGoF'],'accept-language':_0x435015["IPUMa"],'user-agent':_0x435015["lZwdZ"]},'maxRedirects':0x5}),_0x2e4509=_0x45f59c['headers'][_0x435015['SFIjk']]||[],_0x192169=_0x2e4509["map"](_0x18d5c1=>cookie["parse"](_0x18d5c1))['reduce']((_0x4c898a,_0x1fcbae)=>({..._0x4c898a,..._0x1fcbae}),{}),_0xe374e6=cheerio['load'](_0x45f59c["data"]),_0x3ed699=_0x435015['FihFo'](_0xe374e6,'#token')["attr"](_0x435015['nMokz']),_0x49283f=Object['entries']({'__cfduid':_0x192169['__cfduid']||'','PHPSESSID':_0x192169['PHPSESSID']||''})["map"](([_0x1c8dd0,_0x20545c])=>cookie["serialize"](_0x1c8dd0,_0x20545c))["join"](';\x20'),_0x3deddc=await axios["post"](_0x435015["hUcNU"],new URLSearchParams({'url':_0x536cc1,'v':'3','lang':'en'}),{'headers':{'Content-Type':_0x435015["UHxFY"],'User-Agent':_0x435015["lZwdZ"],'cookie':_0x49283f}}),_0x1fe4ce=cheerio["load"](_0x3deddc["data"]);let _0x5ec675=_0x435015["JzoAE"](_0x1fe4ce,_0x435015["oIMyT"])["attr"](_0x435015["mnNim"]);if(_0x5ec675)return _0x5ec675=_0x5ec675['replace'](/^\\\"|\\\"$/g,''),{'status':_0x3deddc["status"],'result':{'video':_0x5ec675}};else throw new Error("Lien de vidéo introuvable.");}catch(_0x48c048){if(_0x435015['SnZps'](_0x32c8a0,_0x24fa5a))throw _0x48c048;await new Promise(_0x3add28=>setTimeout(_0x3add28,0x7d0));}}}async function twitterdl(_0x549c10,_0x2f88a6=0x5){const _0x3a2c02=_0x32e9ed,_0x102683={'Npzvh':function(_0x166edd,_0x486dcb){return _0x166edd<_0x486dcb;},'jsvwG':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9','xItgt':"en-US,en;q=0.9,id;q=0.8",'XWsKP':function(_0x5e2e35,_0x4731b5){return _0x5e2e35(_0x4731b5);},'DzHjK':"video",'DYuGi':"src"};let _0x5aea2c=0x0;while(_0x102683['Npzvh'](_0x5aea2c,_0x2f88a6)){try{_0x5aea2c++;const _0x2e4b60=await axios['get']('https://twitsave.com/info?url='+_0x549c10,{'headers':{'accept':_0x102683["jsvwG"],'accept-language':_0x102683["xItgt"],'user-agent':"GoogleBot"}}),_0x1389d0=cheerio["load"](_0x2e4b60["data"]),_0x5340dd=_0x102683["XWsKP"](_0x1389d0,_0x102683["DzHjK"])["attr"](_0x102683['DYuGi']);if(_0x5340dd)return{'status':_0x2e4b60["status"],'result':{'video':_0x5340dd}};else throw new Error("Lien vidéo introuvable.");}catch(_0x403871){if(_0x5aea2c>=_0x2f88a6)throw _0x403871;await new Promise(_0xbf8426=>setTimeout(_0xbf8426,0x7d0));}}};async function apkdl(_0x4ec8f8,_0x1d5b2e=0x1){const _0xe564e0=_0x32e9ed,_0x55ee85={'GyYYj':"fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",'muHzv':"GoogleBot"},{data:_0x35cad9}=await axios["get"]("https://ws75.aptoide.com/api/7/apps/search",{'params':{'query':_0x4ec8f8,'limit':_0x1d5b2e},'headers':{'Accept':"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",'Accept-Language':_0x55ee85["GyYYj"],'User-Agent':_0x55ee85["muHzv"]}}),_0x8e8668=_0x35cad9?.["datalist"]?.['list']||[];return _0x8e8668["map"](_0x7274dd=>({'name':_0x7274dd["name"],'icon':_0x7274dd['icon'],'size':formatSize(_0x7274dd['file']?.['filesize']),'dllink':_0x7274dd["file"]?.["path"],'package':_0x7274dd["package"],'lastup':_0x7274dd["updated"]||"N/A"}));}
// Diagnostic réseau YouTube au démarrage, uniquement si YTDLP_SELFTEST=1.
if (process.env.YTDLP_SELFTEST === '1') {
  setTimeout(() => {
    require('./ytselftest').run().catch((e) => console.warn('[SELFTEST] erreur globale :', String(e?.message || e).slice(0, 160)));
  }, 10000).unref?.();
}

// Diagnostic détaillé des sources vidéo (YTDLP_SELFTEST=1) : Dailymotion
// (metadata + m3u8), recherche HTML YouTube, oEmbed, SepiaSearch/PeerTube.
async function selftestVideoDiag() {
  const out = [];
  try {
    const res = await axios.get('https://www.dailymotion.com/player/metadata/video/x8ye6pi', {
      timeout: 15000,
      headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*' },
      validateStatus: (s) => s < 500,
    });
    const q = res.data?.qualities || {};
    const auto = q.auto?.[0]?.url || '';
    out.push(`DIAG dm-meta HTTP${res.status} qualities=[${Object.keys(q).join(',')}] title=${String(res.data?.title || '').slice(0, 40)}`);
    if (auto) {
      const m = await axios.get(auto, {
        timeout: 15000, responseType: 'text',
        headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*' },
        validateStatus: (s) => s < 500,
      });
      const body = String(m.data || '');
      out.push(`DIAG dm-m3u8 HTTP${m.status} len=${body.length}`);
      const variant = body.split('\n').find((l) => /^https?:/i.test(l.trim()));
      if (variant) {
        const seg = await axios.get(variant.trim(), {
          timeout: 15000, responseType: 'text',
          headers: { 'User-Agent': INVIDIOUS_UA, Accept: '*/*' },
          validateStatus: (s) => s < 500,
        });
        out.push(`DIAG dm-variant HTTP${seg.status} len=${String(seg.data || '').length}`);
      }
    }
  } catch (e) {
    out.push(`DIAG dm ERREUR ${String(e?.message || e).slice(0, 140)}`);
  }
  try {
    const items = await youtubeHtmlSearch('fally ipupa');
    out.push(`DIAG yt-search OK ${items.length} 1er=${items[0].id} "${String(items[0].title).slice(0, 40)}"`);
  } catch (e) {
    out.push(`DIAG yt-search ECHEC ${String(e?.message || e).slice(0, 120)}`);
  }
  try {
    const o = await youtubeOembed('NHl9r30B6_c');
    out.push(`DIAG yt-oembed OK "${String(o?.title || '').slice(0, 40)}"`);
  } catch (e) {
    out.push(`DIAG yt-oembed ECHEC ${String(e?.message || e).slice(0, 120)}`);
  }
  const terms = 'genshin viva la vida';
  try {
    const s = await axios.get('https://sepiasearch.org/api/v1/search/videos', {
      params: { search: terms, count: 12 },
      timeout: 20000,
      headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
      validateStatus: (st) => st < 500,
    });
    const items = (s.data?.data || []).map((v) => ({
      id: v.uuid,
      title: v.name || 'Titre inconnu',
      duration: Number(v.duration) || 0,
      url: v.url,
      embedUrl: v.embedUrl || '',
      views: v.views,
      thumbnail: v.thumbnailUrl || v.previewUrl || '',
    }));
    out.push(`DIAG sepia HTTP${s.status} total=${s.data?.total} items=${items.length}`);
    const best = pickBestCandidate(items, terms, { minDuration: 30, maxDuration: 1800 });
    if (best) {
      out.push(`DIAG sepia-best "${String(best.title).slice(0, 50)}" ${best.duration}s ${best.url}`);
      const base = best.embedUrl || best.url;
      const origin = new URL(base).origin;
      const uuid = base.replace(/\/+$/, '').split('/').pop();
      const api = await axios.get(`${origin}/api/v1/videos/${encodeURIComponent(uuid)}`, {
        timeout: 15000,
        headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
        validateStatus: (st) => st < 500,
      });
      const files = [];
      for (const p of (api.data?.streamingPlaylists || [])) for (const f of (p.files || [])) files.push(f);
      for (const f of (api.data?.files || [])) files.push(f);
      out.push(`DIAG pt-api HTTP${api.status} files=${files.length} ${files.slice(0, 3).map((f) => `${f.resolution?.label || '?'}:${Math.round((f.size || 0) / 1048576)}Mo`).join(' ')}`);
      const pick = files
        .filter((f) => f.fileUrl || f.fileDownloadUrl)
        .sort((a, b) => Math.abs((a.height || a.resolution?.id || 0) - 480) - Math.abs((b.height || b.resolution?.id || 0) - 480))[0];
      if (pick) {
        const fu = pick.fileDownloadUrl || pick.fileUrl;
        const r = await axios.get(fu, {
          timeout: 20000, responseType: 'arraybuffer',
          headers: { 'User-Agent': BROWSER_UA, Range: 'bytes=0-4095' },
          maxContentLength: 1024 * 1024,
          validateStatus: (st) => st < 500,
        });
        out.push(`DIAG pt-file HTTP${r.status} ct=${r.headers?.['content-type']} bytes=${r.data?.byteLength} h=${pick.height || pick.resolution?.id}`);
      }
    }
  } catch (e) {
    out.push(`DIAG sepia/pt ERREUR ${String(e?.message || e).slice(0, 140)}`);
  }
  return out;
}

module.exports = {
  fbdl, ttdl, igdl, twitterdl, ytdl, ytdlFetch, apkdl, extractYouTubeId,
  alternativeFetch, alternativeMetadata, soundcloudSearch, dailymotionSearch, youtubeHtmlWatchMeta,
  selftestAlternatives, selftestVideoDiag,
};
