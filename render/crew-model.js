// CrewRenderer (геометрия): моряк 1765 года. Внешность целиком из looks(p) — того же, что рисует портрет.
// Одна скелетная сетка на фигурку (26 костей) + отдельная голова с UV в атлас лиц.
// Три уровня детализации (LOD0/1/2) делят один скелет: 2 draw call на фигурку вместо 10.
import { Mesh, VertexData, TransformNode, StandardMaterial, Color3, Skeleton, Bone, Matrix, VertexBuffer } from '../vendor/babylon.js';
import { looks, BUCKLE } from '../looks.js';
import { HEAD_H, headU, headV, whiteUV, colShift } from './crew-face.js';

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const shade = (c, k) => c.map(v => Math.min(1, v * k));
const WHITE = [1, 1, 1];
let skSeq = 0;

// ---------- скелет ----------
// [имя, родитель, x, y, z] — локальный сдвиг от родителя в позе покоя (метры, +Z — нос)
export const SKEL = [
  ['root', null, 0, 0, 0],
  ['hips', 'root', 0, 0.92, 0],
  ['spine', 'hips', 0, 0.04, 0],
  ['chest', 'spine', 0, 0.24, 0],
  ['neck', 'chest', 0, 0.22, 0],
  ['head', 'neck', 0, 0.08, 0],
  ['shoulderL', 'chest', -0.13, 0.165, 0],
  ['upperArmL', 'shoulderL', -0.075, 0, 0],
  ['forearmL', 'upperArmL', 0, -0.30, 0],
  ['handL', 'forearmL', 0, -0.29, 0],
  ['shoulderR', 'chest', 0.13, 0.165, 0],
  ['upperArmR', 'shoulderR', 0.075, 0, 0],
  ['forearmR', 'upperArmR', 0, -0.30, 0],
  ['handR', 'forearmR', 0, -0.29, 0],
  ['skirtF', 'hips', 0, 0, 0.11],
  ['skirtB', 'hips', 0, 0, -0.11],
  ['skirtL', 'hips', -0.15, 0, 0],
  ['skirtR', 'hips', 0.15, 0, 0],
  ['kerchief', 'chest', 0, 0.18, 0.092],
  ['braid', 'head', 0, 0.05, -0.10],
  ['thighL', 'hips', -0.105, 0, 0],
  ['shinL', 'thighL', 0, -0.42, 0],
  ['footL', 'shinL', 0, -0.40, 0],
  ['thighR', 'hips', 0.105, 0, 0],
  ['shinR', 'thighR', 0, -0.42, 0],
  ['footR', 'shinR', 0, -0.40, 0]
];

function makeSkeleton(scene) {
  const sk = new Skeleton('crew', 'crew' + (++skSeq), scene);
  const bones = {}, index = {}, world = {}, order = [];
  for (const [name, parent, x, y, z] of SKEL) {
    const pb = parent ? bones[parent] : null;
    const b = new Bone(name, sk, pb, Matrix.Translation(x, y, z));
    bones[name] = b; index[name] = order.length; order.push(b);
    const p = parent ? world[parent] : { x: 0, y: 0, z: 0 };
    world[name] = { x: p.x + x, y: p.y + y, z: p.z + z };
    b.home = { x, y, z };
  }
  sk.bones = order;
  return { sk, bones, index, world };
}

