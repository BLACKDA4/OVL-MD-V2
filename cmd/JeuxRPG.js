'use strict';

// RPG par chat : création de personnage, classes, niveaux, combat, donjons,
// équipement, boutique, quêtes journalières, duels et classement.
// État persistant dans DataBase/jeux_data.json (voir lib/jeuxStore.js).

const crypto = require('crypto');
const { ovlcmd } = require('../lib/ovlcmd');
const { CLASSES, ITEMS, ZONES, DONJONS, STAT_LABELS, STAT_ALIASES } = require('../lib/rpgData');
const {
  getUser, saveUser, allUsers, setSession, getSession, touchSession,
  delSession, clearSessionsFor, stripAccents, normText, argText, senderKey, prettyJid,
} = require('../lib/jeuxStore');

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
function rnd() { return crypto.randomInt(0, 1000000) / 1000000; }
function randInt(min, max) { return crypto.randomInt(min, max + 1); }
function pick(arr) { return arr[crypto.randomInt(0, arr.length)]; }
function norm(s) { return normText(s).replace(/\s+/g, ''); }
function today() { return new Date().toISOString().slice(0, 10); }
function fmt(n) { return Number(n || 0).toLocaleString('fr-FR'); }
function bar(cur, max, size = 10) {
  const m = Math.max(1, Number(max) || 1);
  const c = Math.max(0, Math.min(m, Number(cur) || 0));
  const filled = Math.round((c / m) * size);
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, size - filled));
}
function xpNeed(niveau) { return Math.round(50 + niveau * 40 + niveau * niveau * 10); }
function addXp(p, montant) {
  p.xp = Number(p.xp || 0) + Math.max(0, Math.round(Number(montant) || 0));
  const ups = [];
  let guard = 0;
  while (guard++ < 500) {
    const need = xpNeed(p.niveau);
    if (p.xp < need) break;
    p.xp -= need;
    p.niveau += 1;
    p.points = Number(p.points || 0) + 3;
    ups.push(p.niveau);
  }
  if (ups.length) {
    const s = calcStats(p);
    p.hp = s.hpMax;
    p.mp = s.mpMax;
  }
  return ups;
}

const CLASS_ALIASES = {
  guerrier: 'guerrier', warrior: 'guerrier', combattant: 'guerrier',
  mage: 'mage', magicien: 'mage', sorcier: 'mage', sorciere: 'mage',
  archer: 'archer', chasseur: 'archer',
  voleur: 'voleur', assassin: 'voleur', brigand: 'voleur',
  paladin: 'paladin', templier: 'paladin',
  pretre: 'pretre', soigneur: 'pretre', clerc: 'pretre', healer: 'pretre', eveque: 'pretre',
};
function findClass(tok) {
  const n = norm(tok);
  return CLASS_ALIASES[n] || null;
}

function itemByQuery(q) {
  const nq = normText(q);
  if (!nq) return null;
  if (ITEMS[nq]) return nq;
  const nq2 = nq.replace(/\s+/g, '_');
  if (ITEMS[nq2]) return nq2;
  for (const [id, it] of Object.entries(ITEMS)) {
    if (normText(id) === nq || normText(id).replace(/_/g, ' ') === nq) return id;
    if (normText(it.nom) === nq) return id;
  }
  for (const [id, it] of Object.entries(ITEMS)) {
    if (normText(it.nom).includes(nq) || normText(id).replace(/_/g, ' ').includes(nq)) return id;
  }
  return null;
}

function findZone(q) {
  const nq = normText(q);
  if (!nq) return null;
  for (const z of ZONES) {
    if (z.id === norm(nq) || normText(z.nom) === nq || normText(z.nom).includes(nq)) return z;
  }
  return null;
}

function findDungeon(q) {
  const nq = normText(q);
  if (!nq) return null;
  for (const d of DONJONS) {
    if (d.id === norm(nq) || normText(d.nom) === nq || normText(d.nom).includes(nq)) return d;
  }
  return null;
}

function rpgOf(user) {
  return user && user.rpg ? user.rpg : null;
}

function itemName(id) {
  const it = ITEMS[id];
  return it ? `${it.emoji} ${it.nom}` : String(id);
}

// ---------------------------------------------------------------------------
// Statistiques & inventaire
// ---------------------------------------------------------------------------
function calcStats(p) {
  const cls = CLASSES[p.classe] || CLASSES.guerrier;
  const lvl = Math.max(1, p.niveau || 1) - 1;
  const bonus = p.bonus || {};
  const force = cls.base.force + cls.growth.force * lvl + (bonus.force || 0);
  const intelligence = cls.base.intelligence + cls.growth.intelligence * lvl + (bonus.intelligence || 0);
  const agilite = cls.base.agilite + cls.growth.agilite * lvl + (bonus.agilite || 0);
  const endurance = cls.base.endurance + cls.growth.endurance * lvl + (bonus.endurance || 0);
  const gear = { atkPhys: 0, atkMag: 0, def: 0, hp: 0, mp: 0, crit: 0 };
  for (const slot of ['arme', 'armure', 'accessoire']) {
    const id = p.equip && p.equip[slot];
    const it = id && ITEMS[id];
    if (it && it.bonus) {
      for (const k of Object.keys(gear)) gear[k] += Number(it.bonus[k] || 0);
    }
  }
  const atkPhys = force * 2 + 2 + gear.atkPhys;
  const atkMag = intelligence * 2 + 2 + gear.atkMag;
  const def = Math.round(endurance * 1.4 + gear.def);
  const hpMax = 50 + endurance * 9 + (p.niveau || 1) * 6 + (cls.bonus.hp || 0) + gear.hp;
  const mpMax = 20 + intelligence * 4 + (p.niveau || 1) * 2 + (cls.bonus.mp || 0) + gear.mp;
  const crit = Math.min(50, 5 + agilite * 0.5 + gear.crit);
  return { force, intelligence, agilite, endurance, atkPhys, atkMag, def, hpMax, mpMax, crit, gear };
}

function clampVitals(p, stats) {
  const s = stats || calcStats(p);
  p.hp = Math.max(1, Math.min(s.hpMax, Math.round(Number(p.hp) || s.hpMax)));
  p.mp = Math.max(0, Math.min(s.mpMax, Math.round(Number(p.mp) || s.mpMax)));
}

function ownedCount(p, id) {
  return Number((p.inventaire && p.inventaire[id]) || 0);
}
function addItem(p, id, n = 1) {
  if (!ITEMS[id]) return;
  if (!p.inventaire) p.inventaire = {};
  p.inventaire[id] = ownedCount(p, id) + n;
  if (p.inventaire[id] <= 0) delete p.inventaire[id];
}
function equippedCount(p, id) {
  return ['arme', 'armure', 'accessoire'].filter((s) => p.equip && p.equip[s] === id).length;
}
function gearSummary(it) {
  const parts = [];
  if (it.bonus) {
    if (it.bonus.atkPhys) parts.push(`+${it.bonus.atkPhys} ATQ phys`);
    if (it.bonus.atkMag) parts.push(`+${it.bonus.atkMag} ATQ mag`);
    if (it.bonus.def) parts.push(`+${it.bonus.def} DEF`);
    if (it.bonus.hp) parts.push(`+${it.bonus.hp} PV`);
    if (it.bonus.mp) parts.push(`+${it.bonus.mp} MP`);
    if (it.bonus.crit) parts.push(`+${it.bonus.crit}% crit`);
  }
  if (it.effet) {
    if (it.effet.hp) parts.push(`+${it.effet.hp} PV`);
    if (it.effet.hpPct) parts.push('PV max');
    if (it.effet.mp) parts.push(`+${it.effet.mp} MP`);
    if (it.effet.mpPct) parts.push('MP max');
  }
  return parts.join(', ');
}

// ---------------------------------------------------------------------------
// Quêtes journalières
// ---------------------------------------------------------------------------
function ensureQuetes(p) {
  const d = today();
  if (!p.quetes || p.quetes.date !== d || !Array.isArray(p.quetes.taches)) {
    const lvl = p.niveau || 1;
    p.quetes = {
      date: d,
      taches: [
        { id: 'monstres', type: 'monstres', label: 'Vaincre 3 monstres', cible: 3, progres: 0, reclame: false, or: 40 + lvl * 12, xp: 30 + lvl * 10 },
        { id: 'sorts', type: 'sorts', label: 'Lancer 2 sorts', cible: 2, progres: 0, reclame: false, or: 35 + lvl * 10, xp: 25 + lvl * 8 },
        { id: 'donjons', type: 'donjons', label: 'Terminer 1 donjon', cible: 1, progres: 0, reclame: false, or: 80 + lvl * 20, xp: 60 + lvl * 15 },
      ],
    };
  }
  return p.quetes;
}

function applyQuestProgress(p, type, n = 1) {
  const out = [];
  const q = ensureQuetes(p);
  for (const t of q.taches) {
    if (t.type !== type || t.reclame) continue;
    t.progres = Math.min(t.cible, (t.progres || 0) + n);
    if (t.progres >= t.cible) {
      t.reclame = true;
      p.or = Number(p.or || 0) + t.or;
      const ups = addXp(p, t.xp);
      out.push(`📜 Quête accomplie : *${t.label}* → +${fmt(t.or)} or, +${fmt(t.xp)} XP`);
      if (ups.length) out.push(levelUpText(ups));
    }
  }
  const s = calcStats(p);
  clampVitals(p, s);
  return out;
}

