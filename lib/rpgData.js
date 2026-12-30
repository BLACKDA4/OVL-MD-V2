'use strict';

// Données du RPG : classes, objets, zones, donjons.
// Tout est en français et sans dépendance externe.

const CLASSES = {
  guerrier: {
    nom: 'Guerrier', emoji: '⚔️', role: 'Combattant robuste, gros dégâts physiques.',
    base: { force: 9, intelligence: 2, agilite: 4, endurance: 8 },
    growth: { force: 2, intelligence: 0, agilite: 1, endurance: 2 },
    bonus: { hp: 20, mp: 0 },
    skills: [
      { nom: 'Coup puissant', mp: 8, mult: 1.8, type: 'phys', desc: 'Frappe physique à 180 %.' },
      { nom: 'Fureur du héros', niveau: 8, mp: 22, mult: 2.8, type: 'phys', desc: 'Frappe dévastatrice à 280 %. Débloquée au niveau 8.' },
    ],
  },
  mage: {
    nom: 'Mage', emoji: '🔮', role: 'Dégâts magiques et grande réserve de mana.',
    base: { force: 2, intelligence: 10, agilite: 4, endurance: 4 },
    growth: { force: 0, intelligence: 3, agilite: 1, endurance: 1 },
    bonus: { hp: 0, mp: 20 },
    skills: [
      { nom: 'Boule de feu', mp: 10, mult: 1.9, type: 'mag', desc: 'Sort magique à 190 %.' },
      { nom: 'Météore', niveau: 8, mp: 26, mult: 3.0, type: 'mag', desc: 'Sort dévastateur à 300 %. Débloqué au niveau 8.' },
    ],
  },
  archer: {
    nom: 'Archer', emoji: '🏹', role: 'Toucher précis et coups critiques fréquents.',
    base: { force: 7, intelligence: 4, agilite: 9, endurance: 5 },
    growth: { force: 1, intelligence: 1, agilite: 2, endurance: 1 },
    bonus: { hp: 0, mp: 0 },
    skills: [
      { nom: 'Tir précis', mp: 7, mult: 1.7, type: 'phys', critBonus: 0.25, desc: 'Tir à 170 % avec +25 % de chances de critique.' },
      { nom: 'Pluie de flèches', niveau: 8, mp: 20, mult: 2.5, type: 'phys', critBonus: 0.2, desc: 'Salve à 250 %. Débloquée au niveau 8.' },
    ],
  },
  voleur: {
    nom: 'Voleur', emoji: '🗡️', role: 'Agilité extrême et attaques sournoises.',
    base: { force: 7, intelligence: 4, agilite: 10, endurance: 4 },
    growth: { force: 1, intelligence: 1, agilite: 3, endurance: 1 },
    bonus: { hp: 0, mp: 0 },
    skills: [
      { nom: 'Attaque sournoise', mp: 7, mult: 1.6, type: 'phys', critBonus: 0.35, desc: 'Frappe à 160 % avec +35 % de critique.' },
      { nom: 'Danse des ombres', niveau: 8, mp: 18, mult: 2.4, type: 'phys', critBonus: 0.3, desc: 'Assaut à 240 %. Débloqué au niveau 8.' },
    ],
  },
  paladin: {
    nom: 'Paladin', emoji: '🛡️', role: 'Solide défenseur qui se soigne en frappant.',
    base: { force: 7, intelligence: 5, agilite: 3, endurance: 8 },
    growth: { force: 1, intelligence: 1, agilite: 0, endurance: 2 },
    bonus: { hp: 10, mp: 5 },
    skills: [
      { nom: 'Châtiment sacré', mp: 8, mult: 1.5, type: 'mag', healPct: 0.15, desc: 'Frappe sacrée et récupère 15 % des PV max.' },
      { nom: 'Jugement divin', niveau: 8, mp: 22, mult: 2.4, type: 'mag', healPct: 0.2, desc: 'Frappe puissante et soigne 20 % des PV max. Débloqué au niveau 8.' },
    ],
  },
  pretre: {
    nom: 'Prêtre', emoji: '✨', role: 'Soigneur et magie sacrée.',
    base: { force: 3, intelligence: 9, agilite: 3, endurance: 6 },
    growth: { force: 0, intelligence: 2, agilite: 1, endurance: 2 },
    bonus: { hp: 10, mp: 15 },
    skills: [
      { nom: 'Lumière guérisseuse', mp: 9, mult: 1.2, type: 'mag', healPct: 0.35, desc: 'Frappe légère et soigne 35 % des PV max.' },
      { nom: 'Colère divine', niveau: 8, mp: 22, mult: 2.5, type: 'mag', healPct: 0.15, desc: 'Châtiment céleste à 250 %. Débloqué au niveau 8.' },
    ],
  },
};

