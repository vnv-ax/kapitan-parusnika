// CrewRenderer (геометрия): моряк 1765 года. Внешность целиком из looks(p) — того же, что рисует портрет.
// Каждое звено тела склеено в одну сетку с цветами по вершинам, материал один на весь экипаж.
import { Mesh, VertexData, TransformNode, StandardMaterial, Color3 } from '../vendor/babylon.js';
import { looks, BUCKLE } from '../looks.js';

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const shade = (c, k) => c.map(v => Math.min(1, v * k));

// набор заготовок: тела вращения, эллипсоиды, бруски — всё копится в общий буфер
function builder() {
  const positions = [], indices = [], colors = [];
  function push(pts, tris, color) {
    const base = positions.length / 3;
    for (let i = 0; i < pts.length; i++) {
      const [x, y, z] = pts[i]; positions.push(x, y, z);
      const c = typeof color === 'function' ? color(x, y, z) : color; colors.push(c[0], c[1], c[2], 1);
    }
    for (const t of tris) indices.push(base + t);
  }
  // профиль [[y, rx, rz, dz?, волна?]] снизу вверх; замыкается сверху и снизу
  function loft(profile, color, o = {}) {
    const n = o.seg || 14, pts = [], tris = [], ox = o.x || 0, oy = o.y || 0, oz = o.z || 0;
    const rows = [[profile[0][0], 0, 0, profile[0][3]], ...profile, [profile.at(-1)[0], 0, 0, profile.at(-1)[3]]];
    for (const [y, rx, rz, dz = 0, fold = 0] of rows) for (let i = 0; i <= n; i++) {
      const a = i / n * Math.PI * 2, f = 1 + fold * Math.sin(a * 7);
      pts.push([ox + Math.sin(a) * rx * f, oy + y, oz + dz + Math.cos(a) * rz * f]);
    }
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + n + 1;
      tris.push(a, a + 1, b, a + 1, b + 1, b);
    }
    push(pts, tris, color);
  }
  function ball(x, y, z, rx, ry, rz, color, o = {}) {
    const prof = [], k = o.rows || 7, from = o.from ?? -1, to = o.to ?? 1;
    for (let j = 0; j <= k; j++) { const t = (from + (to - from) * j / k) * Math.PI / 2; prof.push([Math.sin(t) * ry, Math.cos(t) * rx, Math.cos(t) * rz]); }
    loft(prof, color, { x, y, z, seg: o.seg || 10 });
  }
  function box(x, y, z, w, h, d, color, yaw = 0, pitch = 0) {
    const pts = [], tris = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5];
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    for (let i = 0; i < 8; i++) {
      const lx = (i & 1 ? 0.5 : -0.5) * w, ly = (i & 2 ? 0.5 : -0.5) * h, lz = (i & 4 ? 0.5 : -0.5) * d;
      const yy = ly * cp - lz * sp, zz = ly * sp + lz * cp;
      pts.push([x + lx * cy + zz * sy, y + yy, z - lx * sy + zz * cy]);
    }
    push(pts, tris, color);
  }
  function mesh(scene, name, material, parent) {
    const m = new Mesh(name, scene), vd = new VertexData(), normals = [];
    VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
    Object.assign(vd, { positions, indices, colors, normals }); vd.applyToMesh(m);
    m.material = material; m.parent = parent; m.isPickable = false;
    return m;
  }
  return { loft, ball, box, push, mesh };
}

