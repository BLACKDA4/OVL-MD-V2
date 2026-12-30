'use strict';

// Quiz, énigmes et mini-jeux (Wordle, Devine le nombre, Pierre-feuille-ciseaux,
// Mastermind). Statistiques persistantes par joueur dans DataBase/jeux_data.json.

const crypto = require('crypto');
const { ovlcmd } = require('../lib/ovlcmd');
const { QUIZ_CATEGORIES, normalizeCategoryQuery, ENIGMES, WORDS5 } = require('../lib/quizData');
const {
  freshUser, getUser, saveUser, allUsers, setSession, getSession,
  touchSession, delSession, normText, argText, senderKey, prettyJid,
} = require('../lib/jeuxStore');

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
function randInt(min, max) { return crypto.randomInt(min, max + 1); }
function pick(arr) { return arr[crypto.randomInt(0, arr.length)]; }
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : 0; }
function ensureStats(user, key) {
  const base = freshUser()[key];
  if (!user[key] || typeof user[key] !== 'object') user[key] = base;
  else user[key] = Object.assign(base, user[key]);
  if (key === 'quiz' && (!user.quiz.parCategorie || typeof user.quiz.parCategorie !== 'object')) user.quiz.parCategorie = {};
  return user[key];
}
function displayName(key, user) {
  return user && user.rpg && user.rpg.nom ? user.rpg.nom : `Joueur ${prettyJid(key).slice(-4)}`;
}

// ===========================================================================
// QUIZ
// ===========================================================================
const LETTERS = ['A', 'B', 'C', 'D'];

function makeQuestion(catKey, excludeIdx = -1) {
  const cat = QUIZ_CATEGORIES[catKey];
  let idx = randInt(0, cat.questions.length - 1);
  if (cat.questions.length > 1) {
    let guard = 0;
    while (idx === excludeIdx && guard++ < 20) idx = randInt(0, cat.questions.length - 1);
  }
  const raw = cat.questions[idx];
  const correctText = raw[1][raw[2]];
  const options = shuffle(raw[1]);
  return {
    categorie: catKey,
    idx,
    q: raw[0],
    options,
    correct: options.indexOf(correctText),
    expl: raw[3] || '',
  };
}

function quizQuestionText(state, qs) {
  const cat = QUIZ_CATEGORIES[state.categorie];
  const lines = [`❓ *Quiz — ${cat.nom}* ${cat.emoji}`, '', state.q, ''];
  state.options.forEach((opt, i) => lines.push(`${LETTERS[i]}. ${opt}`));
  lines.push('', '➡️ Réponds avec *.quiz a*, *.quiz b*, *.quiz c* ou *.quiz d* (ou 1-4). *.quiz stop* pour arrêter.');
  lines.push(`📊 ${qs.points || 0} pts • Série ${qs.serie || 0} • ${qs.bonnes || 0}/${qs.total || 0} bonnes réponses`);
  return lines.join('\n');
}

function quizCategoriesText() {
  const lines = ['❓ *Catégories de quiz*', ''];
  for (const [key, cat] of Object.entries(QUIZ_CATEGORIES)) {
    lines.push(`${cat.emoji} *${cat.nom}* — \`${key}\` (${cat.questions.length} questions)`);
  }
  lines.push('', 'Exemples : *.quiz*, *.quiz histoire*, *.quiz geo*, *.quiz drapeaux*');
  return lines.join('\n');
}

function quizStatsText(q) {
  const acc = pct(q.bonnes || 0, q.total || 0);
  const lines = [
    '📊 *Tes statistiques de quiz*',
    '',
    `⭐ Points : *${q.points || 0}*`,
    `✅ Bonnes réponses : ${q.bonnes || 0}/${q.total || 0} (${acc} %)`,
    `🔥 Série actuelle : ${q.serie || 0} • 🏅 Meilleure série : ${q.meilleureSerie || 0}`,
  ];
  const cats = Object.entries(q.parCategorie || {}).filter(([, v]) => v && (v.total || 0) > 0);
  if (cats.length) {
    lines.push('', '📚 *Par catégorie*');
    for (const [key, v] of cats) {
      const cat = QUIZ_CATEGORIES[key];
      lines.push(`${cat ? cat.emoji + ' ' + cat.nom : key} : ${v.bonnes || 0}/${v.total || 0}`);
    }
  }
  return lines.join('\n');
}

