// Фигурки экипажа на палубе: процедурные, по описи одежды моряков 1765 года.
// Каждая фигура привязана к конкретному человеку (p): стоит на посту, ходит по палубе,
// спит наяву (притомился), лезет по вантам и работает с парусами на реях.
import { TransformNode, Vector3, Matrix } from './vendor/babylon.js';
import { onDeck, watchNow, watchStations } from './crew.js';
import { createSailorFactory } from './render/crew-model.js';
import { createFaceAtlas, EXPR } from './render/crew-face.js';
import { hashStr } from './looks.js';

// Палитры живут в looks.js — их же читает portraits.js, поэтому цвет кожи, волос и шапки
// на фигурке и на портрете один и тот же. Отсюда re-export для прежних имён.
export { SKIN, SKIN_SOUTH, HAT_SUKNO, KNIT_HAT, HAIR, GRAY_HAIR, SAILOR_COAT, SENIOR_COAT, OFFICER_COAT, LINING, SHIRT, TIE, KERCHIEF, LEATHER, CANIFAS } from './looks.js';

// ---------- детерминированный случай по человеку ----------
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp45 = v => Math.max(0, Math.min(42, v));
// Синий — самая дорогая краска эпохи: на матросах её нет, только выцветшая сермяга.
// Яркие тона (синий, пурпур, зелёный) — привилегия офицеров.

