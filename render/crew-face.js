// Лица экипажа: рисованный атлас для 3D-голов и общие приметы лица.
// Один человек — один ряд в атласе; 10 выражений в столбцах (нейтральное, моргание,
// три кадра речи, улыбка, хмурость, крик, сон, боль). Последний столбец — белый:
// на него ссылаются волосы, шляпы и прочие части головы, окрашенные цветом вершин.
// Приметы (traits) детерминированы id человека и общие с портретом.
import { DynamicTexture, StandardMaterial, Color3, Texture } from '../vendor/babylon.js';
import { looks, rngFor } from '../looks.js';

export const EXPR = { NEUTRAL: 0, BLINK: 1, TALK_A: 2, TALK_O: 3, TALK_M: 4, SMILE: 5, FROWN: 6, SHOUT: 7, SLEEP: 8, PAIN: 9 };
export const EXPR_COUNT = 10;
export const HEAD_H = 0.214;

// разметка листа: 10 выражений + белый столбец; 21 человек на лист, листов два (42 места)
const COLS = 11, ROWS = 21, SHEETS = 2, PAD = 0.006;
const layoutOf = cw => ({ CW: cw, CH: Math.round(cw * 0.75), COLS, ROWS, SHEETS, PAD, TEX_W: cw * COLS, TEX_H: Math.round(cw * 0.75) * ROWS });
export const FACE_LAYOUTS = { low: layoutOf(72), mid: layoutOf(96), high: layoutOf(128) };
export function faceLayoutFor(q = {}) { return (q.px ?? 1) >= 1.4 ? FACE_LAYOUTS.high : (q.px ?? 1) >= 0.95 ? FACE_LAYOUTS.mid : FACE_LAYOUTS.low; }

// угол вокруг головы → доля ширины ячейки: лицу достаётся больше точек, затылку меньше
const faceU = a => 0.5 + 0.5 * Math.sign(a) * Math.pow(Math.abs(a) / Math.PI, 0.65);
export const colShift = L => 1 / L.COLS;
export function headU(L, a) { return (L.PAD + faceU(a) * (1 - 2 * L.PAD)) / L.COLS; }
export function headV(L, row, y) {
  const vf = L.PAD + (y / HEAD_H) * (1 - 2 * L.PAD);
  return 1 - (row * L.CH + (1 - vf) * L.CH) / L.TEX_H;
}
export function whiteUV(L, row) {
  return [(L.COLS - 0.5) / L.COLS, 1 - (row * L.CH + L.CH * 0.5) / L.TEX_H];
}

// Приметы лица: те же броски для 3D-головы и для портрета. looks(p) задаёт цвет кожи,
// волос, бороду, шрам и повязку; здесь — разрез глаз, цвет радужки, ширина рта, брови.
const IRIS = [[0.34, 0.23, 0.15], [0.24, 0.36, 0.48], [0.30, 0.38, 0.29], [0.40, 0.42, 0.46]];
export function faceTraits(p, L = looks(p)) {
  const r = rngFor({ id: p.id + ':face', role: p.role });
  const pick = arr => arr[Math.floor(r() * arr.length) % arr.length];
  return {
    iris: pick(IRIS),
    browThick: 0.85 + r() * 0.3,   // толщина бровей
    browTilt: (r() - 0.5) * 0.4,   // природный наклон бровей
    mouth: 0.88 + r() * 0.26,      // ширина рта
    nose: 0.9 + r() * 0.22,        // ширина носа
    eye: 0.92 + r() * 0.16,        // разрез глаз
    cheek: r()                    // румянец
  };
}

// ---------- рисование лица ----------
// Рисуем в системе координат 96×72 «единиц лица», потом масштабируем в ячейку атласа.
// x — вбок от середины (метры, ±0.092), y — от подбородка вверх (0…HEAD_H).
// Атлас — обычная (не sRGB) динамическая текстура: движок её не гамма-корректирует,
// как и цвета вершин. Поэтому цвет лица пишем теми же числами, что и цвет вершин тела, —
// тогда лицо, шея и уши сходятся по тону без подгонки.
const clamp01 = v => Math.max(0, Math.min(1, v));
const css = (c, a = 1) => `rgba(${c.map(v => Math.round(clamp01(v) * 255)).join(',')},${a})`;
const skinRGB = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const col = c => typeof c === 'string' ? (c[0] === '#' ? css(skinRGB(c)) : c) : css(c);