// ---------- сборщик геометрии ----------
// Всё копится в мировых (модельных) координатах позы покоя; вершине назначаются до 4 костей.
function makeBuilder(sk, withUV, layout, row) {
  const positions = [], colors = [], indices = [], mi = [], mw = [], uvs = [];
  let off = { x: 0, y: 0, z: 0 }, bone = 0;
  const WUV = layout ? whiteUV(layout, row) : [0.9, 0.5];

  function solid(name) { off = sk.world[name]; bone = sk.index[name]; }
  function push(pts, tris, color, o = {}) {
    const base = positions.length / 3, ox = off.x, oy = off.y, oz = off.z;
    for (let i = 0; i < pts.length; i++) {
      const x = ox + pts[i][0], y = oy + pts[i][1], z = oz + pts[i][2];
      positions.push(x, y, z);
      const c = typeof color === 'function' ? color(x, y, z) : color;
      colors.push(c[0], c[1], c[2], 1);
      const w = o.w ? o.w(x, y, z) : [[bone, 1]];
      for (let k = 0; k < 4; k++) { mi.push(w[k] ? w[k][0] : 0); mw.push(w[k] ? w[k][1] : 0); }
      if (withUV) { const uv = o.uvs ? o.uvs[i] : (o.uv || WUV); uvs.push(uv[0], uv[1]); }
    }
    for (let k = 0; k < tris.length; k++) indices.push(base + tris[k]);
  }
  // профиль [[y, rx, rz, dz?, волна?]] снизу вверх; замыкается сверху и снизу
  function loft(profile, color, o = {}) {
    const n = Math.max(4, o.seg ?? 14), pts = [], tris = [], luv = withUV ? [] : null;
    const ox = o.x || 0, oy = o.y || 0, oz = o.z || 0;
    const rows = [[profile[0][0], 0, 0, profile[0][3]], ...profile, [profile.at(-1)[0], 0, 0, profile.at(-1)[3]]];
    for (const [y, rx, rz, dz = 0, fold = 0] of rows) for (let i = 0; i <= n; i++) {
      const t = i / n, a = o.angleFn ? o.angleFn(t) : t * Math.PI * 2, f = 1 + fold * Math.sin(a * 7);
      pts.push([ox + Math.sin(a) * rx * f, oy + y, oz + dz + Math.cos(a) * rz * f]);
      if (luv) luv.push(o.uvFn ? o.uvFn(a, y) : (o.uv || WUV));
    }
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + n + 1; tris.push(a, a + 1, b, a + 1, b + 1, b); }
    push(pts, tris, color, { ...o, uvs: luv });
  }
  function ball(x, y, z, rx, ry, rz, color, o = {}) {
    const prof = [], k = Math.max(3, o.rows ?? 7), from = o.from ?? -1, to = o.to ?? 1;
    for (let j = 0; j <= k; j++) { const t = (from + (to - from) * j / k) * Math.PI / 2; prof.push([Math.sin(t) * ry, Math.cos(t) * rx, Math.cos(t) * rz]); }
    loft(prof, color, { ...o, x, y, z, seg: o.seg ?? 10 });
  }
  function box(x, y, z, w, h, d, color, yaw = 0, pitch = 0, o = {}) {
    const pts = [], tris = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? 0.5 : -0.5) * w, ly = (i & 2 ? 0.5 : -0.5) * h, lz = (i & 4 ? 0.5 : -0.5) * d;
      const yy = ly * cp - lz * sp, zz = ly * sp + lz * cp;
      pts.push([x + lx * cy + zz * sy, y + yy, z - lx * sy + zz * cy]);
    }
    push(pts, tris, color, { ...o, uvs: o.uvs || null });
  }
  // прядь/конец шнура: сужающийся жгут по кривой a → b → c
  function lock(a, b, c, r, color, o = {}) {
    const N = withUV ? 7 : 5, M = withUV ? 7 : 5, pts = [], tris = [], luv = withUV ? [] : null;
    for (let j = 0; j <= N; j++) {
      const t = j / N, u = 1 - t, w = r * Math.max(0.04, 1 - t * t);
      const p = [0, 1, 2].map(k => u * u * a[k] + 2 * u * t * b[k] + t * t * c[k]);
      for (let i = 0; i <= M; i++) { const g = i / M * Math.PI * 2; pts.push([p[0] + Math.sin(g) * w, p[1], p[2] + Math.cos(g) * w * 0.6]); if (luv) luv.push(o.uv || WUV); }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < M; i++) { const q = j * (M + 1) + i, d = q + M + 1; tris.push(q, d, q + 1, q + 1, d, d + 1); }
    push(pts, tris, color, { ...o, uvs: luv });
  }
  function finish(scene, name, material, parent, updatable = false) {
    const m = new Mesh(name, scene), vd = new VertexData(), normals = [];
    VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
    const data = { positions, indices, colors, normals, matricesIndices: new Float32Array(mi), matricesWeights: new Float32Array(mw) };
    if (withUV) data.uvs = uvs;
    Object.assign(vd, data);
    vd.applyToMesh(m, updatable);
    m.material = material; m.parent = parent; m.isPickable = false;
    m.skeleton = sk.sk; m.numBoneInfluencers = 4;
    return m;
  }
  return { solid, push, loft, ball, box, lock, finish, get tris() { return indices.length / 3; }, uvs };
}

