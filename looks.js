// Внешность человека: одна и та же последовательность бросков rng для фигурки на палубе и для портрета.
// Палитры — по описи одежды моряков 1765 года; их можно править руками в дизайн-режиме.
// Модуль намеренно не зависит от three.js: портреты работают без 3D и без сети.
export const SKIN = ['#d9b08c', '#cfa47c', '#c79a72'];
export const SKIN_SOUTH = ['#b98a62', '#ad7d54', '#c2926a'];
export const HAIR = ['#5a4028', '#3a2a1c', '#6b5030', '#2a2118'];
export const GRAY_HAIR = ['#b5ad9f', '#a39a8a'];
export const SAILOR_COAT = ['#6b5d4a', '#7a7264', '#8a8272', '#5a5348', '#6e6a5e', '#7d7468', '#585043', '#867a60']; // выцветшая сермяга
export const SENIOR_COAT = ['#8a3328', '#7a5a2f', '#4e6a3a']; // у старших — пусть поношенная, но цветная
export const OFFICER_COAT = ['#2c4a9e', '#8f2f2f', '#2f6a3c']; // дорогой синий, пурпур, зелёный
export const LINING = ['#6b6458', '#7a6f5c', '#5f5a50'];
export const SHIRT = ['#d8d2c0', '#c4bba6', '#b5a98f'];
export const TROUSERS = ['#5a5348', '#6b6458', '#4a463c', '#75705f', '#3c3a34'];
export const STOCKING = ['#d6d0bd', '#8f8b7c', '#cfc7ae'];
export const HAT_SUKNO = ['#3b3d45', '#4a3a52', '#5a4a35', '#2e3138'];
export const KNIT_HAT = ['#8b7a58', '#9a8a68', '#7a6a4a'];
export const TIE = ['#e2dcc8', '#d0c5a8', '#b98a6a'];
export const KERCHIEF = ['#a13a2c', '#3d5a70', '#b8952f'];
export const LEATHER = ['#241a12', '#2e2118', '#1c1510'];
export const BUCKLE = '#c9a83a';
export const CANIFAS = [['#c9c1a9', '#6b5d4a'], ['#ccc4a8', '#585043'], ['#c5bda5', '#7a5a2f'], ['#cac3aa', '#4e6a3a']];

export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rngFor(p) {
  let a = hashStr(p.id + ':' + p.role) || 1;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];
const between = (r, a, b) => a + r() * (b - a);

// Все приметы человека разом. И фигурка, и портрет берут их отсюда,
// поэтому седой в вязаной шапке в 3D — седой в вязаной шапке и на деле.
export function looks(p) {
  const r = rngFor(p);
  const senior = (p.role === 'sailor' && p.rank === 1) || p.role === 'bosun' || p.role === 'mate';
  const officer = p.role === 'michman' || p.role === 'navigator';
  const boy = p.role === 'boy', cadet = p.role === 'cadet';
  const age = p.age || 30;
  const southern = ['it', 'pt', 'es'].includes(p.nat);

  const skin = southern ? pick(r, SKIN_SOUTH) : pick(r, SKIN);
  const grey = age > 45 && r() < 0.7;
  const hairCol = grey ? pick(r, GRAY_HAIR) : pick(r, HAIR);
  const coat = officer ? pick(r, OFFICER_COAT) : senior && r() < 0.65 ? pick(r, SENIOR_COAT) : pick(r, SAILOR_COAT);
  const lining = pick(r, LINING);
  const shirt = pick(r, SHIRT);
  const trousers = officer ? '#2b2e3f' : pick(r, TROUSERS);
  const stock = pick(r, STOCKING);
  const leather = pick(r, LEATHER);
  const boots = r() < 0.6;
  const knithat = r() < 0.3;
  const hasTie = r() < 0.85;
  const hasKerchief = !hasTie || r() < 0.25;
  const hasBeard = age > 28 && r() < 0.55;
  const hasVest = r() < 0.7;
  const canifas = r() < 0.45 && !officer;
  // как в прежней описи: две независимые вытяжки на светлую и тёмную полосы
  const canifasLight = canifas ? pick(r, CANIFAS)[0] : null;
  const canifasDark = canifas ? pick(r, CANIFAS)[1] : null;
  const scale = boy ? 0.72 : between(r, 0.95, 1.06) * (1 + ((p.str ?? 60) - 60) / 500);

  // головной убор: вязаная шапка, платок или треух; офицеру — шляпа с галуном
  const headwear = knithat ? 'knit' : r() < 0.12 ? 'kerchief' : 'hat';
  const headCol = headwear === 'knit' ? pick(r, KNIT_HAT) : headwear === 'kerchief' ? pick(r, KERCHIEF) : pick(r, HAT_SUKNO);
  // вторая вытяжка — на отворот шапки (и на тень полей)
  const headCol2 = headwear === 'knit' ? pick(r, KNIT_HAT) : headCol;
  const hatTilt = headwear === 'hat' ? between(r, -0.3, 0.3) : 0;
  const tieCol = hasTie ? pick(r, TIE) : null;
  const kerchiefCol = hasKerchief ? pick(r, KERCHIEF) : null;

  // редкие отметины — только у тех, кто уже послужил
  const veteran = (p.service || 0) >= 8 || (!boy && !cadet && age >= 38);
  const bald = !knithat && headwear !== 'kerchief' && age > 40 && r() < 0.25;
  const whisk = !boy && !cadet && (hasBeard || r() < 0.5); // бакенбарды
  const moustache = !hasBeard && !boy && !cadet && age > 24 && r() < 0.35;
  const patch = veteran && r() < 0.07; // глаз-повязка
  const scar = !patch && veteran && r() < 0.14; // шрам через щёку
  const wide = !boy && !cadet && r() < 0.4;
  const brow = r() < 0.34;

  const phase = r() * 6.28, spd = between(r, 0.85, 1.3);
  // новые приметы — в конце вытяжки, чтобы прежние броски и палитры не сдвинулись
  const build = boy ? 0.25 : cadet ? 0.4 : between(r, 0.1, 1);         // 0 — худой, 1 — плотный
  const stoop = !officer && !boy && r() < 0.25 ? between(r, 0.04, 0.1) : 0; // сутулость, рад
  const gait = r();                                                     // характер походки 0…1
  const handedness = r() < 0.8 ? 1 : -1;                                // 1 — правша
  const faceScale = boy || cadet ? 1.03 : between(r, 0.93, 1.07);       // ширина лица/головы
  return {
    senior, officer, boy, cadet, age, southern, grey, skin, hairCol, coat, lining, shirt, trousers, stock, leather, boots,
    knithat, hasTie, hasKerchief, hasBeard, hasVest, canifas, canifasLight, canifasDark, scale,
    headwear, headCol, headCol2, hatTilt, tieCol, kerchiefCol, veteran, bald, whisk, moustache, patch, scar, wide, brow, phase, spd,
    build, stoop, gait, handedness, faceScale
  };
}