export function paintFaceCell(ctx, ox, oy, cw, ch, L, T, expr) {
  const S = 96, H = 72;
  const skin = skinRGB(L.skin), hair = skinRGB(L.hairCol);
  const warm = [skin[0] * 0.80, skin[1] * 0.60, skin[2] * 0.54];
  const young = L.boy || L.cadet;
  const old = young ? 0 : Math.max(0, Math.min(1, ((L.age || 30) - 22) / 30));
  const X = x => faceU(Math.asin(Math.max(-1, Math.min(1, x / 0.092)))) * S;
  const Y = y => (1 - y / HEAD_H) * H;
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, cw, ch); ctx.clip();
  ctx.translate(ox, oy); ctx.scale(cw / S, ch / H);

  const fill = (pts, color) => {
    ctx.fillStyle = col(color); ctx.beginPath(); ctx.moveTo(X(pts[0][0]), Y(pts[0][1]));
    for (const p of pts.slice(1)) p.length === 4 ? ctx.quadraticCurveTo(X(p[0]), Y(p[1]), X(p[2]), Y(p[3])) : ctx.lineTo(X(p[0]), Y(p[1]));
    ctx.closePath(); ctx.fill();
  };
  const ell = (x, y, rx, ry, color) => {
    ctx.fillStyle = col(color); ctx.beginPath();
    ctx.ellipse(X(x), Y(y), Math.max(0.6, Math.abs(X(x + rx) - X(x))), Math.max(0.6, ry / HEAD_H * H), 0, 0, Math.PI * 2); ctx.fill();
  };
  const soft = (x, y, rx, ry, c, a) => {
    const sx = Math.max(1.5, Math.abs(X(x + rx) - X(x))), sy = Math.max(1.5, ry / HEAD_H * H);
    ctx.save(); ctx.translate(X(x), Y(y)); ctx.scale(sx, sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, css(c, a)); g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  };

  // кожа и объём
  ctx.fillStyle = css(skin); ctx.fillRect(0, 0, S, H);
  for (const s of [-1, 1]) {
    if (young) soft(s * 0.052, 0.076, 0.028, 0.020, [0.90, 0.42, 0.36], 0.20 + T.cheek * 0.08);
    else {
      soft(s * 0.055, 0.058, 0.018, 0.034, warm, 0.35 + old * 0.3);
      soft(s * 0.030, 0.090, 0.030, 0.016, [0.62, 0.28, 0.22], 0.12 + old * 0.12);
    }
    soft(s * 0.078, 0.06, 0.030, 0.055, warm, 0.30);          // скулы и виски
    soft(s * 0.032, 0.118, 0.022, 0.016, warm, 0.22);         // глазницы
  }
  soft(0, 0.01, 0.07, 0.022, warm, 0.5);
  soft(0.010, young ? 0.080 : 0.074, 0.012, young ? 0.018 : 0.034, warm, young ? 0.5 : 0.75);
  if (!young) soft(0, 0.064, 0.017, 0.006, warm, 0.8);

  // борода и усы — под ртом, чтобы артикуляция читалась
  if (L.hasBeard) {
    fill([[-0.085, 0.10], [-0.065, 0.045, -0.026, 0.052], [0, 0.066, 0.026, 0.052], [0.065, 0.045, 0.085, 0.10], [0.09, 0.0], [-0.09, 0.0]], css(hair));
    fill([[-0.03, 0.050], [0, 0.065, 0.03, 0.050], [0.02, 0.03], [0, 0.045, -0.02, 0.03]], css(hair.map(v => v * 0.8)));
  } else if (!young) {
    soft(0, 0.026, 0.066, 0.034, hair, 0.40);                 // щетина
  }

  const eyeY = young ? 0.108 : 0.111;
  const h0 = young ? 0.0115 : (L.age || 30) > 45 ? 0.0052 : 0.0062;
  const closed = expr === EXPR.BLINK || expr === EXPR.SLEEP;
  const squint = expr === EXPR.PAIN;
  const wideEye = expr === EXPR.SHOUT;
  const eyeH = h0 * T.eye * (wideEye ? 1.28 : expr === EXPR.SMILE ? 0.86 : squint ? 0.45 : 1);
  const browRaise = expr === EXPR.SHOUT ? 0.010 : expr === EXPR.NEUTRAL || expr === EXPR.BLINK ? 0 : expr === EXPR.SMILE ? 0.003 : expr === EXPR.FROWN ? -0.004 : expr === EXPR.PAIN ? -0.002 : 0.002;

  for (const s of [-1, 1]) {
    const inner = s * 0.017, outer = s * (young ? 0.048 : 0.046), mid = s * 0.031;
    if (closed || squint) {
      // сомкнутые веки: плотная дуга ресниц
      const y0 = eyeY - (squint ? 0.001 : 0.0025);
      fill([[inner, y0], [mid, eyeY + 0.0022, outer, y0], [mid, eyeY - 0.0038, inner, y0]], '#2b1c18');
      if (L.age > 35) soft(mid, eyeY + 0.012, 0.016, 0.004, warm, 0.35);
    } else {
      const almond = [[inner, eyeY - 0.002], [mid, eyeY + eyeH * 1.35, outer, eyeY + 0.002], [mid, eyeY - eyeH * 1.05, inner, eyeY - 0.002]];
      fill(almond, '#f4f1ee');
      ctx.save(); ctx.beginPath(); ctx.moveTo(X(almond[0][0]), Y(almond[0][1]));
      for (const p of almond.slice(1)) ctx.quadraticCurveTo(X(p[0]), Y(p[1]), X(p[2]), Y(p[3]));
      ctx.closePath(); ctx.clip();
      const ix = X(mid), iy = Y(eyeY), ry = Math.max(1.2, (eyeH * (young ? 0.95 : 1.1)) / HEAD_H * H), rx = Math.max(1.1, ry * (young ? 0.9 : 0.75));
      const g = ctx.createLinearGradient(0, iy - ry, 0, iy + ry);
      g.addColorStop(0, css(T.iris.map(v => v * 0.35))); g.addColorStop(0.55, css(T.iris)); g.addColorStop(1, css(T.iris.map(v => Math.min(1, v * 1.8 + 0.08))));
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(ix, iy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = col('#17100e'); ctx.beginPath(); ctx.ellipse(ix, iy - ry * 0.1, rx * 0.45, ry * 0.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(ix - rx * 0.35, iy - ry * 0.4, Math.max(0.7, rx * (young ? 0.27 : 0.2)), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      // верхнее веко
      fill([[inner, eyeY - 0.001], [mid, eyeY + eyeH * 1.35, outer, eyeY + 0.002], [outer + s * 0.003, eyeY + 0.005], [mid, eyeY + eyeH * 1.9, inner, eyeY - 0.001]], '#2b1c18');
      if (expr === EXPR.SMILE) soft(mid, eyeY - eyeH * 1.1, 0.014, 0.004, warm, 0.45);
    }
    // брови: наклон зависит от выражения
    const by = eyeY + (young ? 0.024 : 0.015) + browRaise;
    const t = (young ? 0.0045 : (L.brow || (L.age || 30) > 45) ? 0.009 : 0.0072) * T.browThick;
    let innerDy = T.browTilt * 0.006, outerDy = 0;
    if (expr === EXPR.FROWN || expr === EXPR.PAIN) innerDy -= 0.008;
    if (expr === EXPR.SHOUT) innerDy += 0.003;
    if (expr === EXPR.SMILE) innerDy += 0.002;
    if (squint) innerDy -= 0.004;
    fill([[s * 0.012, by - 0.002 + innerDy], [s * 0.03, by + 0.006 + (innerDy + outerDy) / 2, s * 0.052, by + 0.001 + outerDy],
      [s * 0.03, by + 0.006 - t + (innerDy + outerDy) / 2, s * 0.012, by - 0.002 - t * 0.8 + innerDy]], css(hair.map(v => v * 0.6), 0.95));
  }

  // нос
  soft(0.008, 0.068, 0.006, 0.003, warm, 0.6);
  for (const s of [-1, 1]) soft(s * 0.012 * T.nose, 0.061, 0.004, 0.0025, [0.35, 0.2, 0.16], 0.55);

  // повязка на правом глазу
  if (L.patch) {
    fill([[-0.092, 0.150], [0.092, 0.118], [0.092, 0.110], [-0.092, 0.142]], '#1d1712');
    fill([[0.016, 0.122], [0.032, 0.130, 0.049, 0.118], [0.045, 0.092, 0.032, 0.093], [0.019, 0.096, 0.016, 0.122]], '#191310');
  }

  // рот и артикуляция
  const my = 0.046, mw = (young ? 0.015 : 0.023) * T.mouth;
  const lip = css([skin[0] * 0.60, skin[1] * 0.36, skin[2] * 0.34]);
  const cavity = '#2b1512';
  if (L.moustache && !L.hasBeard) {
    fill([[-0.027, 0.050], [-0.012, 0.068, 0, 0.061], [0.012, 0.068, 0.027, 0.050], [0, 0.060, -0.027, 0.050]], css(hair));
  }
  switch (expr) {
    case EXPR.TALK_A:
      ell(0, my - 0.001, mw * 0.62, 0.0105, cavity);
      fill([[-mw * 0.55, my + 0.0075], [0, my + 0.0095, mw * 0.55, my + 0.0075], [0, my + 0.0065, -mw * 0.55, my + 0.0075]], '#e8e0d0');
      ell(0, my - 0.0085, mw * 0.42, 0.004, [0.62, 0.25, 0.22]);
      break;
    case EXPR.TALK_O:
      ell(0, my - 0.002, mw * 0.44, 0.0118, cavity);
      ell(0, my - 0.0085, mw * 0.30, 0.0045, [0.62, 0.25, 0.22]);
      break;
    case EXPR.TALK_M:
      fill([[-mw, my + 0.0005], [0, my + 0.002, mw, my + 0.0005], [0, my - 0.0025, -mw, my + 0.0005]], lip);
      break;
    case EXPR.SMILE:
      fill([[-mw * 1.12, my + 0.006], [0, my - 0.004, mw * 1.12, my + 0.006], [0, my - 0.0005, -mw * 1.12, my + 0.006]], lip);
      fill([[-mw * 0.8, my + 0.004], [0, my - 0.0005, mw * 0.8, my + 0.004], [0, my + 0.0008, -mw * 0.8, my + 0.004]], '#e6ddc9');
      for (const s of [-1, 1]) soft(s * mw * 1.25, my + 0.011, 0.005, 0.005, warm, 0.5);
      break;
    case EXPR.FROWN:
      fill([[-mw * 1.02, my - 0.004], [0, my + 0.003, mw * 1.02, my - 0.004], [0, my - 0.002, -mw * 1.02, my - 0.004]], lip);
      for (const s of [-1, 1]) soft(s * 0.03, 0.07, 0.006, 0.012, warm, 0.4);
      break;
    case EXPR.SHOUT:
      ell(0, my - 0.002, mw * 0.92, 0.017, cavity);
      fill([[-mw * 0.78, my + 0.012], [0, my + 0.0165, mw * 0.78, my + 0.012], [0, my + 0.0095, -mw * 0.78, my + 0.012]], '#ece4d4');
      ell(0, my - 0.012, mw * 0.55, 0.0055, [0.64, 0.26, 0.23]);
      break;
    case EXPR.PAIN:
      fill([[-mw * 1.05, my], [0, my + 0.004, mw * 1.05, my], [0, my - 0.004, -mw * 1.05, my]], cavity);
      fill([[-mw * 0.88, my + 0.0004], [0, my + 0.0028, mw * 0.88, my + 0.0004], [0, my - 0.0018, -mw * 0.88, my + 0.0004]], '#e8dfce');
      ctx.strokeStyle = css([skin[0] * 0.45, skin[1] * 0.28, skin[2] * 0.25], 0.7); ctx.lineWidth = 0.6;
      for (const x of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(X(x * mw), Y(my - 0.002)); ctx.lineTo(X(x * mw), Y(my + 0.0028)); ctx.stroke(); }
      break;
    case EXPR.SLEEP:
      ell(0, my - 0.001, mw * 0.42, 0.0038, cavity);
      break;
    default:
      fill([[-mw, my], [0, my + 0.0022, mw, my], [0, my - 0.0024, -mw, my]], lip);
  }
  soft(0, my - 0.008, 0.013, 0.005, [0.85, 0.45, 0.40], 0.35);

  // морщины, шрам
  if ((L.age || 30) > 30) for (const s of [-1, 1]) {
    soft(s * 0.025, 0.061, 0.006, 0.020, warm, 0.35 + old * 0.4);
    soft(s * 0.03, 0.097, 0.018, 0.004, warm, 0.25 + old * 0.4);
    soft(s * 0.02, 0.156, 0.028, 0.004, warm, old * 0.6);
  }
  if (L.scar) fill([[0.040, 0.098], [0.052, 0.078, 0.046, 0.056], [0.047, 0.078, 0.040, 0.098]], css([skin[0] * 0.92, skin[1] * 0.62, skin[2] * 0.58]));

  // волосы по бокам и затылку (под геометрией шапки/шляпы)
  if (!L.bald) {
    ctx.fillStyle = css(hair);
    ctx.fillRect(0, 0, S, Y(0.17));                                          // верх/затылок
    ctx.fillRect(0, Y(0.18), S * 0.17, Y(0.045) - Y(0.18));                   // левый висок
    ctx.fillRect(S * 0.83, Y(0.18), S * 0.17, Y(0.045) - Y(0.18));
    if (L.whisk && !young) for (const s of [-1, 1]) {
      fill([[s * 0.080, 0.17], [s * 0.092, 0.17], [s * 0.092, 0.07], [s * 0.080, 0.082, s * 0.076, 0.13]], css(hair));
    }
  }
  ctx.restore();
}

// ---------- атлас ----------
export function createFaceAtlas(scene, opt = {}) {
  const L = faceLayoutFor(opt);
  const sheets = [];
  // лист создаём по мере надобности: обычно вся команда помещается на первый (21 место),
  // второй лист (и его текстура) появляется, только когда на палубе больше 21 человека
  function sheetAt(i) {
    if (sheets[i]) return sheets[i];
    const tex = new DynamicTexture('crewFaces' + i, { width: L.TEX_W, height: L.TEX_H }, scene, true);
    const ctx = tex.getContext();
    ctx.fillStyle = '#ffffff'; ctx.fillRect((L.COLS - 1) * L.CW, 0, L.CW, L.TEX_H); // белый столбец для волос/шляп
    tex.update(true);
    tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;
    const mat = new StandardMaterial('crewFace' + i, scene);
    mat.diffuseTexture = tex;
    mat.specularColor = new Color3(0.02, 0.018, 0.016);
    mat.emissiveColor = new Color3(0.035, 0.03, 0.025);
    mat.backFaceCulling = false; mat.twoSidedLighting = true;
    return (sheets[i] = { tex, ctx, mat });
  }
  sheetAt(0);
  const slots = new Map(); // id человека -> место в атласе
  const free = [];          // освобождённые места (фигурка ушла с палубы)
  let next = 0;
  const capacity = L.ROWS * L.SHEETS;

  function slotFor(p) {
    if (slots.has(p.id)) return slots.get(p.id);
    let slot;
    if (free.length) slot = free.pop();
    else if (next < capacity) slot = next++;
    else { // запас мест кончился (не должен при 42 местах и 14 фигурках) — забираем самое старое место
      const first = slots.entries().next().value; slots.delete(first[0]); slot = first[1].slot;
    }
    const sheet = Math.floor(slot / L.ROWS), row = slot % L.ROWS;
    const sh = sheetAt(sheet), lk = looks(p), tr = faceTraits(p, lk);
    for (let e = 0; e < EXPR_COUNT; e++) paintFaceCell(sh.ctx, e * L.CW, row * L.CH, L.CW, L.CH, lk, tr, e);
    sh.tex.update(true);
    const rec = { slot, sheet, row, material: sh.mat, layout: L };
    slots.set(p.id, rec);
    return rec;
  }
  function release(p) {
    const rec = slots.get(typeof p === 'string' ? p : p.id);
    if (!rec) return;
    slots.delete(typeof p === 'string' ? p : p.id);
    free.push(rec.slot);
  }
  return { slotFor, release, sheets, get materials() { return sheets.map(s => s.mat); }, layout: L };
}