// type : consommable | arme | armure | accessoire
// slot : arme | armure | accessoire (pour l'équipement)
const ITEMS = {
  potion: {
    nom: 'Potion de soin', emoji: '🧪', type: 'consommable', prix: 25, niveau: 1,
    effet: { hp: 60 }, desc: 'Rend 60 PV.',
  },
  potion_majeure: {
    nom: 'Potion majeure', emoji: '🍷', type: 'consommable', prix: 75, niveau: 4,
    effet: { hp: 180 }, desc: 'Rend 180 PV.',
  },
  ether: {
    nom: 'Éther', emoji: '💧', type: 'consommable', prix: 50, niveau: 2,
    effet: { mp: 50 }, desc: 'Rend 50 MP.',
  },
  elixir: {
    nom: 'Élixir de vie', emoji: '⚗️', type: 'consommable', prix: 280, niveau: 7,
    effet: { hpPct: 1, mpPct: 1 }, desc: 'Restaure tous les PV et MP.',
  },

  // Armes
  epee_bois: {
    nom: 'Épée en bois', emoji: '🗡️', type: 'arme', slot: 'arme', prix: 60, niveau: 1,
    classes: ['guerrier', 'paladin'], bonus: { atkPhys: 5 }, desc: 'Arme d’entraînement.',
  },
  epee_fer: {
    nom: 'Épée en fer', emoji: '⚔️', type: 'arme', slot: 'arme', prix: 210, niveau: 3,
    classes: ['guerrier', 'paladin'], bonus: { atkPhys: 13 }, desc: 'Fiable et tranchante.',
  },
  hache_guerre: {
    nom: 'Hache de guerre', emoji: '🪓', type: 'arme', slot: 'arme', prix: 620, niveau: 6,
    classes: ['guerrier'], bonus: { atkPhys: 24, def: 2 }, desc: 'Pour les guerriers colossaux.',
  },
  lame_dragon: {
    nom: 'Lame du dragon', emoji: '🐉', type: 'arme', slot: 'arme', prix: 1900, niveau: 10,
    classes: ['guerrier', 'paladin', 'voleur'], bonus: { atkPhys: 40, crit: 5 }, desc: 'Forgée dans un cœur de dragon.',
  },
  baton_bois: {
    nom: 'Bâton en bois', emoji: '🪵', type: 'arme', slot: 'arme', prix: 60, niveau: 1,
    classes: ['mage', 'pretre'], bonus: { atkMag: 6 }, desc: 'Simple mais efficace.',
  },
  baton_arcane: {
    nom: 'Bâton arcanique', emoji: '🪄', type: 'arme', slot: 'arme', prix: 230, niveau: 3,
    classes: ['mage', 'pretre'], bonus: { atkMag: 14, mp: 10 }, desc: 'Canalise la magie avec aisance.',
  },
  sceptre_flamme: {
    nom: 'Sceptre de flamme', emoji: '🔥', type: 'arme', slot: 'arme', prix: 680, niveau: 6,
    classes: ['mage', 'pretre'], bonus: { atkMag: 26, crit: 3 }, desc: 'Brûle ceux qui le défient.',
  },
  orbe_celeste: {
    nom: 'Orbe céleste', emoji: '🔮', type: 'arme', slot: 'arme', prix: 2000, niveau: 10,
    classes: ['mage', 'pretre'], bonus: { atkMag: 44, mp: 30, crit: 4 }, desc: 'Renferme l’énergie des étoiles.',
  },
  arc_chasse: {
    nom: 'Arc de chasse', emoji: '🏹', type: 'arme', slot: 'arme', prix: 80, niveau: 1,
    classes: ['archer'], bonus: { atkPhys: 8, crit: 3 }, desc: 'Léger et précis.',
  },
  arc_long: {
    nom: 'Arc long', emoji: '🎯', type: 'arme', slot: 'arme', prix: 270, niveau: 3,
    classes: ['archer'], bonus: { atkPhys: 16, crit: 6 }, desc: 'Portée et puissance accrues.',
  },
  arc_elfe: {
    nom: 'Arc elfique', emoji: '🌿', type: 'arme', slot: 'arme', prix: 820, niveau: 7,
    classes: ['archer'], bonus: { atkPhys: 28, crit: 9 }, desc: 'Tiré des forêts anciennes.',
  },
  dague: {
    nom: 'Dague', emoji: '🔪', type: 'arme', slot: 'arme', prix: 70, niveau: 1,
    classes: ['voleur'], bonus: { atkPhys: 7, crit: 8 }, desc: 'Discrète et rapide.',
  },
  dague_ombre: {
    nom: 'Dague d’ombre', emoji: '🌑', type: 'arme', slot: 'arme', prix: 290, niveau: 3,
    classes: ['voleur'], bonus: { atkPhys: 15, crit: 12 }, desc: 'Ne laisse aucune trace.',
  },
  lames_jumelles: {
    nom: 'Lames jumelles', emoji: '⚡', type: 'arme', slot: 'arme', prix: 880, niveau: 7,
    classes: ['voleur'], bonus: { atkPhys: 27, crit: 15 }, desc: 'Deux lames, deux fois plus de chances.',
  },

  // Armures
  armure_lin: {
    nom: 'Tunique en lin', emoji: '👕', type: 'armure', slot: 'armure', prix: 60, niveau: 1,
    bonus: { def: 5 }, desc: 'Protection légère.',
  },
  armure_cuir: {
    nom: 'Armure de cuir', emoji: '🥋', type: 'armure', slot: 'armure', prix: 190, niveau: 3,
    bonus: { def: 11, hp: 15 }, desc: 'Souple et résistante.',
  },
  armure_fer: {
    nom: 'Armure de fer', emoji: '🛡️', type: 'armure', slot: 'armure', prix: 540, niveau: 6,
    bonus: { def: 19, hp: 40 }, desc: 'Lourde mais rassurante.',
  },
  armure_dragon: {
    nom: 'Armure du dragon', emoji: '🐲', type: 'armure', slot: 'armure', prix: 1700, niveau: 10,
    bonus: { def: 32, hp: 90 }, desc: 'Écailles quasi indestructibles.',
  },

  // Accessoires
  cape_aventurier: {
    nom: 'Cape d’aventurier', emoji: '🧥', type: 'accessoire', slot: 'accessoire', prix: 130, niveau: 2,
    bonus: { hp: 25, def: 2 }, desc: 'Compagnon fidèle des routes.',
  },
  amulette_vie: {
    nom: 'Amulette de vie', emoji: '📿', type: 'accessoire', slot: 'accessoire', prix: 420, niveau: 5,
    bonus: { hp: 65, def: 3 }, desc: 'Renforce la vitalité.',
  },
  anneau_puissance: {
    nom: 'Anneau de puissance', emoji: '💍', type: 'accessoire', slot: 'accessoire', prix: 520, niveau: 5,
    bonus: { atkPhys: 6, atkMag: 6 }, desc: 'Dope les attaques physiques et magiques.',
  },
  collier_mana: {
    nom: 'Collier de mana', emoji: '🔷', type: 'accessoire', slot: 'accessoire', prix: 440, niveau: 4,
    bonus: { mp: 45, atkMag: 4 }, desc: 'Recharge les réserves magiques.',
  },
  talisman_dragon: {
    nom: 'Talisman du dragon', emoji: '🐉', type: 'accessoire', slot: 'accessoire', prix: 1900, niveau: 10,
    bonus: { hp: 90, atkPhys: 9, atkMag: 9, crit: 5 }, desc: 'Puissance légendaire.',
  },
};