function quizTopText() {
  const rows = [];
  for (const [k, u] of Object.entries(allUsers())) {
    const q = u && u.quiz;
    if (q && (q.points || 0) > 0) {
      rows.push({ nom: displayName(k, u), points: q.points || 0, bonnes: q.bonnes || 0, total: q.total || 0, serie: q.meilleureSerie || 0 });
    }
  }
  rows.sort((a, b) => b.points - a.points);
  const lines = ['🏆 *Classement Quiz*', ''];
  if (!rows.length) {
    lines.push('Personne n’a encore marqué de points. Lance *.quiz* pour être le premier !');
  } else {
    const medals = ['🥇', '🥈', '🥉'];
    rows.slice(0, 10).forEach((r, i) => {
      lines.push(`${medals[i] || `${i + 1}.`} *${r.nom}* — ${r.points} pts (${r.bonnes}/${r.total}, ${pct(r.bonnes, r.total)} %, série max ${r.serie})`);
    });
  }
  return lines.join('\n');
}

function quizHelpText() {
  return [
    '❓ *Quiz — aide*',
    '',
    '• *.quiz* — démarre une question au hasard',
    '• *.quiz <catégorie>* — choisis une catégorie',
    `• Catégories : ${Object.keys(QUIZ_CATEGORIES).join(', ')}`,
    '• *.quiz a|b|c|d* (ou 1-4) — réponds à la question en cours',
    '• Bonne réponse → question suivante et points bonus si série en cours',
    '• Mauvaise réponse → la session s’arrête et la bonne réponse est donnée',
    '• *.quiz score* — tes statistiques',
    '• *.quiz top* — classement des joueurs',
    '• *.quiz categories* — liste des catégories',
    '• *.quiz stop* — arrête la session en cours',
  ].join('\n');
}

ovlcmd({
  nom_cmd: 'quiz',
  classe: 'Jeux',
  react: '❓',
  desc: 'Quiz interactif : culture, histoire, géo, sciences, sport, ciné, musique, jeux vidéo, drapeaux (ex: .quiz histoire)',
  alias: ['quizz', 'trivia'],
}, async (jid, sock, ctx) => {
  try {
    const key = senderKey(ctx, jid);
    const user = getUser(key);
    const qs = ensureStats(user, 'quiz');
    const args = (Array.isArray(ctx.arg) ? ctx.arg : String(ctx.arg || '').split(/\s+/)).filter(Boolean);
    const raw = normText(args.join(' '));
    const first = normText(args[0] || '');
    const active = getSession('quiz', key);

    if (['stop', 'arreter', 'arrêter', 'quitter', 'abandonner', 'fin'].includes(first)) {
      if (!active) return ctx.repondre('❓ Aucun quiz en cours.');
      const cat = QUIZ_CATEGORIES[active.categorie];
      const bonne = active.options[active.correct];
      delSession('quiz', key);
      return ctx.repondre(`🛑 Quiz arrêté. La réponse était *${bonne}*${cat ? ` (${cat.nom})` : ''}.`);
    }
    if (['score', 'stats', 'statistiques', 'profil'].includes(first)) {
      return ctx.repondre(quizStatsText(qs));
    }
    if (['top', 'classement', 'classements', 'rank'].includes(first)) {
      return ctx.repondre(quizTopText());
    }
    if (['aide', 'help', 'categories', 'catégories', 'liste', 'category', 'cats'].includes(first)) {
      return ctx.repondre(first === 'aide' || first === 'help' ? quizHelpText() : quizCategoriesText());
    }

    // Réponse à la question en cours
    if (active) {
      let answerIdx = -1;
      const idxLetter = LETTERS.findIndex((l) => l.toLowerCase() === first);
      if (idxLetter >= 0 && args.length === 1) answerIdx = idxLetter;
      else if (/^[1-4]$/.test(first) && args.length === 1) answerIdx = Number(first) - 1;
      else if (raw && active.options) {
        answerIdx = active.options.findIndex((o) => normText(o) === raw || normText(o).startsWith(raw) || raw === normText(o).split(' ')[0]);
      }

      if (answerIdx >= 0 && answerIdx < active.options.length) {
        const cat = QUIZ_CATEGORIES[active.categorie];
        const perCat = qs.parCategorie[active.categorie] || { bonnes: 0, total: 0 };
        const correctText = active.options[active.correct];
        const good = answerIdx === active.correct;
        perCat.total = (perCat.total || 0) + 1;
        qs.total = (qs.total || 0) + 1;
        if (good) {
          perCat.bonnes = (perCat.bonnes || 0) + 1;
          qs.bonnes = (qs.bonnes || 0) + 1;
          const serieAvant = qs.serie || 0;
          qs.serie = serieAvant + 1;
          qs.meilleureSerie = Math.max(qs.meilleureSerie || 0, qs.serie);
          const gain = 10 + Math.min(20, serieAvant * 2);
          qs.points = (qs.points || 0) + gain;
          qs.parCategorie[active.categorie] = perCat;
          saveUser();
          const next = makeQuestion(active.categorie, active.idx);
          setSession('quiz', key, next, 10 * 60 * 1000);
          return ctx.repondre([
            `✅ *Bonne réponse !* ${LETTERS[active.correct]}. ${correctText}`,
            active.expl ? `💡 ${active.expl}` : '',
            `✨ +${gain} pts • Série : ${qs.serie} • Total : ${qs.points} pts`,
            '',
            quizQuestionText(next, qs),
          ].filter(Boolean).join('\n'));
        }
        perCat.total = perCat.total || 1;
        qs.serie = 0;
        qs.parCategorie[active.categorie] = perCat;
        saveUser();
        delSession('quiz', key);
        return ctx.repondre([
          `❌ *Raté !* La bonne réponse était ${LETTERS[active.correct]}. *${correctText}*`,
          active.expl ? `💡 ${active.expl}` : '',
          `Série remise à 0. Tape *.quiz*${active.categorie ? ` ou *.quiz ${active.categorie}*` : ''} pour une nouvelle question.`,
        ].filter(Boolean).join('\n'));
      }

      // Pas une réponse : est-ce une catégorie pour relancer ?
      const maybeCat = normalizeCategoryQuery(raw);
      if (maybeCat && args.length >= 1) {
        // Change de catégorie en cours de route
        const cat = QUIZ_CATEGORIES[maybeCat];
        const state = makeQuestion(maybeCat);
        setSession('quiz', key, state, 10 * 60 * 1000);
        return ctx.repondre(quizQuestionText(state, qs));
      }
      if (!raw) return ctx.repondre(quizQuestionText(active, qs));
      return ctx.repondre(`❓ Réponds avec *a*, *b*, *c* ou *d* (ex: *.quiz a*). Tape *.quiz stop* pour arrêter.\n\n${quizQuestionText(active, qs)}`);
    }

    // Aucune session active
    if (!raw) {
      const keys = Object.keys(QUIZ_CATEGORIES);
      const catKey = pick(keys);
      const state = makeQuestion(catKey);
      setSession('quiz', key, state, 10 * 60 * 1000);
      return ctx.repondre(quizQuestionText(state, qs));
    }
    const catKey = normalizeCategoryQuery(raw);
    if (catKey) {
      const state = makeQuestion(catKey);
      setSession('quiz', key, state, 10 * 60 * 1000);
      return ctx.repondre(quizQuestionText(state, qs));
    }
    return ctx.repondre(`❌ Catégorie inconnue : *${raw}*.\n\n${quizCategoriesText()}`);
  } catch (e) {
    console.error('[QUIZ]', String(e && e.stack || e).slice(0, 300));
    return ctx.repondre('❌ Erreur pendant le quiz. Réessaie dans un instant.');
  }
});

