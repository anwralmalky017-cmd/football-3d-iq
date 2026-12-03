// Fictional teams, squads, formations, difficulty levels and face recipes.
// Squads and faces are generated from fixed seeds, so the same player always looks the same.

import { mulberry32, hashString, pick, clamp } from '../core/util.js';

export const TEAM_DEFS = [
  { id: 'shatt', name: 'نادي شط العرب', nick: 'أسود الجنوب', city: 'البصرة', stadium: 'ملعب النخيل الدولي', strength: 7,
    kit: { shirt: '#1f6fe0', trim: '#ffffff', shorts: '#ffffff', socks: '#1f6fe0', number: '#ffffff', pattern: 'stripes' },
    gk: { shirt: '#ffd23f', shorts: '#1b1b1b', socks: '#ffd23f', number: '#1b1b1b' } },
  { id: 'dijla', name: 'نادي دجلة الملكي', nick: 'صقور العاصمة', city: 'بغداد', stadium: 'استاد الرصافة', strength: 8,
    kit: { shirt: '#d62828', trim: '#111111', shorts: '#111111', socks: '#d62828', number: '#ffffff', pattern: 'halves' },
    gk: { shirt: '#2ec4b6', shorts: '#0b3d3a', socks: '#2ec4b6', number: '#0b3d3a' } },
  { id: 'babil', name: 'نادي بابل الرياضي', nick: 'فرسان الجنائن', city: 'بابل', stadium: 'ملعب عشتار', strength: 6,
    kit: { shirt: '#f2c400', trim: '#1a7a3a', shorts: '#1a7a3a', socks: '#f2c400', number: '#1a1a1a', pattern: 'hoops' },
    gk: { shirt: '#6a4c93', shorts: '#2b1d3f', socks: '#6a4c93', number: '#ffffff' } },
  { id: 'nineveh', name: 'نادي نينوى المتحد', nick: 'ذئاب الشمال', city: 'الموصل', stadium: 'ملعب الحدباء', strength: 6,
    kit: { shirt: '#6f2dbd', trim: '#ffffff', shorts: '#ffffff', socks: '#6f2dbd', number: '#ffffff', pattern: 'stripes' },
    gk: { shirt: '#c1ff72', shorts: '#2f4a12', socks: '#c1ff72', number: '#2f4a12' } },
  { id: 'erbil', name: 'نادي قلعة أربيل', nick: 'نسور الجبل', city: 'أربيل', stadium: 'استاد زاكروس', strength: 5,
    kit: { shirt: '#ff7a00', trim: '#111111', shorts: '#111111', socks: '#ff7a00', number: '#111111', pattern: 'plain' },
    gk: { shirt: '#00a6fb', shorts: '#003a5c', socks: '#00a6fb', number: '#ffffff' } },
  { id: 'furat', name: 'نادي الفرات الأوسط', nick: 'أمواج الفرات', city: 'النجف وكربلاء', stadium: 'ملعب الغدير', strength: 5,
    kit: { shirt: '#1b8a4b', trim: '#ffffff', shorts: '#ffffff', socks: '#1b8a4b', number: '#ffffff', pattern: 'plain' },
    gk: { shirt: '#ff4f79', shorts: '#4a0d1f', socks: '#ff4f79', number: '#ffffff' } },
];

export const POSITION_LABEL = { GK: 'حارس', DF: 'مدافع', MF: 'وسط', FW: 'مهاجم' };
export const ATTR_KEYS = ['speed', 'shot', 'pass', 'tackle', 'stamina', 'gk'];
export const ATTR_LABEL = { speed: 'السرعة', shot: 'التسديد', pass: 'التمرير', tackle: 'الاستلام', stamina: 'اللياقة', gk: 'الحراسة' };
export const MAX_UPGRADE = 5;