// ---------- позы (радианы; armX — вперёд/назад, legX — от бедра) ----------
export const POSES = {
  stand:   { armLx: 0.02, armRx: 0.02, armLz: -0.08, armRz: 0.08, elL: -0.12, elR: -0.12, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  chief:   { armLx: 0.32, armRx: 0.32, armLz: 0.10, armRz: -0.10, elL: -0.9, elR: -0.9, legLx: 0.02, legRx: -0.02, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  lookout: { armLx: 0.02, armRx: -2.25, armLz: -0.08, armRz: -0.5, elL: -0.12, elR: -1.55, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0.05, sit: 0 },
  lot:     { armLx: 0.02, armRx: -0.5, armLz: -0.08, armRz: 0.08, elL: -0.12, elR: -0.35, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  orderly: { armLx: 0.02, armRx: 0.02, armLz: -0.08, armRz: 0.08, elL: -0.12, elR: -0.12, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  sit:     { armLx: -0.45, armRx: -0.45, armLz: -0.12, armRz: 0.12, elL: -0.55, elR: -0.55, legLx: -1.45, legRx: -1.45, kneeL: 1.45, kneeR: 1.45, lean: 0.12, sit: 1 },
};
const ANG = ['armLx', 'armRx', 'armLz', 'armRz', 'elL', 'elR', 'legLx', 'legRx', 'kneeL', 'kneeR', 'lean', 'sit', 'sway', 'headY', 'hipX',
  'rootPitch', 'rootY', 'headX', 'chestY', 'wristL', 'wristR', 'footL', 'footR', 'skirtX'];
const EXTRA = { sway: 0, headY: 0, hipX: 0, rootPitch: 0, rootY: 0, headX: 0, chestY: 0, wristL: 0, wristR: 0, footL: 0, footR: 0, skirtX: 0 };

// заминки на вахте: смена позы раз в ~6 секунд, детерминированно по времени
function seeded(n) { let a = n || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const IDLE_POSE = {
  back: { armLx: 0.42, armRx: 0.42, armLz: -0.5, armRz: 0.5, elL: -1.15, elR: -1.15 },                         // руки за спиной
  scan: { armLx: -0.3, armRx: -0.55, armLz: -0.85, armRz: -0.5, elL: -1.25, elR: -0.5, scan: 1 },              // руки скрещены, оглядывается
  lean: { armLx: 0.5, armRx: 0.5, armLz: -0.15, armRz: 0.15, elL: -0.4, elR: -0.4, legLx: -0.12, legRx: 0.1, kneeL: 0.3, kneeR: 0.2, lean: 0.2 }, // опёрся
  warm: { armLx: -0.5, armRx: -0.5, armLz: -0.4, armRz: 0.4, elL: -1.4, elR: -1.4, lean: 0.06 },               // мнет руки
  hat:  { armRx: -2.05, armRz: -0.45, elR: -1.65, headY: 0.15 },                                               // поправляет шапку
};
const IDLE_KEYS = ['stand', 'back', 'scan', 'lean', 'warm', 'hat', 'stand', 'back'];

// ---------- станции на палубе (локально: +Z — нос, -Z — корма) ----------
const STATIONS = {
  helm:    { x: 0.0, z: -10.3, face: 0 },     // рулевой — у румпеля, руки опущены (штурвала на модели нет)
  chief:   { x: -1.05, z: -9.0, face: 0.15 },
  orderly: { x: 0.85, z: -8.4, face: 0 },
  lookout: { x: 0.0, z: 6.7, face: 0 },
  lot:     { x: 1.45, z: 4.3, face: 1.3 },
};
const FREE = [];
for (let z = -7.6; z <= 5.8; z += 1.35) { FREE.push({ x: -1.75, z, face: 1.3 }, { x: 1.75, z, face: -1.3 }); }
for (let z = -6.0; z <= 4.2; z += 1.5) { FREE.push({ x: -0.85, z, face: 0 }, { x: 0.85, z, face: 0 }); }
const SIT_SLOTS = [
  { x: -1.45, z: -5.6, face: 0.8 }, { x: 1.45, z: -5.6, face: -0.8 }, { x: -1.45, z: 2.6, face: 0.6 },
  { x: 1.45, z: 2.6, face: -0.6 }, { x: -0.8, z: -1.8, face: 0 }, { x: 0.8, z: -1.8, face: 0 }
];
const HATCH = { x: 0, z: -2.0 }; // сходной люк — откуда выходят и куда уходят подвахтенные

// Работы с парусами: где и сколько рук
//   grot  — грот: лезут по мачте сзади и работают на гафеле (рифы, парус)
//   vanty — по вантам от борта к мачте: на рей (брифок) или наверх (топсель)
//   haul  — тянут концы с палубы
const WORK = {
  reef:        { kind: 'grot', men: 4 },
  sail_main:   { kind: 'grot', men: 3 },
  sail_square: { kind: 'vanty', to: 'yard', y: 13.62, men: 4 },
  sail_top:    { kind: 'vanty', to: 'top', y: 21.0, men: 3 },
  sail_stay:   { kind: 'haul', x: 0.35, z: 2.4, men: 2 },
  sail_jib:    { kind: 'haul', x: 0.55, z: 6.0, men: 2 },
  anchor:      { kind: 'haul', x: 0.7, z: 7.4, men: 4, dz: 1.0 },
  kedge:       { kind: 'haul', x: -1.1, z: -10.2, men: 4, dz: 1.0 },
  load:        { kind: 'haul', x: -1.2, z: -3.6, men: 4, dz: 1.1 },
  unload:      { kind: 'haul', x: -1.2, z: -3.6, men: 4, dz: 1.1 },
  stores:      { kind: 'haul', x: -1.2, z: 1.2, men: 3, dz: 1.0 },
  pump:        { kind: 'pump', x: 0, z: -3.4, men: 2 },
  rep_hull:    { kind: 'repair', x: 1.6, z: 0.6, men: 2 },
  rep_spars:   { kind: 'repair', x: 0.7, z: 0.4, men: 2 },
  rep_standing:{ kind: 'repair', x: 1.9, z: -1.8, men: 2 },
  rep_running: { kind: 'repair', x: -1.9, z: -1.2, men: 2 },
  rep_sails:   { kind: 'repair', x: 0.6, z: 3.2, men: 2 },
  rep_anchors: { kind: 'repair', x: 0.9, z: 7.2, men: 2 },
  rep_pump:    { kind: 'repair', x: 0.4, z: -3.4, men: 2 },
  rep_boat:    { kind: 'repair', x: -1.4, z: 2.6, men: 2 },
};
// помпа — не «задача с таймером», а состояние S.pumping
const activeJobs = S => S.pumping ? [...S.jobs, { id: 'pump' }] : S.jobs;

// ---------- анимация ----------
function poseTgt(f, mode, time) {
  const t = time + f.phase;
  if (mode === 'walk') {
    const sw = Math.sin(f.walkPhase);
    return {
      armLx: sw * 0.42, armRx: -sw * 0.42, armLz: -0.06, armRz: 0.06,
      elL: -0.25 - Math.max(0, -sw) * 0.35, elR: -0.25 - Math.max(0, sw) * 0.35,
      legLx: -sw * 0.5, legRx: sw * 0.5, kneeL: 0.55 * Math.max(0, -sw), kneeR: 0.55 * Math.max(0, sw),
      lean: 0.05, sit: 0, sway: Math.sin(f.walkPhase * 2) * 0.035, headY: 0, hipX: 0
    };
  }
  if (mode === 'climb') {
    const sw = Math.sin(f.workT * 26 + f.phase);
    return {
      armLx: -2.55 + sw * 0.42, armRx: -2.55 - sw * 0.42, armLz: -0.28, armRz: 0.28,
      elL: -0.8 + sw * 0.18, elR: -0.8 - sw * 0.18,
      legLx: -0.62 - sw * 0.36, legRx: -0.62 + sw * 0.36, kneeL: 0.9, kneeR: 0.9,
      lean: -0.12, sit: 0, sway: 0, headY: 0.25 * Math.sin(t * 0.6), hipX: 0
    };
  }
  if (mode === 'yard') {
    const sw = Math.sin(t * 1.9), sw2 = Math.sin(t * 0.8 + f.phase);
    return {
      armLx: -0.95 + sw * 0.5, armRx: -0.95 - sw * 0.35, armLz: -0.16, armRz: 0.16,
      elL: -0.5 - sw * 0.3, elR: -0.5 + sw2 * 0.25,
      legLx: -0.12, legRx: 0.14, kneeL: 0.22, kneeR: 0.26,
      lean: 0.26 + sw * 0.08, sit: 0, sway: Math.sin(t * 0.7) * 0.03, headY: 0.2 * Math.sin(t * 0.5), hipX: 0
    };
  }
  if (mode === 'haul') {
    const sw = Math.sin(t * 2.3 + f.phase), sw2 = Math.sin(t * 2.3 + f.phase + 1.4);
    return {
      armLx: -1.15 + sw * 0.5, armRx: -1.15 + sw2 * 0.5, armLz: -0.15, armRz: 0.15,
      elL: -0.65, elR: -0.65, legLx: -0.22, legRx: 0.16, kneeL: 0.38, kneeR: 0.22,
      lean: -0.1 + sw * 0.06, sit: 0, sway: 0, headY: 0, hipX: 0
    };
  }
  if (mode === 'pump') { // качают коромысло вдвоём, в противофазе
    const sw = Math.sin(t * 3.2 + (f.workSlotSide || 0));
    return {
      armLx: -1.05 + sw * 0.55, armRx: -1.05 + sw * 0.55, armLz: -0.05, armRz: 0.05, elL: -0.35, elR: -0.35,
      legLx: -0.2, legRx: 0.22, kneeL: 0.3 + sw * 0.15, kneeR: 0.3 + sw * 0.15, lean: 0.22 - sw * 0.18, sit: 0.12, sway: 0, headY: 0, hipX: 0
    };
  }
  if (mode === 'repair') { // на колене, стучит мушкелем
    const hit = Math.pow(Math.max(0, Math.sin(t * 5.2)), 3);
    return {
      armLx: -0.85, armRx: -0.7 - hit * 0.9, armLz: -0.18, armRz: 0.18, elL: -0.7, elR: -1.0 + hit * 0.7,
      legLx: -1.35, legRx: 0.15, kneeL: 1.45, kneeR: 1.6, lean: 0.42, sit: 0.85, sway: 0, headY: 0.15 * Math.sin(t), hipX: 0
    };
  }
  // idle: базовая поза + заминки раз в ~6 с, переминание, дыхание, повороты головы
  const p = POSES[f.poseName] || POSES.stand;
  const tgt = { ...p };
  tgt.sway = Math.sin(t * 0.45) * 0.028;
  tgt.headY = Math.sin(t * 0.33 + 1.3) * 0.32;
  tgt.hipX = Math.sin(t * 0.45) * 0.012;
  tgt.armLx += Math.sin(t * 0.6) * 0.025;
  tgt.armRx += Math.sin(t * 0.55 + 1) * 0.025;
  tgt.elL += Math.sin(t * 0.5) * 0.04;
  tgt.elR += Math.sin(t * 0.52 + 0.7) * 0.04;
  // смена заминки: детерминированно по ковшу времени — одинаково для всех кадров
  if (f.poseName === 'stand' || f.poseName === 'orderly') {
    const bk = Math.floor((t + 7) / 6);
    const rr = seeded((f.phase * 1e4 | 0) + bk * 131);
    const v = IDLE_KEYS[Math.floor(rr() * IDLE_KEYS.length) % IDLE_KEYS.length];
    if (IDLE_POSE[v]) Object.assign(tgt, IDLE_POSE[v]);
    // иногда и корпусом повернуться
    if (rr() < 0.45) f.yawTarget = (f.goal ? f.goal.face : f.yawTarget) + (rr() * 2 - 1) * 1.25;
    if (IDLE_POSE[v]?.scan) tgt.headY = Math.sin(t * 0.5) * 1.1;
  }
  if (f.poseName === 'lookout') { tgt.headY = Math.sin(t * 0.85) * 0.55; tgt.armRx = -2.25 + Math.sin(t * 0.7) * 0.07; }
  if (f.poseName === 'chief') tgt.headY = Math.sin(t * 0.35) * 0.4;
  return tgt;
}

// ---------- применение позы к костям скелета ----------
// Каналы прежние (armLx, elL, legLx, kneeL, lean, sit, sway, headY, hipX) + новые
// (rootPitch/rootY — лежание, headX — кивок, footL/R — стопа, wristL/R, skirtX).
function applyPose(f, a, time) {
  const b = f.bones, v = f._v;
  const sit = a.sit || 0, lean = a.lean || 0, sway = a.sway || 0;
  const breath = Math.sin(time * 1.3 + f.phase) * 0.008 * (1 - Math.min(1, Math.abs(sit)));
  b.root.setPosition(v.set(0, -0.42 * sit + breath + (a.rootY || 0), 0));
  b.root.setYawPitchRoll(0, a.rootPitch || 0, sway);
  b.hips.setPosition(v.set(a.hipX || 0, 0.92, 0));
  b.spine.setYawPitchRoll(0, lean * 0.5, 0);
  b.chest.setYawPitchRoll(a.chestY || 0, lean * 0.5, 0);
  const headX = a.headX || 0, headY = a.headY || 0;
  b.neck.setYawPitchRoll(headY * 0.35, headX * 0.4, 0);
  b.head.setYawPitchRoll(headY * 0.65, headX * 0.6, 0);
  b.upperArmL.setYawPitchRoll(0, a.armLx || 0, a.armLz || 0);
  b.upperArmR.setYawPitchRoll(0, a.armRx || 0, a.armRz || 0);
  b.forearmL.setYawPitchRoll(0, a.elL || 0, 0);
  b.forearmR.setYawPitchRoll(0, a.elR || 0, 0);
  b.handL.setYawPitchRoll(0, a.wristL || 0, 0);
  b.handR.setYawPitchRoll(0, a.wristR || 0, 0);
  b.thighL.setYawPitchRoll(0, a.legLx || 0, 0);
  b.thighR.setYawPitchRoll(0, a.legRx || 0, 0);
  b.shinL.setYawPitchRoll(0, a.kneeL || 0, 0);
  b.shinR.setYawPitchRoll(0, a.kneeR || 0, 0);
  // стопа держится плоско: компенсируем наклон бедра и колена, пока фигурка не сидит
  const flat = 0.9 * (1 - Math.min(1, Math.abs(sit) * 0.6));
  b.footL.setYawPitchRoll(0, -((a.legLx || 0) + (a.kneeL || 0)) * flat + (a.footL || 0), 0);
  b.footR.setYawPitchRoll(0, -((a.legRx || 0) + (a.kneeR || 0)) * flat + (a.footR || 0), 0);
  // полы кафтана, платок и коса — вторичная динамика
  const fwdLeg = Math.min(a.legLx || 0, a.legRx || 0, 0), backLeg = Math.max(a.legLx || 0, a.legRx || 0, 0);
  b.skirtF.setYawPitchRoll(0, fwdLeg * 0.22 + (a.skirtX || 0), 0);
  b.skirtB.setYawPitchRoll(0, (-fwdLeg - backLeg * 0.5) * 0.2 - (a.skirtX || 0), 0);
  b.skirtL.setYawPitchRoll(0, 0, -(a.legLx || 0) * 0.1 + sway * 0.8);
  b.skirtR.setYawPitchRoll(0, 0, -(a.legRx || 0) * 0.1 + sway * 0.8);
  b.kerchief.setYawPitchRoll(0, -Math.max(0, lean) * 0.4 + Math.sin(time * 1.8 + f.phase) * 0.05, sway * 0.3);
  b.braid.setYawPitchRoll(0, -Math.max(0, lean) * 0.5 + Math.sin(time * 1.5 + f.phase) * 0.06, sway * 0.6);
}

// ---------- мимика, моргание, лип-синк ----------
function baseExpr(p, f, mode) {
  if (p.hp <= 0) return EXPR.SLEEP;
  if (p.sick) return p.sick.sev >= 2 ? EXPR.SLEEP : EXPR.PAIN;
  if ((p.hmel || 0) > 0.25) return EXPR.SMILE;
  if ((p.mood ?? 60) < 38 || (p.grudge || 0) > 15) return EXPR.FROWN;
  if ((p.mood ?? 60) > 80) return EXPR.SMILE;
  if (mode === 'idle' && f.poseName === 'sit' && (p.vig ?? 80) < 45 && f.idleT > 9) return EXPR.SLEEP;
  return EXPR.NEUTRAL;
}

function updateFace(f, mode, time, facesOn) {
  if (!facesOn || f.lod >= 2 || !f.p) { f.setFace(EXPR.NEUTRAL); return; }
  const base = baseExpr(f.p, f, mode);
  let col = base;
  if (base === EXPR.NEUTRAL || base === EXPR.SMILE || base === EXPR.FROWN) {
    if (time >= f.talkStart && time < f.talkUntil) {
      // слоги 6–7 в секунду: кадры A / M / O
      const sy = Math.floor((time - f.talkStart) * 6.4 + f.phase * 0.5);
      const h = hashStr(f.id + ':lip:' + sy);
      col = [EXPR.TALK_A, EXPR.TALK_M, EXPR.TALK_O, EXPR.TALK_A, EXPR.TALK_M, EXPR.TALK_O, EXPR.TALK_M][h % 7];
    } else if (base === EXPR.NEUTRAL) {
      const ph = ((time + f.blinkOff) % f.blinkPer + f.blinkPer) % f.blinkPer;
      if (ph < 0.13) col = EXPR.BLINK;
    }
  }
  f.setFace(col);
}

// изредка перекидываются словами: детерминированно по id и «ковшу» времени 11 с.
// Позже это место займёт режиссёр разговоров; пока — чтобы лип-синк был виден уже сейчас.
function scheduleTalk(f, mode, time) {
  if (mode !== 'idle' || time < f.talkUntil) return;
  if (f.poseName !== 'stand' && f.poseName !== 'orderly' && f.poseName !== 'sit' && f.poseName !== 'chief') return;
  const block = Math.floor((time + f.talkOff) / 11);
  if (block === f.talkBlock) return;
  f.talkBlock = block;
  const h = hashStr(f.id + ':talk:' + block), hh = hashStr(f.id + ':talkn:' + block);
  if (hh % 100 < 42) {
    f.talkStart = time + ((h >>> 12) % 100) / 100 * 4.5;
    f.talkUntil = f.talkStart + 1.3 + ((h >>> 4) % 100) / 100 * 2.4;
  }
}

// ---------- график экипажа ----------
// opt.px — разрешение кадра: от него зависит размер ячейки атласа лиц и выбор LOD.
export function createCrewGfx(scene, ship, getDeckY, getBoomY = () => 0, hooks = {}, opt = {}) {
  const group = new TransformNode('crew', scene); group.parent = ship;
  const atlas = createFaceAtlas(scene, opt);
  const buildSailor = createSailorFactory(scene, atlas, atlas.layout);
  const figs = new Map(); // id -> фигура
  let lastKey = '';
  const invM = new Matrix(), camLocal = new Vector3();
  let lodBias = 1, lod0 = 11, lod1 = 26;
  function setQuality(q = {}) {
    const px = q.px ?? 1;
    lodBias = px <= 0.8 ? 0.55 : px < 1.2 ? 0.85 : 1; // на низком качестве упрощаем фигурки раньше
    lod0 = 11 * lodBias; lod1 = 26 * lodBias;
  }
  setQuality(opt);

  function remove(id) {
    const f = figs.get(id); if (!f) return;
    f.meshes.forEach(m => hooks.remove?.(m)); f.dispose(); atlas.release(id); figs.delete(id);
  }
  // активный LOD — единственное, что видят тени, зеркало воды и список мешей фигурки
  function showLod(f, want) {
    if (want === f.lod) return;
    const old = f.lods[f.lod];
    f.setLod(want);
    if (f.hooked === old) {
      hooks.remove?.(old.body); hooks.remove?.(old.head);
      const nw = f.lods[want];
      hooks.add?.(nw.body); hooks.add?.(nw.head);
      f.hooked = nw;
    }
  }

  function newFig(p) {
    const f = buildSailor(p);
    f.id = p.id; f.p = p;
    f.x = HATCH.x + (Math.random() - 0.5) * 0.7; f.z = HATCH.z + (Math.random() - 0.5) * 0.5;
    f.y = getDeckY(f.x, f.z);
    f.yaw = 0; f.yawTarget = 0; f.walkPhase = 0;
    f.goal = null; f.poseName = 'stand';
    f.workDef = null; f.workKey = ''; f.workSlot = 0; f.workPhase = 0; f.workT = 0; f.y0 = 0;
    f.leaving = false;
    f.ang = { ...POSES.stand, ...EXTRA };
    f._v = new Vector3();
    f.idleT = 0;
    // моргание и «разговор» — детерминированно по человеку, чтобы не мигали в такт
    const hb = hashStr(f.id + ':blink'), hb0 = hashStr(f.id + ':blink0'), ht = hashStr(f.id + ':poff');
    f.blinkPer = 2.4 + (hb % 1000) / 1000 * 3.6;
    f.blinkOff = (hb0 % 1000) / 1000 * f.blinkPer;
    f.talkOff = (ht % 1000) / 1000 * 11;
    f.talkStart = -1; f.talkUntil = -1; f.talkBlock = -1;
    f.root.position.set(f.x, f.y, f.z);
    figs.set(p.id, f); f.root.parent = group;
    const L0 = f.lods[f.lod];
    hooks.add?.(L0.body); hooks.add?.(L0.head); f.hooked = L0;
    return f;
  }

  function setGoal(f, x, z, face, poseName) {
    f.workDef = null; f.workKey = '';
    f.goal = { x, z, face: face || 0 };
    f.poseName = poseName || 'stand';
  }

  function setWork(f, def, slot, key) {
    const wk = key + ':' + slot;
    if (f.workKey === wk) return;
    f.workKey = wk; f.goal = null; f.poseName = 'stand';
    f.workPhase = 0; f.workT = 0;
    if (def.kind === 'grot') {
      // вверх по мачте сзади (вдоль грота-фала), затем на гафель
      f.workDef = {
        kind: 'grot', slot, zl: -2.5 - slot * 1.6,
        baseX: 0, baseZ: -1.25, topX: 0, topZ: -1.75, topY: 17.4, baseFace: 0
      };
    } else if (def.kind === 'vanty') {
      // по вантам модели: от борта (x≈±3) к мачте (x≈±0.6 наверху)
      const side = (slot % 2) ? 1 : -1;
      f.workDef = {
        kind: 'vanty', slot, side, to: def.to, y: def.y, topY: def.y,
        baseX: side * 2.55, baseZ: -0.95,
        topX: side * (3.05 - 0.13 * (def.y - 2.5)),
        topZ: -1.0 - 1.05 * (def.y - 1.3) / 19.7,
        baseFace: side > 0 ? -1.0 : 1.0,
        slotX: def.to === 'yard' ? -2.4 + slot * 1.55 : [0, -0.65, 0.65][slot % 3],
        slotZ: def.to === 'yard' ? 0.2 : -1.95
      };
    } else if (def.kind === 'pump') {
      const side = slot % 2 ? 1 : -1;
      f.workDef = { ...def, slot, x: side * 0.75, z: def.z, face: -side * Math.PI / 2 };
    } else if (def.kind === 'repair') {
      f.workDef = { ...def, slot, x: def.x, z: def.z + slot * 0.9, face: def.x > 0 ? 1.57 : -1.57 };
    } else {
      f.workDef = { ...def, slot, x: def.x + (def.dz ? (slot % 2) * 0.7 : slot * 0.55 - 0.27), z: def.z - (def.dz ? Math.floor(slot / 2) * def.dz : 0) };
    }
  }

  // Распределение по постам/работам/местам. Пересчитывается при смене «сцены».
  function assign(S) {
    const now = watchNow(S.t);
    const curMembers = S.crew.filter(p => p.watch === now && p.hp > 0);
    const st = watchStations(curMembers);
    const posts = new Map();
    if (st.helm) posts.set(st.helm.id, { st: STATIONS.helm, pose: 'stand' });
    else if (st.helm === null && st.chief === null) { /* пусто */ }
    if (st.chief) posts.set(st.chief.id, { st: STATIONS.chief, pose: 'chief' });
    if (st.lookout) posts.set(st.lookout.id, { st: STATIONS.lookout, pose: 'lookout' });
    if (st.lot) posts.set(st.lot.id, { st: STATIONS.lot, pose: 'lot' });
    if (st.orderly) posts.set(st.orderly.id, { st: STATIONS.orderly, pose: 'orderly' });

    let on = S.crew.filter(p => onDeck(S, p) && !p.over);
    if (!S.allHandsOn && !S.watchOk && on.length > 14) {
      const keep = new Set(on.filter(p => posts.has(p.id)).map(p => p.id));
      // партии на работах — тоже на палубе, их не выкидывать
      for (const j of activeJobs(S)) if (WORK[j.id]) for (const id of (j.team || [])) keep.add(id);
      for (const p of on) { if (keep.size >= 14) break; keep.add(p.id); }
      on = on.filter(p => keep.has(p.id));
    }
    const onIds = new Set(on.map(p => p.id));
    const onMap = new Map(on.map(p => [p.id, p]));
    const sorted = [...on].sort((a, b) => (a.id < b.id ? -1 : 1));

    // мёртвые и списанные — сразу прочь
    for (const id of [...figs.keys()]) if (!S.crew.some(p => p.id === id)) remove(id);

    // кто ушёл с палубы — идёт к люку; кто вернулся — остаётся
    for (const [id, f] of figs) {
      if (!onIds.has(id)) { if (!f.leaving) { f.leaving = true; f.workDef = null; f.workKey = ''; f.goal = null; } }
      else f.leaving = false;
    }

    // партии на работы с парусами: сперва взятые в партию (team), потом добор
    const workAssign = new Map(); // id -> { def, slot, key }
    for (const j of activeJobs(S)) {
      const def = WORK[j.id]; if (!def) continue;
      const picked = [], seen = new Set();
      for (const id of (j.team || [])) {
        const p = onMap.get(id);
        if (p && !posts.has(id) && !seen.has(id)) { seen.add(id); picked.push(p); }
      }
      for (const p of sorted) {
        if (picked.length >= def.men) break;
        if (posts.has(p.id) || seen.has(p.id)) continue;
        if (p.role === 'michman' || p.role === 'navigator') continue;
        seen.add(p.id); picked.push(p);
      }
      picked.slice(0, def.men).forEach((p, i) => { if (!workAssign.has(p.id)) workAssign.set(p.id, { def, slot: i, key: j.id }); });
    }

    let freeI = 0, sitI = 0;
    for (const p of sorted) {
      const f = figs.get(p.id) || newFig(p);
      const w = workAssign.get(p.id);
      if (w) { setWork(f, w.def, w.slot, w.key); continue; }
      const post = posts.get(p.id);
      if (post) { setGoal(f, post.st.x, post.st.z, post.st.face, post.pose); continue; }
      if (p.vig < 40 && sitI < SIT_SLOTS.length) {
        const s = SIT_SLOTS[sitI++];
        setGoal(f, s.x, s.z, s.face, 'sit'); continue;
      }
      const slot = FREE[freeI % FREE.length]; freeI++;
      setGoal(f, slot.x, slot.z, slot.face, 'stand');
    }
  }

  function keyOf(S) {
    const on = S.crew.filter(p => onDeck(S, p) && !p.over);
    const ids = on.map(p => p.id).join(',');
    const jobs = activeJobs(S).filter(j => WORK[j.id]).map(j => j.id + ':' + (j.team ? j.team.join('+') : '')).join(',');
    return [watchNow(S.t), S.watchOk ? 1 : 0, S.allHandsOn ? 1 : 0, jobs, ids].join('|');
  }

  // движение к точке; true — дошли
  function stepToward(f, tx, tz, dt, faceOnArrive) {
    const dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
    if (d < 0.06) { f.x = tx; f.z = tz; if (faceOnArrive !== undefined && faceOnArrive !== null) f.yawTarget = faceOnArrive; return true; }
    const step = Math.min(d, 1.35 * (f.spd || 1) * dt);
    f.x += dx / d * step; f.z += dz / d * step;
    // обойти мачту
    const mx = -f.x, mz = f.z + 0.6, md = Math.hypot(mx, mz);
    if (md < 0.55) { const k = 0.55 / (md || 1); f.x = -mx * k; f.z = -0.6 - mz * k; }
    f.yawTarget = Math.atan2(dx, dz);
    f.walkPhase += step * 4.5;
    return false;
  }

  function workStep(f, dt, S) {
    const w = f.workDef;
    if (w.kind === 'pump' || w.kind === 'repair') {
      return stepToward(f, w.x, w.z, dt, w.face) ? w.kind : 'walk';
    }
    if (w.kind === 'haul') {
      const arrived = stepToward(f, w.x, w.z, dt, 0);
      return arrived ? 'haul' : 'walk';
    }
    // подъём: подойти к основанию → лезть (2.2 м/с) → работать наверху
    if (f.workPhase === 0) {
      const arrived = stepToward(f, w.baseX, w.baseZ, dt, w.baseFace);
      if (arrived) { f.workPhase = 1; f.workT = 0; f.y0 = getDeckY(w.baseX, w.baseZ); }
      return 'walk';
    }
    if (f.workPhase === 1) {
      const h = Math.max(1, w.topY - f.y0);
      f.workT += dt * 2.2 / h;
      const t = Math.min(1, f.workT), e = t * t * (3 - 2 * t);
      f.x = w.baseX + (w.topX - w.baseX) * e;
      f.z = w.baseZ + (w.topZ - w.baseZ) * e;
      f.y = f.y0 + h * e;
      f.yawTarget = w.baseFace;
      if (t >= 1) { f.workPhase = 2; f.workT = 0; f.rigFrom = { x: f.x, y: f.y, z: f.z }; }
      return 'climb';
    }
    f.workT += dt;
    const sh = (S && S.ship) || {};
    const k = Math.min(1, f.workT / 1.6), e = k * k * (3 - 2 * k);
    if (w.kind === 'grot') {
      // гафель ходит вместе с гиком (угол ry); y(z) — по гафелю модели
      const MAST_Z = -0.6, ry = getBoomY(), zl = w.zl;
      const tx = Math.sin(ry) * (zl - MAST_Z), tz = MAST_Z + Math.cos(ry) * (zl - MAST_Z);
      const ty = 17.55 - 0.60 * (zl + 1.7) + 0.16;
      f.x = f.rigFrom.x + (tx - f.rigFrom.x) * e;
      f.z = f.rigFrom.z + (tz - f.rigFrom.z) * e;
      f.y = f.rigFrom.y + (ty - f.rigFrom.y) * e;
      f.yawTarget = ry;
      return 'yard';
    }
    // vanty: с вант — на рей (парус повёрнут на br) или наверх у мачты
    const br = w.to === 'yard' ? clamp45((180 - Math.abs(sh.awa || 180)) / 2) * Math.PI / 180 * (sh.side || 1) : 0;
    const slotX = w.slotX, slotZ = w.to === 'yard' ? 0.2 - Math.sin(br) * slotX : w.slotZ;
    f.x = f.rigFrom.x + (slotX - f.rigFrom.x) * e;
    f.z = f.rigFrom.z + (slotZ - f.rigFrom.z) * e;
    f.y = f.rigFrom.y + (w.y - f.rigFrom.y) * e;
    f.yawTarget = br;
    return 'yard';
  }

  // camera — камера сцены (необязательна): по расстоянию до неё выбирается LOD фигурки
  function update(S, dt, time, camera) {
    if (!S || !S.crew) return;
    const key = keyOf(S);
    if (key !== lastKey) { lastKey = key; assign(S); }
    const vis = !!(S.ship && S.ship.x !== undefined);
    group.setEnabled(vis);
    if (!vis) return;

    // камера в системе судна: фигурки живут в локальных координатах группы
    let hasCam = false;
    if (camera && camera.position) {
      group.computeWorldMatrix(true);
      invM.copyFrom(group.getWorldMatrix()); invM.invert();
      Vector3.TransformCoordinatesToRef(camera.position, invM, camLocal);
      hasCam = true;
    }

    for (const [id, f] of [...figs]) {
      let mode = 'idle';
      if (f.leaving) {
        const arrived = stepToward(f, HATCH.x, HATCH.z, dt, 0);
        if (arrived) { remove(id); continue; }
        f.y = getDeckY(f.x, f.z);
        mode = 'walk';
      } else if (f.workDef) {
        mode = workStep(f, dt, S);
        if (mode === 'walk' || mode === 'haul' || mode === 'pump' || mode === 'repair') f.y = getDeckY(f.x, f.z);
      } else if (f.goal) {
        const arrived = stepToward(f, f.goal.x, f.goal.z, dt, f.goal.face);
        f.y = getDeckY(f.x, f.z);
        mode = arrived ? 'idle' : 'walk';
      }
      f.root.position.set(f.x, f.y, f.z);
      // плавный поворот корпуса
      f.yaw += wrapA(f.yawTarget - f.yaw) * Math.min(1, dt * 6);
      f.root.rotation.y = f.yaw;

      // детализация: вблизи — полная, вдали — облегчённая (все LOD делят один скелет и атлас)
      let dist = 0;
      if (hasCam) {
        const dx = f.x - camLocal.x, dy = f.y + 1.05 - camLocal.y, dz = f.z - camLocal.z;
        dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      showLod(f, dist <= lod0 ? 0 : dist <= lod1 ? 1 : 2);

      // целевые углы и сглаживание
      if (mode === 'idle') f.idleT += dt; else f.idleT = 0;
      const tgt = poseTgt(f, mode, time);
      const k = Math.min(1, dt * 10);
      for (const key2 of ANG) f.ang[key2] += ((tgt[key2] ?? 0) - (f.ang[key2] ?? 0)) * k;
      applyPose(f, f.ang, time);

      // лицо: мимика по состоянию, моргание, лип-синк
      scheduleTalk(f, mode, time);
      updateFace(f, mode, time, true);
    }
  }

  return {
    update, group, setQuality,
    clear: () => { for (const id of [...figs.keys()]) remove(id); }
  };
}