function levelUpText(ups) {
  return `🎉 *Niveau ${ups[ups.length - 1]} !* +${ups.length * 3} point(s) de stat à répartir avec *.monter <force|intelligence|agilite|endurance>*. PV et MP restaurés.`;
}

// ---------------------------------------------------------------------------
// Création de personnage
// ---------------------------------------------------------------------------
function createCharacter(user, nom, classe) {
  const cls = CLASSES[classe];
  const p = {
    nom,
    classe,
    niveau: 1,
    xp: 0,
    points: 0,
    hp: 1,
    mp: 1,
    or: 100,
    bonus: { force: 0, intelligence: 0, agilite: 0, endurance: 0 },
    inventaire: { potion: 2 },
    equip: { arme: null, armure: null, accessoire: null },
    tuer: 0,
    morts: 0,
    donjons: 0,
    duelsGagnes: 0,
    duelsPerdus: 0,
    donjonDate: '',
    donjonEssais: 0,
    dernierRepos: 0,
    dernierEntrainement: 0,
    dernierDuel: 0,
    quetes: null,
    cree: Date.now(),
  };
  const s = calcStats(p);
  p.hp = s.hpMax;
  p.mp = s.mpMax;
  user.rpg = p;
  const skills = cls.skills.map((sk) => `• ${sk.nom} (${sk.mp} MP) — ${sk.desc}`).join('\n');
  return [
    `${cls.emoji} *${nom}, ${cls.nom}* vient de naître !`,
    cls.role,
    `❤️ PV : ${s.hpMax}  •  💧 MP : ${s.mpMax}  •  ⚔️ ATQ : ${s.atkPhys}  •  🔮 Magie : ${s.atkMag}  •  🛡️ DEF : ${s.def}`,
    `🎒 Débuts : 2 potions de soin et 100 or.`,
    `Compétences :\n${skills}`,
    `\n➡️ Lance-toi avec *.explorer*, consulte ta fiche avec *.perso* ou toutes les commandes avec *.rpg aide*.`,
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Ennemis & combat
// ---------------------------------------------------------------------------
function scaleEnemy(t, playerLevel, refLevel, boss = false) {
  const diff = Math.max(0, (playerLevel || 1) - (refLevel || 1));
  const hp = Math.round(t.hp * (1 + 0.15 * diff));
  const atk = Math.round(t.atk * (1 + 0.11 * diff));
  const def = Math.round(t.def * (1 + 0.09 * diff));
  const xp = Math.round(t.xp * (1 + 0.12 * diff) * (boss ? 1.25 : 1));
  const orMin = Math.round(t.or[0] * (1 + 0.1 * diff) * (boss ? 1.25 : 1));
  const orMax = Math.round(t.or[1] * (1 + 0.1 * diff) * (boss ? 1.25 : 1));
  return {
    nom: t.nom, emoji: t.emoji || '👾', hp, maxHp: hp, atk, def, xp,
    orMin, orMax: Math.max(orMin, orMax), boss: !!boss,
  };
}

function enemyBar(e) {
  return `${e.emoji} *${e.nom}*${e.boss ? ' (BOSS)' : ''}  ${bar(e.hp, e.maxHp)} ${Math.max(0, Math.round(e.hp))}/${e.maxHp} PV`;
}

function combatFooter(p, combat, stats) {
  const s = stats || calcStats(p);
  const lines = [];
  if (combat.maxWaves > 1) lines.push(`🏰 Vague ${combat.vague}/${combat.maxWaves}`);
  lines.push(enemyBar(combat.enemy));
  lines.push(`❤️ *${p.nom}* ${bar(p.hp, s.hpMax)} ${p.hp}/${s.hpMax} PV • 💧 ${p.mp}/${s.mpMax} MP`);
  lines.push(`➡️ .attaquer • .sort${p.niveau >= 8 ? ' [2]' : ''} • .soin • .fuir`);
  return lines.join('\n');
}

function enemyTurn(key, p, stats, combat) {
  const e = combat.enemy;
  const variance = 0.9 + rnd() * 0.2;
  const dmg = Math.max(1, Math.round(e.atk * variance - stats.def * 0.5));
  p.hp = Math.max(0, p.hp - dmg);
  const lines = [`${e.emoji} ${e.nom} riposte : -${dmg} PV`];
  if (p.hp <= 0) {
    const perte = Math.min(Number(p.or || 0), Math.max(1, Math.floor(Number(p.or || 0) * 0.1)));
    p.or = Math.max(0, Number(p.or || 0) - perte);
    p.morts = Number(p.morts || 0) + 1;
    p.hp = Math.max(1, Math.round(stats.hpMax * 0.3));
    p.mp = Math.round(stats.mpMax * 0.3);
    delSession('combat', key);
    lines.push(`💀 Tu succombes face à ${e.nom}... Tu perds ${fmt(perte)} or et te réveilles avec 30 % de tes PV/MP.`);
    return { text: lines.join('\n'), dead: true };
  }
  return { text: lines.join('\n'), dead: false };
}

function rollLoot(p, list, chance) {
  if (!Array.isArray(list) || !list.length) return null;
  if (rnd() > chance) return null;
  const id = pick(list);
  if (!ITEMS[id]) return null;
  addItem(p, id, 1);
  return id;
}

function resolveVictory(key, user, p, stats, combat) {
  const e = combat.enemy;
  const lvl = p.niveau;
  let xp = e.xp;
  let or = randInt(e.orMin, e.orMax);
  if (combat.type === 'donjon') or = Math.round(or * 1.15);
  p.or = Number(p.or || 0) + or;
  p.tuer = Number(p.tuer || 0) + 1;
  const lines = [`🏆 *Victoire !* ${e.emoji} ${e.nom} est vaincu.`, `✨ +${fmt(xp)} XP  •  💰 +${fmt(or)} or`];
  const ups = addXp(p, xp);
  if (ups.length) lines.push(levelUpText(ups));

  // Butin
  let lootId = null;
  if (combat.type === 'donjon') {
    const d = DONJONS.find((x) => x.id === combat.donjonId);
    const chance = e.boss ? 1 : 0.25;
    lootId = rollLoot(p, d ? d.butin : [], chance);
  } else {
    const z = ZONES.find((x) => x.id === combat.zoneId);
    lootId = rollLoot(p, z ? z.butin : [], 0.35);
  }
  if (lootId) lines.push(`🎁 Butin : ${itemName(lootId)} ×1`);

  // Quêtes : monstres
  const qMsgs = applyQuestProgress(p, 'monstres', 1);
  lines.push(...qMsgs);

  if (combat.type === 'donjon') {
    const d = DONJONS.find((x) => x.id === combat.donjonId);
    if (combat.vague < combat.maxWaves && d) {
      const idx = combat.vague; // prochaine vague (0-based)
      const tpl = d.vagues[idx];
      const next = scaleEnemy(tpl, p.niveau, d.niveauMin, !!tpl.boss);
      combat.vague += 1;
      combat.enemy = next;
      combat.tour = 0;
      const ns = calcStats(p);
      p.hp = Math.min(ns.hpMax, p.hp + Math.round(ns.hpMax * 0.25));
      p.mp = Math.min(ns.mpMax, p.mp + Math.round(ns.mpMax * 0.25));
      setSession('combat', key, combat, 20 * 60 * 1000);
      saveUser();
      lines.push('', `🏰 Vague ${combat.vague}/${combat.maxWaves} terminée ! Tu récupères 25 % de tes PV/MP.`, '', combatFooter(p, combat, ns));
      return { text: lines.join('\n'), ended: false };
    }
    // Donjon terminé
    delSession('combat', key);
    p.donjons = Number(p.donjons || 0) + 1;
    const bonusOr = 35 + lvl * 12;
    const bonusXp = 45 + lvl * 14;
    p.or = Number(p.or || 0) + bonusOr;
    lines.push('', `🏰 *Donjon terminé : ${d ? d.nom : combat.donjonNom} !*`, `🎁 Récompense de fin : +${fmt(bonusOr)} or, +${fmt(bonusXp)} XP`);
    const ups2 = addXp(p, bonusXp);
    if (ups2.length) lines.push(levelUpText(ups2));
    lines.push(...applyQuestProgress(p, 'donjons', 1));
    saveUser();
    return { text: lines.join('\n'), ended: true };
  }

  delSession('combat', key);
  saveUser();
  return { text: lines.join('\n'), ended: true };
}

// ---------------------------------------------------------------------------
// Résolution d'une action de combat (attaque / sort / objet)
// ---------------------------------------------------------------------------
function afterPlayerDamage(key, user, p, stats, combat, lines, questMsgs = []) {
  lines.push(...questMsgs);
  if (combat.enemy.hp <= 0) {
    const res = resolveVictory(key, user, p, stats, combat);
    return `${lines.join('\n')}\n\n${res.text}`;
  }
  const def = enemyTurn(key, p, stats, combat);
  lines.push(def.text);
  if (def.dead) {
    saveUser();
    return lines.join('\n');
  }
  saveUser();
  const ns = calcStats(p);
  lines.push('', combatFooter(p, combat, ns));
  return lines.join('\n');
}

function doPlayerAttack(key, user, p, combat, mode, skillIdx = 0) {
  const stats = calcStats(p);
  if (!combat || !combat.enemy) return '❌ Aucun combat en cours.';
  const e = combat.enemy;
  let lines = [];
  let base, mult = 1, critBonus = 0, healPct = 0, label = '';
  if (mode === 'sort') {
    const cls = CLASSES[p.classe] || CLASSES.guerrier;
    const sk = cls.skills[skillIdx];
    if (!sk) return '❌ Compétence inconnue.';
    if (sk.niveau && p.niveau < sk.niveau) return `🔒 *${sk.nom}* se débloque au niveau ${sk.niveau}.`;
    if (p.mp < sk.mp) return `💧 MP insuffisants pour *${sk.nom}* (${sk.mp} MP requis, tu as ${p.mp}).`;
    p.mp -= sk.mp;
    base = sk.type === 'mag' ? stats.atkMag : stats.atkPhys;
    mult = sk.mult;
    critBonus = sk.critBonus || 0;
    healPct = sk.healPct || 0;
    label = `✨ *${sk.nom}* !`;
  } else {
    base = stats.atkPhys;
    label = '⚔️ Tu attaques';
  }
  combat.tour = Number(combat.tour || 0) + 1;
  const variance = 0.9 + rnd() * 0.2;
  const isCrit = rnd() < Math.min(0.85, stats.crit / 100 + critBonus);
  const dmg = Math.max(1, Math.round(base * mult * variance * (isCrit ? 1.6 : 1) - e.def * 0.5));
  e.hp = Math.max(0, e.hp - dmg);
  lines.push(`${label} ${e.emoji} ${e.nom} : -${dmg} PV${isCrit ? ' 💥 critique !' : ''}`);
  if (healPct > 0) {
    const heal = Math.round(stats.hpMax * healPct);
    const before = p.hp;
    p.hp = Math.min(stats.hpMax, p.hp + heal);
    lines.push(`💚 Tu récupères ${p.hp - before} PV.`);
  }
  const questMsgs = mode === 'sort' ? applyQuestProgress(p, 'sorts', 1) : [];
  return afterPlayerDamage(key, user, p, stats, combat, lines, questMsgs);
}

// ---------------------------------------------------------------------------
// Objets consommables
// ---------------------------------------------------------------------------
function applyConsumable(p, id) {
  const it = ITEMS[id];
  if (!it || it.type !== 'consommable') return { ok: false, text: '❌ Cet objet ne se consomme pas.' };
  if (ownedCount(p, id) <= 0) return { ok: false, text: `❌ Tu n’as pas de ${it.nom}.` };
  const s = calcStats(p);
  const eff = it.effet || {};
  let hpGain = 0, mpGain = 0;
  if (eff.hp) hpGain += eff.hp;
  if (eff.hpPct) hpGain += Math.round(s.hpMax * eff.hpPct);
  if (eff.mp) mpGain += eff.mp;
  if (eff.mpPct) mpGain += Math.round(s.mpMax * eff.mpPct);
  const newHp = Math.min(s.hpMax, p.hp + hpGain);
  const newMp = Math.min(s.mpMax, p.mp + mpGain);
  if (newHp === p.hp && newMp === p.mp) {
    return { ok: false, text: '❤️ Tu es déjà au maximum, inutile de gaspiller un objet.' };
  }
  const realHp = newHp - p.hp;
  const realMp = newMp - p.mp;
  p.hp = newHp;
  p.mp = newMp;
  addItem(p, id, -1);
  const parts = [];
  if (realHp > 0) parts.push(`+${realHp} PV`);
  if (realMp > 0) parts.push(`+${realMp} MP`);
  return { ok: true, text: `${it.emoji} Tu utilises *${it.nom}* : ${parts.join(', ')}. (❤️ ${p.hp}/${s.hpMax} • 💧 ${p.mp}/${s.mpMax})` };
}

function bestPotion(p) {
  for (const id of ['potion', 'potion_majeure', 'elixir']) {
    if (ownedCount(p, id) > 0) return id;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Duels
// ---------------------------------------------------------------------------
async function resolveDuelTarget(ctx, jid, sock) {
  const txt = argText(ctx);
  let cand = null;
  let alt = null;
  const m = txt.match(/@(\d{6,})/);
  if (m) {
    cand = `${m[1]}@s.whatsapp.net`;
    alt = `${m[1]}@lid`;
  } else {
    const first = txt.split(/\s+/).filter(Boolean)[0] || '';
    if (/^\d{6,}$/.test(first)) {
      cand = `${first}@s.whatsapp.net`;
      alt = `${first}@lid`;
    } else if (ctx.auteur_Msg_Repondu) {
      cand = String(ctx.auteur_Msg_Repondu);
    } else if (ctx.msg_Repondu) {
      if (typeof ctx.msg_Repondu === 'string') cand = ctx.msg_Repondu;
      else {
        const mr = ctx.msg_Repondu;
        if (mr.sender) cand = String(mr.sender);
        else if (mr.participant) cand = String(mr.participant);
        else if (mr.key && mr.key.participant) cand = String(mr.key.participant);
        else if (mr.key && mr.key.remoteJid) cand = String(mr.key.remoteJid);
      }
    }
  }
  if (!cand) return null;
  if (typeof ctx.getJid === 'function') {
    for (const tryCand of [cand, alt].filter(Boolean)) {
      try {
        const resolved = await ctx.getJid(tryCand, jid, sock);
        if (resolved && typeof resolved === 'string') return resolved;
      } catch {}
    }
  }
  return cand;
}

function simulateDuel(p1, p2) {
  const s1 = calcStats(p1), s2 = calcStats(p2);
  let hp1 = s1.hpMax, hp2 = s2.hpMax;
  const atk1 = Math.max(s1.atkPhys, s1.atkMag);
  const atk2 = Math.max(s2.atkPhys, s2.atkMag);
  const first = s1.agilite >= s2.agilite ? 1 : 2;
  const log = [];
  let rounds = 0;
  let turn = first;
  while (hp1 > 0 && hp2 > 0 && rounds < 30) {
    rounds++;
    if (turn === 1) {
      const crit = rnd() < s1.crit / 100;
      const dmg = Math.max(1, Math.round(atk1 * (0.9 + rnd() * 0.2) * (crit ? 1.6 : 1) - s2.def * 0.5));
      hp2 = Math.max(0, hp2 - dmg);
      log.push(`⚔️ ${p1.nom} frappe ${p2.nom} : -${dmg} PV${crit ? ' 💥' : ''}`);
      turn = 2;
    } else {
      const crit = rnd() < s2.crit / 100;
      const dmg = Math.max(1, Math.round(atk2 * (0.9 + rnd() * 0.2) * (crit ? 1.6 : 1) - s1.def * 0.5));
      hp1 = Math.max(0, hp1 - dmg);
      log.push(`⚔️ ${p2.nom} frappe ${p1.nom} : -${dmg} PV${crit ? ' 💥' : ''}`);
      turn = 1;
    }
  }
  let winner = 0;
  if (hp1 <= 0 && hp2 > 0) winner = 2;
  else if (hp2 <= 0 && hp1 > 0) winner = 1;
  return { winner, hp1, hp2, rounds, log, s1, s2 };
}

// ---------------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------------
function profileText(p) {
  const cls = CLASSES[p.classe] || CLASSES.guerrier;
  const s = calcStats(p);
  clampVitals(p, s);
  const need = xpNeed(p.niveau);
  const eq = p.equip || {};
  const eqTxt = ['arme', 'armure', 'accessoire'].map((slot) => {
    const id = eq[slot];
    return `${slot === 'arme' ? '🗡️' : slot === 'armure' ? '🛡️' : '💍'} ${id && ITEMS[id] ? ITEMS[id].nom : '—'}`;
  }).join(' | ');
  const skills = cls.skills.map((sk) => {
    const lock = sk.niveau && p.niveau < sk.niveau;
    return `• ${lock ? '🔒' : '✨'} ${sk.nom} (${sk.mp} MP)${lock ? ` — niveau ${sk.niveau}` : ''}`;
  }).join('\n');
  return [
    `${cls.emoji} *${p.nom}* — ${cls.nom} • Niveau *${p.niveau}*`,
    `✨ XP : ${fmt(p.xp)}/${fmt(need)}  •  🎁 Points de stat : *${p.points || 0}*`,
    `❤️ PV : ${p.hp}/${s.hpMax}  •  💧 MP : ${p.mp}/${s.mpMax}  •  💰 Or : ${fmt(p.or)}`,
    `💪 Force ${s.force}  •  🧠 Intel ${s.intelligence}  •  🏃 Agilité ${s.agilite}  •  ❤️ Endurance ${s.endurance}`,
    `⚔️ ATQ phys. ${s.atkPhys}  •  🔮 ATQ mag. ${s.atkMag}  •  🛡️ DEF ${s.def}  •  🎯 Crit ${s.crit.toFixed(1)} %`,
    `🎽 Équipement : ${eqTxt}`,
    `Compétences :\n${skills}`,
    `📊 Monstres vaincus : ${p.tuer || 0} • Morts : ${p.morts || 0} • Donjons : ${p.donjons || 0} • Duels : ${p.duelsGagnes || 0} V / ${p.duelsPerdus || 0} D`,
  ].join('\n');
}

function hubText(p) {
  if (!p) {
    return [
      '🗡️ *RPG OVL — Bienvenue, aventurier !*',
      '',
      'Crée ton personnage avec :',
      '*.creer <nom> <classe>*',
      'Exemple : *.creer Akira mage*',
      '',
      `Classes disponibles (${Object.keys(CLASSES).length}) : ${Object.values(CLASSES).map((c) => `${c.emoji} ${c.nom}`).join(', ')}`,
      '',
      'Tape *.classes* pour voir leurs statistiques, ou *.rpg aide* pour toutes les commandes.',
    ].join('\n');
  }
  const cls = CLASSES[p.classe] || CLASSES.guerrier;
  const s = calcStats(p);
  return [
    `${cls.emoji} *${p.nom}* — ${cls.nom}, niveau ${p.niveau}`,
    `❤️ ${p.hp}/${s.hpMax} PV • 💧 ${p.mp}/${s.mpMax} MP • 💰 ${fmt(p.or)} or • ✨ ${fmt(p.xp)}/${fmt(xpNeed(p.niveau))} XP`,
    '',
    '⚔️ *.explorer* — partir à l’aventure (combat, trésor, piège)',
    '🏰 *.donjon* — donjon à vagues avec boss (3 essais/jour)',
    '⚔️ *.duel @membre* — défier un autre joueur',
    '🎽 *.perso* • *.inventaire* • *.boutique* • *.quetes*',
    '📈 *.monter <stat>* — dépenser tes points de stat',
    '📊 *.classement* — les meilleurs héros',
    '',
    'Tape *.rpg aide* pour la liste complète des commandes.',
  ].join('\n');
}

function helpText() {
  return [
    '📖 *RPG OVL — Commandes*',
    '',
    '🆕 *.creer <nom> <classe>* — créer ton héros (.classes pour la liste)',
    '🎽 *.perso* — fiche complète du personnage',
    '🎒 *.inventaire* — sac, or et équipement',
    '⚔️ *.explorer [zone]* — aventure : combat, trésor ou piège',
    '🏰 *.donjon [donjon|liste]* — donjon à vagues (3 essais/jour)',
    '🐉 *.duel @membre* — duel PvP automatique (récompense en or)',
    '🏋️ *.entrainer* — entraînement contre un mannequin (XP + or)',
    '😴 *.repos* — récupérer tous ses PV/MP (toutes les 3 min)',
    '🛒 *.boutique [catégorie]* — magasin (.acheter <id> [qté])',
    '💰 *.vendre <id> [qté]* — revendre un objet (40 % du prix)',
    '🧪 *.utiliser <objet>* ou *.soin* — utiliser un consommable',
    '🎽 *.equiper <objet|retirer>* — équiper/déséquiper une arme, armure, accessoire',
    '📈 *.monter <force|intelligence|agilite|endurance> [n]*',
    '📜 *.quetes* — quêtes journalières et récompenses',
    '📊 *.classement [quiz|duel|donjon]* — classements',
    '',
    'En combat : *.attaquer*, *.sort [2]*, *.soin*, *.fuir*',
    '⚠️ *.rpg supprimer confirmer* — efface ton personnage (irréversible).',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
async function actionHub(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  return ctx.repondre(hubText(rpgOf(user)));
}

async function actionAide(jid, sock, ctx) {
  return ctx.repondre(helpText());
}

async function actionClasses(jid, sock, ctx) {
  const lines = ['🎭 *Classes du RPG OVL*', ''];
  for (const [id, c] of Object.entries(CLASSES)) {
    const sk = c.skills.map((s) => `${s.nom} (${s.mp} MP)`).join(' • ');
    lines.push(`${c.emoji} *${c.nom}* (\`${id}\`) — ${c.role}`);
    lines.push(`   💪 ${c.base.force} • 🧠 ${c.base.intelligence} • 🏃 ${c.base.agilite} • ❤️ ${c.base.endurance} | ${sk}`);
  }
  lines.push('', 'Crée ton héros : *.creer <nom> <classe>* — ex. *.creer Lina pretre*');
  return ctx.repondre(lines.join('\n'));
}

async function actionCreer(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  if (rpgOf(user)) {
    return ctx.repondre(`⚠️ Tu as déjà un personnage : *${user.rpg.nom}* (niveau ${user.rpg.niveau}).\nUtilise *.perso* pour le voir ou *.rpg supprimer confirmer* pour recommencer.`);
  }
  const raw = argText(ctx).trim();
  if (!raw) {
    return ctx.repondre(`🗡️ Crée ton personnage : *.creer <nom> <classe>*\nExemple : *.creer Akira mage*\n\nClasses : ${Object.values(CLASSES).map((c) => `${c.emoji} ${c.nom} (\`${Object.keys(CLASSES).find((k) => CLASSES[k] === c)}\`)`).join(', ')}\nTape *.classes* pour les détails.`);
  }
  const parts = raw.split(/\s+/).filter(Boolean);
  let classe = null;
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    const c = findClass(last);
    if (c) { classe = c; parts.pop(); }
  }
  if (!classe) {
    // Peut-être ".creer mage" (nom seul = classe) ou classe au début
    if (parts.length === 1 && findClass(parts[0])) {
      return ctx.repondre('🗡️ Choisis aussi un nom : *.creer <nom> <classe>* — ex. *.creer Akira mage*');
    }
    const first = findClass(parts[0]);
    if (first && parts.length >= 2) { classe = first; parts.shift(); }
  }
  if (!classe) {
    return ctx.repondre(`❌ Classe inconnue. Choisis parmi : ${Object.keys(CLASSES).join(', ')}.\nExemple : *.creer Akira mage*`);
  }
  const nom = parts.join(' ').replace(/\s+/g, ' ').trim();
  if (nom.length < 2 || nom.length > 18) {
    return ctx.repondre('❌ Le nom doit contenir entre 2 et 18 caractères. Exemple : *.creer Akira mage*');
  }
  if (!/^[\p{L}\p{N} _'-]+$/u.test(nom)) {
    return ctx.repondre('❌ Le nom ne peut contenir que des lettres, chiffres, espaces, tirets et apostrophes.');
  }
  const text = createCharacter(user, nom, classe);
  saveUser();
  return ctx.repondre(text);
}

async function actionPerso(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Tu n’as pas encore de personnage. Crée-le avec *.creer <nom> <classe>* (ex. *.creer Akira mage*).');
  const text = profileText(p);
  saveUser();
  return ctx.repondre(text);
}

async function actionExplorer(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const active = getSession('combat', key);
  if (active) {
    const s = calcStats(p);
    return ctx.repondre(`⚠️ Tu es déjà en combat !\n\n${combatFooter(p, active, s)}`);
  }
  clampVitals(p, calcStats(p));
  const q = argText(ctx).trim();
  let zone;
  if (q) {
    zone = findZone(q);
    if (!zone) {
      return ctx.repondre(`🌍 Zone inconnue. Zones : ${ZONES.map((z) => `\`${z.id}\` (niv. ${z.niveauMin}+)`).join(', ')}.\nExemple : *.explorer foret*`);
    }
    if (p.niveau < zone.niveauMin) {
      return ctx.repondre(`🔒 *${zone.nom}* est réservée au niveau ${zone.niveauMin} (tu es niveau ${p.niveau}).`);
    }
  } else {
    const unlocked = ZONES.filter((z) => z.niveauMin <= p.niveau);
    zone = unlocked[unlocked.length - 1];
  }
  const roll = crypto.randomInt(0, 100);
  const stats = calcStats(p);
  if (roll < 72) {
    const tpl = pick(zone.ennemis);
    const enemy = scaleEnemy(tpl, p.niveau, zone.niveauMin, false);
    const combat = { type: 'explore', zoneId: zone.id, zoneNom: zone.nom, enemy, tour: 0, vague: 1, maxWaves: 1 };
    setSession('combat', key, combat, 20 * 60 * 1000);
    saveUser();
    return ctx.repondre([
      `${zone.emoji} *${zone.nom}* — ${zone.description}`,
      `Un ennemi surgit : ${enemy.emoji} *${enemy.nom}* !`,
      '',
      combatFooter(p, combat, stats),
    ].join('\n'));
  }
  if (roll < 87) {
    const or = randInt(10, 25) + p.niveau * 3;
    p.or = Number(p.or || 0) + or;
    const xp = 5 + p.niveau * 2;
    const ups = addXp(p, xp);
    const lines = [`${zone.emoji} *${zone.nom}*`, `💎 Tu trouves un petit trésor : +${fmt(or)} or, +${fmt(xp)} XP.`];
    if (rnd() < 0.4) { addItem(p, 'potion', 1); lines.push('🎁 Tu ramasses aussi une Potion de soin.'); }
    if (ups.length) lines.push(levelUpText(ups));
    clampVitals(p, calcStats(p));
    saveUser();
    return ctx.repondre(lines.join('\n'));
  }
  const dmg = Math.max(2, Math.round(stats.hpMax * (0.08 + rnd() * 0.07)));
  p.hp = Math.max(1, p.hp - dmg);
  saveUser();
  return ctx.repondre(`${zone.emoji} *${zone.nom}*\n🪤 Un piège se déclenche ! Tu perds ${dmg} PV (❤️ ${p.hp}/${stats.hpMax}).\nRepose-toi avec *.repos* ou soigne-toi avec *.soin*.`);
}

async function actionEntrainer(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  if (getSession('combat', key)) return ctx.repondre('⚔️ Termine ton combat en cours avant de t’entraîner.');
  const cd = 30 * 1000;
  const rest = cd - (Date.now() - Number(p.dernierEntrainement || 0));
  if (rest > 0) return ctx.repondre(`⏳ Repose-toi un peu avant de retenter l’entraînement (${Math.ceil(rest / 1000)} s).`);
  p.dernierEntrainement = Date.now();
  const s = calcStats(p);
  const xp = 14 + p.niveau * 6;
  const or = 5 + p.niveau * 2;
  p.or = Number(p.or || 0) + or;
  const ups = addXp(p, xp);
  const lines = [
    '🏋️ *Entraînement au mannequin*',
    `Tu enchaînes les coups : -${Math.round(s.atkPhys * 1.1)} PV au mannequin, puis -${Math.round(s.atkMag)} PV d’un sort d’entraînement.`,
    `✨ +${fmt(xp)} XP  •  💰 +${fmt(or)} or`,
  ];
  if (rnd() < 0.2) { addItem(p, 'potion', 1); lines.push('🎁 Une Potion de soin tombe du mannequin !'); }
  if (ups.length) lines.push(levelUpText(ups));
  clampVitals(p, calcStats(p));
  saveUser();
  return ctx.repondre(lines.join('\n'));
}

async function actionRepos(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  if (getSession('combat', key)) return ctx.repondre('⚔️ Impossible de se reposer en plein combat !');
  const s = calcStats(p);
  clampVitals(p, s);
  if (p.hp >= s.hpMax && p.mp >= s.mpMax) {
    return ctx.repondre(`❤️ Tu es déjà au maximum : ${p.hp}/${s.hpMax} PV et ${p.mp}/${s.mpMax} MP.`);
  }
  const cd = 3 * 60 * 1000;
  const rest = cd - (Date.now() - Number(p.dernierRepos || 0));
  if (rest > 0) {
    return ctx.repondre(`⏳ Tu dois attendre encore ${Math.ceil(rest / 1000)} s avant de te reposer (ou utilise *.soin*).`);
  }
  p.hp = s.hpMax;
  p.mp = s.mpMax;
  p.dernierRepos = Date.now();
  saveUser();
  return ctx.repondre(`😴 Tu te reposes près du feu...\n❤️ PV : ${p.hp}/${s.hpMax} • 💧 MP : ${p.mp}/${s.mpMax} — au maximum !`);
}

async function actionInventaire(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const inv = p.inventaire || {};
  const ids = Object.keys(inv).filter((id) => inv[id] > 0 && ITEMS[id]);
  const eq = p.equip || {};
  const lines = [`🎒 *Inventaire de ${p.nom}* — 💰 ${fmt(p.or)} or`, ''];
  lines.push('🎽 *Équipement*');
  for (const slot of ['arme', 'armure', 'accessoire']) {
    const id = eq[slot];
    const it = id && ITEMS[id];
    lines.push(`• ${slot} : ${it ? `${it.emoji} ${it.nom} (${gearSummary(it) || '—'})` : '—'}`);
  }
  lines.push('', '🎒 *Objets*');
  if (!ids.length) lines.push('(vide)');
  for (const id of ids) {
    const it = ITEMS[id];
    const eqN = equippedCount(p, id);
    lines.push(`${it.emoji} \`${id}\` ×${inv[id]} — ${it.nom}${eqN ? ' *(équipé)*' : ''}${it.type === 'consommable' ? ` (${gearSummary(it)})` : ''}`);
  }
  lines.push('', '➡️ *.equiper <objet>* • *.utiliser <objet>* • *.vendre <objet> [qté]*');
  return ctx.repondre(lines.join('\n'));
}

async function actionEquiper(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const raw = argText(ctx).trim();
  if (!p.equip) p.equip = { arme: null, armure: null, accessoire: null };
  if (!raw) {
    const s = calcStats(p);
    const eqTxt = ['arme', 'armure', 'accessoire'].map((slot) => `${slot}: ${(p.equip[slot] && ITEMS[p.equip[slot]]) ? ITEMS[p.equip[slot]].nom : '—'}`).join(' | ');
    const gear = Object.keys(p.inventaire || {}).filter((id) => ITEMS[id] && ['arme', 'armure', 'accessoire'].includes(ITEMS[id].type));
    return ctx.repondre(`🎽 Équipement actuel : ${eqTxt}\nStats : ⚔️ ${s.atkPhys} | 🔮 ${s.atkMag} | 🛡️ ${s.def} | ❤️ ${s.hpMax}\n\nObjets équipables : ${gear.length ? gear.map((id) => `\`${id}\``).join(', ') : 'aucun'}\nUsage : *.equiper <id>* ou *.equiper retirer [arme|armure|accessoire]*`);
  }
  const rn = normText(raw);
  if (['retirer', 'enlever', 'aucun', 'deséquiper', 'desequiper', 'off'].includes(rn.split(/\s+/)[0])) {
    const slotArg = rn.split(/\s+/)[1] || '';
    const slots = ['arme', 'armure', 'accessoire'];
    if (slotArg) {
      const slot = slots.find((s) => slotArg === s || slotArg.startsWith(s));
      if (!slot) return ctx.repondre('❌ Précise le slot : *.equiper retirer arme|armure|accessoire*');
      if (!p.equip[slot]) return ctx.repondre(`Rien n’est équipé dans le slot ${slot}.`);
      p.equip[slot] = null;
    } else {
      for (const slot of slots) p.equip[slot] = null;
    }
    const ns = calcStats(p);
    clampVitals(p, ns);
    saveUser();
    return ctx.repondre(`🎽 Équipement retiré. Nouvelles stats : ⚔️ ${ns.atkPhys} | 🔮 ${ns.atkMag} | 🛡️ ${ns.def} | ❤️ ${ns.hpMax} PV.`);
  }
  const id = itemByQuery(raw);
  if (!id) return ctx.repondre(`❌ Objet inconnu : *${raw}*. Voici tes objets : ${Object.keys(p.inventaire || {}).filter((x) => ITEMS[x]).join(', ') || 'aucun'}.`);
  const it = ITEMS[id];
  if (it.type === 'consommable') return ctx.repondre(`❌ ${it.nom} est un consommable : utilise *.utiliser ${id}*.`);
  if (ownedCount(p, id) <= 0) return ctx.repondre(`❌ Tu ne possèdes pas ${it.nom}. Achète-le à la boutique (*.boutique*).`);
  if (Array.isArray(it.classes) && it.classes.length && !it.classes.includes(p.classe)) {
    return ctx.repondre(`❌ ${it.nom} ne peut être équipé que par : ${it.classes.map((c) => CLASSES[c].nom).join(', ')}.`);
  }
  const slot = it.slot || it.type;
  const before = calcStats(p);
  p.equip[slot] = id;
  const after = calcStats(p);
  p.hp = Math.min(after.hpMax, p.hp + Math.max(0, after.hpMax - before.hpMax));
  p.mp = Math.min(after.mpMax, p.mp + Math.max(0, after.mpMax - before.mpMax));
  saveUser();
  return ctx.repondre(`✅ ${it.emoji} *${it.nom}* équipé (${slot}). ${gearSummary(it) ? `Bonus : ${gearSummary(it)}.` : ''}\n⚔️ ${after.atkPhys} | 🔮 ${after.atkMag} | 🛡️ ${after.def} | ❤️ ${after.hpMax} PV | 🎯 ${after.crit.toFixed(1)} % crit`);
}

async function actionBoutique(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const raw = normText(argText(ctx));
  const filters = {
    arme: ['arme', 'armes', 'weapon', 'weapons'],
    armure: ['armure', 'armures', 'defense'],
    accessoire: ['accessoire', 'accessoires', 'bijou', 'bijoux'],
    consommable: ['consommable', 'consommables', 'potion', 'potions', 'soin', 'soins', 'objet', 'objets'],
  };
  let wantedType = null;
  if (raw) {
    for (const [type, names] of Object.entries(filters)) {
      if (names.includes(raw)) { wantedType = type; break; }
    }
    if (!wantedType) return ctx.repondre('🛒 Catégories : *.boutique armes*, *.boutique armures*, *.boutique accessoires*, *.boutique consommables*.');
  }
  const typeLabels = { consommable: '🧪 Consommables', arme: '🗡️ Armes', armure: '🛡️ Armures', accessoire: '💍 Accessoires' };
  const lines = [`🛒 *Boutique* — 💰 ${fmt(p.or)} or (niveau ${p.niveau})`];
  for (const type of ['consommable', 'arme', 'armure', 'accessoire']) {
    if (wantedType && wantedType !== type) continue;
    const ids = Object.keys(ITEMS).filter((id) => ITEMS[id].type === type);
    if (!ids.length) continue;
    lines.push('', `*${typeLabels[type]}*`);
    for (const id of ids) {
      const it = ITEMS[id];
      const locked = p.niveau < (it.niveau || 1);
      const clsTxt = Array.isArray(it.classes) && it.classes.length ? ` [${it.classes.map((c) => CLASSES[c].nom).join('/')}]` : '';
      lines.push(`${it.emoji} \`${id}\` — ${it.nom}${locked ? ` 🔒 niv. ${it.niveau}` : ''}${clsTxt} — *${fmt(it.prix)} or* — ${gearSummary(it) || it.desc}`);
    }
  }
  lines.push('', '➡️ *.acheter <id> [quantité]* — ex. *.acheter potion 3*', '➡️ *.vendre <id> [quantité]* — revente à 40 % du prix');
  return ctx.repondre(lines.join('\n'));
}

function parseItemQty(raw) {
  const parts = String(raw || '').trim().split(/\s+/).filter(Boolean);
  let qty = 1;
  if (parts.length > 1 && /^\d+$/.test(parts[parts.length - 1])) {
    qty = Math.min(99, Math.max(1, parseInt(parts.pop(), 10)));
  }
  return { q: parts.join(' '), qty };
}

async function actionAcheter(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const { q, qty } = parseItemQty(argText(ctx));
  if (!q) return ctx.repondre('🛒 Usage : *.acheter <id> [quantité]* — ex. *.acheter potion 3* (voir *.boutique*).');
  const id = itemByQuery(q);
  if (!id) return ctx.repondre(`❌ Objet introuvable : *${q}*. Tape *.boutique* pour voir les identifiants.`);
  const it = ITEMS[id];
  if (p.niveau < (it.niveau || 1)) {
    return ctx.repondre(`🔒 *${it.nom}* nécessite le niveau ${it.niveau} (tu es niveau ${p.niveau}).`);
  }
  const total = it.prix * qty;
  if (Number(p.or || 0) < total) {
    return ctx.repondre(`💸 Il te faut ${fmt(total)} or pour ${qty} × ${it.nom}, tu n’en as que ${fmt(p.or)}.`);
  }
  p.or = Number(p.or || 0) - total;
  addItem(p, id, qty);
  saveUser();
  return ctx.repondre(`✅ Achat : ${it.emoji} *${it.nom}* ×${qty} pour ${fmt(total)} or.\n💰 Or restant : ${fmt(p.or)} — voir *.inventaire*.`);
}

async function actionVendre(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const { q, qty } = parseItemQty(argText(ctx));
  if (!q) return ctx.repondre('💰 Usage : *.vendre <id> [quantité]* — ex. *.vendre potion 2*');
  const id = itemByQuery(q);
  if (!id) return ctx.repondre(`❌ Objet introuvable : *${q}*.`);
  const it = ITEMS[id];
  const owned = ownedCount(p, id);
  const equipped = equippedCount(p, id);
  const dispo = owned - equipped;
  if (dispo <= 0) {
    return ctx.repondre(equipped > 0
      ? `❌ ${it.nom} est équipé et tu n’as pas de copie en rab. Déséquipe-le avec *.equiper retirer* avant de le vendre.`
      : `❌ Tu ne possèdes pas ${it.nom}.`);
  }
  const n = Math.min(qty, dispo);
  const gain = Math.floor(it.prix * 0.4) * n;
  addItem(p, id, -n);
  p.or = Number(p.or || 0) + gain;
  saveUser();
  return ctx.repondre(`💰 Vente : ${it.emoji} *${it.nom}* ×${n} pour ${fmt(gain)} or.\n💰 Or total : ${fmt(p.or)}.`);
}

async function actionUtiliser(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const raw = argText(ctx).trim();
  if (!raw) {
    const owned = Object.keys(p.inventaire || {}).filter((id) => ITEMS[id] && ITEMS[id].type === 'consommable' && p.inventaire[id] > 0);
    return ctx.repondre(`🧪 Consommables disponibles : ${owned.length ? owned.map((id) => `\`${id}\` ×${p.inventaire[id]}`).join(', ') : 'aucun'}.\nUsage : *.utiliser <objet>* — ex. *.utiliser potion*`);
  }
  const id = itemByQuery(raw);
  if (!id) return ctx.repondre(`❌ Objet inconnu : *${raw}*.`);
  const it = ITEMS[id];
  if (it.type !== 'consommable') {
    return ctx.repondre(`❌ ${it.nom} ne se consomme pas. Utilise *.equiper ${id}* pour l’équiper.`);
  }
  const combat = getSession('combat', key);
  const res = applyConsumable(p, id);
  if (!res.ok) return ctx.repondre(res.text);
  if (combat) {
    const stats = calcStats(p);
    const lines = [res.text];
    const def = enemyTurn(key, p, stats, combat);
    lines.push(def.text);
    if (!def.dead) {
      saveUser();
      const ns = calcStats(p);
      lines.push('', combatFooter(p, combat, ns));
    } else {
      saveUser();
    }
    return ctx.repondre(lines.join('\n'));
  }
  saveUser();
  return ctx.repondre(res.text);
}

async function actionSoin(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const id = bestPotion(p);
  if (!id) return ctx.repondre('🧪 Tu n’as aucune potion de soin ! Achète-en à la boutique (*.boutique consommables*).');
  const combat = getSession('combat', key);
  const res = applyConsumable(p, id);
  if (!res.ok) return ctx.repondre(res.text);
  if (combat) {
    const stats = calcStats(p);
    const lines = [res.text];
    const def = enemyTurn(key, p, stats, combat);
    lines.push(def.text);
    if (!def.dead) {
      saveUser();
      const ns = calcStats(p);
      lines.push('', combatFooter(p, combat, ns));
    } else {
      saveUser();
    }
    return ctx.repondre(lines.join('\n'));
  }
  saveUser();
  return ctx.repondre(res.text);
}

async function actionMonter(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const parts = argText(ctx).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) {
    return ctx.repondre(`📈 Points disponibles : *${p.points || 0}*\nUsage : *.monter <force|intelligence|agilite|endurance> [points]*\nExemple : *.monter force 2*`);
  }
  const stat = STAT_ALIASES[normText(parts[0])] || STAT_ALIASES[normText(parts[0]).replace(/\s+/g, '')];
  if (!stat) return ctx.repondre('❌ Stat inconnue. Choisis : *force*, *intelligence*, *agilite* ou *endurance*.');
  if ((p.points || 0) <= 0) return ctx.repondre('🎁 Tu n’as aucun point de stat disponible. Monte de niveau en combattant pour en gagner 3 par niveau.');
  let n = 1;
  if (parts[1] && /^\d+$/.test(parts[1])) n = Math.max(1, parseInt(parts[1], 10));
  n = Math.min(n, p.points);
  if (!p.bonus) p.bonus = { force: 0, intelligence: 0, agilite: 0, endurance: 0 };
  const before = calcStats(p);
  p.bonus[stat] = Number(p.bonus[stat] || 0) + n;
  p.points -= n;
  const after = calcStats(p);
  p.hp = Math.min(after.hpMax, p.hp + Math.max(0, after.hpMax - before.hpMax));
  p.mp = Math.min(after.mpMax, p.mp + Math.max(0, after.mpMax - before.mpMax));
  saveUser();
  return ctx.repondre(`📈 +${n} ${STAT_LABELS[stat]} !\n❤️ PV ${p.hp}/${after.hpMax} • ⚔️ ${after.atkPhys} • 🔮 ${after.atkMag} • 🛡️ ${after.def} • 🎯 ${after.crit.toFixed(1)} %\n🎁 Points restants : ${p.points}`);
}

async function actionQuetes(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const q = ensureQuetes(p);
  saveUser();
  const lines = [`📜 *Quêtes du jour* (${q.date})`, ''];
  for (const t of q.taches) {
    const done = t.progres >= t.cible;
    lines.push(`${t.reclame ? '✅' : done ? '🎁' : '⏳'} *${t.label}* — ${t.progres}/${t.cible}`);
    lines.push(`   Récompense : +${fmt(t.or)} or, +${fmt(t.xp)} XP`);
  }
  lines.push('', 'Les quêtes se réinitialisent chaque jour et se valident automatiquement.');
  return ctx.repondre(lines.join('\n'));
}

function donjonListText(p) {
  const lines = ['🏰 *Donjons disponibles* (3 essais par jour, réinitialisés chaque jour)', ''];
  for (const d of DONJONS) {
    const ok = p.niveau >= d.niveauMin;
    lines.push(`${d.emoji} *${d.nom}* (\`${d.id}\`) — ${ok ? `niv. ${d.niveauMin}+ ✅` : `🔒 niv. ${d.niveauMin}`} — ${d.vagues.length} vagues + boss`);
    lines.push(`   ${d.description}`);
  }
  lines.push('', `Essais aujourd’hui : ${p.donjonDate === today() ? (p.donjonEssais || 0) : 0}/3`);
  lines.push('Usage : *.donjon* (donjon le plus élevé accessible) ou *.donjon grotte*');
  return lines.join('\n');
}

async function actionDonjon(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const raw = normText(argText(ctx));
  if (['liste', 'list', 'aide'].includes(raw)) return ctx.repondre(donjonListText(p));
  const active = getSession('combat', key);
  if (active) {
    if (['stop', 'abandonner', 'fuir'].includes(raw) && active.type === 'donjon') {
      delSession('combat', key);
      return ctx.repondre('🏰 Tu abandonnes le donjon. Les essais déjà utilisés ne sont pas rendus.');
    }
    const s = calcStats(p);
    return ctx.repondre(`⚔️ Tu es déjà en combat ! Termine-le d’abord.\n\n${combatFooter(p, active, s)}`);
  }
  const d0 = today();
  if (p.donjonDate !== d0) { p.donjonDate = d0; p.donjonEssais = 0; }
  if (p.niveau < 2) return ctx.repondre('🔒 Les donjons sont accessibles à partir du niveau 2.');
  let donjon;
  if (raw) {
    donjon = findDungeon(raw);
    if (!donjon) return ctx.repondre(`❌ Donjon inconnu. Tape *.donjon liste* pour les voir.`);
    if (p.niveau < donjon.niveauMin) return ctx.repondre(`🔒 *${donjon.nom}* est réservé au niveau ${donjon.niveauMin} (tu es niveau ${p.niveau}).`);
  } else {
    const unlocked = DONJONS.filter((d) => d.niveauMin <= p.niveau);
    if (!unlocked.length) return ctx.repondre('🔒 Aucun donjon accessible pour l’instant.');
    donjon = unlocked[unlocked.length - 1];
  }
  if ((p.donjonEssais || 0) >= 3) {
    return ctx.repondre(`⏳ Tu as utilisé tes 3 essais de donjon aujourd’hui. Reviens demain !`);
  }
  clampVitals(p, calcStats(p));
  p.donjonEssais = (p.donjonEssais || 0) + 1;
  const tpl = donjon.vagues[0];
  const enemy = scaleEnemy(tpl, p.niveau, donjon.niveauMin, !!tpl.boss);
  const combat = {
    type: 'donjon', donjonId: donjon.id, donjonNom: donjon.nom,
    vague: 1, maxWaves: donjon.vagues.length, enemy, tour: 0,
  };
  setSession('combat', key, combat, 20 * 60 * 1000);
  saveUser();
  const stats = calcStats(p);
  return ctx.repondre([
    `${donjon.emoji} *${donjon.nom}* — ${donjon.description}`,
    `Essai ${p.donjonEssais}/3 • ${donjon.vagues.length} vagues dont un boss !`,
    `Vague 1/${donjon.vagues.length} : ${enemy.emoji} *${enemy.nom}* apparaît !`,
    '',
    combatFooter(p, combat, stats),
  ].join('\n'));
}

async function actionDuel(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  if (getSession('combat', key)) return ctx.repondre('⚔️ Termine ton combat en cours avant de défier quelqu’un.');
  const targetKey = await resolveDuelTarget(ctx, jid, sock);
  if (!targetKey) return ctx.repondre('🐉 Usage : *.duel @membre* (ou réponds à son message avec *.duel*).');
  if (String(targetKey) === String(key)) return ctx.repondre('😄 Tu ne peux pas te défier toi-même !');
  const targetUser = getUser(targetKey);
  const p2 = rpgOf(targetUser);
  if (!p2) return ctx.repondre('❌ Ce joueur n’a pas encore de personnage RPG. Il doit d’abord faire *.creer <nom> <classe>*.');
  const cd = 3 * 60 * 1000;
  const rest = cd - (Date.now() - Number(p.dernierDuel || 0));
  if (rest > 0) return ctx.repondre(`⏳ Attends encore ${Math.ceil(rest / 1000)} s avant un nouveau duel.`);
  p.dernierDuel = Date.now();
  clampVitals(p, calcStats(p));
  clampVitals(p2, calcStats(p2));
  const res = simulateDuel(p, p2);
  const lines = [`⚔️ *Duel : ${p.nom} vs ${p2.nom}*`, ''];
  lines.push(...res.log.slice(-8));
  if (res.log.length > 8) lines.unshift(`(${res.log.length - 8} échanges précédents omis)`);
  lines.push('');
  if (res.winner === 0) {
    p.xp += 5; p2.xp += 5;
    lines.push('🤝 Match nul ! +5 XP pour chacun.');
    saveUser();
    return ctx.repondre(lines.join('\n'));
  }
  const win = res.winner === 1 ? p : p2;
  const lose = res.winner === 1 ? p2 : p;
  const winUser = res.winner === 1 ? user : targetUser;
  const loseUser = res.winner === 1 ? targetUser : user;
  const mise = Math.min(150, Math.max(5, Math.floor(Number(lose.or || 0) * 0.1)));
  const orGain = Math.min(mise, Number(lose.or || 0));
  lose.or = Math.max(0, Number(lose.or || 0) - orGain);
  win.or = Number(win.or || 0) + orGain;
  win.duelsGagnes = Number(win.duelsGagnes || 0) + 1;
  lose.duelsPerdus = Number(lose.duelsPerdus || 0) + 1;
  const xpWin = 25 + 6 * (lose.niveau || 1);
  const xpLose = 8 + 2 * (win.niveau || 1);
  lines.push(`🏆 *${win.nom}* remporte le duel !`);
  lines.push(`💰 +${fmt(orGain)} or pour ${win.nom} • ✨ +${fmt(xpWin)} XP`);
  lines.push(`✨ +${fmt(xpLose)} XP pour ${lose.nom}`);
  const upsW = addXp(win, xpWin);
  if (upsW.length) lines.push(`🎉 ${win.nom} passe niveau ${win.niveau} !`);
  const upsL = addXp(lose, xpLose);
  if (upsL.length) lines.push(`🎉 ${lose.nom} passe niveau ${lose.niveau} !`);
  clampVitals(win, calcStats(win));
  clampVitals(lose, calcStats(lose));
  saveUser();
  return ctx.repondre(lines.join('\n'));
}

async function actionClassement(jid, sock, ctx) {
  const raw = normText(argText(ctx));
  const mode = ['quiz', 'duel', 'duels', 'donjon', 'donjons', 'or'].includes(raw)
    ? (raw === 'duels' ? 'duel' : raw === 'donjons' ? 'donjon' : raw)
    : 'rpg';
  const users = allUsers();
  const rows = [];
  for (const [k, u] of Object.entries(users)) {
    if (mode === 'quiz') {
      const q = u.quiz || {};
      if ((q.points || 0) > 0) rows.push({ nom: u.rpg?.nom || `Joueur ${prettyJid(k).slice(-4)}`, val: q.points || 0, extra: `${q.points || 0} pts • ${q.bonnes || 0}/${q.total || 0} • série ${q.meilleureSerie || 0}` });
      continue;
    }
    const p = u.rpg;
    if (!p) continue;
    if (mode === 'rpg') {
      rows.push({ nom: p.nom, val: (p.niveau || 1) * 1e9 + (p.xp || 0), extra: `Niveau ${p.niveau} (${(CLASSES[p.classe] || {}).nom || p.classe}) • ${fmt(p.xp)} XP` });
    } else if (mode === 'duel') {
      if ((p.duelsGagnes || 0) > 0) rows.push({ nom: p.nom, val: p.duelsGagnes || 0, extra: `${p.duelsGagnes || 0} V / ${p.duelsPerdus || 0} D` });
    } else if (mode === 'donjon') {
      if ((p.donjons || 0) > 0) rows.push({ nom: p.nom, val: p.donjons || 0, extra: `${p.donjons || 0} donjon(s) terminé(s)` });
    }
  }
  rows.sort((a, b) => b.val - a.val);
  const title = mode === 'quiz' ? 'Quiz' : mode === 'duel' ? 'Duels' : mode === 'donjon' ? 'Donjons' : 'RPG';
  const lines = [`🏆 *Classement ${title}*`, ''];
  if (!rows.length) {
    lines.push('Aucun joueur classé pour l’instant. Lance-toi !');
  } else {
    const medals = ['🥇', '🥈', '🥉'];
    rows.slice(0, 10).forEach((r, i) => {
      lines.push(`${medals[i] || `${i + 1}.`} *${r.nom}* — ${r.extra}`);
    });
  }
  lines.push('', 'Voir aussi : *.classement quiz*, *.classement duel*, *.classement donjon*');
  return ctx.repondre(lines.join('\n'));
}

async function actionAttaquer(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const combat = getSession('combat', key);
  if (!combat) return ctx.repondre('⚔️ Tu n’es pas en combat. Lance une aventure avec *.explorer* ou un donjon avec *.donjon*.');
  const text = doPlayerAttack(key, user, p, combat, 'attaque');
  return ctx.repondre(text);
}

async function actionSort(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const combat = getSession('combat', key);
  if (!combat) return ctx.repondre('✨ Tu n’es pas en combat. Lance *.explorer* ou *.donjon* pour utiliser tes sorts.');
  const raw = normText(argText(ctx));
  const cls = CLASSES[p.classe] || CLASSES.guerrier;
  let idx = 0;
  if (raw === '2' || raw === 'ultime' || raw === 'ult' || raw === 'skill2') idx = 1;
  else if (raw && raw !== '1') {
    const found = cls.skills.findIndex((sk) => normText(sk.nom).includes(raw));
    if (found >= 0) idx = found;
  }
  const text = doPlayerAttack(key, user, p, combat, 'sort', idx);
  return ctx.repondre(text);
}

async function actionFuir(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  const p = rpgOf(user);
  if (!p) return ctx.repondre('🗡️ Crée d’abord ton personnage avec *.creer <nom> <classe>*.');
  const combat = getSession('combat', key);
  if (!combat) return ctx.repondre('🏃 Tu n’es pas en combat.');
  const s = calcStats(p);
  const chance = Math.min(85, 45 + s.agilite * 2);
  if (rnd() * 100 < chance) {
    const wasDonjon = combat.type === 'donjon';
    delSession('combat', key);
    saveUser();
    return ctx.repondre(`🏃 Tu prends la fuite avec succès !${wasDonjon ? ' Tu abandonnes le donjon (essai utilisé).' : ''}`);
  }
  const def = enemyTurn(key, p, s, combat);
  const lines = ['🏃 La fuite échoue !', def.text];
  if (!def.dead) {
    saveUser();
    const ns = calcStats(p);
    lines.push('', combatFooter(p, combat, ns));
  } else {
    saveUser();
  }
  return ctx.repondre(lines.join('\n'));
}

async function actionSupprimer(jid, sock, ctx) {
  const key = senderKey(ctx, jid);
  const user = getUser(key);
  if (!rpgOf(user)) return ctx.repondre('🗡️ Tu n’as pas de personnage à supprimer.');
  const raw = normText(argText(ctx));
  if (!raw.includes('confirmer')) {
    return ctx.repondre(`⚠️ Cette action efface définitivement *${user.rpg.nom}* (niveau ${user.rpg.niveau}).\nPour confirmer : *.rpg supprimer confirmer*`);
  }
  user.rpg = null;
  clearSessionsFor(key);
  saveUser();
  return ctx.repondre('🗑️ Personnage supprimé. Tu peux en créer un nouveau avec *.creer <nom> <classe>*.');
}

// ---------------------------------------------------------------------------
// Hub & enregistrement des commandes
// ---------------------------------------------------------------------------
const ACTIONS = {
  creer: actionCreer,
  perso: actionPerso,
  classes: actionClasses,
  explorer: actionExplorer,
  entrainer: actionEntrainer,
  repos: actionRepos,
  inventaire: actionInventaire,
  equiper: actionEquiper,
  boutique: actionBoutique,
  acheter: actionAcheter,
  vendre: actionVendre,
  utiliser: actionUtiliser,
  soin: actionSoin,
  monter: actionMonter,
  quetes: actionQuetes,
  donjon: actionDonjon,
  duel: actionDuel,
  classement: actionClassement,
  attaquer: actionAttaquer,
  sort: actionSort,
  fuir: actionFuir,
  supprimer: actionSupprimer,
  aide: actionAide,
  help: actionAide,
};

const HUB_WORDS = {
  creer: 'creer', creation: 'creer', nouveau: 'creer', new: 'creer',
  perso: 'perso', profil: 'perso', fiche: 'perso', stat: 'perso', stats: 'perso',
  classes: 'classes', classe: 'classes',
  explorer: 'explorer', explo: 'explorer', aventure: 'explorer', quete: 'explorer',
  entrainer: 'entrainer', entrainement: 'entrainer', train: 'entrainer',
  repos: 'repos', reposer: 'repos', dormir: 'repos',
  inventaire: 'inventaire', inv: 'inventaire', sac: 'inventaire',
  equiper: 'equiper', equip: 'equiper', equipement: 'equiper',
  boutique: 'boutique', magasin: 'boutique', shop: 'boutique',
  acheter: 'acheter', buy: 'acheter', vendre: 'vendre', sell: 'vendre',
  utiliser: 'utiliser', use: 'utiliser',
  soin: 'soin', soigner: 'soin', potion: 'soin',
  monter: 'monter', ameliorer: 'monter', upgrade: 'monter',
  quetes: 'quetes', missions: 'quetes', mission: 'quetes', journalier: 'quetes',
  donjon: 'donjon', donjons: 'donjon', dungeon: 'donjon', instance: 'donjon',
  duel: 'duel', pvp: 'duel', defier: 'duel',
  classement: 'classement', classements: 'classement', top: 'classement', ladder: 'classement',
  attaquer: 'attaquer', attaque: 'attaquer', atk: 'attaquer', attack: 'attaquer',
  sort: 'sort', sorts: 'sort', sortilege: 'sort', competence: 'sort',
  fuir: 'fuir', flee: 'fuir',
  supprimer: 'supprimer', delete: 'supprimer', effacer: 'supprimer', reset: 'supprimer',
  aide: 'aide', help: 'aide', commands: 'aide',
};

async function runAction(actionName, jid, sock, ctx) {
  try {
    if (actionName === 'hub') {
      const args = Array.isArray(ctx.arg) ? [...ctx.arg] : String(ctx.arg || '').split(/\s+/).filter(Boolean);
      const first = args.length ? normText(args[0]) : '';
      const mapped = first ? HUB_WORDS[first] : null;
      if (mapped) {
        const subCtx = Object.assign({}, ctx, { arg: args.slice(1) });
        return await (ACTIONS[mapped] || actionHub)(jid, sock, subCtx);
      }
      if (first && ['rpg', 'aide', 'help'].includes(first)) return actionAide(jid, sock, ctx);
      return actionHub(jid, sock, ctx);
    }
    const fn = ACTIONS[actionName] || actionHub;
    return await fn(jid, sock, ctx);
  } catch (e) {
    console.error('[RPG] Erreur action', actionName, String(e && e.stack || e).slice(0, 300));
    try { await ctx.repondre('❌ Oups, une erreur est survenue dans le RPG. Réessaie dans un instant.'); } catch {}
  }
}

function reg(nom, alias, react, desc, action) {
  ovlcmd({
    nom_cmd: nom,
    classe: 'Jeux RPG',
    react,
    desc,
    alias,
  }, async (jid, sock, ctx) => runAction(action, jid, sock, ctx));
}

reg('rpg', ['heros'], '🗡️', 'RPG : crée ton personnage, progresse, combats, donjons et équipement (ex: .rpg)', 'hub');
reg('creer', ['creerperso', 'newperso'], '✨', 'Crée ton personnage RPG (ex: .creer Akira mage)', 'creer');
reg('perso', ['profilrpg', 'fiche'], '🎽', 'Affiche la fiche de ton personnage RPG', 'perso');
reg('classes', ['classerpg'], '🎭', 'Liste les classes du RPG avec leurs statistiques', 'classes');
reg('explorer', ['explo', 'aventure'], '🧭', 'Pars à l’aventure : combat, trésor ou piège (ex: .explorer [zone])', 'explorer');
reg('entrainer', ['train', 'entrainement'], '🏋️', 'Entraînement au mannequin : gagne de l’XP et de l’or', 'entrainer');
reg('repos', ['reposer', 'dormir'], '😴', 'Récupère tous tes PV et MP (toutes les 3 minutes)', 'repos');
reg('inventaire', ['inv', 'sac'], '🎒', 'Affiche ton inventaire, ton or et ton équipement', 'inventaire');
reg('equiper', ['equip', 'equipement'], '🎽', 'Équipe ou retire une arme, une armure ou un accessoire', 'equiper');
reg('boutique', ['magasin', 'shoprpg'], '🛒', 'Boutique du RPG : armes, armures, accessoires et potions', 'boutique');
reg('acheter', ['buy', 'achat'], '💰', 'Achète un objet à la boutique (ex: .acheter potion 3)', 'acheter');
reg('vendre', ['sell', 'vente'], '💸', 'Vends un objet de ton inventaire (40 % du prix)', 'vendre');
reg('utiliser', ['use', 'consommer'], '🧪', 'Utilise un objet consommable (potion, éther, élixir)', 'utiliser');
reg('soin', ['potion', 'soigner', 'boire'], '🧪', 'Bois une potion de soin (en combat ou dehors)', 'soin');
reg('monter', ['ameliorer', 'upgrade'], '📈', 'Dépense tes points de stat (ex: .monter force 2)', 'monter');
reg('quetes', ['quete', 'missions'], '📜', 'Affiche tes quêtes journalières et leur progression', 'quetes');
reg('donjon', ['dungeon', 'instance'], '🏰', 'Lance un donjon à vagues avec boss (3 essais/jour)', 'donjon');
reg('duel', ['pvp', 'defier'], '🐉', 'Défie un autre joueur en duel (ex: .duel @membre)', 'duel');
reg('classement', ['toprpg', 'ladder'], '🏆', 'Classements RPG, quiz, duels et donjons', 'classement');
reg('attaquer', ['atk', 'attack'], '⚔️', 'Attaque l’ennemi en combat', 'attaquer');
reg('sort', ['sortilege', 'competence'], '✨', 'Lance ta compétence de classe en combat (.sort ou .sort 2)', 'sort');
reg('fuir', ['flee'], '🏃', 'Tente de fuir un combat', 'fuir');

module.exports = { calcStats, xpNeed, createCharacter, simulateDuel };