// Formation slots: [role, depth 0..1 from own goal, width -1..1]. Slot 0 is always the goalkeeper.
export const FORMATIONS = {
  '4-4-2': [
    ['GK', 0.03, 0],
    ['DF', 0.2, -0.8], ['DF', 0.19, -0.32], ['DF', 0.19, 0.32], ['DF', 0.2, 0.8],
    ['MF', 0.47, -0.82], ['MF', 0.42, -0.28], ['MF', 0.42, 0.28], ['MF', 0.47, 0.82],
    ['FW', 0.72, -0.3], ['FW', 0.72, 0.3],
  ],
  '4-3-3': [
    ['GK', 0.03, 0],
    ['DF', 0.2, -0.8], ['DF', 0.19, -0.3], ['DF', 0.19, 0.3], ['DF', 0.2, 0.8],
    ['MF', 0.42, -0.45], ['MF', 0.4, 0], ['MF', 0.42, 0.45],
    ['FW', 0.7, -0.8], ['FW', 0.74, 0], ['FW', 0.7, 0.8],
  ],
  '3-5-2': [
    ['GK', 0.03, 0],
    ['DF', 0.2, -0.5], ['DF', 0.18, 0], ['DF', 0.2, 0.5],
    ['MF', 0.44, -0.9], ['MF', 0.42, -0.4], ['MF', 0.45, 0], ['MF', 0.42, 0.4], ['MF', 0.44, 0.9],
    ['FW', 0.72, -0.28], ['FW', 0.72, 0.28],
  ],
};
export const FORMATION_NAMES = Object.keys(FORMATIONS);

// Difficulty changes AI speed and accuracy, goalkeeper skill and how generous referee and tackling are.
export const DIFFICULTY = {
  easy: { name: 'سهل', aiSpeed: 0.93, aiAcc: 0.85, gkSave: 0.12, humanTackle: 0.12, humanAim: 1.25, aiAggr: 0.8, reaction: 0.45 },
  normal: { name: 'متوسط', aiSpeed: 1, aiAcc: 1, gkSave: 0, humanTackle: 0, humanAim: 1, aiAggr: 1, reaction: 0.3 },
  hard: { name: 'صعب', aiSpeed: 1.05, aiAcc: 1.12, gkSave: -0.08, humanTackle: -0.08, humanAim: 0.9, aiAggr: 1.2, reaction: 0.18 },
};

const SKIN = ['#f6d1b1', '#e7b48a', '#cf9466', '#a86d43', '#7c4b2a', '#4e2d1a'];
const HAIR_COLOR = ['#171212', '#3b2314', '#6b4a2b', '#b8860b', '#d8c39b', '#7a2e2e', '#2b2b2b', '#9e9e9e'];
const EYE_COLOR = ['#3d2b1f', '#5b3b1e', '#2f4f4f', '#2b5d8a', '#4b6a2c'];
export const HAIR_STYLES = ['short', 'buzz', 'afro', 'long', 'curly', 'mohawk', 'side', 'bald'];
export const BEARD_STYLES = ['none', 'none', 'stubble', 'full', 'goatee', 'moustache'];
const FACE_SHAPES = ['oval', 'round', 'square'];