// ---------- геометрия фигурки ----------
function buildGeometry(sk, L, p, lod, rec) {
  const layout = rec.layout, row = rec.row;
  const B = sk.index;
  const d0 = lod === 0, d1 = lod <= 1;
  const seg = n => Math.max(4, Math.round(n * (lod === 0 ? 1 : lod === 1 ? 0.6 : 0.4)));
  const rows = n => Math.max(3, Math.round(n * (lod === 0 ? 1 : lod === 1 ? 0.75 : 0.5)));
  const body = makeBuilder(sk, false, null, 0);
  const head = makeBuilder(sk, true, layout, row);

  const { officer, canifas, hasTie, hasKerchief, hasVest, boots, headwear, hatTilt, bald, phase, boy, cadet } = L;
  const role = p.role || 'sailor';
  const skin = rgb(L.skin), hair = rgb(L.hairCol), coat = rgb(L.coat), lining = rgb(L.lining), shirt = rgb(L.shirt),
    trousers = rgb(L.trousers), stock = rgb(L.stock), leather = rgb(L.leather), head1 = rgb(L.headCol), head2 = rgb(L.headCol2), gold = rgb(BUCKLE);
  const cloth = canifas
    ? (x, y, z) => Math.floor((Math.atan2(x, z) / Math.PI + 1) * 8) % 2 ? rgb(L.canifasDark) : rgb(L.canifasLight)
    : coat;
  const fw = L.faceScale ?? 1;       // ширина лица/головы из looks
  const bw = 0.96 + (L.build ?? 0.5) * 0.08; // полнота торса

  // веса: торс плавно гнётся в поясе (hips → spine → chest)
  const wTorso = (x, y, z) => {
    if (y <= 0.99) return [[B.hips, 1]];
    if (y < 1.10) { const t = (y - 0.99) / 0.11; return [[B.hips, 1 - t], [B.spine, t]]; }
    if (y < 1.24) { const t = (y - 1.10) / 0.14; return [[B.spine, 1 - t], [B.chest, t]]; }
    return [[B.chest, 1]];
  };
  // полы кафтана: сверху держатся за таз, ниже распределяются по четырём костям-полам
  const skirtAngles = [[B.skirtF, 0], [B.skirtR, Math.PI / 2], [B.skirtB, Math.PI], [B.skirtL, -Math.PI / 2]];
  const wTail = (x, y, z) => {
    const t = Math.max(0, Math.min(1, (0.95 - y) / 0.25));
    if (t < 0.01) return [[B.hips, 1]];
    const a = Math.atan2(x, z), out = [[B.hips, 1 - t]], parts = [];
    for (const [bi, ang] of skirtAngles) {
      let d = Math.abs(a - ang); if (d > Math.PI) d = Math.PI * 2 - d;
      const w = Math.pow(Math.max(0, Math.cos(Math.min(Math.PI / 2, d))), 2);
      if (w > 0.001) parts.push([bi, w]);
    }
    // не больше трёх полов + таз (лимит — 4 кости на вершину)
    parts.sort((p, q) => q[1] - p[1]);
    parts.length = Math.min(3, parts.length);
    const sum = parts.reduce((s, p) => s + p[1], 0) || 1;
    for (const [bi, w] of parts) out.push([bi, t * w / sum]);
    return out;
  };

  // ----- ноги -----
  for (const side of [-1, 1]) {
    const sfx = side < 0 ? 'L' : 'R';
    body.solid('thigh' + sfx);
    const wide = officer ? 1 : 1.16;
    body.loft([[-0.45, 0.062 * wide, 0.064 * wide], [-0.30, 0.07 * wide, 0.074 * wide], [-0.12, 0.086, 0.092], [0.03, 0.092, 0.098]], trousers, { seg: seg(14) });
    if (d0) body.box(0, -0.27, 0.072 * wide, 0.085, 0.07, 0.014, shade(trousers, 0.9), 0, 0.06);
    body.solid('shin' + sfx);
    const low = boots ? trousers : stock;
    body.loft([[-0.42, 0.038, 0.042], [-0.34, 0.04, 0.045], [-0.18, 0.064, 0.072, -0.012], [-0.07, 0.056, 0.062], [0.01, 0.06, 0.064]], low, { seg: seg(14) });
    if (boots) body.loft([[-0.46, 0.058, 0.066], [-0.30, 0.052, 0.058], [-0.16, 0.074, 0.08], [-0.12, 0.078, 0.084]], leather, { seg: seg(14) });
    else body.loft([[-0.03, 0.064, 0.068], [0.015, 0.064, 0.068]], shade(trousers, 0.8), { seg: seg(14) });
    body.solid('foot' + sfx);
    body.ball(0, -0.055, 0.055, 0.06, 0.042, 0.135, leather, { seg: seg(10), rows: rows(7) });
    body.box(0, -0.095, 0.045, 0.1, 0.022, 0.23, shade(leather, 0.6));
    if (d0) {
      body.box(0, -0.095, -0.055, 0.092, 0.028, 0.07, shade(leather, 0.55));
      body.ball(0, -0.02, 0.155, 0.045, 0.032, 0.045, leather, { seg: seg(8), rows: 4 });
      if (!boots) body.box(0, -0.03, 0.13, 0.052, 0.018, 0.034, gold, 0, 0.35);
    }
  }

  // ----- торс (координаты — как у прежнего torso: начало на тазу, y=0.92 в модели) -----
  body.solid('hips');
  const tail = officer ? -0.36 : -0.22;
  body.loft([[tail, 0.215, 0.165, 0, 0.05], [tail * 0.5, 0.19, 0.142, 0, 0.035], [0.05, 0.158, 0.11]], cloth, { seg: seg(28), w: wTail });
  body.loft([[-0.02, 0.165 * bw, 0.115 * bw], [0.08, 0.152 * bw, 0.104 * bw], [0.17, 0.142 * bw, 0.098 * bw], [0.30, 0.172 * bw, 0.122 * bw, 0.008], [0.41, 0.195 * bw, 0.115 * bw], [0.465, 0.17 * bw, 0.095 * bw], [0.50, 0.075, 0.066]], cloth, { seg: seg(16), w: wTorso });
  if (hasVest) {
    const vest = officer ? rgb('#e8e3d3') : shirt;
    body.box(0, 0.25, 0.114, 0.095, 0.30, 0.025, vest, 0, 0, { w: wTorso });
    if (d0) for (let i = 0; i < 5; i++) body.ball(0, 0.14 + i * 0.058, 0.13, 0.01, 0.01, 0.008, officer ? gold : leather, { rows: 3, seg: 6, w: wTorso });
  }
  for (const s of [-1, 1]) body.box(s * 0.066, 0.33, 0.116, 0.028, 0.28, 0.02, canifas ? lining : shade(coat, 0.78), 0, 0, { w: wTorso });
  body.loft([[0.135, 0.156 * bw, 0.11 * bw], [0.175, 0.153 * bw, 0.108 * bw]], leather, { seg: seg(16), w: wTorso });
  body.box(0, 0.155, 0.116, 0.05, 0.036, 0.016, gold, 0, 0, { w: wTorso });
  if (officer) {
    if (d1) for (const y of [0.22, 0.30, 0.38]) for (const s of [-1, 1]) body.ball(s * 0.092, y, 0.118, 0.014, 0.014, 0.01, gold, { rows: 3, seg: 6, w: wTorso });
    for (const s of [-1, 1]) {
      body.ball(s * 0.18, 0.475, 0, 0.058, 0.018, 0.052, gold, { w: wTorso });
      if (d0) for (let i = -2; i <= 2; i++) body.box(s * 0.235, 0.45, i * 0.018, 0.008, 0.05, 0.008, gold, 0, 0, { w: wTorso });
    }
  } else if (d1) {
    for (let i = 0; i < 4; i++) body.ball(0.055, 0.18 + i * 0.065, 0.128, 0.009, 0.009, 0.007, leather, { rows: 3, seg: 6, w: wTorso });
  }
  body.loft([[0.475, 0.08, 0.072], [0.515, 0.062, 0.06]], lining, { seg: seg(14), w: wTorso });
  if (d0) for (const s of [-1, 1]) body.box(s * 0.075, 0.30, 0.07 * bw, 0.07, 0.012, 0.03, shade(coat, 0.85), 0, 0, { w: wTorso }); // клапаны карманов
  // шея
  body.solid('neck');
  body.loft([[-0.01, 0.048, 0.048], [0.10, 0.044, 0.046]], skin, { seg: seg(10) });
  // галстук/платок на шее
  body.solid('hips');
  if (hasTie) body.box(0, 0.465, 0.092, 0.06, 0.09, 0.025, rgb(L.tieCol), 0, -0.2, { w: wTorso });
  if (hasKerchief) {
    body.loft([[0.49, 0.072, 0.068], [0.525, 0.056, 0.056]], rgb(L.kerchiefCol), { seg: seg(12), w: wTorso });
    if (d1) {
      body.solid('kerchief'); // начало кости (0, 1.38, 0.092) в модели; локально = торс-local − (0, 0.46, 0.092)
      body.box(0, -0.005, 0.004, 0.05, 0.085, 0.018, rgb(L.kerchiefCol), 0, -0.25);
      if (d0) {
        body.box(-0.018, -0.085, 0.008, 0.028, 0.11, 0.012, shade(rgb(L.kerchiefCol), 0.9), 0.25, 0.12);
        body.box(0.016, -0.075, 0.006, 0.026, 0.095, 0.012, rgb(L.kerchiefCol), -0.2, -0.1);
      }
      body.solid('hips');
    }
  }
  // ----- предметы и одежда по ролям -----
  if (d1) {
    if (role === 'bosun' || role === 'mate') { // дудка на шнуре
      body.box(0.055, 0.31, 0.128, 0.012, 0.055, 0.012, rgb('#d8c58a'), 0, 0.35, { w: wTorso });
      body.ball(0.047, 0.282, 0.135, 0.016, 0.018, 0.014, gold, { rows: 4, seg: 8, w: wTorso });
      if (d0) body.lock([-0.06, 0.44, 0.075], [0.0, 0.38, 0.125], [0.055, 0.33, 0.13], 0.005, rgb('#b8a888'), { w: wTorso });
    } else if (role === 'cook') { // передник и черпак
      body.box(0, 0.09, 0.12, 0.17, 0.56, 0.02, shade(shirt, 1.02), 0, 0, { w: wTorso });
      if (d0) for (const s of [-1, 1]) body.box(s * 0.06, 0.42, 0.115, 0.018, 0.16, 0.015, shirt, -s * 0.2, 0, { w: wTorso });
      body.box(0.13, 0.08, 0.1, 0.018, 0.24, 0.018, rgb('#6b4a2a'), 0, 0.12, { w: wTorso });
      body.ball(0.13, 0.19, 0.1, 0.032, 0.022, 0.03, rgb('#7a5630'), { rows: 4, seg: 8, w: wTorso });
    } else if (role === 'carpenter') { // кожаный передник и молоток
      body.box(0, 0.06, 0.12, 0.16, 0.5, 0.02, rgb('#5a3a22'), 0, 0, { w: wTorso });
      body.box(-0.14, 0.12, 0.115, 0.022, 0.23, 0.022, rgb('#8a6a40'), 0.1, 0.1, { w: wTorso });
      body.box(-0.14, 0.235, 0.115, 0.075, 0.032, 0.038, rgb('#4a4a50'), 0.1, 0.1, { w: wTorso });
    } else if (role === 'clerk') { // чернильница и бумаги
      body.box(0.12, 0.135, 0.118, 0.04, 0.05, 0.035, rgb('#1c1a18'), 0, 0.05, { w: wTorso });
      body.box(-0.12, 0.11, 0.06, 0.035, 0.16, 0.085, rgb('#e9e3d5'), 0, 0.1, { w: wTorso });
    } else if (role === 'sailmaker') { // свёрток парусины у пояса
      body.loft([[0.05, 0.04, 0.05], [0.10, 0.05, 0.06], [0.15, 0.045, 0.055]], rgb('#cfc6ae'), { x: -0.15, z: 0.04, seg: seg(10), w: wTorso });
    } else if (role === 'navigator' || role === 'michman' || role === 'cadet') { // подзорная труба у пояса
      body.box(0.175, 0.105, 0.02, 0.034, 0.034, 0.2, rgb('#3a2e22'), 0.15, 0, { w: wTorso });
      if (d0) for (const xx of [0.16, 0.192]) body.box(xx, 0.105, 0.02, 0.04, 0.04, 0.04, gold, 0.15, 0, { w: wTorso });
    }
  }

  // ----- руки -----
  for (const side of [-1, 1]) {
    const sfx = side < 0 ? 'L' : 'R';
    body.solid('upperArm' + sfx);
    body.ball(-side * 0.012, -0.012, 0, 0.062, 0.058, 0.062, cloth, { seg: seg(10), rows: rows(7) });
    body.loft([[-0.31, 0.04, 0.042], [-0.16, 0.047, 0.05], [-0.02, 0.056, 0.058]], cloth, { seg: seg(14) });
    if (d0) body.loft([[-0.26, 0.046, 0.048], [-0.22, 0.05, 0.052]], cloth, { seg: seg(12) });
    body.solid('forearm' + sfx);
    body.loft([[-0.25, 0.032, 0.034], [-0.10, 0.043, 0.045], [0.012, 0.043, 0.045]], cloth, { seg: seg(14) });
    body.loft([[-0.285, 0.052, 0.054], [-0.22, 0.047, 0.049]], lining, { seg: seg(14) });
    if (officer && d0) for (const x of [-1, 0, 1]) body.ball(x * 0.022, -0.252, 0.048, 0.008, 0.008, 0.006, gold, { rows: 3, seg: 6 });
    body.solid('hand' + sfx);
    body.ball(0, -0.025, 0.004, 0.024, 0.04, 0.036, skin, { seg: seg(10), rows: rows(6) });
    if (d1) {
      body.ball(0, -0.070, 0.010, 0.02, 0.028, 0.03, shade(skin, 0.95), { seg: seg(9), rows: rows(5) });
      body.ball(-side * 0.022, -0.022, 0.032, 0.012, 0.028, 0.012, skin, { seg: seg(8), rows: rows(4) });
      if (d0) for (let i = 0; i < 4; i++) body.ball(-0.024 + i * 0.016, -0.088 + Math.abs(i - 1.5) * 0.004, 0.010, 0.008, 0.02, 0.011, shade(skin, i % 2 ? 0.95 : 0.92), { seg: 6, rows: 3 });
    }
    if (role === 'sailmaker' && side > 0 && d0) body.ball(0.008, -0.03, 0.03, 0.026, 0.03, 0.02, rgb('#5a3a22'), { seg: 8, rows: 4 }); // парусная «ладонь»
  }

  // ----- голова (UV в атлас лиц; волосы/шляпы — цветом вершин по белому столбцу) -----
  const WUV = whiteUV(layout, row);
  head.solid('head');
  const angleFn = t => { const q = t * 2 - 1; return Math.sign(q) * Math.pow(Math.abs(q), 1.35) * Math.PI; };
  head.loft(
    [[0.0, 0.035 * fw, 0.042, 0.022], [0.025, 0.064 * fw, 0.07, 0.014], [0.065, 0.082 * fw, 0.09, 0.004], [0.11, 0.088 * fw, 0.098], [0.16, 0.084 * fw, 0.095, -0.004], [0.195, 0.058 * fw, 0.07, -0.008], [0.21, 0.02 * fw, 0.03, -0.008]],
    WHITE, { seg: lod === 0 ? 32 : lod === 1 ? 14 : 9, angleFn, uvFn: (a, y) => [headU(layout, a), headV(layout, row, Math.max(0, Math.min(HEAD_H, y)))] }
  );
  if (d1) for (const s of [-1, 1]) head.ball(s * 0.089 * fw, 0.105, -0.005, 0.014, 0.028, 0.018, shade(skin, 0.94), { rows: rows(4), seg: seg(7), uv: WUV });
  if (!bald) {
    head.ball(0, 0.135, -0.022, 0.097 * fw, 0.09, 0.095, hair, { from: -0.15, seg: seg(12), rows: rows(7), uv: WUV });
    head.ball(0, 0.08, -0.06, 0.078 * fw, 0.08, 0.052, hair, { seg: seg(10), rows: rows(6), uv: WUV });
    if (d0) for (const s of [-1, 1]) {
      head.lock([s * 0.06, 0.19, 0.045], [s * 0.085, 0.15, 0.035], [s * 0.088, 0.10, 0.02], 0.014, hair, { uv: WUV });
      head.lock([s * 0.05, 0.18, -0.07], [s * 0.075, 0.12, -0.085], [s * 0.07, 0.06, -0.08], 0.015, shade(hair, 0.92), { uv: WUV });
    }
    if (d1 && (officer || phase > 3)) {
      head.solid('braid'); // локально от (0, 1.55, −0.10)
      head.loft([[-0.14, 0.012, 0.012], [-0.07, 0.028, 0.026], [0.01, 0.032, 0.03]], hair, { z: -0.01, seg: seg(8), uv: WUV });
      head.ball(0, 0.005, -0.015, 0.036, 0.014, 0.034, [0.05, 0.04, 0.04], { seg: seg(8), rows: 4, uv: WUV });
      head.solid('head');
    }
  }
  if (headwear === 'knit') {
    head.ball(0, 0.168, -0.008, 0.103 * fw, 0.085, 0.108, head1, { from: 0, seg: seg(14), rows: rows(7), uv: WUV });
    head.loft([[0.155, 0.104 * fw, 0.11], [0.19, 0.103 * fw, 0.108]], head2, { z: -0.008, seg: seg(16), uv: WUV });
    if (d1) head.ball(0.02, 0.25, -0.05, 0.028, 0.028, 0.028, head2, { seg: seg(8), rows: rows(5), uv: WUV });
    if (d0) for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2, sx = Math.sin(a), cz = Math.cos(a);
      head.lock([sx * 0.08, 0.165, -0.008 + cz * 0.085], [sx * 0.1, 0.185, -0.008 + cz * 0.104], [sx * 0.097, 0.21, -0.008 + cz * 0.101], 0.009, head2, { uv: WUV });
    }
  } else if (headwear === 'kerchief') {
    head.ball(0, 0.155, -0.008, 0.102 * fw, 0.078, 0.108, head1, { from: 0, seg: seg(14), rows: rows(7), uv: WUV });
    head.loft([[0.148, 0.102 * fw, 0.108], [0.17, 0.103 * fw, 0.109]], shade(head1, 0.85), { z: -0.008, seg: seg(16), uv: WUV });
    head.ball(0.085, 0.14, -0.07, 0.025, 0.02, 0.025, head1, { seg: seg(8), rows: rows(4), uv: WUV });
    if (d1) head.box(0.1, 0.1, -0.08, 0.03, 0.08, 0.008, head1, 0.6, 0.3, { uv: WUV });
  } else {
    // треуголка: тулья и три подогнутых поля
    head.ball(0, 0.175, -0.008, 0.096 * fw, 0.075, 0.102, head1, { from: 0, seg: seg(12), rows: rows(6), uv: WUV });
    const n = lod === 0 ? 36 : lod === 1 ? 20 : 12, pts = [], tris = [], edge = officer ? gold : shade(head1, 1.5);
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i <= n; i++) {
      const a = i / n * Math.PI * 2 + hatTilt * 0.3;
      const corner = Math.pow((1 + Math.cos(3 * a)) / 2, 1.6);
      const r = ring === 0 ? 0.096 : 0.125 + corner * 0.075 - (ring === 2 ? 0.004 : 0);
      const y = 0.178 + (ring === 0 ? 0 : (1 - corner) * (ring === 2 ? 0.075 : 0.058));
      pts.push([Math.sin(a) * r, y, -0.008 + Math.cos(a) * r]);
    }
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) { const a = ring * (n + 1) + i, c = a + n + 1; tris.push(a, a + 1, c, a + 1, c + 1, c); }
    let k = 0;
    head.push(pts, tris, () => (k++ >= 2 * (n + 1) ? edge : head1), { uv: WUV });
    if (d1) head.ball(-0.085, 0.235, 0.045, 0.014, 0.02, 0.008, officer ? gold : lining, { rows: 3, seg: 7, uv: WUV });
  }

  return {
    body: { build: (scene, name, mat, parent) => body.finish(scene, name, mat, parent, false), tris: body.tris },
    head: { build: (scene, name, mat, parent) => head.finish(scene, name, mat, parent, true), tris: head.tris, uvs: head.uvs }
  };
}