const ZONES = [
  {
    id: 'plaine', nom: 'Plaine des débuts', emoji: '🌾', niveauMin: 1,
    description: 'Des champs paisibles où débutent les aventuriers.',
    ennemis: [
      { nom: 'Slime', emoji: '🟢', hp: 36, atk: 9, def: 1, xp: 16, or: [5, 10] },
      { nom: 'Loup affamé', emoji: '🐺', hp: 46, atk: 11, def: 2, xp: 22, or: [7, 13] },
      { nom: 'Gobelin', emoji: '👺', hp: 42, atk: 12, def: 2, xp: 20, or: [9, 15] },
    ],
    butin: ['potion', 'epee_bois', 'baton_bois', 'arc_chasse', 'dague', 'armure_lin'],
  },
  {
    id: 'foret', nom: 'Forêt des murmures', emoji: '🌲', niveauMin: 3,
    description: 'Des bois sombres où rôdent bandits et bêtes sauvages.',
    ennemis: [
      { nom: 'Araignée géante', emoji: '🕷️', hp: 78, atk: 19, def: 5, xp: 42, or: [18, 28] },
      { nom: 'Sanglier féroce', emoji: '🐗', hp: 94, atk: 21, def: 6, xp: 48, or: [20, 32] },
      { nom: 'Bandit', emoji: '🥷', hp: 84, atk: 23, def: 4, xp: 50, or: [25, 40] },
    ],
    butin: ['potion', 'potion_majeure', 'epee_fer', 'baton_arcane', 'arc_long', 'dague_ombre', 'armure_cuir', 'cape_aventurier'],
  },
  {
    id: 'caverne', nom: 'Caverne de cristal', emoji: '💎', niveauMin: 6,
    description: 'Des galeries scintillantes gardées par des créatures de pierre.',
    ennemis: [
      { nom: 'Golem de pierre', emoji: '🪨', hp: 158, atk: 34, def: 12, xp: 90, or: [45, 70] },
      { nom: 'Chauve-souris vampire', emoji: '🦇', hp: 128, atk: 38, def: 8, xp: 82, or: [40, 65] },
      { nom: 'Mineur maudit', emoji: '⛏️', hp: 142, atk: 33, def: 10, xp: 86, or: [50, 80] },
    ],
    butin: ['potion_majeure', 'ether', 'epee_fer', 'baton_arcane', 'arc_elfe', 'lames_jumelles', 'armure_fer', 'amulette_vie', 'collier_mana'],
  },
  {
    id: 'volcan', nom: 'Montagne de feu', emoji: '🌋', niveauMin: 10,
    description: 'Un volcan grondant, territoire des créatures de lave.',
    ennemis: [
      { nom: 'Salamandre de lave', emoji: '🦎', hp: 238, atk: 52, def: 16, xp: 150, or: [80, 120] },
      { nom: 'Élémentaire de feu', emoji: '🔥', hp: 208, atk: 58, def: 12, xp: 145, or: [85, 130] },
      { nom: 'Dragonneau', emoji: '🐉', hp: 278, atk: 56, def: 20, xp: 170, or: [100, 160] },
    ],
    butin: ['potion_majeure', 'elixir', 'hache_guerre', 'sceptre_flamme', 'arc_elfe', 'lames_jumelles', 'armure_fer', 'anneau_puissance', 'amulette_vie'],
  },
  {
    id: 'abysse', nom: 'Abysses célestes', emoji: '🌌', niveauMin: 15,
    description: 'Un plan suspendu entre les étoiles, pour les héros aguerris.',
    ennemis: [
      { nom: 'Gardien astral', emoji: '👁️', hp: 396, atk: 76, def: 26, xp: 260, or: [160, 230] },
      { nom: 'Ombre dévorante', emoji: '🌑', hp: 356, atk: 82, def: 22, xp: 250, or: [170, 240] },
      { nom: 'Séraphin déchu', emoji: '👼', hp: 426, atk: 80, def: 30, xp: 290, or: [190, 270] },
    ],
    butin: ['elixir', 'lame_dragon', 'orbe_celeste', 'armure_dragon', 'talisman_dragon'],
  },
];

