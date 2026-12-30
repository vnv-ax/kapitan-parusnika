// Фигурки экипажа на палубе: процедурные, по описи одежды моряков 1765 года.
// Каждая фигура привязана к конкретному человеку (p): стоит на посту, ходит по палубе,
// спит наяву (притомился), лезет по вантам и работает с парусами на реях.
import * as THREE from 'three';
import { onDeck, watchNow, watchStations } from './crew.js';
import { looks, BUCKLE } from './looks.js';

// Палитры живут в looks.js — их же читает portraits.js, поэтому цвет кожи, волос и шапки
// на фигурке и на портрете один и тот же. Отсюда re-export для прежних имён.
export { SKIN, SKIN_SOUTH, HAT_SUKNO, KNIT_HAT, HAIR, GRAY_HAIR, SAILOR_COAT, SENIOR_COAT, OFFICER_COAT, LINING, SHIRT, TIE, KERCHIEF, LEATHER, CANIFAS } from './looks.js';

// ---------- детерминированный случай по человеку ----------
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp45 = v => Math.max(0, Math.min(42, v));
// Синий — самая дорогая краска эпохи: на матросах её нет, только выцветшая сермяга.
// Яркие тона (синий, пурпур, зелёный) — привилегия офицеров.

// ---------- материалы (кэш по цвету) ----------
const matCache = new Map();
const mat = c => { if (!matCache.has(c)) matCache.set(c, new THREE.MeshLambertMaterial({ color: c })); return matCache.get(c); };
const stripeTexCache = new Map();
function stripedMat(light, dark) {
  const key = light + dark;
  if (!stripeTexCache.has(key)) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const x = cv.getContext('2d'); x.fillStyle = light; x.fillRect(0, 0, 32, 32);
    x.fillStyle = dark; for (let i = 0; i < 32; i += 8) x.fillRect(i, 0, 4, 32);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    stripeTexCache.set(key, new THREE.MeshLambertMaterial({ map: t }));
  }
  return stripeTexCache.get(key);
}
const meshBase = (geo, material) => new THREE.Mesh(geo, typeof material === 'string' ? mat(material) : material);