// ---------- фабрика фигурок ----------
export function createSailorFactory(scene, atlas, faceLayout) {
  const material = new StandardMaterial('crew', scene);
  material.specularColor = new Color3(0.04, 0.035, 0.03);
  material.emissiveColor = new Color3(0.012, 0.01, 0.008);
  material.backFaceCulling = false; material.twoSidedLighting = true;

  return function buildSailor(p) {
    const L = looks(p);
    const rec = atlas.slotFor(p);
    const sk = makeSkeleton(scene);
    const root = new TransformNode('sailor_' + p.id, scene);
    root.scaling.setAll(L.scale);
    const lods = [];
    for (let lod = 0; lod < 3; lod++) {
      const geo = buildGeometry(sk, L, p, lod, rec);
      const body = geo.body.build(scene, `sailor_body${lod}`, material, root);
      const head = geo.head.build(scene, `sailor_head${lod}`, rec.material, root);
      const baseUV = Float32Array.from(geo.head.uvs), buf = Float32Array.from(geo.head.uvs);
      const entry = {
        body, head, tris: geo.body.tris + geo.head.tris, col: 0,
        setCol(col) {
          entry.col = col;
          const sh = col * colShift(rec.layout);
          for (let i = 0; i < buf.length; i += 2) buf[i] = baseUV[i] + sh;
          head.updateVerticesData(VertexBuffer.UVKind, buf);
        }
      };
      if (lod > 0) { body.setEnabled(false); head.setEnabled(false); }
      lods.push(entry);
    }
    let curLod = 0, curCol = 0;
    const meshes = lods.flatMap(l => [l.body, l.head]);
    const fig = {
      root, skeleton: sk.sk, bones: sk.bones, boneWorld: sk.world, lods, meshes,
      scale: L.scale, phase: L.phase, spd: L.spd, faceRec: rec,
      get lod() { return curLod; }, get faceCol() { return curCol; },
      setLod(i) {
        if (i === curLod || !lods[i]) return;
        lods[curLod].body.setEnabled(false); lods[curLod].head.setEnabled(false);
        curLod = i;
        lods[i].body.setEnabled(true); lods[i].head.setEnabled(true);
        if (lods[i].col !== curCol) lods[i].setCol(curCol);
      },
      setFace(col) {
        if (col === curCol) return;
        curCol = col;
        lods[curLod].setCol(col);
      },
      dispose() {
        for (const m of meshes) m.dispose();
        sk.sk.dispose();
        root.dispose();
      }
    };
    return fig;
  };
}