const FIRST_NAMES = ['علي', 'حسين', 'محمد', 'أحمد', 'يوسف', 'كرار', 'مصطفى', 'زيد', 'عمار', 'حيدر', 'سجاد', 'مهند', 'أيمن', 'باسم', 'عدنان', 'ليث', 'سامر', 'فراس', 'رائد', 'نبيل', 'هادي', 'جعفر', 'صالح', 'قاسم', 'منذر', 'ياسر', 'عباس', 'غسان', 'وسام', 'ميثم'];
const LAST_NAMES = ['الجبوري', 'العبيدي', 'الكناني', 'البياتي', 'الزيدي', 'التميمي', 'الدليمي', 'الساعدي', 'الحسيني', 'الشمري', 'العزاوي', 'الطائي', 'الخفاجي', 'الربيعي', 'المالكي', 'النعيمي', 'السامرائي', 'الكعبي'];
const SQUAD_NUMBERS = [1, 12, 2, 3, 4, 5, 6, 15, 8, 10, 14, 16, 18, 19, 7, 9, 11, 20];
const SQUAD_ROLES = ['GK', 'GK', 'DF', 'DF', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW', 'FW', 'FW'];

// Derived from a seed only: the same id always gives the same face.
export function faceParams(id) {
  const rng = mulberry32(hashString('face:' + id));
  const r = () => rng();
  const bald = r() < 0.08;
  return {
    skin: SKIN[Math.floor(r() * SKIN.length)],
    hairStyle: bald ? 'bald' : HAIR_STYLES[Math.floor(r() * (HAIR_STYLES.length - 1))],
    hairColor: HAIR_COLOR[Math.floor(r() * HAIR_COLOR.length)],
    beard: BEARD_STYLES[Math.floor(r() * BEARD_STYLES.length)],
    beardColor: r() < 0.5 ? null : HAIR_COLOR[Math.floor(r() * HAIR_COLOR.length)],
    eyeColor: EYE_COLOR[Math.floor(r() * EYE_COLOR.length)],
    eyeSize: 0.8 + r() * 0.5,
    eyeGap: 0.85 + r() * 0.3,
    browThick: 0.6 + r() * 0.9,
    noseW: 0.7 + r() * 0.6,
    mouthW: 0.75 + r() * 0.5,
    faceShape: FACE_SHAPES[Math.floor(r() * FACE_SHAPES.length)],
    freckles: r() < 0.12,
    glasses: r() < 0.07,
    smile: r() < 0.5 ? 1 : -1,
    earSize: 0.8 + r() * 0.4,
  };
}

// Base attributes come from team strength; upgrades add levels up to MAX_UPGRADE per attribute.
export function generateSquad(team) {
  const rng = mulberry32(hashString('squad:' + team.id));
  const out = [];
  for (let i = 0; i < SQUAD_ROLES.length; i++) {
    const role = SQUAD_ROLES[i];
    const base = 44 + team.strength * 3.2;
    const roll = () => clamp(Math.round(base + (rng() - 0.5) * 22), 30, 92);
    const attrs = { speed: roll(), shot: roll(), pass: roll(), tackle: roll(), stamina: roll(), gk: roll() };
    if (role === 'GK') { attrs.gk = clamp(attrs.gk + 12, 30, 95); attrs.tackle = Math.min(attrs.tackle, 50); }
    else { attrs.gk = clamp(Math.round(25 + rng() * 15), 20, 40); }
    if (role === 'FW') attrs.shot += 6;
    if (role === 'MF') attrs.pass += 5;
    if (role === 'DF') attrs.tackle += 6;
    const id = `${team.id}-${i}`;
    out.push({
      id,
      name: pick(rng, FIRST_NAMES) + ' ' + pick(rng, LAST_NAMES),
      number: SQUAD_NUMBERS[i],
      pos: role,
      attrs,
      face: faceParams(id),
      teamId: team.id,
    });
  }
  return out;
}

const squadCache = {};
export function squadFor(teamId) {
  if (!squadCache[teamId]) {
    const team = TEAM_DEFS.find((t) => t.id === teamId);
    squadCache[teamId] = team ? generateSquad(team) : [];
  }
  return squadCache[teamId];
}

export function teamById(id) {
  return TEAM_DEFS.find((t) => t.id === id) || null;
}

// Overall rating: goalkeepers use the gk attribute, outfield players the mean of the other five.
export function overall(player, levels) {
  const a = effectiveAttrs(player, levels);
  if (player.pos === 'GK') return Math.round(a.gk);
  return Math.round((a.speed + a.shot + a.pass + a.tackle + a.stamina) / 5);
}

export function effectiveAttrs(player, levels) {
  const lv = (levels && levels[player.id]) || {};
  const out = {};
  for (const k of ATTR_KEYS) out[k] = clamp(player.attrs[k] + (lv[k] || 0) * 2, 1, 99);
  return out;
}

export function upgradeCost(level) {
  return 120 + level * 90;
}