// ---------- геометрия (общая на всех) ----------
const G = {
  // торс латанием: фалда, талия, грудь, плечи — силуэт вместо болванки-цилиндра
  torso: new THREE.LatheGeometry([[0.235, -0.03], [0.215, 0.06], [0.19, 0.18], [0.21, 0.30], [0.195, 0.42], [0.105, 0.485], [0.06, 0.485]].map(p => new THREE.Vector2(p[0], p[1])), 9),
  ear: new THREE.SphereGeometry(0.031, 5, 4),
  button: new THREE.SphereGeometry(0.02, 6, 4),
  belt: new THREE.TorusGeometry(0.205, 0.016, 5, 9),
  buckle: new THREE.BoxGeometry(0.05, 0.032, 0.014),
  epa: new THREE.CylinderGeometry(0.048, 0.048, 0.09, 7),
  skirt: new THREE.CylinderGeometry(0.215, 0.235, 0.40, 8, 1, true),
  neck: new THREE.CylinderGeometry(0.055, 0.065, 0.07, 6),
  head: new THREE.SphereGeometry(0.105, 8, 6),
  hair: new THREE.SphereGeometry(0.112, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55),
  beard: new THREE.SphereGeometry(0.075, 6, 4, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.4),
  tresh: new THREE.CylinderGeometry(0.20, 0.17, 0.085, 3),
  knit: new THREE.SphereGeometry(0.118, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
  arm: new THREE.CylinderGeometry(0.042, 0.06, 0.30, 6),
  cuff: new THREE.CylinderGeometry(0.068, 0.068, 0.07, 6),
  hand: new THREE.SphereGeometry(0.042, 6, 5),
  shoulder: new THREE.SphereGeometry(0.062, 6, 5),
  thigh: new THREE.CylinderGeometry(0.078, 0.068, 0.42, 6),
  shin: new THREE.CylinderGeometry(0.066, 0.05, 0.40, 6),
  bootTop: new THREE.CylinderGeometry(0.068, 0.062, 0.18, 6),
  foot: new THREE.BoxGeometry(0.09, 0.065, 0.25),
  shoe: new THREE.BoxGeometry(0.085, 0.055, 0.22),
  tie: new THREE.BoxGeometry(0.075, 0.10, 0.03),
  kerchief: new THREE.TorusGeometry(0.072, 0.026, 5, 8),
  buckle: new THREE.BoxGeometry(0.04, 0.025, 0.012),
  front: new THREE.BoxGeometry(0.115, 0.24, 0.018),
  nose: new THREE.ConeGeometry(0.019, 0.048, 4),
  collar: new THREE.TorusGeometry(0.068, 0.02, 5, 8),
  brim: new THREE.TorusGeometry(0.118, 0.022, 5, 10),
};
function mesh(geo, color) { return new THREE.Mesh(geo, mat(color)); }

// ---------- позы (радианы; armX — вперёд/назад, legX — от бедра) ----------
export const POSES = {
  stand:   { armLx: 0.02, armRx: 0.02, armLz: -0.08, armRz: 0.08, elL: -0.12, elR: -0.12, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  chief:   { armLx: 0.32, armRx: 0.32, armLz: 0.10, armRz: -0.10, elL: -0.9, elR: -0.9, legLx: 0.02, legRx: -0.02, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  lookout: { armLx: 0.02, armRx: -2.25, armLz: -0.08, armRz: -0.5, elL: -0.12, elR: -1.55, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0.05, sit: 0 },
  lot:     { armLx: 0.02, armRx: -0.5, armLz: -0.08, armRz: 0.08, elL: -0.12, elR: -0.35, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  orderly: { armLx: 0.02, armRx: 0.02, armLz: -0.08, armRz: 0.08, elL: -0.12, elR: -0.12, legLx: 0, legRx: 0, kneeL: 0, kneeR: 0, lean: 0, sit: 0 },
  sit:     { armLx: -0.45, armRx: -0.45, armLz: -0.12, armRz: 0.12, elL: -0.55, elR: -0.55, legLx: -1.45, legRx: -1.45, kneeL: 1.45, kneeR: 1.45, lean: 0.12, sit: 1 },
};
const ANG = ['armLx', 'armRx', 'armLz', 'armRz', 'elL', 'elR', 'legLx', 'legRx', 'kneeL', 'kneeR', 'lean', 'sit', 'sway', 'headY', 'hipX'];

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
};

// ---------- одна фигурка ----------
export function buildSailor(p) {
  // Все приметы — из того же looks(p), что читает portraits.js: фигурка и портрет не расходятся.
  const L = looks(p);
  const { officer, skin, hairCol, coat, lining, shirt, trousers, stock, leather, boots, hasTie, hasKerchief, hasBeard, hasVest, canifas, canifasLight, canifasDark, scale, headwear, headCol, headCol2, hatTilt, tieCol, kerchiefCol, bald, phase, spd } = L;
  const coatM = canifas ? stripedMat(canifasLight, canifasDark) : mat(coat);

  const root = new THREE.Group(); root.rotation.order = 'YXZ';
  const body = new THREE.Group(); root.add(body);
  body.scale.setScalar(scale);

  // ---- ноги ----
  const hipY = 0.92;
  const hips = new THREE.Group(); hips.position.y = hipY; body.add(hips);
  function leg(side) {
    const g = new THREE.Group(); g.position.set(side * 0.115, 0, 0); hips.add(g);
    const thigh = mesh(G.thigh, trousers); thigh.position.y = -0.21; g.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -0.42; g.add(knee);
    const shin = mesh(G.shin, boots ? trousers : stock); shin.position.y = -0.20; knee.add(shin);
    if (boots) {
      const bt = mesh(G.bootTop, leather); bt.position.y = -0.30; knee.add(bt);
      const foot = mesh(G.foot, leather); foot.position.set(0, -0.47, 0.07); knee.add(foot);
    } else {
      const shoe = mesh(G.shoe, leather); shoe.position.set(0, -0.44, 0.06); knee.add(shoe);
      const b = mesh(G.buckle, BUCKLE); b.position.set(0, -0.42, 0.185); knee.add(b);
    }
    return { g, knee };
  }
  const legL = leg(-1), legR = leg(1);

  // ---- торс ----
  const torso = new THREE.Group(); torso.position.y = 0.0; hips.add(torso);
  const bodyMesh = meshBase(G.torso, coatM); bodyMesh.position.y = 0; torso.add(bodyMesh);
  const skirt = meshBase(G.skirt, coatM); skirt.position.y = -0.17; torso.add(skirt);
  if (hasVest) { const f = mesh(G.front, officer ? '#e8e3d3' : shirt); f.position.set(0, 0.24, 0.185); torso.add(f); }
  // ремень с пряжкой; офицеру — золотые пуговицы и эполеты
  const belt = mesh(G.belt, leather); belt.rotation.x = Math.PI / 2; belt.position.y = 0.16; torso.add(belt);
  const bkl = mesh(G.buckle, BUCKLE); bkl.position.set(0, 0.16, 0.202); torso.add(bkl);
  if (officer) {
    for (const y of [0.40, 0.31, 0.22]) { const b = mesh(G.button, '#d8b74a'); b.position.set(0, y, 0.2); torso.add(b); }
    for (const s of [-1, 1]) { const ep = mesh(G.epa, '#d8b74a'); ep.rotation.z = Math.PI / 2; ep.position.set(s * 0.185, 0.465, 0); torso.add(ep); }
  }
  const collar = mesh(G.collar, lining); collar.rotation.x = Math.PI / 2; collar.position.y = 0.49; torso.add(collar);
  const neck = mesh(G.neck, skin); neck.position.y = 0.525; torso.add(neck);
  const headG = new THREE.Group(); headG.position.y = 0.58; torso.add(headG);
  const head = mesh(G.head, skin); head.scale.set(0.92, 1.12, 0.95); head.position.y = 0.09; headG.add(head);
  for (const s of [-1, 1]) { const ear = mesh(G.ear, skin); ear.position.set(s * 0.092, 0.09, 0); headG.add(ear); }
  const nose = mesh(G.nose, skin); nose.rotation.x = Math.PI / 2; nose.position.set(0, 0.085, 0.092); headG.add(nose);
  if (!bald) { const hair = mesh(G.hair, hairCol); hair.position.set(0, 0.105, -0.012); headG.add(hair); }
  if (hasBeard) { const bd = mesh(G.beard, hairCol); bd.position.set(0, 0.045, 0.035); headG.add(bd); }
  // шапка, платок или треух — по тому же жребию, что и на портрете
  if (headwear === 'knit') {
    const kh = mesh(G.knit, headCol); kh.position.y = 0.135; headG.add(kh);
    const brim = mesh(G.brim, headCol2); brim.rotation.x = Math.PI / 2; brim.position.y = 0.135; headG.add(brim);
  } else if (headwear === 'kerchief') {
    const kh = mesh(G.knit, headCol); kh.position.y = 0.132; kh.scale.setScalar(1.03); headG.add(kh);
    const knot = mesh(G.ear, headCol); knot.position.set(0.11, 0.09, -0.02); headG.add(knot);
  } else {
    const th = mesh(G.tresh, headCol); th.position.set(0, 0.185, -0.01); th.rotation.y = hatTilt; headG.add(th);
  }
  if (hasTie) { const tie = mesh(G.tie, tieCol); tie.position.set(0, 0.47, 0.10); tie.rotation.x = -0.18; torso.add(tie); }
  if (hasKerchief) { const kf = mesh(G.kerchief, kerchiefCol); kf.rotation.x = Math.PI / 2; kf.position.y = 0.505; torso.add(kf); }

  // ---- руки ----
  function arm(side) {
    const g = new THREE.Group(); g.position.set(side * 0.225, 0.445, 0); torso.add(g);
    const sh = meshBase(G.shoulder, coatM); sh.position.y = 0; g.add(sh);
    const upper = meshBase(G.arm, coatM); upper.position.y = -0.15; g.add(upper);
    const elbow = new THREE.Group(); elbow.position.y = -0.30; g.add(elbow);
    const fore = meshBase(G.arm, coatM); fore.position.y = -0.15; elbow.add(fore);
    const cuff = mesh(G.cuff, lining); cuff.position.y = -0.265; elbow.add(cuff);
    const hand = mesh(G.hand, skin); hand.position.y = -0.315; elbow.add(hand);
    return { g, elbow };
  }
  const armL = arm(-1), armR = arm(1);

  return { root, body, hips, torso, headG, legs: [legL, legR], arms: [armL, armR], scale, phase, spd };
}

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

// ---------- график экипажа ----------
export function createCrewGfx(ship, getDeckY, getBoomY = () => 0) {
  const group = new THREE.Group(); group.name = 'crew'; ship.add(group);
  const figs = new Map(); // id -> фигура
  let lastKey = '';

  function remove(id) { const f = figs.get(id); if (f) { group.remove(f.root); figs.delete(id); } }

  function newFig(p) {
    const f = buildSailor(p);
    f.id = p.id;
    f.x = HATCH.x + (Math.random() - 0.5) * 0.7; f.z = HATCH.z + (Math.random() - 0.5) * 0.5;
    f.y = getDeckY(f.x, f.z);
    f.yaw = 0; f.yawTarget = 0; f.walkPhase = 0;
    f.goal = null; f.poseName = 'stand';
    f.workDef = null; f.workKey = ''; f.workSlot = 0; f.workPhase = 0; f.workT = 0; f.y0 = 0;
    f.leaving = false;
    f.ang = { ...POSES.stand, sway: 0, headY: 0, hipX: 0 };
    f.root.position.set(f.x, f.y, f.z);
    figs.set(p.id, f); group.add(f.root);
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
    } else {
      f.workDef = { ...def, slot, x: def.x + slot * 0.55 - 0.27 };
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
      for (const j of S.jobs) if (WORK[j.id]) for (const id of (j.team || [])) keep.add(id);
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
    for (const j of S.jobs) {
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
    const jobs = S.jobs.filter(j => WORK[j.id]).map(j => j.id + ':' + (j.team ? j.team.join('+') : '')).join(',');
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

  function update(S, dt, time) {
    if (!S || !S.crew) return;
    const key = keyOf(S);
    if (key !== lastKey) { lastKey = key; assign(S); }
    const vis = !!(S.ship && S.ship.x !== undefined);
    group.visible = vis;
    if (!vis) return;

    for (const [id, f] of [...figs]) {
      let mode = 'idle';
      if (f.leaving) {
        const arrived = stepToward(f, HATCH.x, HATCH.z, dt, 0);
        if (arrived) { remove(id); continue; }
        f.y = getDeckY(f.x, f.z);
        mode = 'walk';
      } else if (f.workDef) {
        mode = workStep(f, dt, S);
        if (mode === 'walk' || mode === 'haul') f.y = getDeckY(f.x, f.z);
      } else if (f.goal) {
        const arrived = stepToward(f, f.goal.x, f.goal.z, dt, f.goal.face);
        f.y = getDeckY(f.x, f.z);
        mode = arrived ? 'idle' : 'walk';
      }
      f.root.position.set(f.x, f.y, f.z);
      // плавный поворот корпуса
      f.yaw += wrapA(f.yawTarget - f.yaw) * Math.min(1, dt * 6);
      f.root.rotation.y = f.yaw;

      // целевые углы и сглаживание
      const tgt = poseTgt(f, mode, time);
      const k = Math.min(1, dt * 10);
      for (const key2 of ANG) f.ang[key2] += ((tgt[key2] ?? 0) - (f.ang[key2] ?? 0)) * k;
      const a = f.ang;
      f.arms[0].g.rotation.x = a.armLx; f.arms[0].g.rotation.z = a.armLz;
      f.arms[1].g.rotation.x = a.armRx; f.arms[1].g.rotation.z = a.armRz;
      f.arms[0].elbow.rotation.x = a.elL; f.arms[1].elbow.rotation.x = a.elR;
      f.legs[0].g.rotation.x = a.legLx; f.legs[1].g.rotation.x = a.legRx;
      f.legs[0].knee.rotation.x = a.kneeL; f.legs[1].knee.rotation.x = a.kneeR;
      f.torso.rotation.x = a.lean;
      f.body.rotation.z = a.sway;
      f.hips.position.x = a.hipX;
      f.headG.rotation.y = a.headY;
      f.body.position.y = -0.42 * a.sit;
      f.hips.position.y = 0.92 + Math.sin(time * 1.3 + f.phase) * 0.008 * (1 - a.sit);
    }
  }

  return { update, group, clear: () => { for (const id of [...figs.keys()]) remove(id); } };
}
