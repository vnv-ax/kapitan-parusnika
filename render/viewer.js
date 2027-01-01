// Небольшой просмотрщик одной вещи: своя сцена Babylon на своём холсте.
// Вещь можно крутить пальцем или мышью, приближать колесом или щипком.
import { Engine, Scene, FreeCamera, HemisphericLight, DirectionalLight, TransformNode, Vector3, Color3, Color4, LoadAssetContainerAsync } from '../vendor/babylon.js';

export function createModelViewer(canvas, url, opt = {}) {
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false }, true);
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  // фон холста: в некоторых браузерах прозрачный WebGL-холст становится чёрным прямоугольником,
  // поэтому фон задаём самим цветом, подходящим месту, где стоит вещь
  if (opt.bg) scene.clearColor = new Color4(opt.bg[0], opt.bg[1], opt.bg[2], opt.bg[3] ?? 1);
  else scene.clearColor = new Color4(0, 0, 0, 0);
  scene.skipPointerMovePicking = true;

  const cam = new FreeCamera('view', new Vector3(0, 0, -3), scene);
  cam.setTarget(Vector3.Zero());
  cam.minZ = 0.01; cam.maxZ = 60; cam.fov = 0.62;

  const hemi = new HemisphericLight('hemi', new Vector3(0.3, 1, -0.5), scene);
  hemi.intensity = 1.0; hemi.groundColor = new Color3(0.32, 0.3, 0.27);
  const key = new DirectionalLight('key', new Vector3(0.35, -0.55, 0.75), scene);
  key.intensity = 2.4;
  const rim = new DirectionalLight('rim', new Vector3(-0.5, -0.15, -0.85), scene);
  rim.intensity = 0.7;

  const spin = new TransformNode('spin', scene);
  const orient = new TransformNode('orient', scene);
  orient.parent = spin;
  orient.rotation.set(opt.baseX ?? 0, opt.baseY ?? 0, 0);
  const st = { yaw: opt.yaw ?? 0, pitch: opt.pitch ?? 0.1, dist: opt.dist ?? 2.6, minD: 0.85, maxD: 5.5 };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const apply = () => {
    cam.position.set(0, 0.05 * st.dist, -st.dist);
    cam.setTarget(Vector3.Zero());
    spin.rotation.set(st.pitch, st.yaw, 0);
  };
  apply();

  // вращение и приближение
  const pts = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', e => { try { canvas.setPointerCapture(e.pointerId); } catch {} pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  canvas.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 1) {
      st.yaw -= dx * 0.009;
      st.pitch = clamp(st.pitch + dy * 0.009, -1.35, 1.35);
      apply();
    } else {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && d) { st.dist = clamp(st.dist * pinch / d, st.minD, st.maxD); apply(); }
      pinch = d;
    }
  });
  const up = e => { pts.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    st.dist = clamp(st.dist * Math.exp(e.deltaY * 0.0012), st.minD, st.maxD); apply();
  }, { passive: false });
  canvas.addEventListener('dblclick', () => { st.yaw = opt.yaw ?? 0; st.pitch = opt.pitch ?? 0.1; st.dist = opt.dist ?? 2.6; apply(); });

  let running = false, dead = false, loaded = false;
  const loop = () => { if (running && !dead) scene.render(); };
  const start = () => {
    if (!running) { running = true; engine.runRenderLoop(loop); }
    engine.resize(); apply();
  };
  const stop = () => { running = false; engine.stopRenderLoop(loop); };
  const resize = () => engine.resize();
  const dispose = () => { dead = true; stop(); engine.dispose(); };

  const ready = LoadAssetContainerAsync(url, scene).then(c => {
    if (dead) return;
    c.addAllToScene();
    c.meshes.forEach(m => m.computeWorldMatrix(true));
    const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
    let any = false;
    for (const m of c.meshes) {
      if (!m.getTotalVertices()) continue;
      const bb = m.getBoundingInfo().boundingBox;
      any = true;
      for (const v of [bb.minimumWorld, bb.maximumWorld]) {
        min.x = Math.min(min.x, v.x); min.y = Math.min(min.y, v.y); min.z = Math.min(min.z, v.z);
        max.x = Math.max(max.x, v.x); max.y = Math.max(max.y, v.y); max.z = Math.max(max.z, v.z);
      }
    }
    if (!any) throw new Error('пустая модель');
    const size = max.subtract(min), center = min.add(size.scale(0.5));
    const k = 1 / Math.max(size.x, size.y, size.z, 1e-6);
    const fit = new TransformNode('fit', scene);
    fit.parent = orient;
    for (const n of c.rootNodes) n.parent = fit;
    fit.scaling.setAll(k);
    fit.position.set(-center.x * k, -center.y * k, -center.z * k);
    for (const m of c.materials) {
      if (!m) continue;
      m.backFaceCulling = false;
      if ('environmentIntensity' in m) m.environmentIntensity = 0.35;
      // в моделях всё помечено как полупрозрачное: непрозрачное делаем непрозрачным,
      // иначе внутренние шестерни просвечивают сквозь циферблат
      if (/glass/i.test(m.name)) {
        if (m.subSurface) m.subSurface.isTransmissionEnabled = false;
        if ('alpha' in m) m.alpha = 0.12;
        if ('roughness' in m) m.roughness = 0.05;
      } else {
        if ('transparencyMode' in m) m.transparencyMode = 0;
        if ('alpha' in m) m.alpha = 1;
      }
    }
    for (const m of c.meshes) m.isPickable = false;
    loaded = true;
    apply();
  });

  return { ready, start, stop, resize, dispose, scene, engine, get loaded() { return loaded; } };
}