const DONJONS = [
  {
    id: 'grotte', nom: 'Grotte du Gobelin', emoji: '🕳️', niveauMin: 2,
    description: 'Le repaire des gobelins de la plaine.',
    vagues: [
      { nom: 'Gobelin éclaireur', emoji: '👺', hp: 55, atk: 13, def: 3, xp: 30, or: [12, 18] },
      { nom: 'Gobelin guerrier', emoji: '👺', hp: 76, atk: 16, def: 4, xp: 42, or: [16, 24] },
      { nom: 'Chef gobelin', emoji: '👹', hp: 118, atk: 21, def: 6, xp: 75, or: [35, 55], boss: true },
    ],
    butin: ['epee_fer', 'baton_arcane', 'arc_long', 'dague_ombre', 'armure_cuir', 'cape_aventurier', 'potion_majeure'],
  },
  {
    id: 'tour', nom: 'Tour du Nécromancien', emoji: '🏰', niveauMin: 6,
    description: 'Une tour hantée où règne un mage noir.',
    vagues: [
      { nom: 'Squelette gardien', emoji: '💀', hp: 140, atk: 32, def: 8, xp: 80, or: [40, 60] },
      { nom: 'Spectre', emoji: '👻', hp: 165, atk: 37, def: 7, xp: 95, or: [50, 75] },
      { nom: 'Nécromancien', emoji: '🧙', hp: 230, atk: 45, def: 11, xp: 160, or: [90, 140], boss: true },
    ],
    butin: ['arc_elfe', 'lames_jumelles', 'hache_guerre', 'sceptre_flamme', 'armure_fer', 'amulette_vie', 'collier_mana', 'anneau_puissance'],
  },
  {
    id: 'citadelle', nom: 'Citadelle céleste', emoji: '🏯', niveauMin: 12,
    description: 'Le dernier bastion des gardiens des cieux.',
    vagues: [
      { nom: 'Chevalier céleste', emoji: '⚜️', hp: 300, atk: 64, def: 20, xp: 180, or: [100, 150] },
      { nom: 'Griffon royal', emoji: '🦅', hp: 340, atk: 70, def: 18, xp: 210, or: [120, 180] },
      { nom: 'Archange déchu', emoji: '😇', hp: 480, atk: 86, def: 26, xp: 340, or: [220, 320], boss: true },
    ],
    butin: ['lame_dragon', 'orbe_celeste', 'armure_dragon', 'talisman_dragon', 'elixir'],
  },
];

const STAT_LABELS = {
  force: '💪 Force',
  intelligence: '🧠 Intelligence',
  agilite: '🏃 Agilité',
  endurance: '❤️ Endurance',
};

const STAT_ALIASES = {
  force: 'force', for: 'force', strength: 'force', atk: 'force', attaque: 'force',
  intelligence: 'intelligence', int: 'intelligence', intel: 'intelligence', esprit: 'intelligence', magie: 'intelligence',
  agilite: 'agilite', agi: 'agilite', agilité: 'agilite', vitesse: 'agilite', dex: 'agilite',
  endurance: 'endurance', end: 'endurance', vie: 'endurance', vitalite: 'endurance', vitalité: 'endurance', constitution: 'endurance', con: 'endurance',
};

module.exports = { CLASSES, ITEMS, ZONES, DONJONS, STAT_LABELS, STAT_ALIASES };
