'use strict';
// Diagnostic YouTube exécuté AU DÉMARRAGE du bot uniquement si YTDLP_SELFTEST=1.
// Sert à identifier depuis le réseau d'exécution Render les instances Invidious /
// Piped / Cobalt joignables et capables de fournir un flux téléchargeable.
const axios = require('axios');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';

const INVIDIOUS = [
  'https://inv.nadeko.net', 'https://invidious.nerdvpn.de', 'https://yt.chocolatemoo53.com',
  'https://invidious.tiekoetter.com', 'https://inv-ygg.nadeko.net', 'https://invidious.darkness.services',
  'https://invidious.privacyredirect.com', 'https://invidious.f5.si', 'https://invidious.jing.rocks',
  'https://iv.melmac.space', 'https://invidious.einfachzocken.eu', 'https://invidious.materialio.us',
  'https://yewtu.be', 'https://invidious.privacydev.net', 'https://invidious.poast.org',
  'https://invidious.protokolla.fi', 'https://invidious.dhusch.de', 'https://iv.datura.network',
  'https://invidious.perennialte.ch', 'https://invidious.mynster.fi', 'https://invidious.private.coffee',
  'https://inv.zzls.xyz', 'https://invidious.reallyaweso.me', 'https://invidious.drgns.space',
  'https://invidious.lunar.icu', 'https://invidious.rmh.pw', 'https://invidious.epicsite.xyz',
  'https://invidious.us.projectsegfau.lt', 'https://invidious.ducks.party', 'https://inv.tux.pizza',
  'https://invidious.fdn.fr', 'https://invidious.kavin.rocks', 'https://invidious.garudalinux.org',
  'https://invidious.siv.net', 'https://invidious.mastodonhub.com', 'https://iv.ggtyler.dev',
  'https://invidious.ideletethis.net', 'https://invidious.esmailelbob.xyz', 'https://invidious.luca0.net',
  'https://invidious.nosebs.ru', 'https://invidious.otomir23.me', 'https://invidious.r4fo.com',
  'https://invidious.smnz.de', 'https://invidious.softcreatr.dev', 'https://invidious.zooey.tech',
  'https://iv.duti.dev', 'https://invidious.baczek.me', 'https://invidious.flokinet.to',
  'https://invidious.qwik.space', 'https://invidious.travelcams.info', 'https://invidious.namazso.eu',
  'https://invidious.lidarshield.cloud', 'https://yt.artemislena.eu', 'https://vid.puffyan.us',
];
const PIPED = [
  'https://api.piped.private.coffee', 'https://api.piped.yt', 'https://piped-api.codespace.cz',
  'https://piped-api.privacy.com.de', 'https://pipedapi-libre.kavin.rocks', 'https://pipedapi.adminforge.de',
  'https://pipedapi.darkness.services', 'https://pipedapi.drgns.space', 'https://pipedapi.ducks.party',
  'https://pipedapi.kavin.rocks', 'https://pipedapi.leptons.xyz', 'https://pipedapi.nosebs.ru',
  'https://pipedapi.orangenet.cc', 'https://pipedapi.owo.si', 'https://pipedapi.reallyaweso.me',
  'https://pipedapi.smnz.de', 'https://piped-api.lunar.icu',
];
const COBALT = [
  'https://cobalt.canine.tools', 'https://cobalt-backend.canine.tools', 'https://api.cobalt.tools',
  'https://co.otomir23.me', 'https://cobalt.wither.ing', 'https://co-api.mae.wtf',
  'https://api.cobalt.tacohitbox.com', 'https://cobalt.minaev.su', 'https://cobapi.imanity.de',
  'https://dl01.yt-dl.click', 'https://cobalt.decrystalfan.app', 'https://api.cobalt.witd.in',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ms = (t) => `${((Date.now() - t) / 1000).toFixed(1)}s`;
const shortErr = (e) => String(e?.code || e?.name || '').slice(0, 18) + ' ' + String(e?.message || e || '').replace(/\s+/g, ' ').slice(0, 70);

async function limited(list, limit, fn) {
  let i = 0;
  const out = new Array(list.length);
  async function worker() {
    while (i < list.length) {
      const idx = i++;
      try { out[idx] = await fn(list[idx], idx); } catch (e) { out[idx] = `ERR ${shortErr(e)}`; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

async function getOwnIp() {
  for (const u of ['https://api.ipify.org', 'https://ifconfig.me/ip']) {
    try {
      const r = await axios.get(u, { timeout: 8000, responseType: 'text', headers: { 'User-Agent': UA } });
      const ip = String(r.data || '').trim();
      if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return ip;
    } catch {}
  }
  return '';
}

async function searchIds(query) {
  const r = await axios.get('https://www.youtube.com/results', {
    params: { search_query: query, hl: 'fr', gl: 'FR' }, timeout: 12000, responseType: 'text',
    headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8', Accept: 'text/html' },
  });
  const html = String(r.data || '');
  const ids = [];
  const re = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"/g;
  let m;
  while ((m = re.exec(html)) && ids.length < 3) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}

async function rangeGet(url, headers, maxBytes = 131072, timeout = 15000) {
  const started = Date.now();
  const res = await axios.get(url, {
    responseType: 'arraybuffer', timeout, maxRedirects: 5,
    headers: { 'User-Agent': UA, Accept: '*/*', Range: `bytes=0-${maxBytes - 1}`, ...headers },
    maxContentLength: 50 * 1024 * 1024, validateStatus: (s) => s >= 200 && s < 500,
  });
  const buf = Buffer.from(res.data || []);
  const ct = String(res.headers?.['content-type'] || '');
  const ok = res.status >= 200 && res.status < 300 && buf.length > 5000 && !/^text\/|json/i.test(ct);
  const dt = Math.max(Date.now() - started, 1);
  return { ok, status: res.status, bytes: buf.length, secs: ms(started), kbs: Math.round(buf.length / 1024 / (dt / 1000)), ct: ct.slice(0, 25) };
}

// Suit les redirections en corrigeant "//videoplayback?...&host=..." (bug companion)
async function companionGet(url, maxBytes = 131072, timeout = 15000) {
  const started = Date.now();
  let current = url;
  for (let i = 0; i < 6; i++) {
    const res = await axios.get(current, {
      responseType: 'arraybuffer', timeout, maxRedirects: 0,
      validateStatus: (s) => s >= 200 && s < 500,
      headers: { 'User-Agent': UA, Accept: '*/*', Range: `bytes=0-${maxBytes - 1}` },
      maxContentLength: 50 * 1024 * 1024,
    });
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      let loc = String(res.headers.location);
      if (loc.startsWith('//')) {
        const qs = loc.replace(/^\/+/, '').split('?')[1] || '';
        const host = new URLSearchParams(qs).get('host') || '';
        if (!host) throw new Error('companion sans host');
        loc = `https://${host}/${loc.replace(/^\/+/, '')}`;
      }
      current = new URL(loc, current).href;
      continue;
    }
    const buf = Buffer.from(res.data || []);
    const ct = String(res.headers?.['content-type'] || '');
    const ok = res.status >= 200 && res.status < 300 && buf.length > 5000 && !/^text\/|json/i.test(ct);
    const dt = Math.max(Date.now() - started, 1);
    return { ok, status: res.status, bytes: buf.length, secs: ms(started), kbs: Math.round(buf.length / 1024 / (dt / 1000)), ct: ct.slice(0, 25) };
  }
  throw new Error('trop de redirections');
}

async function probeInvidious(base, videoId, ownIp) {
  const t = Date.now();
  let meta;
  try {
    const r = await axios.get(`${base}/api/v1/videos/${videoId}`, {
      timeout: 10000, headers: { 'User-Agent': UA, Accept: 'application/json' },
      validateStatus: (s) => s >= 200 && s < 500, maxContentLength: 30 * 1024 * 1024,
    });
    if (r.status !== 200 || !r.data || typeof r.data !== 'object') {
      return { base, ok: false, line: `INV ${base} meta=HTTP${r.status} ${String(typeof r.data === 'string' ? r.data : JSON.stringify(r.data)).slice(0, 70)}` };
    }
    meta = r.data;
  } catch (e) {
    return { base, ok: false, line: `INV ${base} meta=${shortErr(e)}` };
  }
  const list = [...(Array.isArray(meta.adaptiveFormats) ? meta.adaptiveFormats : []), ...(Array.isArray(meta.formatStreams) ? meta.formatStreams : [])];
  if (meta.error || !list.length) {
    return { base, ok: false, line: `INV ${base} meta=ERR ${String(meta.error || '0 format').slice(0, 60)}` };
  }
  const audio = list.find((f) => Number(f.itag) === 140) || list.find((f) => /audio\//.test(String(f.type || ''))) || list[0];
  let urlIp = '';
  try { urlIp = new URL(audio.url).searchParams.get('ip') || ''; } catch {}
  const sameIp = urlIp && ownIp ? (urlIp === ownIp ? 'same' : 'DIFF') : '?';
  let dRes;
  try {
    dRes = await rangeGet(audio.url, { Referer: `${base}/`, Origin: base });
  } catch (e) { dRes = { ok: false, status: 'ERR', bytes: 0, secs: '0', kbs: 0, err: shortErr(e) }; }
  let lRes;
  try {
    lRes = await companionGet(`${base}/latest_version?id=${videoId}&itag=${audio.itag != null ? audio.itag : 140}&local=true`);
  } catch (e) { lRes = { ok: false, status: 'ERR', bytes: 0, secs: '0', kbs: 0, err: shortErr(e) }; }
  const ok = dRes.ok || lRes.ok;
  const fmt = (x) => x.ok ? `${x.status}/${x.bytes}b/${x.secs}(${x.kbs}KB/s)` : `${x.status}${x.err ? ':' + x.err.slice(0, 30) : ''}`;
  return {
    base, ok,
    line: `INV ${ok ? '[OK]' : '[--]'} ${base} meta=${list.length}f/${ms(t)} urlIp=${sameIp}${urlIp ? '(' + urlIp + ')' : ''} direct=${fmt(dRes)} local=${fmt(lRes)}`,
  };
}

async function probePiped(base, videoId) {
  try {
    const r = await axios.get(`${base}/streams/${videoId}`, {
      timeout: 10000, headers: { 'User-Agent': UA, Accept: 'application/json' },
      validateStatus: (s) => s >= 200 && s < 500,
    });
    if (r.status !== 200) return { base, ok: false, line: `PIPED ${base} HTTP${r.status}` };
    const d = r.data || {};
    const audios = Array.isArray(d.audioStreams) ? d.audioStreams.filter((s) => s && s.url) : [];
    if (!audios.length) return { base, ok: false, line: `PIPED ${base} 0 flux audio` };
    let dl;
    try { dl = await rangeGet(audios[0].url, { Referer: `${base}/` }); } catch (e) { dl = { ok: false, status: 'ERR', err: shortErr(e) }; }
    return { base, ok: dl.ok, line: `PIPED ${dl.ok ? '[OK]' : '[--]'} ${base} audio=${audios.length} dl=${dl.ok ? `${dl.status}/${dl.bytes}b/${dl.secs}(${dl.kbs}KB/s)` : dl.status + (dl.err ? ':' + dl.err.slice(0, 35) : '')}` };
  } catch (e) {
    return { base, ok: false, line: `PIPED ${base} ${shortErr(e)}` };
  }
}

async function probeCobalt(base, videoId) {
  try {
    const r = await axios.post(`${base}/`, {
      url: `https://www.youtube.com/watch?v=${videoId}`, downloadMode: 'audio', audioFormat: 'mp3', filenameStyle: 'basic',
    }, {
      timeout: 12000, headers: { 'User-Agent': UA, Accept: 'application/json', 'Content-Type': 'application/json' },
      validateStatus: (s) => s >= 200 && s < 500,
    });
    const d = r.data && typeof r.data === 'object' ? r.data : {};
    const url = d.url || d.audio || d.picker?.[0]?.url;
    if (r.status < 400 && url) return { base, ok: true, line: `COBALT [OK] ${base} status=${d.status || r.status} url=${String(url).slice(0, 50)}` };
    return { base, ok: false, line: `COBALT ${base} HTTP${r.status} ${String(d.status || d?.error?.code || d?.error?.message || '').slice(0, 60)}` };
  } catch (e) {
    return { base, ok: false, line: `COBALT ${base} ${shortErr(e)}` };
  }
}

// Test direct des clients InnerTube (comme le fait yt-dlp, mais depuis le runtime)
async function probeInnertube(videoId) {
  const clients = [
    ['ANDROID_VR', { clientName: 'ANDROID_VR', clientVersion: '1.62.27', deviceMake: 'Oculus', deviceModel: 'Quest 3', androidSdkVersion: 32, osName: 'Android', osVersion: '12L', userAgent: 'com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip', hl: 'fr', gl: 'FR' }],
    ['IOS', { clientName: 'IOS', clientVersion: '20.10.4', deviceMake: 'Apple', deviceModel: 'iPhone16,2', osName: 'iPhone', osVersion: '18.3.2.22D82', hl: 'fr', gl: 'FR' }],
    ['TVHTML5_SIMPLY_EMBEDDED_PLAYER', { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0', hl: 'fr', gl: 'FR' }],
    ['WEB', { clientName: 'WEB', clientVersion: '2.20250304.00.00', hl: 'fr', gl: 'FR' }],
    ['MWEB', { clientName: 'MWEB', clientVersion: '2.20250304.01.00', hl: 'fr', gl: 'FR' }],
    ['ANDROID', { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, osName: 'Android', osVersion: '11', hl: 'fr', gl: 'FR' }],
  ];
  const out = [];
  for (const [name, ctx] of clients) {
    try {
      const r = await axios.post('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        videoId, context: { client: ctx }, contentCheckOk: true, racyCheckOk: true,
      }, {
        timeout: 12000,
        headers: { 'User-Agent': ctx.userAgent || UA, 'Content-Type': 'application/json', 'X-YouTube-Client-Name': name === 'WEB' ? '1' : name, 'X-YouTube-Client-Version': ctx.clientVersion, Origin: 'https://www.youtube.com', Referer: 'https://www.youtube.com/' },
        validateStatus: (s) => s >= 200 && s < 500,
      });
      const d = r.data || {};
      const st = d.playabilityStatus?.status || `HTTP${r.status}`;
      const fmts = [...(d.streamingData?.formats || []), ...(d.streamingData?.adaptiveFormats || [])].filter((f) => f && f.url);
      let dl = '';
      if (fmts.length) {
        const f = fmts.find((x) => Number(x.itag) === 140) || fmts.find((x) => /audio\//.test(x.mimeType || '')) || fmts[0];
        try {
          const g = await rangeGet(f.url, {});
          dl = ` dl=${g.ok ? `[OK]${g.status}/${g.bytes}b/${g.secs}(${g.kbs}KB/s)` : g.status}`;
        } catch (e) { dl = ` dl=ERR:${shortErr(e).slice(0, 40)}`; }
      }
      out.push(`INNERTUBE ${name} ${st} formats=${fmts.length}${d.playabilityStatus?.reason ? ` reason=${String(d.playabilityStatus.reason).slice(0, 50)}` : ''}${dl}`);
    } catch (e) {
      out.push(`INNERTUBE ${name} ERR ${shortErr(e)}`);
    }
  }
  return out;
}

let started = false;
async function run() {
  if (started) return; started = true;
  console.log('[SELFTEST] démarrage du diagnostic réseau YouTube (runtime Render)');
  const ownIp = await getOwnIp();
  let ids = [];
  try { ids = await searchIds('fally ipupa'); } catch (e) { console.warn('[SELFTEST] recherche HTML échouée :', shortErr(e)); }
  const videoId = ids[0] || 'jNQXAC9IVRw';
  console.log(`[SELFTEST] ip=${ownIp || '?'} video=${videoId} ids=${ids.join(',') || 'aucun'}`);

  const inv = await limited(INVIDIOUS, 12, (b) => probeInvidious(b, videoId, ownIp));
  const invOk = inv.filter((x) => x.ok);
  for (const x of invOk) console.log(`[SELFTEST] ${x.line}`);
  const invKinds = {};
  for (const x of inv) {
    if (x.ok) continue;
    const k = (x.line.match(/meta=(\S+)/) || [])[1] || 'inconnu';
    invKinds[k.replace(/\(.*/, '')] = (invKinds[k.replace(/\(.*/, '')] || 0) + 1;
  }
  console.log(`[SELFTEST] INV SUMMARY ok=${invOk.length}/${inv.length} bases=${invOk.map((x) => x.base).join(',') || 'aucune'} echecs=${JSON.stringify(invKinds).slice(0, 300)}`);

  const piped = await limited(PIPED, 8, (b) => probePiped(b, videoId));
  const pipedOk = piped.filter((x) => x.ok);
  for (const x of piped) console.log(`[SELFTEST] ${x.line}`);
  console.log(`[SELFTEST] PIPED SUMMARY ok=${pipedOk.length}/${piped.length} bases=${pipedOk.map((x) => x.base).join(',') || 'aucune'}`);

  const cobalt = await limited(COBALT, 6, (b) => probeCobalt(b, videoId));
  for (const x of cobalt) console.log(`[SELFTEST] ${x.line}`);
  console.log(`[SELFTEST] COBALT SUMMARY ok=${cobalt.filter((x) => x.ok).length}/${cobalt.length}`);

  const innertube = await probeInnertube(videoId);
  for (const l of innertube) console.log(`[SELFTEST] ${l}`);

  console.log('[SELFTEST] terminé');
}

module.exports = { run };

if (require.main === module) {
  run().catch((e) => { console.error('[SELFTEST] erreur globale :', e?.message || e); process.exit(1); });
}