// ===========================================================================
// WORDLE
// ===========================================================================
function wordleFeedback(guess, secret) {
  const res = Array(5).fill('⬛');
  const counts = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === secret[i]) res[i] = '🟩';
    else counts[secret[i]] = (counts[secret[i]] || 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (res[i] === '🟩') continue;
    const ch = guess[i];
    if (counts[ch] > 0) { res[i] = '🟨'; counts[ch]--; }
  }
  return res.join('');
}

function wordleGrid(state) {
  const lines = [];
  for (const e of state.essais) lines.push(`${e.mot.toUpperCase()}  ${e.fb}`);
  const rest = state.max - state.essais.length;
  for (let i = 0; i < Math.min(rest, 6); i++) lines.push('`_ _ _ _ _`');
  if (rest > 6) lines.push(`… encore ${rest - 6} essai(s)`);
  lines.push(`\n🔁 Essais restants : *${rest}/${state.max}*`);
  return lines.join('\n');
}

function wordleStatsText(w) {
  const acc = pct(w.gagnees || 0, w.parties || 0);
  return [
    '🟩 *Tes statistiques Wordle*',
    `Parties : ${w.parties || 0} • Gagnées : ${w.gagnees || 0} (${acc} %)`,
    `🔥 Série actuelle : ${w.serie || 0} • 🏅 Meilleure série : ${w.meilleureSerie || 0}`,
  ].join('\n');
}

