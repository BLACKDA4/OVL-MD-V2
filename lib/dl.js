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

// Nom du binaire yt-dlp (installé par le Dockerfile ; fallback auto-téléchargement)
const YTDLP = process.env.YTDLP_BIN || 'yt-dlp';
const YTDLP_FALLBACK = path.join(os.tmpdir(), 'ovl-yt-dlp', 'yt-dlp');
let ytdlpReady = false;

function dlCommand() {
  const parts = YTDLP.trim().split(/\s+/);
  return { bin: parts.shift(), prefix: parts };
}

async function ensureYtdlp() {
  if (ytdlpReady) return dlCommand();
  const cmd = dlCommand();
  try {
    await execFileAsync(cmd.bin, [...cmd.prefix, '--version'], { timeout: 10000 });
    ytdlpReady = true;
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
    return { bin: YTDLP_FALLBACK, prefix: [] };
  } catch {
    ytdlpReady = true;
    return { bin: 'python3', prefix: [YTDLP_FALLBACK] };
  }
}

function runYtdlp(args, timeout = 90000) {
  return ensureYtdlp().then(({ bin, prefix }) =>
    execFileAsync(bin, [...prefix, ...args], { maxBuffer: 20 * 1024 * 1024, timeout })
  );
}

function buildTarget(query) {
  const q = String(query || '').trim();
  if (/^https?:\/\//i.test(q)) return q;
  return 'ytsearch1:' + q;
}

function parseInfo(raw) {
  return typeof raw === 'string' ? JSON.parse(raw) : raw;
}

function formatInfo(info) {
  const dur = info.duration || 0;
  const mins = Math.floor(dur / 60);
  const secs = String(Math.floor(dur % 60)).padStart(2, '0');
  return {
    title: info.title || 'Titre inconnu',
    duration: mins > 0 ? `${mins}:${secs}` : `${secs}s`,
    views: info.view_count != null ? String(info.view_count) : 'N/A',
    url: info.webpage_url || `https://www.youtube.com/watch?v=${info.id}`,
    thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${info.id}/hqdefault.jpg`,
  };
}

/**
 * Récupère les métadonnées YouTube (recherche ou URL) via yt-dlp.
 * Interface compatible avec l'ancien ytdl(): { yts: [formatInfo], ytdl: { download, ... } }
 */
async function ytdl(query, format = 'audio') {
  const target = buildTarget(query);
  const { stdout } = await runYtdlp([
    '--dump-single-json', '--no-playlist', '--no-warnings',
    '--skip-download', target,
  ]);
  const raw = stdout.trim().split('\n').filter(Boolean).pop();
  const info = parseInfo(raw);
  const entry = info.entries?.[0] || info;
  const meta = formatInfo(entry);
  return {
    yts: [meta],
    ytdl: {
      download: entry.webpage_url || entry.url,
      title: meta.title,
      duration: meta.duration,
      views: meta.views,
      thumbnail: meta.thumbnail,
    },
    _raw: entry,
  };
}

/**
 * Télécharge réellement l'audio (mp3) ou la vidéo (mp4) depuis YouTube via yt-dlp.
 * Retourne { buffer, info, ext }.
 */
async function ytdlFetch(query, format = 'audio') {
  const target = buildTarget(query);
  const isAudio = format === 'audio';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovl-yt-'));
  const outTpl = path.join(tmpDir, 'media.%(ext)s');
  try {
    const args = [
      '--no-playlist', '--no-warnings', '--no-part',
      '-o', outTpl,
    ];
    if (isAudio) {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '192K', '-f', 'bestaudio/best');
    } else {
      args.push('-f', 'bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/best[ext=mp4]/best',
        '--merge-output-format', 'mp4');
    }
    args.push('--print', 'after_move:filepath', target);

    const { stdout } = await runYtdlp(args, 180000);
    const lines = stdout.trim().split('\n').filter(Boolean);
    const filePath = lines[lines.length - 1];
    if (!filePath || !fs.existsSync(filePath)) {
      const found = fs.readdirSync(tmpDir).find((f) => !f.endsWith('.part'));
      if (!found) throw new Error('Aucun fichier téléchargé par yt-dlp');
      var finalPath = path.join(tmpDir, found);
    } else {
      var finalPath = filePath;
    }
    const buffer = fs.readFileSync(finalPath);
    const ext = path.extname(finalPath).toLowerCase();

    let info = null;
    try { info = await ytdl(query, isAudio ? 'audio' : 'video'); } catch {}
    return { buffer, ext, info, mimetype: ext === '.mp4' ? 'video/mp4' : 'audio/mpeg' };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function fbdl(_0x371f35){const _0x3175ca=_0x32e9ed,_0x4ad0f6={'cMahQ':'https://getmyfb.com/process','DGiJX':"application/x-www-form-urlencoded",'ZJhSo':'GoogleBot','ewOps':function(_0x3c3a61,_0x2ea9c3){return _0x3c3a61(_0x2ea9c3);},'Zpkas':"href",'ItkZJ':"Aucun lien de téléchargement trouvé."};try{const _0x471625={'id':_0x371f35,'locale':'en'},_0x1ecd1c=await axios["post"](_0x4ad0f6["cMahQ"],new URLSearchParams(_0x471625),{'headers':{'Content-Type':_0x4ad0f6["DGiJX"],'user-agent':_0x4ad0f6['ZJhSo']}}),_0x42ecfb=cheerio['load'](_0x1ecd1c['data']),_0x37738b=_0x4ad0f6["ewOps"](_0x42ecfb,".results-list-item a")['first']()["attr"](_0x4ad0f6["Zpkas"]);return _0x37738b?_0x37738b:_0x4ad0f6['ItkZJ'];}catch(_0x5451d0){return "Erreur : "+_0x5451d0["message"];}}async function ttdl(_0x46f313){const _0xf41fb8=_0x32e9ed,_0x450ef4={'orfmo':function(_0x22d83e,_0x52daff){return _0x22d83e<_0x52daff;},'OPthz':"https://ssstik.io/fr",'WmJpN':"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",'UpQCl':"fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",'cUJuD':"GoogleBot",'nVqIk':'set-cookie','XprRo':function(_0x24d161,_0x5ee078){return _0x24d161(_0x5ee078);},'dvjmr':'#token','BEArl':"value",'ipqBo':"https://ssstik.io/abc?url=dl",'rbBTy':function(_0x4ff0c3,_0x2106a7){return _0x4ff0c3(_0x2106a7);},'cADhL':"a.download_link.without_watermark",'pHYZK':"href",'LrnBV':function(_0x4b0c70,_0x1cc106){return _0x4b0c70(_0x1cc106);},'aewDe':"a.download_link.music",'nhKaS':function(_0x2bf6a7,_0x329e81){return _0x2bf6a7(_0x329e81);}};let _0x352326=0x0,_0x152524;while(_0x450ef4["orfmo"](_0x352326,0x5)){try{const _0x27448c=await axios["get"](_0x450ef4["OPthz"],{'headers':{'accept':_0x450ef4["WmJpN"],'accept-language':_0x450ef4["UpQCl"],'user-agent':_0x450ef4["cUJuD"]},'maxRedirects':0x5}),_0x22dd19=_0x27448c["headers"][_0x450ef4["nVqIk"]]||[],_0x7e752d=_0x22dd19['map'](_0x1bcb93=>cookie["parse"](_0x1bcb93))["reduce"]((_0x57606e,_0x4103f6)=>({..._0x57606e,..._0x4103f6}),{}),_0xf1ba57=cheerio['load'](_0x27448c["data"]),_0x40570a=_0x450ef4["XprRo"](_0xf1ba57,_0x450ef4['dvjmr'])['attr'](_0x450ef4["BEArl"]),_0x535cea=Object["entries"]({'__cfduid':_0x7e752d["__cfduid"]||'','PHPSESSID':_0x7e752d["PHPSESSID"]||''})["map"](([_0x2f8e83,_0x55dee3])=>cookie["serialize"](_0x2f8e83,_0x55dee3))["join"](';\x20'),{data:_0x274b8e}=await axios["post"](_0x450ef4['ipqBo'],new URLSearchParams({'id':_0x46f313,'locale':'fr','tt':_0x40570a}),{'headers':{'Content-Type':"application/x-www-form-urlencoded",'accept-language':_0x450ef4["UpQCl"],'cookie':_0x535cea,'User-Agent':_0x450ef4["cUJuD"]}}),_0x32d08b=cheerio["load"](_0x274b8e),_0x226651=_0x450ef4["rbBTy"](_0x32d08b,_0x450ef4['cADhL'])["attr"]("href")||_0x450ef4["rbBTy"](_0x32d08b,'a.slides_video')["attr"](_0x450ef4["pHYZK"])||null,_0x6243c=_0x450ef4["LrnBV"](_0x32d08b,_0x450ef4["aewDe"])["attr"]("href")||null,_0x1793f3=[];_0x450ef4["nhKaS"](_0x32d08b,"a.download_link.slide")["each"]((_0x55c912,_0x1c74c8)=>{const _0xb1a48d=_0xf41fb8,_0x51a2d4=_0x32d08b(_0x1c74c8)['attr']("href");if(_0x51a2d4)_0x1793f3["push"](_0x51a2d4);});const _0xa41f13={'noWatermark':_0x226651,'mp3':_0x6243c,'slides':_0x1793f3};return console["log"](_0xa41f13),_0xa41f13;}catch(_0x2b6e44){_0x152524=_0x2b6e44,_0x352326++;if(_0x450ef4['orfmo'](_0x352326,0x5))await new Promise(_0x4120d2=>setTimeout(_0x4120d2,0x3e8));}}throw new Error('Échec\x20après\x205\x20tentatives\x20:\x20'+_0x152524);}async function igdl(_0x536cc1,_0x24fa5a=0x5){const _0x4caae0=_0x32e9ed,_0x435015={'miRei':function(_0x1ba0c9,_0x3718fc){return _0x1ba0c9<_0x3718fc;},'djGoF':"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9",'IPUMa':"en-US,en;q=0.9,id;q=0.8",'lZwdZ':"GoogleBot",'SFIjk':"set-cookie",'FihFo':function(_0x10a33a,_0x11b09e){return _0x10a33a(_0x11b09e);},'nMokz':'value','hUcNU':'https://api.downloadgram.org/media','UHxFY':"application/x-www-form-urlencoded; charset=UTF-8",'JzoAE':function(_0x2d24cd,_0x102ccd){return _0x2d24cd(_0x102ccd);},'oIMyT':"video source",'mnNim':'src','SnZps':function(_0x4ff229,_0x55191a){return _0x4ff229>=_0x55191a;}};let _0x32c8a0=0x0;while(_0x435015["miRei"](_0x32c8a0,_0x24fa5a)){try{_0x32c8a0++;const _0x45f59c=await axios["get"]("https://downloadgram.org/",{'headers':{'accept':_0x435015['djGoF'],'accept-language':_0x435015["IPUMa"],'user-agent':_0x435015["lZwdZ"]},'maxRedirects':0x5}),_0x2e4509=_0x45f59c['headers'][_0x435015['SFIjk']]||[],_0x192169=_0x2e4509["map"](_0x18d5c1=>cookie["parse"](_0x18d5c1))['reduce']((_0x4c898a,_0x1fcbae)=>({..._0x4c898a,..._0x1fcbae}),{}),_0xe374e6=cheerio['load'](_0x45f59c["data"]),_0x3ed699=_0x435015['FihFo'](_0xe374e6,'#token')["attr"](_0x435015['nMokz']),_0x49283f=Object['entries']({'__cfduid':_0x192169['__cfduid']||'','PHPSESSID':_0x192169['PHPSESSID']||''})["map"](([_0x1c8dd0,_0x20545c])=>cookie["serialize"](_0x1c8dd0,_0x20545c))["join"](';\x20'),_0x3deddc=await axios["post"](_0x435015["hUcNU"],new URLSearchParams({'url':_0x536cc1,'v':'3','lang':'en'}),{'headers':{'Content-Type':_0x435015["UHxFY"],'User-Agent':_0x435015["lZwdZ"],'cookie':_0x49283f}}),_0x1fe4ce=cheerio["load"](_0x3deddc["data"]);let _0x5ec675=_0x435015["JzoAE"](_0x1fe4ce,_0x435015["oIMyT"])["attr"](_0x435015["mnNim"]);if(_0x5ec675)return _0x5ec675=_0x5ec675['replace'](/^\\\"|\\\"$/g,''),{'status':_0x3deddc["status"],'result':{'video':_0x5ec675}};else throw new Error("Lien de vidéo introuvable.");}catch(_0x48c048){if(_0x435015['SnZps'](_0x32c8a0,_0x24fa5a))throw _0x48c048;await new Promise(_0x3add28=>setTimeout(_0x3add28,0x7d0));}}}async function twitterdl(_0x549c10,_0x2f88a6=0x5){const _0x3a2c02=_0x32e9ed,_0x102683={'Npzvh':function(_0x166edd,_0x486dcb){return _0x166edd<_0x486dcb;},'jsvwG':'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.9','xItgt':"en-US,en;q=0.9,id;q=0.8",'XWsKP':function(_0x5e2e35,_0x4731b5){return _0x5e2e35(_0x4731b5);},'DzHjK':"video",'DYuGi':"src"};let _0x5aea2c=0x0;while(_0x102683['Npzvh'](_0x5aea2c,_0x2f88a6)){try{_0x5aea2c++;const _0x2e4b60=await axios['get']('https://twitsave.com/info?url='+_0x549c10,{'headers':{'accept':_0x102683["jsvwG"],'accept-language':_0x102683["xItgt"],'user-agent':"GoogleBot"}}),_0x1389d0=cheerio["load"](_0x2e4b60["data"]),_0x5340dd=_0x102683["XWsKP"](_0x1389d0,_0x102683["DzHjK"])["attr"](_0x102683['DYuGi']);if(_0x5340dd)return{'status':_0x2e4b60["status"],'result':{'video':_0x5340dd}};else throw new Error("Lien vidéo introuvable.");}catch(_0x403871){if(_0x5aea2c>=_0x2f88a6)throw _0x403871;await new Promise(_0xbf8426=>setTimeout(_0xbf8426,0x7d0));}}};async function apkdl(_0x4ec8f8,_0x1d5b2e=0x1){const _0xe564e0=_0x32e9ed,_0x55ee85={'GyYYj':"fr-FR,fr;q=0.9,en-US;q=0.8,en;q=0.7",'muHzv':"GoogleBot"},{data:_0x35cad9}=await axios["get"]("https://ws75.aptoide.com/api/7/apps/search",{'params':{'query':_0x4ec8f8,'limit':_0x1d5b2e},'headers':{'Accept':"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7",'Accept-Language':_0x55ee85["GyYYj"],'User-Agent':_0x55ee85["muHzv"]}}),_0x8e8668=_0x35cad9?.["datalist"]?.['list']||[];return _0x8e8668["map"](_0x7274dd=>({'name':_0x7274dd["name"],'icon':_0x7274dd['icon'],'size':formatSize(_0x7274dd['file']?.['filesize']),'dllink':_0x7274dd["file"]?.["path"],'package':_0x7274dd["package"],'lastup':_0x7274dd["updated"]||"N/A"}));}
module.exports = { fbdl, ttdl, igdl, twitterdl, ytdl, ytdlFetch, apkdl };
