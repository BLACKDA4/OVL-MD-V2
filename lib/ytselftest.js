'use strict';
// Diagnostic runtime des sources alternatives, exécuté au démarrage
// uniquement si YTDLP_SELFTEST=1. Teste réellement les chemins utilisés par
// .play/.song (SoundCloud) et .video (Dailymotion) depuis l'IP du serveur.
const axios = require('axios');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36';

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

let started = false;
async function run() {
  if (started) return;
  started = true;
  console.log('[SELFTEST] démarrage du diagnostic (sources alternatives)');
  const ip = await getOwnIp();
  console.log(`[SELFTEST] ip=${ip || '?'}`);
  try {
    const dl = require('./dl');
    const lines = await dl.selftestAlternatives();
    for (const l of lines) console.log(`[SELFTEST] ${l}`);
    if (typeof dl.selftestVideoDiag === 'function') {
      const diag = await dl.selftestVideoDiag();
      for (const l of diag) console.log(`[SELFTEST] ${l}`);
    }
  } catch (e) {
    console.warn('[SELFTEST] erreur alternative :', String(e?.message || e).slice(0, 200));
  }
  console.log('[SELFTEST] terminé');
}

module.exports = { run };

if (require.main === module) {
  run().catch((e) => { console.error('[SELFTEST] erreur globale :', e?.message || e); process.exit(1); });
}