ovlcmd({
  nom_cmd: 'wordle',
  classe: 'Jeux',
  react: '🟩',
  desc: 'Wordle français : devine un mot de 5 lettres en 6 essais (ex: .wordle fruit)',
  alias: ['motmystere', 'motsecret'],
}, async (jid, sock, ctx) => {
  try {
    const key = senderKey(ctx, jid);
    const user = getUser(key);
    const w = ensureStats(user, 'wordle');
    const raw = argText(ctx).trim();
    const nraw = normText(raw);
    const active = getSession('wordle', key);

    if (['stop', 'abandonner', 'arreter'].includes(nraw)) {
      if (!active) return ctx.repondre('🟩 Aucune partie de Wordle en cours.');
      delSession('wordle', key);
      return ctx.repondre(`🛑 Partie abandonnée. Le mot était *${active.mot.toUpperCase()}*.`);
    }
    if (['stats', 'score', 'statistiques'].includes(nraw)) return ctx.repondre(wordleStatsText(w));

    if (!active) {
      if (nraw) {
        return ctx.repondre('🟩 Aucune partie en cours. Tape simplement *.wordle* pour commencer une partie.');
      }
      const mot = pick(WORDS5);
      const state = { mot, essais: [], max: 6 };
      setSession('wordle', key, state, 15 * 60 * 1000);
      return ctx.repondre([
        '🟩 *Wordle français* — devine le mot de 5 lettres en 6 essais.',
        '🟩 bien placé • 🟨 mal placé • ⬛ absent',
        '',
        wordleGrid(state),
        '',
        '➡️ Propose un mot avec *.wordle <mot>* (ex: *.wordle fruit*). *.wordle stop* pour abandonner.',
      ].join('\n'));
    }

    if (!nraw) {
      return ctx.repondre(`🟩 Partie en cours :\n\n${wordleGrid(active)}\n\nPropose un mot de 5 lettres avec *.wordle <mot>*.`);
    }
    const guess = nraw.replace(/[^a-z]/g, '');
    if (guess.length !== 5) {
      return ctx.repondre('❌ Propose un mot de *5 lettres* (sans chiffre ni ponctuation). Ex: *.wordle fruit*.');
    }
    const fb = wordleFeedback(guess, active.mot);
    active.essais.push({ mot: guess, fb });
    touchSession('wordle', key);

    if (guess === active.mot) {
      w.parties = (w.parties || 0) + 1;
      w.gagnees = (w.gagnees || 0) + 1;
      w.serie = (w.serie || 0) + 1;
      w.meilleureSerie = Math.max(w.meilleureSerie || 0, w.serie);
      saveUser();
      delSession('wordle', key);
      return ctx.repondre([
        `🎉 *Trouvé en ${active.essais.length} essai(s) : ${active.mot.toUpperCase()} !*`,
        '',
        wordleGrid(active),
        '',
        `🔥 Série : ${w.serie} • Parties gagnées : ${w.gagnees}/${w.parties}`,
      ].join('\n'));
    }
    if (active.essais.length >= active.max) {
      w.parties = (w.parties || 0) + 1;
      w.serie = 0;
      saveUser();
      delSession('wordle', key);
      return ctx.repondre([
        `💀 *Perdu ! Le mot était ${active.mot.toUpperCase()}.*`,
        '',
        wordleGrid(active),
        '',
        'Tape *.wordle* pour retenter ta chance.',
      ].join('\n'));
    }
    saveUser();
    return ctx.repondre(`🟩 ${guess.toUpperCase()}  ${fb}\n\n${wordleGrid(active)}\n\n➡️ *.wordle <mot>* pour continuer.`);
  } catch (e) {
    console.error('[WORDLE]', String(e && e.stack || e).slice(0, 300));
    return ctx.repondre('❌ Erreur pendant le Wordle. Réessaie dans un instant.');
  }
});

