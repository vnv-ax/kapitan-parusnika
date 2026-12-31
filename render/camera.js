// CameraController: обзор вокруг судна, шканцы, прогулка по палубе, взгляд на море.
import { FreeCamera, Vector3 } from '../vendor/babylon.js';
import { D2R } from '../sim.js';
import { clamp } from './util.js';

export function createCameraController(scene, canvas, ship, sea) {
  const camera = new FreeCamera('cam', new Vector3(0, 20, 50), scene);
  camera.inputs.clear();
  camera.minZ = 0.5; camera.maxZ = 40000;
  const cam = { mode: 'orbit', az: 0.55, world: null, rel: true, lastAz: 0, el: 0.15, dist: 54, deck: { x: -1.1, z: -11.2 }, zoom: 1 };
  const pointers = new Map(); let pinch = 0;
  const MIN = 10, MAX = 420;
  const zoom = k => {
    if (cam.mode === 'deck' || cam.mode === 'sea') cam.zoom = clamp(cam.zoom / k, 1, 5); // подзорная труба
    else cam.dist = clamp(cam.dist * k, MIN, MAX);
  };
  // прогулка по палубе: капитан не выходит за борта
  function walk(dx, dy) {
    const a = cam.az;
    cam.deck.z = clamp(cam.deck.z + Math.cos(a) * dy * 0.02 - Math.sin(a) * dx * 0.02, -12.2, 8);
    const half = cam.deck.z > 3 ? 1.6 : 2.3;
    cam.deck.x = clamp(cam.deck.x + Math.sin(a) * dy * 0.02 + Math.cos(a) * dx * 0.02, -half, half);
  }
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }); canvas.setPointerCapture(e.pointerId); canvas.dispatchEvent(new CustomEvent('seatap')); });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (pointers.size === 1) {
      if (p.pan && cam.mode === 'deck') { walk(dx, dy); return; }
      cam.az -= dx * 0.005 / (cam.zoom > 1 ? cam.zoom : 1);
      cam.el = clamp(cam.el + dy * 0.003 / cam.zoom, cam.mode === 'orbit' ? 0.0 : -0.9, 1.45);
    } else {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && d) zoom(pinch / d); pinch = d;
      if (cam.mode === 'deck') walk(dx / 2, dy / 2);
    }
  });
  const up = e => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });

  function setView(v) {
    cam.rel = true; cam.zoom = 1;
    if (v === 'deck') { cam.mode = 'deck'; cam.az = 0; cam.el = 0.02; cam.deck = { x: -1.1, z: -11.2 }; }
    else if (v === 'sea') { cam.mode = 'sea'; cam.az = 0; cam.el = 0.06; }
    else {
      cam.mode = 'orbit';
      cam.az = { side: 1.57, bow: 2.7, sails: 0.9 }[v] ?? (v === 'top' || v === 'above' ? 0 : 0.55);
      cam.el = v === 'top' ? 1.1 : v === 'above' ? 1.4 : 0.19;
      cam.dist = v === 'side' ? 80 : v === 'top' ? 150 : v === 'above' ? 48 : v === 'sails' ? 34 : 54;
    }
  }

  function update(snap) {
    const s = snap.ship, h = s.hdg * D2R, yaw = Math.PI - h;
    const engine = scene.getEngine();
    const aspect = engine.getRenderWidth() / engine.getRenderHeight();
    camera.fov = (aspect < 1 ? 68 : 50) * D2R / cam.zoom;
    const target = new Vector3();
    if (cam.mode === 'deck' || cam.mode === 'sea') {
      camera.minZ = 0.2;
      const wm = ship.root.computeWorldMatrix(true);
      const local = cam.mode === 'deck'
        ? new Vector3(cam.deck.x, ship.deckY(cam.deck.x, cam.deck.z) + 1.9, cam.deck.z)
        : new Vector3(-((s.side || 1) * 3.6), 4.6, -9); // с подветренного борта, чтобы паруса не застили
      camera.position.copyFrom(Vector3.TransformCoordinates(local, wm));
      const a = yaw + cam.az + (cam.mode === 'sea' ? -(s.side || 1) * Math.PI / 2 : 0);
      target.set(Math.sin(a) * Math.cos(cam.el), -Math.sin(cam.el) * 0.8 + 0.06, Math.cos(a) * Math.cos(cam.el)).addInPlace(camera.position);
    } else {
      camera.minZ = 1;
      if (cam.rel) { cam.world = yaw + Math.PI + cam.az; cam.rel = false; }
      else cam.world += cam.az - cam.lastAz;
      cam.lastAz = cam.az;
      const a = cam.world, D = cam.dist * (aspect < 0.8 ? 1.5 : 1);
      const k = clamp((cam.dist - MIN) / 40, 0, 1);
      target.set(s.x, 5 + 4 * k, s.z);
      camera.position.set(s.x + Math.sin(a) * Math.cos(cam.el) * D, 4 + 2 * k + Math.sin(cam.el) * D, s.z + Math.cos(a) * Math.cos(cam.el) * D);
      camera.position.y = Math.max(camera.position.y, sea.height(camera.position.x, camera.position.z) + 2.5);
    }
    camera.setTarget(target);
    return cam.mode === 'orbit' ? cam.dist : 10;
  }
  return { camera, update, setView, zoomTo(d) { cam.dist = clamp(d, 6, MAX); } };
}
