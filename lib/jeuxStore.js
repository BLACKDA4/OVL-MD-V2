'use strict';

// Stockage persistant des jeux (RPG, quiz, mini-jeux) et sessions en mémoire.
// Le fichier JSON vit dans DataBase/ et résiste aux redémarrages du conteneur.
// (Sur Render sans disque persistant, il repart de zéro à chaque déploiement,
// comme la base SQLite de l'économie.)

const fs = require('fs');
const path = require('path');

const DATA_FILE = process.env.JEUX_DATA_FILE || path.join(__dirname, '..', 'DataBase', 'jeux_data.json');

function freshUser() {
  return {
    rpg: null,
    quiz: { points: 0, bonnes: 0, total: 0, serie: 0, meilleureSerie: 0, parCategorie: {} },
    wordle: { parties: 0, gagnees: 0, serie: 0, meilleureSerie: 0 },
    devine: { parties: 0, gagnees: 0, serie: 0, meilleureSerie: 0 },
    pfc: { victoires: 0, defaites: 0, nuls: 0, serie: 0, meilleureSerie: 0 },
    mastermind: { parties: 0, gagnees: 0, serie: 0, meilleureSerie: 0 },
    enigme: { resolues: 0, ratees: 0, serie: 0, meilleureSerie: 0 },
  };
}

let store = { version: 1, users: {} };
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      if (raw && raw.trim()) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.users && typeof parsed.users === 'object') {
          store = { version: 1, users: parsed.users };
        }
      }
    }
  } catch (e) {
    console.error('[JEUX] Lecture du stockage impossible :', String(e && e.message || e).slice(0, 160));
    store = { version: 1, users: {} };
  }
}

function save() {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('[JEUX] Sauvegarde impossible :', String(e && e.message || e).slice(0, 160));
  }
}

function normalizeUser(raw) {
  const base = freshUser();
  if (!raw || typeof raw !== 'object') return base;
  const out = { ...base, ...raw };
  for (const k of ['quiz', 'wordle', 'devine', 'pfc', 'mastermind', 'enigme']) {
    out[k] = { ...base[k], ...(raw[k] && typeof raw[k] === 'object' ? raw[k] : {}) };
    if (k === 'quiz') {
      out.quiz.parCategorie = { ...(raw.quiz && raw.quiz.parCategorie && typeof raw.quiz.parCategorie === 'object' ? raw.quiz.parCategorie : {}) };
    }
  }
  if (raw.rpg && typeof raw.rpg === 'object') out.rpg = raw.rpg;
  else out.rpg = null;
  return out;
}

function getUser(key) {
  load();
  const k = String(key || 'inconnu');
  if (!store.users[k]) store.users[k] = freshUser();
  return store.users[k];
}

function saveUser() {
  save();
}

function allUsers() {
  load();
  return store.users;
}

function resetUser(key) {
  load();
  store.users[String(key)] = freshUser();
  save();
}

// --- Sessions éphémères (combats, quiz, wordle, etc.) ----------------------
const sessions = new Map();

function sKey(type, key) {
  return `${type}:${String(key || '')}`;
}

function setSession(type, key, state, ttlMs) {
  const k = sKey(type, key);
  const ttl = Number(ttlMs) > 0 ? Number(ttlMs) : 15 * 60 * 1000;
  sessions.set(k, { ...state, _ts: Date.now(), _ttl: ttl });
  // Nettoyage paresseux pour éviter que la Map grossisse indéfiniment.
  if (sessions.size > 500) {
    const now = Date.now();
    for (const [sk, sv] of sessions) {
      if (now - sv._ts > (sv._ttl || 15 * 60 * 1000)) sessions.delete(sk);
    }
  }
  return sessions.get(k);
}

function getSession(type, key) {
  const k = sKey(type, key);
  const s = sessions.get(k);
  if (!s) return null;
  if (Date.now() - s._ts > (s._ttl || 15 * 60 * 1000)) {
    sessions.delete(k);
    return null;
  }
  return s;
}

function touchSession(type, key) {
  const s = getSession(type, key);
  if (s) s._ts = Date.now();
  return s;
}

function delSession(type, key) {
  sessions.delete(sKey(type, key));
}

function clearSessionsFor(key) {
  const suffix = `:${String(key || '')}`;
  for (const k of [...sessions.keys()]) {
    if (k.endsWith(suffix)) sessions.delete(k);
  }
}

// --- Utilitaires texte -----------------------------------------------------
function stripAccents(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normText(s) {
  return stripAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function argText(ctx) {
  if (!ctx) return '';
  if (Array.isArray(ctx.arg)) return ctx.arg.join(' ').trim();
  return String(ctx.arg == null ? '' : ctx.arg).trim();
}

function senderKey(ctx, jid) {
  const c = ctx || {};
  const raw = c.auteur_Message || c.sender || c.senderJid || c.participant || '';
  if (raw) return String(raw);
  const k = c.ms && c.ms.key;
  if (k) {
    if (k.participant) return String(k.participant);
    if (k.remoteJid) return String(k.remoteJid);
  }
  return String(jid || 'inconnu');
}

function prettyJid(key) {
  return String(key || '').replace(/@.*$/, '');
}

module.exports = {
  DATA_FILE,
  freshUser,
  getUser,
  saveUser,
  allUsers,
  resetUser,
  setSession,
  getSession,
  touchSession,
  delSession,
  clearSessionsFor,
  stripAccents,
  normText,
  argText,
  senderKey,
  prettyJid,
};