// ===========================================================================
// DEVINE LE NOMBRE
// ===========================================================================
ovlcmd({
  nom_cmd: 'devine',
  classe: 'Jeux',
  react: '🔢',
  desc: 'Devine le nombre entre 1 et 100 en 7 essais (ex: .devine puis .devine 50)',
  alias: ['plusoumoins', 'deviner'],
}, async (jid, sock, ctx) => {
  try {
    const key = senderKey(ctx, jid);
    const user = getUser(key);
    const d = ensureStats(user, 'devine');
    const raw = argText(ctx).trim();
    const nraw = normText(raw);
    const active = getSession('devine', key);

    if (['stop', 'abandonner', 'arreter'].includes(nraw)) {
      if (!active) return ctx.repondre('🔢 Aucune partie en cours. Tape *.devine* pour commencer.');
      delSession('devine', key);
      return ctx.repondre(`🛑 Partie abandonnée. Le nombre était *${active.secret}*.`);
    }
    if (['stats', 'score', 'statistiques'].includes(nraw)) {
      return ctx.repondre(`🔢 *Statistiques Devine le nombre*\nParties : ${d.parties || 0} • Gagnées : ${d.gagnees || 0} (${pct(d.gagnees || 0, d.parties || 0)} %)\n🔥 Série : ${d.serie || 0} • 🏅 Meilleure série : ${d.meilleureSerie || 0}`);
    }

    if (!active) {
      if (!nraw) {
        const secret = randInt(1, 100);
        const state = { secret, essais: 0, max: 7 };
        setSession('devine', key, state, 10 * 60 * 1000);
        return ctx.repondre(`🔢 *Devine le nombre !*\nJ’ai choisi un nombre entre *1 et 100*. Tu as *7 essais*.\n\n➡️ Propose un nombre avec *.devine <nombre>* (ex: *.devine 50*). *.devine stop* pour abandonner.`);
      }
      if (/^-?\d+$/.test(nraw)) {
        return ctx.repondre('🔢 Commence d’abord une partie avec *.devine* (sans nombre), puis propose tes nombres.');
      }
      return ctx.repondre('🔢 Tape *.devine* pour lancer une partie, puis *.devine <nombre>* pour proposer un nombre entre 1 et 100.');
    }

    if (!/^-?\d+$/.test(nraw)) {
      return ctx.repondre(`🔢 Propose un *nombre entier* entre 1 et 100 (ex: *.devine 42*). Essais restants : ${active.max - active.essais}.`);
    }
    const guess = Number(nraw);
    if (guess < 1 || guess > 100) return ctx.repondre('🔢 Le nombre doit être compris entre *1 et 100*.');
    active.essais += 1;
    touchSession('devine', key);

    if (guess === active.secret) {
      d.parties = (d.parties || 0) + 1;
      d.gagnees = (d.gagnees || 0) + 1;
      d.serie = (d.serie || 0) + 1;
      d.meilleureSerie = Math.max(d.meilleureSerie || 0, d.serie);
      saveUser();
      delSession('devine', key);
      return ctx.repondre(`🎉 *Bravo !* C’était bien *${active.secret}*, trouvé en ${active.essais} essai(s) !\n🔥 Série : ${d.serie} • Gagnées : ${d.gagnees}/${d.parties}`);
    }
    if (active.essais >= active.max) {
      d.parties = (d.parties || 0) + 1;
      d.serie = 0;
      saveUser();
      delSession('devine', key);
      return ctx.repondre(`💀 *Perdu !* Tu n’as pas trouvé le nombre *${active.secret}* en ${active.max} essais.\nTape *.devine* pour rejouer.`);
    }
    const reste = active.max - active.essais;
    saveUser();
    const hint = guess < active.secret ? '📈 *Plus grand !*' : '📉 *Plus petit !*';
    return ctx.repondre(`${hint}\nIl te reste *${reste} essai(s)* (tu as proposé ${guess}).`);
  } catch (e) {
    console.error('[DEVINE]', String(e && e.stack || e).slice(0, 300));
    return ctx.repondre('❌ Erreur pendant la partie. Réessaie dans un instant.');
  }
});

// ===========================================================================
// PIERRE-FEUILLE-CISEAUX
// ===========================================================================
const PFC_CHOICES = [
  { id: 'pierre', nom: 'Pierre', emoji: '🪨' },
  { id: 'feuille', nom: 'Feuille', emoji: '📄' },
  { id: 'ciseaux', nom: 'Ciseaux', emoji: '✂️' },
];
function parsePfc(raw) {
  const n = normText(raw).replace(/\s+/g, '');
  if (!n) return null;
  if (['pierre', 'caillou', 'rock', 'p', '🪨'].includes(n)) return 'pierre';
  if (['feuille', 'papier', 'paper', 'f', '📄'].includes(n)) return 'feuille';
  if (['ciseaux', 'ciseau', 'scissors', 'scissor', 'c', '✂️'].includes(n)) return 'ciseaux';
  return null;
}

