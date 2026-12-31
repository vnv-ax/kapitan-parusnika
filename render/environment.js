// EnvironmentRenderer: берега и лес, селения, крепость, маяк, пристани и прочие суда.
import { Mesh, MeshBuilder, VertexData, TransformNode, Matrix, Quaternion, Vector3, Color3, LoadAssetContainerAsync } from '../vendor/babylon.js';
import { shore, BOUNDS, VILLAGES, P, PORTS } from '../world.js';
import { wrap, D2R } from '../sim.js';
import { matte, meshFrom, canvasTexture, ensureNormals } from './util.js';

const TREE_R = 5200, TREE_CELL = 70, TREE_LOD = 1300;
const hash = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
const landY = (x, z) => { const d = -shore(x, z); if (d < -40) return -6; const r = Math.sin(x * 0.004) * Math.cos(z * 0.0053) + Math.sin(x * 0.0017 + z * 0.0023); return d < 0 ? d * 0.12 : Math.min(d * 0.05, 7) + Math.min(38, Math.max(0, d - 200) * 0.008) * (1 + r * 0.6) + (d > 20 ? r * 1.4 : 0); };

export function createEnvironment(scene, lighting, sea, opt) {
  let q = opt;
  const world = new TransformNode('world', scene); // берега стоят в мировых координатах
  let a = 12345; const rand = () => (a = (a * 16807) % 2147483647) / 2147483647;

  // --- земля ---
  (() => {
    const step = 220, nx = Math.ceil((BOUNDS.x1 - BOUNDS.x0) / step), nz = Math.ceil((BOUNDS.z1 - BOUNDS.z0) / step);
    const positions = [], colors = [], uvs = [], indices = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = BOUNDS.x0 + i * step, z = BOUNDS.z0 + j * step, y = landY(x, z), d = -shore(x, z);
      positions.push(x, y, z); uvs.push(x / 190, z / 190);
      const k = (hash(i, j, 1) - 0.5) * 0.12, field = hash(i >> 2, j >> 2, 7);
      if (d < 45) colors.push(0.66 + k, 0.59 + k, 0.43 + k, 1);
      else if (field > 0.8) colors.push(0.34 + k, 0.37 + k, 0.17 + k, 1);
      else colors.push(0.2 + k * 0.6, 0.29 + k, 0.15 + k * 0.5, 1);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const p = j * (nx + 1) + i, b = p + nx + 1;
      if (Math.max(positions[p * 3 + 1], positions[p * 3 + 4], positions[b * 3 + 1], positions[b * 3 + 4]) <= -3) continue;
      indices.push(p, p + 1, b, p + 1, b + 1, b);
    }
    const normals = []; VertexData.ComputeNormals(positions, indices, normals);
    for (let i = 0; i < normals.length; i += 3) if (normals[i + 1] < 0) { normals[i] *= -1; normals[i + 1] *= -1; normals[i + 2] *= -1; }
    const land = meshFrom(scene, 'land', { positions, colors, uvs, indices, normals });
    const m = matte(scene, 'land', '#ffffff', { backFaceCulling: false });
    m.diffuseTexture = canvasTexture(scene, 256, 256, (x, w, h) => {
      x.fillStyle = '#e8e8e8'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 5000; i++) { const v = 150 + rand() * 105 | 0; x.fillStyle = `rgba(${v},${v},${v},0.5)`; x.fillRect(rand() * w, rand() * h, 2 + rand() * 6, 2 + rand() * 6); }
    });
    land.material = m; land.isPickable = false; land.parent = world;
  })();

  // --- лес: два уровня детализации, все деревья — инстансы ---
  const bark = matte(scene, 'bark', '#3b2a1c'), needles = matte(scene, 'needles', '#ffffff', { backFaceCulling: false });
  const cone = (dt, h, y) => { const c = MeshBuilder.CreateCylinder('c', { height: h, diameterTop: 0, diameterBottom: dt, tessellation: 7, cap: Mesh.NO_CAP }, scene); c.position.y = y; return c; };
  const near = Mesh.MergeMeshes([cone(10, 8, 6), cone(8, 7, 10), cone(5.5, 6.5, 14)], true, true);
  const trunk = MeshBuilder.CreateCylinder('trunk', { height: 4, diameter: 1.2, tessellation: 5 }, scene); trunk.material = bark;
  const far = cone(9.5, 17, 9.5);
  for (const t of [near, far]) { t.material = needles; t.isPickable = false; t.alwaysSelectAsActiveMesh = true; }
  trunk.alwaysSelectAsActiveMesh = true;
  for (const t of [near, far, trunk]) t.parent = world;
  let treeAt = { x: 1e9, z: 0 };
  const setInstances = (mesh, mats, cols) => {
    mesh.setEnabled(mats.length > 0);
    mesh.thinInstanceSetBuffer('matrix', new Float32Array(mats), 16, true);
    if (cols) mesh.thinInstanceSetBuffer('color', new Float32Array(cols), 4, true);
  };
  function makeTrees(cx, cz) {
    treeAt = { x: cx, z: cz };
    const pts = [], n = Math.ceil(TREE_R / TREE_CELL), ci = Math.round(cx / TREE_CELL), cj = Math.round(cz / TREE_CELL);
    for (let dj = -n; dj <= n; dj++) for (let di = -n; di <= n; di++) {
      const i = ci + di, j = cj + dj;
      const x = (i + hash(i, j, 1)) * TREE_CELL, z = (j + hash(i, j, 2)) * TREE_CELL, dist = Math.hypot(x - cx, z - cz);
      if (dist > TREE_R) continue;
      const d = -shore(x, z);
      if (d < 35 || d > 900) continue;
      if (VILLAGES.some(([px, py]) => Math.hypot(x - P(px, py).x, z - P(px, py).z) < 160)) continue;
      pts.push([x, z, dist, i, j]);
    }
    pts.sort((u, v) => u[2] - v[2]); pts.length = Math.min(pts.length, q.trees);
    const sets = { near: [[], []], far: [[], []], trunk: [] };
    const m = new Matrix(), rot = new Quaternion(), sc = new Vector3(), pos = new Vector3();
    for (const [x, z, dist, i, j] of pts) {
      // рядом с деревом из ячейки — ещё два, чтобы берег читался лесом
      for (let k = 0; k < (dist < TREE_LOD && q.trees > 6000 ? 3 : 1) /* густой лес — только в высоком */; k++) {
        const s = (0.55 + hash(i, j, 3 + k) * 0.8) * (k ? 0.8 : 1);
        const ox = k ? (hash(i, j, 11 + k) - 0.5) * 44 : 0, oz = k ? (hash(i, j, 21 + k) - 0.5) * 44 : 0;
        if (k && -shore(x + ox, z + oz) < 30) continue;
        sc.set(s, s * (0.8 + hash(i, j, 4 + k) * 0.5), s); pos.set(x + ox, landY(x + ox, z + oz) - 1.2, z + oz);
        Matrix.ComposeToRef(sc, rot, pos, m);
        const set = dist < TREE_LOD ? sets.near : sets.far;
        m.copyToArray(set[0], set[0].length);
        set[1].push(0.09 + hash(i, j, 5 + k) * 0.08, 0.2 + hash(i, j, 6 + k) * 0.12, 0.1, 1);
        if (dist < TREE_LOD) { pos.y += 2 * s; Matrix.ComposeToRef(sc, rot, pos, m); m.copyToArray(sets.trunk, sets.trunk.length); }
      }
    }
    setInstances(near, sets.near[0], sets.near[1]); setInstances(far, sets.far[0], sets.far[1]); setInstances(trunk, sets.trunk);
  }

  // --- постройки: по одной сетке на материал ---
  const lampsGlow = matte(scene, 'glow', '#5a4a2a');
  (() => {
    const M = { wood: matte(scene, 'w', '#6b4a2e'), roof: matte(scene, 'r', '#3a2a22'), stone: matte(scene, 's', '#9a938a'), white: matte(scene, 'wh', '#d9d4c5'), red: matte(scene, 'rd', '#7a3022'), green: matte(scene, 'g', '#39594a'), glow: lampsGlow, dark: matte(scene, 'd', '#171310') };
    const parts = Object.fromEntries(Object.keys(M).map(k => [k, []]));
    const add = (mesh, mat, x, y, z, ry = 0) => { mesh.position.set(x, y, z); mesh.rotation.y = ry; parts[mat].push(mesh); return mesh; };
    const box = (w, h, d) => MeshBuilder.CreateBox('b', { width: w, height: h, depth: d }, scene);
    const cyl = (top, bottom, h, n = 10) => MeshBuilder.CreateCylinder('c', { diameterTop: top, diameterBottom: bottom, height: h, tessellation: n }, scene);
    const roofMesh = (w, h, d) => { // двускатная крыша
      const x = w / 2 + 0.5, z = d / 2 + 0.7;
      const p = [-x, 0, -z, x, 0, -z, x, 0, z, -x, 0, z, -x, h, 0, x, h, 0];
      const tri = [0, 4, 5, 0, 5, 1, 3, 2, 5, 3, 5, 4, 0, 3, 4, 1, 5, 2];
      const flat = tri.flatMap(i => p.slice(i * 3, i * 3 + 3));
      return meshFrom(scene, 'roof', { positions: flat, indices: tri.map((_, i) => i), uvs: tri.flatMap(() => [0, 0]) });
    };
    function house(x, y, z, a, w, h, d, wall, roof) {
      add(box(w, h, d), wall, x, y + h / 2, z, a);
      add(roofMesh(w, h * 0.55, d), roof, x, y + h, z, a);
      const s = Math.sin(a), c = Math.cos(a), lit = rand() < 0.3 ? 'glow' : 'dark';
      for (const ox of [-w * 0.27, w * 0.27]) add(box(1.1, 1.2, 0.2), lit, x + c * ox + s * (d / 2 + 0.05), y + h * 0.55, z - s * ox + c * (d / 2 + 0.05), a);
      add(box(0.8, 2.6, 0.8), 'stone', x + c * w * 0.2, y + h + h * 0.55, z - s * w * 0.2, a);
    }
    for (const [px, py, n] of VILLAGES) {
      const c = P(px, py);
      for (let i = 0; i < n; i++) {
        const x = c.x + (rand() - 0.5) * 220, z = c.z + (rand() - 0.5) * 150; if (shore(x, z) > -12) continue;
        const big = n > 20;
        house(x, landY(x, z), z, rand() * 3, 9 + rand() * 6, 5 + (big ? rand() * 4 : 0), 7, big && rand() < 0.5 ? 'white' : 'wood', big ? 'red' : 'roof');
      }
    }
    const K = P(2410, 698), ky = Math.max(2, landY(K.x, K.z));
    add(box(26, 26, 26), 'white', K.x, ky + 13, K.z);
    add(MeshBuilder.CreateSphere('dome', { diameter: 24, slice: 0.5, segments: 12 }, scene), 'green', K.x, ky + 26, K.z);
    add(cyl(0, 3, 18, 6), 'glow', K.x, ky + 47, K.z);
    for (let i = 0; i < 9; i++) {
      const o = P(2392, 712), x = o.x + (i - 4) * 140;
      add(box(110, 5, 12), 'stone', x, 1, o.z);
      for (let k = -5; k <= 5; k++) add(box(4, 1.6, 12.4), 'stone', x + k * 10, 4.2, o.z);
    }
    const T = P(2252, 612);
    add(cyl(44, 56, 5), 'stone', T.x, 1.5, T.z); add(cyl(10, 16, 30), 'white', T.x, 19, T.z); add(cyl(8, 8, 5, 8), 'glow', T.x, 36.5, T.z); add(cyl(0, 11, 5, 8), 'red', T.x, 41.5, T.z);
    for (const p of PORTS) { // деревянная пристань на сваях
      let best = null; for (let an = 0; an < 6.3; an += 0.25) for (let r = 100; r < 5000; r += 40) if (shore(p.x + Math.cos(an) * r, p.z + Math.sin(an) * r) < 0) { if (!best || r < best.r) best = { a: an, r }; break; }
      if (!best) continue;
      const cx = p.x + Math.cos(best.a) * (best.r - 45), cz = p.z + Math.sin(best.a) * (best.r - 45);
      add(box(100, 0.6, 7), 'wood', cx, 1.6, cz, -best.a);
      for (let k = -48; k <= 48; k += 8) for (const side of [-3, 3]) add(cyl(0.6, 0.6, 5, 6), 'wood', cx + Math.cos(best.a) * k - Math.sin(best.a) * side, -0.6, cz + Math.sin(best.a) * k + Math.cos(best.a) * side);
    }
    for (const k in parts) {
      if (!parts[k].length) continue;
      const m = Mesh.MergeMeshes(parts[k], true, true);
      m.material = M[k]; m.isPickable = false; M[k].backFaceCulling = false; m.parent = world;
    }
  })();

  // --- прочие суда: одна модель на тип, остальные — инстансы ---
  const YAW = { cutter: 0, chebeck: 0, dutch: 0, hemmema: Math.PI, frigate: -Math.PI / 2, galliot: Math.PI / 2 };
  const SCALE = { galliot: 9.5 };
  const cache = {};
  const load = name => cache[name] ??= LoadAssetContainerAsync(`./${name}.glb`, scene).then(c => {
    c.meshes.forEach(ensureNormals);
    for (const m of c.materials) { m.backFaceCulling = false; m.twoSidedLighting = true; m.metallic = 0; m.roughness = 0.9; if (/sail/i.test(m.name)) m.emissiveColor = new Color3(0.01, 0.009, 0.006); }
    return c;
  });
  let fleet = [];
  function setTraffic(list) {
    fleet.forEach(f => { f.entries?.dispose(); f.node.dispose(); }); fleet = [];
    for (const t of list) {
      const node = new TransformNode('ship', scene);
      const f = { t, node, phase: fleet.length * 1.9, entries: null, rigging: [] }; fleet.push(f);
      load(t.model).then(c => {
        if (!fleet.includes(f)) return;
        const e = c.instantiateModelsToScene(n => n, false);
        f.entries = { dispose: () => e.rootNodes.forEach(r => r.dispose()) };
        const wrapNode = new TransformNode('yaw', scene); wrapNode.parent = node;
        wrapNode.rotation.y = YAW[t.model]; wrapNode.scaling.setAll(SCALE[t.model] || 1);
        e.rootNodes.forEach(r => r.parent = wrapNode);
        for (const mesh of wrapNode.getChildMeshes()) {
          const name = ((mesh.material || mesh.sourceMesh?.material)?.name || '').toLowerCase();
          if (/rope|rigging/.test(name)) f.rigging.push(mesh);
          if (t.moored && t.model !== 'hemmema' && (/sail|cloth|canvas/.test(name) || (t.model === 'galliot' && /^(acmat_0|acmat_1|acmat_2|acmat_6|acmat_7|acmat_10)$/.test(name)))) mesh.setEnabled(false);
        }
      }).catch(e => console.warn(e));
    }
  }

  function update(snap, camera, time) {
    const s = snap.ship, w = snap.weather;
    if (Math.hypot(s.ax - treeAt.x, s.az - treeAt.z) > 1400) makeTrees(s.ax, s.az);
    const lit = snap.night > 0.2 || w.fog > 0.5;
    lampsGlow.emissiveColor.set(1, 0.72, 0.36).scaleInPlace(lit ? 1 : 0);
    const amp = Math.min(1, sea.waveAmp);
    for (const f of fleet) {
      const t = f.t, d = Math.hypot(t.x - s.ax, t.z - s.az), x = t.x - snap.origin.x, z = t.z - snap.origin.z;
      f.node.setEnabled(d < q.traffic);
      if (d >= q.traffic) continue;
      f.node.position.set(x, sea.height(x, z), z);
      const roll = Math.sin(time * 0.7 + f.phase) * 0.02 * amp + (t.moored ? 0 : -Math.sign(wrap(w.windDir - t.hdg)) * w.windSpd * 0.008);
      f.node.rotation.set(Math.sin(time * 0.9 + f.phase * 1.7) * 0.015 * amp, Math.PI - t.hdg * D2R, roll);
      // LOD: издали снасти не видны и не рисуются
      const close = Math.hypot(x - camera.position.x, z - camera.position.z) < 650;
      if (f.close !== close) { f.close = close; f.rigging.forEach(m => m.setEnabled(close)); }
    }
  }
  return {
    update, setTraffic,
    rebase(origin) { world.position.set(-origin.x, 0, -origin.z); },
    setQuality(next) { const old = q; q = next; if (old.trees !== q.trees) treeAt = { x: 1e9, z: 0 }; }
  };
}