export function createSailorFactory(scene) {
  const material = new StandardMaterial('crew', scene);
  material.specularColor = new Color3(0.04, 0.035, 0.03);
  material.emissiveColor = new Color3(0.012, 0.01, 0.008);
  material.backFaceCulling = false; material.twoSidedLighting = true;

  return function buildSailor(p) {
    const L = looks(p);
    const { officer, canifas, hasTie, hasKerchief, hasBeard, hasVest, scale, headwear, hatTilt, bald, boots, phase, spd } = L;
    const skin = rgb(L.skin), hair = rgb(L.hairCol), coat = rgb(L.coat), lining = rgb(L.lining), shirt = rgb(L.shirt),
      trousers = rgb(L.trousers), stock = rgb(L.stock), leather = rgb(L.leather), head1 = rgb(L.headCol), head2 = rgb(L.headCol2), gold = rgb(BUCKLE);
    // канифасная куртка — в полоску
    const cloth = canifas
      ? (x, y, z) => Math.floor((Math.atan2(x, z) / Math.PI + 1) * 8) % 2 ? rgb(L.canifasDark) : rgb(L.canifasLight)
      : coat;
    const root = new TransformNode('sailor_' + p.id, scene);
    const node = (name, parent, x = 0, y = 0, z = 0) => { const n = new TransformNode(name, scene); n.parent = parent; n.position.set(x, y, z); return n; };
    const body = node('body', root); body.scaling.setAll(scale);
    const meshes = [];
    const done = (b, name, parent) => { const m = b.mesh(scene, name, material, parent); meshes.push(m); return m; };

    const hips = node('hips', body, 0, 0.92, 0);
    function leg(side) {
      const g = node('leg', hips, side * 0.105, 0, 0);
      let b = builder();
      // матросы — в широких штанах, офицеры — в узких кюлотах
      const wide = officer ? 1 : 1.16;
      b.loft([[-0.45, 0.062 * wide, 0.064 * wide], [-0.30, 0.07 * wide, 0.074 * wide], [-0.12, 0.086, 0.092], [0.03, 0.092, 0.098]], trousers);
      done(b, 'thigh', g);
      const knee = node('knee', g, 0, -0.42, 0);
      b = builder();
      const low = boots ? trousers : stock;
      b.loft([[-0.42, 0.038, 0.042], [-0.34, 0.04, 0.045], [-0.18, 0.064, 0.072, -0.012], [-0.07, 0.056, 0.062], [0.01, 0.06, 0.064]], low);
      if (boots) {
        b.loft([[-0.46, 0.058, 0.066], [-0.30, 0.052, 0.058], [-0.16, 0.074, 0.08], [-0.12, 0.078, 0.084]], leather);
        b.ball(0, -0.465, 0.055, 0.06, 0.042, 0.135, leather);
      } else {
        b.loft([[-0.03, 0.064, 0.068], [0.015, 0.064, 0.068]], shade(trousers, 0.8));       // подвязка под коленом
        b.ball(0, -0.455, 0.045, 0.053, 0.038, 0.12, leather);
        b.box(0, -0.43, 0.13, 0.052, 0.018, 0.034, gold, 0, 0.35);                          // пряжка
      }
      b.box(0, -0.495, 0.045, 0.1, 0.022, 0.23, shade(leather, 0.6));                        // подошва
      done(b, 'shin', knee);
      return { g, knee };
    }
    const legs = [leg(-1), leg(1)];

    const torso = node('torso', hips);
    let b = builder();
    b.loft([[-0.02, 0.165, 0.115], [0.08, 0.152, 0.104], [0.17, 0.142, 0.098], [0.30, 0.172, 0.122, 0.008], [0.41, 0.195, 0.115], [0.465, 0.17, 0.095], [0.50, 0.075, 0.066]], cloth, { seg: 16 });
    // полы кафтана (офицеру длиннее) со складками
    const tail = officer ? -0.36 : -0.22;
    b.loft([[tail, 0.215, 0.165, 0, 0.05], [tail * 0.5, 0.19, 0.142, 0, 0.035], [0.05, 0.158, 0.11]], cloth, { seg: 28 });
    if (hasVest) {
      const vest = officer ? rgb('#e8e3d3') : shirt;
      b.box(0, 0.25, 0.114, 0.095, 0.30, 0.025, vest);
      for (let i = 0; i < 5; i++) b.ball(0, 0.14 + i * 0.058, 0.13, 0.01, 0.01, 0.008, officer ? gold : leather, { rows: 3, seg: 6 });
    }
    for (const s of [-1, 1]) b.box(s * 0.066, 0.33, 0.116, 0.028, 0.28, 0.02, canifas ? lining : shade(coat, 0.78), 0, 0); // борта
    b.loft([[0.135, 0.156, 0.11], [0.175, 0.153, 0.108]], leather, { seg: 16 });
    b.box(0, 0.155, 0.116, 0.05, 0.036, 0.016, gold);
    if (officer) {
      for (const y of [0.22, 0.30, 0.38]) for (const s of [-1, 1]) b.ball(s * 0.092, y, 0.118, 0.014, 0.014, 0.01, gold, { rows: 3, seg: 6 });
      for (const s of [-1, 1]) { b.ball(s * 0.18, 0.475, 0, 0.058, 0.018, 0.052, gold); for (let i = -2; i <= 2; i++) b.box(s * 0.235, 0.45, i * 0.018, 0.008, 0.05, 0.008, gold); }
    }
    b.loft([[0.475, 0.08, 0.072], [0.515, 0.062, 0.06]], lining);                             // воротник
    b.loft([[0.49, 0.048, 0.048], [0.60, 0.044, 0.046]], skin);                              // шея
    if (hasTie) b.box(0, 0.465, 0.092, 0.06, 0.09, 0.025, rgb(L.tieCol), 0, -0.2);
    if (hasKerchief) { b.loft([[0.49, 0.072, 0.068], [0.525, 0.056, 0.056]], rgb(L.kerchiefCol)); b.box(0, 0.455, 0.096, 0.05, 0.085, 0.018, rgb(L.kerchiefCol), 0, -0.25); }
    done(b, 'trunk', torso);

    const headG = node('head', torso, 0, 0.58, 0);
    b = builder();
    b.loft([[0.0, 0.035, 0.042, 0.022], [0.025, 0.064, 0.07, 0.014], [0.065, 0.082, 0.09, 0.004], [0.11, 0.088, 0.098], [0.16, 0.084, 0.095, -0.004], [0.195, 0.058, 0.07, -0.008], [0.21, 0.02, 0.03, -0.008]], skin, { seg: 16 });
    b.loft([[0.066, 0.012, 0.012, 0.012], [0.082, 0.018, 0.02, 0.006], [0.125, 0.007, 0.008]], shade(skin, 0.97), { z: 0.088, seg: 8 });
    for (const s of [-1, 1]) {
      b.ball(s * 0.089, 0.105, -0.005, 0.014, 0.028, 0.018, shade(skin, 0.94), { rows: 4, seg: 7 });
      b.ball(s * 0.031, 0.118, 0.089, 0.012, 0.008, 0.008, [0.12, 0.08, 0.06], { rows: 3, seg: 6 });  // глаза
      b.box(s * 0.033, 0.138, 0.092, 0.038, 0.008, 0.012, shade(hair, 0.85), s * 0.3);               // брови
    }
    b.box(0, 0.048, 0.089, 0.04, 0.008, 0.01, shade(skin, 0.6));                                       // рот
    if (!bald) {
      b.ball(0, 0.135, -0.022, 0.097, 0.09, 0.095, hair, { from: -0.15 });
      b.ball(0, 0.08, -0.06, 0.078, 0.08, 0.052, hair);
      if (officer || L.phase > 3) { b.loft([[-0.09, 0.012, 0.012], [-0.02, 0.028, 0.026], [0.06, 0.032, 0.03]], hair, { z: -0.11, seg: 8 }); b.ball(0, 0.055, -0.115, 0.036, 0.014, 0.034, [0.05, 0.04, 0.04]); } // коса с бантом
    }
    if (hasBeard) {
      b.ball(0, 0.028, 0.05, 0.066, 0.052, 0.05, hair);
      b.ball(0, 0.062, 0.092, 0.036, 0.01, 0.012, hair, { rows: 3, seg: 7 });
    }
    if (headwear === 'knit') {
      b.ball(0, 0.168, -0.008, 0.103, 0.085, 0.108, head1, { from: 0 });
      b.loft([[0.155, 0.104, 0.11], [0.19, 0.103, 0.108]], head2, { z: -0.008, seg: 16 });
      b.ball(0.02, 0.25, -0.05, 0.028, 0.028, 0.028, head2);
    } else if (headwear === 'kerchief') {
      b.ball(0, 0.155, -0.008, 0.102, 0.078, 0.108, head1, { from: 0 });
      b.loft([[0.148, 0.102, 0.108], [0.17, 0.103, 0.109]], shade(head1, 0.85), { z: -0.008, seg: 16 });
      b.ball(0.085, 0.14, -0.07, 0.025, 0.02, 0.025, head1); b.box(0.1, 0.1, -0.08, 0.03, 0.08, 0.008, head1, 0.6, 0.3);
    } else {
      // треуголка: тулья и три подогнутых поля
      b.ball(0, 0.175, -0.008, 0.096, 0.075, 0.102, head1, { from: 0 });
      const n = 36, pts = [], tris = [], edge = officer ? gold : shade(head1, 1.5);
      for (let ring = 0; ring < 3; ring++) for (let i = 0; i <= n; i++) {
        const a = i / n * Math.PI * 2 + hatTilt * 0.3;
        const corner = Math.pow((1 + Math.cos(3 * a)) / 2, 1.6);             // угол треуголки смотрит вперёд
        const r = ring === 0 ? 0.096 : 0.125 + corner * 0.075 - (ring === 2 ? 0.004 : 0);
        const y = 0.178 + (ring === 0 ? 0 : (1 - corner) * (ring === 2 ? 0.075 : 0.058));
        pts.push([Math.sin(a) * r, y, -0.008 + Math.cos(a) * r]);
      }
      for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) { const a = ring * (n + 1) + i, c = a + n + 1; tris.push(a, a + 1, c, a + 1, c + 1, c); }
      let k = 0; b.push(pts, tris, () => (k++ >= 2 * (n + 1) ? edge : head1));
      b.ball(-0.085, 0.235, 0.045, 0.014, 0.02, 0.008, officer ? gold : lining, { rows: 3, seg: 7 }); // кокарда
    }
    done(b, 'face', headG);

    function arm(side) {
      const g = node('arm', torso, side * 0.205, 0.445, 0);
      let a = builder();
      a.ball(-side * 0.012, -0.012, 0, 0.062, 0.058, 0.062, cloth);
      a.loft([[-0.31, 0.04, 0.042], [-0.16, 0.047, 0.05], [-0.02, 0.056, 0.058]], cloth);
      done(a, 'upper', g);
      const elbow = node('elbow', g, 0, -0.30, 0);
      a = builder();
      a.loft([[-0.25, 0.032, 0.034], [-0.10, 0.043, 0.045], [0.012, 0.043, 0.045]], cloth);
      a.loft([[-0.285, 0.052, 0.054], [-0.22, 0.047, 0.049]], lining);                        // обшлаг
      if (officer) for (const x of [-1, 0, 1]) a.ball(x * 0.022, -0.252, 0.048, 0.008, 0.008, 0.006, gold, { rows: 3, seg: 6 });
      a.ball(0, -0.315, 0.004, 0.024, 0.04, 0.036, skin);                                     // ладонь
      a.ball(0, -0.36, 0.01, 0.02, 0.028, 0.03, shade(skin, 0.95));                           // пальцы
      a.ball(-side * 0.022, -0.312, 0.032, 0.012, 0.028, 0.012, skin, { rows: 4, seg: 6 });   // большой палец
      done(a, 'fore', elbow);
      return { g, elbow };
    }
    const arms = [arm(-1), arm(1)];
    return { root, body, hips, torso, headG, legs, arms, meshes, scale, phase, spd };
  };
}