ovlcmd({
  nom_cmd: 'pfc',
  classe: 'Jeux',
  react: '🪨',
  desc: 'Pierre-feuille-ciseaux contre le bot (ex: .pfc pierre|feuille|ciseaux)',
  alias: ['chifoumi', 'pierrefeuilleciseaux'],
}, async (jid, sock, ctx) => {
  try {
    const key = senderKey(ctx, jid);
    const user = getUser(key);
    const st = ensureStats(user, 'pfc');
    const raw = argText(ctx).trim();
    if (!raw) {
      return ctx.repondre(`🪨 *Pierre-feuille-ciseaux*\nChoisis : *.pfc pierre*, *.pfc feuille* ou *.pfc ciseaux* (raccourcis : p, f, c).\n📊 ${st.victoires || 0} V • ${st.defaites || 0} D • ${st.nuls || 0} N — série : ${st.serie || 0}`);
    }
    if (['stats', 'score', 'statistiques'].includes(normText(raw))) {
      return ctx.repondre(`🪨 *Statistiques PFC*\n🏆 Victoires : ${st.victoires || 0}\n💀 Défaites : ${st.defaites || 0}\n🤝 Nuls : ${st.nuls || 0}\n🔥 Série : ${st.serie || 0} • 🏅 Meilleure série : ${st.meilleureSerie || 0}`);
    }
    const player = parsePfc(raw);
    if (!player) return ctx.repondre('❌ Choix invalide. Utilise *.pfc pierre*, *.pfc feuille* ou *.pfc ciseaux*.');
    const bot = pick(PFC_CHOICES);
    const me = PFC_CHOICES.find((x) => x.id === player);
    const win = (player === 'pierre' && bot.id === 'ciseaux') || (player === 'feuille' && bot.id === 'pierre') || (player === 'ciseaux' && bot.id === 'feuille');
    const draw = player === bot.id;
    let verdict;
    if (draw) {
      st.nuls = (st.nuls || 0) + 1;
      verdict = '🤝 *Égalité !*';
    } else if (win) {
      st.victoires = (st.victoires || 0) + 1;
      st.serie = (st.serie || 0) + 1;
      st.meilleureSerie = Math.max(st.meilleureSerie || 0, st.serie);
      verdict = '🏆 *Tu gagnes !*';
    } else {
      st.defaites = (st.defaites || 0) + 1;
      st.serie = 0;
      verdict = '💀 *Tu perds !*';
    }
    saveUser();
    return ctx.repondre(`${me.emoji} Toi : ${me.nom}\n${bot.emoji} Bot : ${bot.nom}\n\n${verdict}\n📊 ${st.victoires || 0} V • ${st.defaites || 0} D • ${st.nuls || 0} N — série : ${st.serie || 0}`);
  } catch (e) {
    console.error('[PFC]', String(e && e.stack || e).slice(0, 300));
    return ctx.repondre('❌ Erreur pendant la partie. Réessaie dans un instant.');
  }
});

// ===========================================================================
// MASTERMIND
// ===========================================================================
const MM_COLORS = [
  { id: 'R', nom: 'Rouge', emoji: '🔴', alias: ['r', 'rouge', 'red'] },
  { id: 'B', nom: 'Bleu', emoji: '🔵', alias: ['b', 'bleu', 'blue'] },
  { id: 'V', nom: 'Vert', emoji: '🟢', alias: ['v', 'vert', 'green'] },
  { id: 'J', nom: 'Jaune', emoji: '🟡', alias: ['j', 'jaune', 'yellow'] },
  { id: 'O', nom: 'Orange', emoji: '🟠', alias: ['o', 'orange'] },
  { id: 'P', nom: 'Violet', emoji: '🟣', alias: ['p', 'violet', 'pourpre', 'purple'] },
];
const MM_BY_ID = Object.fromEntries(MM_COLORS.map((c) => [c.id, c]));
const MM_BY_ALIAS = Object.fromEntries(MM_COLORS.flatMap((c) => c.alias.map((a) => [a, c.id])));

function parseMastermind(raw) {
  const n = normText(raw);
  if (!n) return null;
  const compact = n.replace(/\s+/g, '');
  if (/^[rbvjop]{4}$/i.test(compact)) return compact.toUpperCase().split('');
  const tokens = n.split(/\s+/).filter(Boolean);
  if (tokens.length !== 4) return null;
  const out = [];
  for (const t of tokens) {
    const id = MM_BY_ALIAS[t];
    if (!id) return null;
    out.push(id);
  }
  return out;
}

function mastermindFeedback(guess, secret) {
  let exact = 0;
  let misplaced = 0;
  const guessRest = [];
  const secretRest = [];
  for (let i = 0; i < 4; i++) {
    if (guess[i] === secret[i]) exact++;
    else { guessRest.push(guess[i]); secretRest.push(secret[i]); }
  }
  const counts = {};
  for (const c of secretRest) counts[c] = (counts[c] || 0) + 1;
  for (const c of guessRest) {
    if (counts[c] > 0) { misplaced++; counts[c]--; }
  }
  return { exact, misplaced };
}

function mmRow(guess, fb) {
  const colors = guess.map((c) => MM_BY_ID[c].emoji).join(' ');
  return `${colors}  — 🎯 ${fb.exact} bien placé(s), 🔄 ${fb.misplaced} mal placé(s)`;
}

function mmStateText(state) {
  const lines = [`🎨 Essais restants : *${state.max - state.essais.length}/${state.max}*`, ''];
  if (!state.essais.length) lines.push('(aucun essai pour le moment)');
  for (const e of state.essais) lines.push(mmRow(e.guess, e.fb));
  return lines.join('\n');
}

function mmHelp() {
  return [
    '🎨 *Mastermind* — trouve la combinaison secrète de 4 couleurs (les répétitions sont possibles).',
    '',
    'Couleurs : ' + MM_COLORS.map((c) => `${c.emoji} ${c.nom} (\`${c.id.toLowerCase()}\`)`).join(' • '),
    '',
    '➡️ *.mastermind* pour lancer une partie, puis *.mastermind rvbj* (ou *.mastermind rouge bleu vert jaune*).',
    'Indices : 🎯 bien placé, 🔄 bonne couleur mais mal placée. *.mastermind stop* pour abandonner.',
  ].join('\n');
}

