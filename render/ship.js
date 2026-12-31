// ShipRenderer: кутер «Ластка» — модель музея, древесные материалы, посадка на волне, якорный канат.
import { LoadAssetContainerAsync, TransformNode, Ray, Vector3, Matrix, Color3, DynamicTexture, Texture, MeshBuilder, VertexData } from '../vendor/babylon.js';
import { D2R } from '../sim.js';
import { clamp, matte, ensureNormals } from './util.js';

export const MAST_Z = -0.6;

// карта рельефа из яркости диффузной текстуры: доски, швы и пряди получают объём
async function reliefFrom(scene, tex, strength) {
  const { width, height } = tex.getSize();
  const px = await tex.readPixels();
  if (!px) return null;
  const n = Math.min(512, width), m = Math.min(512, height);
  const lum = new Float32Array(n * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const k = (Math.floor(j * height / m) * width + Math.floor(i * width / n)) * 4;
    lum[j * n + i] = (px[k] * 0.3 + px[k + 1] * 0.55 + px[k + 2] * 0.15) / 255;
  }
  const out = new DynamicTexture('relief', { width: n, height: m }, scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  const ctx = out.getContext(), img = ctx.createImageData(n, m);
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const dx = (lum[j * n + (i + 1) % n] - lum[j * n + (i + n - 1) % n]) * strength;
    const dy = (lum[((j + 1) % m) * n + i] - lum[((j + m - 1) % m) * n + i]) * strength;
    const l = Math.hypot(dx, dy, 1), k = (j * n + i) * 4;
    img.data[k] = (-dx / l * 0.5 + 0.5) * 255; img.data[k + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[k + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  out.update(false);
  out.coordinatesIndex = tex.coordinatesIndex; out.wrapU = tex.wrapU; out.wrapV = tex.wrapV;
  out.uScale = tex.uScale; out.vScale = tex.vScale; out.uOffset = tex.uOffset; out.vOffset = tex.vOffset;
  return out;
}

export function createShipRenderer(scene, lighting, sea, opt) {
  const root = new TransformNode('lastka', scene);
  const boom = new TransformNode('boomPivot', scene);
  boom.parent = root; boom.position.set(0, 0, MAST_Z);
  const ropes = [], woods = [];
  let relief = !!opt.shadow; const bumps = [];
  let furled = null, deckMeshes = [], deckMemo = {};

  function deckY(x, z) {
    const k = `${Math.round(x * 2)},${Math.round(z * 2)}`; if (k in deckMemo) return deckMemo[k];
    if (!deckMeshes.length) return 1.8;
    root.computeWorldMatrix(true);
    const wm = root.getWorldMatrix();
    const o = Vector3.TransformCoordinates(new Vector3(x, 3.4, z), wm);
    const d = Vector3.TransformNormal(new Vector3(0, -1, 0), wm).normalize();
    const ray = new Ray(o, d, 6);
    let best = null;
    for (const m of deckMeshes) {
      m.computeWorldMatrix(true);
      const hit = ray.intersectsMesh(m, false);
      if (hit.hit && (best === null || hit.distance < best)) best = hit.distance;
    }
    return deckMemo[k] = best === null ? 1.8 : clamp(3.4 - best, 0.9, 3);
  }

  const ready = LoadAssetContainerAsync('./cutter.glb', scene).then(async c => {
    c.addAllToScene();
    const model = c.meshes[0];
    // пока модель грузилась, гик уже мог повернуться: привязывать рангоут надо при нулевом угле
    const angle = boom.rotation.y; boom.rotation.y = 0;
    model.parent = root;
    root.computeWorldMatrix(true); boom.computeWorldMatrix(true);
    const all = [...c.transformNodes, ...c.meshes];
    all.forEach(n => n.computeWorldMatrix(true));
    for (const name of ['boom', 'gaff']) { const n = all.find(o => o.name === name); n?.setParent(boom); }
    boom.rotation.y = angle;
    furled = all.find(o => o.name === 'furled_top') || null;
    if (furled) furled.position.y -= 0.16;
    const tuned = new Map();
    for (const mesh of c.meshes) {
      if (!mesh.getTotalVertices()) continue;
      const m = mesh.material, name = m?.name || '';
      ensureNormals(mesh);
      lighting.addCaster(mesh); sea.reflect(mesh);
      if (/rope/i.test(name)) ropes.push(mesh);
      if (/Wood0[23]/.test(name)) deckMeshes.push(mesh);
      if (!m || tuned.has(m)) continue;
      tuned.set(m, true);
      m.backFaceCulling = false; m.twoSidedLighting = true;
      const wood = /wood|detail/i.test(name), metal = /metal|gun/i.test(name);
      m.metallic = metal ? 0.65 : 0;
      m.roughness = metal ? 0.45 : /glass/i.test(name) ? 0.15 : wood ? 0.68 : 0.9;
      m.directIntensity = 1;
      if (wood) woods.push({ m, rough: m.roughness });
      if (m.albedoTexture && (wood || /rope/i.test(name))) {
        const bump = await reliefFrom(scene, m.albedoTexture, wood ? 0.9 : 1.6).catch(() => null);
        if (bump) { bumps.push([m, bump]); m.bumpTexture = relief ? bump : null; m.invertNormalMapX = true; }
      }
    }
    deckMemo = {};
  });

  // кормовой фонарь
  const iron = matte(scene, 'iron', '#201c18');
  const glass = matte(scene, 'glass', '#6b5326');
  const post = MeshBuilder.CreateCylinder('post', { height: 1.3, diameter: 0.09, tessellation: 6 }, scene);
  const box = MeshBuilder.CreateCylinder('lamp', { height: 0.5, diameterTop: 0.34, diameterBottom: 0.24, tessellation: 6 }, scene);
  const cap = MeshBuilder.CreateCylinder('cap', { height: 0.2, diameterTop: 0.02, diameterBottom: 0.42, tessellation: 6 }, scene);
  post.position.set(0, 4.3, -13.4); box.position.set(0, 5.15, -13.4); cap.position.set(0, 5.5, -13.4);
  post.material = cap.material = iron; box.material = glass;
  for (const m of [post, box, cap]) { m.parent = root; lighting.addCaster(m); }

  // якорный канат — видно, что стоим
  const path = () => Array.from({ length: 12 }, () => new Vector3());
  let cablePts = path();
  cablePts.forEach((p, i) => p.set(0, -i, 0));
  let cable = MeshBuilder.CreateTube('cable', { path: cablePts, radius: 0.09, tessellation: 5, updatable: true }, scene);
  cable.material = matte(scene, 'hawser', '#2a2014'); cable.alwaysSelectAsActiveMesh = true;

  function update(snap, camDist) {
    const s = snap.ship;
    const h = s.hdg * D2R, fx = Math.sin(h), fz = -Math.cos(h);
    const yB = sea.height(s.x + fx * 11, s.z + fz * 11), yS = sea.height(s.x - fx * 11, s.z - fz * 11),
      yP = sea.height(s.x + fz * 3, s.z - fx * 3), ySt = sea.height(s.x - fz * 3, s.z + fx * 3);
    const still = s.aground ? 0 : 1;
    root.position.set(s.x, (yB + yS + yP + ySt) * 0.22 * still + (s.aground ? 0.5 : -s.water * 0.006), s.z);
    root.rotation.set(-Math.atan2(yB - yS, 22) * 0.8 * still, Math.PI - h, -s.heel * D2R + Math.atan2(yP - ySt, 6) * 0.25 * still + (s.aground ? 0.09 : 0));
    lighting.lantern.position.copyFrom(Vector3.TransformCoordinates(new Vector3(0, 5.2, -13.4), root.computeWorldMatrix(true)));
    glass.emissiveColor.set(1, 0.68, 0.28).scaleInPlace(lighting.lantern.intensity > 0 ? 1 : 0);
    // мокрая палуба блестит
    for (const w of woods) w.m.roughness = w.rough * (1 - 0.55 * Math.min(1, snap.weather.rain * 1.4));
    ropes.forEach(r => r.setEnabled(camDist < 220));

    cable.setEnabled(!!s.anchored);
    if (s.anchored) {
      const bow = Vector3.TransformCoordinates(new Vector3(0.6, 2.2, 14), root.getWorldMatrix()), wd = snap.weather.windDir * D2R;
      cablePts.forEach((p, i) => { const k = i / 11; p.set(bow.x + Math.sin(wd) * 26 * k, bow.y * (1 - k) * (1 - k) - 0.6 * k, bow.z - Math.cos(wd) * 26 * k); });
      cable = MeshBuilder.CreateTube('cable', { path: cablePts, instance: cable });
    }
  }
  // рельеф досок и канатов — не в низком профиле
  const setQuality = q => { relief = !!q.shadow; for (const [m, b] of bumps) m.bumpTexture = relief ? b : null; };
  return { root, boom, ready, deckY, update, setQuality, get furledTopsail() { return furled; } };
}
