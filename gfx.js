// Графическая подсистема на Babylon.js. Для игры это один объект с методом frame(S, dt);
// внутри — отдельные подсистемы из каталога render/. Игровых правил здесь нет.
import { buildGrid } from './world.js';
import { createRenderEngine } from './render/engine.js';
import { createLighting } from './render/lighting.js';
import { createWeather } from './render/weather.js';
import { createSeaRenderer } from './render/searenderer.js';
import { createShipRenderer } from './render/ship.js';
import { createSailRenderer } from './render/sails.js';
import { createCameraController } from './render/camera.js';
import { createEnvironment } from './render/environment.js';
import { snapshot } from './render/snapshot.js';
import { createCrewGfx } from './sailors.js';

export const PRESETS = {
  low:  { px: 0.75, sky: [192, 96, 8, 4],  water: 110, oct: 2, trees: 1500,  ripple: 0,   traffic: 900,  fps: 30, clouds: 0, aa: false, shadow: 0,    mirror: 0,   spray: 0,   rain: 0.5 },
  mid:  { px: 1.0,  sky: [320, 160, 12, 5], water: 170, oct: 3, trees: 4500, ripple: 192, traffic: 2200, fps: 45, clouds: 1, aa: true,  shadow: 1024, mirror: 0,   spray: 0.6, rain: 0.8 },
  high: { px: 1.6,  sky: [512, 256, 24, 8], water: 260, oct: 4, trees: 11000, ripple: 384, traffic: 5000, fps: 60, clouds: 1, aa: true,  shadow: 2048, mirror: 512, spray: 1,   rain: 1 }
};

export async function createGfx(canvas, opt) {
  buildGrid();
  let Q = { ...opt };
  const R = await createRenderEngine(canvas, Q);
  const { scene } = R;
  const lighting = createLighting(scene, Q);
  const weather = createWeather(scene, lighting, Q);
  const sea = createSeaRenderer(scene, weather, lighting, Q);
  const env = createEnvironment(scene, lighting, sea, Q);
  const ship = createShipRenderer(scene, lighting, sea, Q);
  const sails = createSailRenderer(scene, ship, lighting, sea, Q);
  const crew = createCrewGfx(scene, ship.root, ship.deckY, () => ship.boom.rotation.y, {
    add: m => { lighting.addCaster(m); sea.reflect(m); },
    remove: m => { lighting.removeCaster(m); sea.unreflect(m); }
  }, { px: Q.px });
  const camera = createCameraController(scene, R.canvas, ship, sea);
  R.setQuality(Q);
  addEventListener('resize', R.resize);

  let time = 0;
  const origin = { x: 0, z: 0 };
  function frame(S, dt) {
    time += dt;
    const dx = Math.round(S.ship.x / 500) * 500 - origin.x, dz = Math.round(S.ship.z / 500) * 500 - origin.z;
    if (Math.abs(S.ship.x - origin.x) > 600 || Math.abs(S.ship.z - origin.z) > 600) {
      origin.x += dx; origin.z += dz;
      sea.rebase(dx, dz); env.rebase(origin);
    }
    const snap = snapshot(S, origin);
    sea.update(snap, camera.camera, dt);
    ship.update(snap, camera.distance ?? 0);
    sails.update(snap, dt, time);
    camera.distance = camera.update(snap);   // сперва камера (её положение нужно для LOD фигурок)
    crew.update(snap.crew, dt, time, camera.camera);
    lighting.update(snap, ship.root.position);
    weather.update(snap, camera.camera.position, dt);
    env.update(snap, camera.camera, time);
    sea.place(snap, camera.camera);
    R.render();
  }

  return {
    frame, setTraffic: env.setTraffic, setView: camera.setView, zoomTo: camera.zoomTo,
    ready: ship.ready.then(() => scene.whenReadyAsync()),
    setQuality(q) {
      Q = { ...q };
      lighting.setQuality(Q); weather.setQuality(Q); sea.setQuality(Q); env.setQuality(Q); ship.setQuality(Q); crew.setQuality(Q); R.setQuality(Q);
    },
    get fps() { return Q.fps; }, get opt() { return Q; },
    get backend() { return R.backend; }, get fallback() { return R.fallback; },
    scene, engine: R.engine, canvas: R.canvas
  };
}