ovlcmd({
  nom_cmd: 'mastermind',
  classe: 'Jeux',
  react: '🎨',
  desc: 'Mastermind : trouve la combinaison de 4 couleurs en 10 essais (ex: .mastermind rvbj)',
  alias: ['mastermindjeu'],
}, async (jid, sock, ctx) => {
  try {
    const key = senderKey(ctx, jid);
    const user = getUser(key);
    const st = ensureStats(user, 'mastermind');
    const raw = argText(ctx).trim();
    const nraw = normText(raw);
    const active = getSession('mastermind', key);

    if (['stop', 'abandonner', 'arreter'].includes(nraw)) {
      if (!active) return ctx.repondre('🎨 Aucune partie de Mastermind en cours. Tape *.mastermind* pour commencer.');
      delSession('mastermind', key);
      const sol = active.secret.map((c) => MM_BY_ID[c].emoji).join(' ');
      return ctx.repondre(`🛑 Partie abandonnée. La combinaison était : ${sol}`);
    }
    if (['stats', 'score', 'statistiques'].includes(nraw)) {
      return ctx.repondre(`🎨 *Statistiques Mastermind*\nParties : ${st.parties || 0} • Gagnées : ${st.gagnees || 0} (${pct(st.gagnees || 0, st.parties || 0)} %)\n🔥 Série : ${st.serie || 0} • 🏅 Meilleure série : ${st.meilleureSerie || 0}`);
    }
    if (['aide', 'help'].includes(nraw)) return ctx.repondre(mmHelp());

    if (!active) {
      if (!nraw) {
        const secret = Array.from({ length: 4 }, () => pick(MM_COLORS).id);
        const state = { secret, essais: [], max: 10 };
        setSession('mastermind', key, state, 15 * 60 * 1000);
        return ctx.repondre(`${mmHelp()}\n\n🎮 *Nouvelle partie lancée !*`);
      }
      return ctx.repondre('🎨 Aucune partie en cours. Tape *.mastermind* pour en lancer une.');
    }

    if (!nraw) return ctx.repondre(`🎨 Partie en cours.\n\n${mmStateText(active)}\n\nPropose 4 couleurs : *.mastermind <r|b|v|j|o|p>…*`);

    const guess = parseMastermind(raw);
    if (!guess) {
      return ctx.repondre('❌ Combinaison invalide. Utilise 4 couleurs parmi R (rouge), B (bleu), V (vert), J (jaune), O (orange), P (violet).\nEx : *.mastermind rvbj*');
    }
    const fb = mastermindFeedback(guess, active.secret);
    active.essais.push({ guess, fb });
    touchSession('mastermind', key);

    if (fb.exact === 4) {
      st.parties = (st.parties || 0) + 1;
      st.gagnees = (st.gagnees || 0) + 1;
      st.serie = (st.serie || 0) + 1;
      st.meilleureSerie = Math.max(st.meilleureSerie || 0, st.serie);
      saveUser();
      delSession('mastermind', key);
      return ctx.repondre(`🎉 *Bravo, combinaison trouvée en ${active.essais.length} essai(s) !*\n\n${mmStateText(active)}\n\n🔥 Série : ${st.serie} • Gagnées : ${st.gagnees}/${st.parties}`);
    }
    if (active.essais.length >= active.max) {
      st.parties = (st.parties || 0) + 1;
      st.serie = 0;
      saveUser();
      delSession('mastermind', key);
      const sol = active.secret.map((c) => MM_BY_ID[c].emoji).join(' ');
      return ctx.repondre(`💀 *Perdu !* La combinaison était : ${sol}\n\n${mmStateText(active)}\n\nTape *.mastermind* pour rejouer.`);
    }
    saveUser();
    return ctx.repondre(`🎨 ${mmRow(guess, fb)}\n\n${mmStateText(active)}\n\n➡️ *.mastermind <couleurs>* pour continuer.`);
  } catch (e) {
    console.error('[MASTERMIND]', String(e && e.stack || e).slice(0, 300));
    return ctx.repondre('❌ Erreur pendant la partie. Réessaie dans un instant.');
  }
});

// ===========================================================================
// ÉNIGMES & DEVINETTES
// ===========================================================================
function cleanAnswer(s) {
  return normText(s).replace(/^(c est|ce sont|un|une|le|la|les|l|des|du|de|d)\s+/, '').trim();
}
function checkEnigme(raw, enigme) {
  const g = normText(raw);
  const g2 = cleanAnswer(raw);
  if (!g) return false;
  for (const rep of enigme.reponses) {
    const r = normText(rep);
    const r2 = cleanAnswer(rep);
    if (g === r || g2 === r2 || g === r2 || g2 === r) return true;
  }
  return false;
}
function enigmeStatsText(e) {
  return [
    '🧩 *Statistiques Énigmes*',
    `✅ Résolues : ${e.resolues || 0} • ❌ Ratées : ${e.ratees || 0}`,
    `🔥 Série : ${e.serie || 0} • 🏅 Meilleure série : ${e.meilleureSerie || 0}`,
  ].join('\n');
}
function enigmeText(enigme, showHint, essais) {
  const lines = ['🧩 *Énigme*', '', enigme.q, ''];
  if (showHint) lines.push(`💡 *Indice :* ${enigme.indice}`);
  else lines.push('💡 Tape *.enigme indice* pour un indice.');
  lines.push('➡️ Propose ta réponse avec *.enigme <réponse>* — *.enigme stop* pour abandonner.');
  if (essais > 0) lines.push(`❌ Essais ratés : ${essais}`);
  return lines.join('\n');
}

ovlcmd({
  nom_cmd: 'enigme',
  classe: 'Jeux',
  react: '🧩',
  desc: 'Énigme / devinette interactive : trouve la réponse, demande un indice (ex: .enigme)',
  alias: ['devinette'],
}, async (jid, sock, ctx) => {
  try {
    const key = senderKey(ctx, jid);
    const user = getUser(key);
    const e = ensureStats(user, 'enigme');
    const raw = argText(ctx).trim();
    const nraw = normText(raw);
    const active = getSession('enigme', key);

    if (['stats', 'score', 'statistiques'].includes(nraw)) return ctx.repondre(enigmeStatsText(e));
    if (['aide', 'help'].includes(nraw)) {
      return ctx.repondre('🧩 *Énigmes*\n• *.enigme* — lance une énigme\n• *.enigme <réponse>* — propose ta réponse\n• *.enigme indice* — demande un indice\n• *.enigme stop* — abandonner (révèle la réponse)\n• *.enigme stats* — tes statistiques');
    }
    if (['stop', 'abandonner', 'arreter', 'revele', 'reveler'].includes(nraw)) {
      if (!active) return ctx.repondre('🧩 Aucune énigme en cours. Tape *.enigme* pour en lancer une.');
      const enigme = ENIGMES[active.idx];
      delSession('enigme', key);
      e.ratees = (e.ratees || 0) + 1;
      e.serie = 0;
      saveUser();
      return ctx.repondre(`🛑 Énigme abandonnée. La réponse était : *${enigme.reponses[0]}*.\nTape *.enigme* pour une nouvelle énigme.`);
    }
    if (nraw === 'indice' || nraw === 'hint') {
      if (!active) return ctx.repondre('🧩 Aucune énigme en cours. Tape *.enigme* pour en lancer une.');
      active.indice = true;
      touchSession('enigme', key);
      return ctx.repondre(`💡 *Indice :* ${ENIGMES[active.idx].indice}`);
    }

    if (!active) {
      if (nraw) {
        return ctx.repondre('🧩 Aucune énigme en cours. Tape *.enigme* pour en lancer une, puis réponds avec *.enigme <réponse>*.');
      }
      const last = Number(e.derniere);
      let idx = randInt(0, ENIGMES.length - 1);
      if (ENIGMES.length > 1) {
        let guard = 0;
        while (idx === last && guard++ < 20) idx = randInt(0, ENIGMES.length - 1);
      }
      const state = { idx, indice: false, essais: 0 };
      setSession('enigme', key, state, 15 * 60 * 1000);
      e.derniere = idx;
      saveUser();
      return ctx.repondre(enigmeText(ENIGMES[idx], false, 0));
    }

    if (!nraw) return ctx.repondre(enigmeText(ENIGMES[active.idx], !!active.indice, active.essais || 0));

    const enigme = ENIGMES[active.idx];
    if (checkEnigme(raw, enigme)) {
      e.resolues = (e.resolues || 0) + 1;
      e.serie = (e.serie || 0) + 1;
      e.meilleureSerie = Math.max(e.meilleureSerie || 0, e.serie);
      saveUser();
      delSession('enigme', key);
      return ctx.repondre(`✅ *Bravo !* La réponse était bien *${enigme.reponses[0]}*.\n🔥 Série : ${e.serie} • Résolues : ${e.resolues}`);
    }
    active.essais = (active.essais || 0) + 1;
    touchSession('enigme', key);
    return ctx.repondre(`❌ Ce n’est pas ça… Essaie encore !\n💡 *.enigme indice* pour un coup de pouce, *.enigme stop* pour voir la réponse.`);
  } catch (err) {
    console.error('[ENIGME]', String(err && err.stack || err).slice(0, 300));
    return ctx.repondre('❌ Erreur pendant l’énigme. Réessaie dans un instant.');
  }
});
