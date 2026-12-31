// LightingSystem: солнце и луна, небесная подсветка, туман, тени на судне, кормовой фонарь.
import { DirectionalLight, HemisphericLight, PointLight, ShadowGenerator, Vector3, Color3, Color4, Scene } from '../vendor/babylon.js';
import { D2R } from '../sim.js';
import { clamp } from './util.js';

export function createLighting(scene, opt) {
  const sun = new DirectionalLight('sun', new Vector3(-0.4, -0.6, -0.3), scene);
  const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  const lantern = new PointLight('lantern', new Vector3(0, 6, -13), scene);
  lantern.diffuse = new Color3(1, 0.66, 0.3); lantern.specular = new Color3(0.5, 0.3, 0.1); lantern.range = 22; lantern.intensity = 0;
  scene.fogMode = Scene.FOGMODE_EXP2;
  sun.autoUpdateExtends = false; sun.autoCalcShadowZBounds = false;
  sun.orthoLeft = -26; sun.orthoRight = 26; sun.orthoTop = 30; sun.orthoBottom = -22;
  sun.shadowMinZ = 1; sun.shadowMaxZ = 160;

  let shadow = null; const casters = new Set();
  function setQuality(q) {
    shadow?.dispose(); shadow = null;
    if (!q.shadow) return;
    shadow = new ShadowGenerator(q.shadow, sun);
    shadow.usePercentageCloserFiltering = true;
    shadow.filteringQuality = q.shadow > 1024 ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_LOW;
    shadow.bias = 0.008; shadow.normalBias = 0.08; shadow.darkness = 0.25; shadow.transparencyShadow = true;
    casters.forEach(m => m.isDisposed() ? casters.delete(m) : shadow.addShadowCaster(m, false));
  }
  setQuality(opt);

  const sunDir = new Vector3(0.4, 0.5, 0.3).normalize(), moonDir = new Vector3(0, -1, 0);
  const fogColor = new Color3(), skyHaze = new Color3();
  let moonPhase = 0.2;
  const lat = 60 * D2R;
  const toDir = (el, az, out) => out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

  function update(snap, shipPos) {
    const { t, night, sunElevation: el, weather: w } = snap;
    const h = (t % 86400) / 3600, H = (h - 12) * 15 * D2R;
    const dec = 23.44 * D2R * Math.sin(2 * Math.PI * (snap.dayOfYear - 81) / 365);
    toDir(el, Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI, sunDir);
    // лунная орбита приближённая: для неба, не для астрономии
    const d = t / 86400;
    moonPhase = ((d / 29.530588853) % 1 + 1) % 1;
    const mDec = 20 * D2R * Math.sin(2 * Math.PI * d / 27.321661), mH = ((h - 12) * 15 + moonPhase * 360) * D2R;
    const mEl = Math.asin(Math.sin(lat) * Math.sin(mDec) + Math.cos(lat) * Math.cos(mDec) * Math.cos(mH));
    toDir(mEl, Math.atan2(Math.sin(mH), Math.cos(mH) * Math.sin(lat) - Math.tan(mDec) * Math.cos(lat)) + Math.PI, moonDir);

    const { overcast: over, fog, rain } = w;
    const day = 1 - night * 0.9, low = clamp(el / 0.3, 0, 1);
    const moonFull = 1 - Math.abs(moonPhase - 0.5) * 2, moonUp = clamp(moonDir.y * 3 + 0.1, 0, 1);
    const moonLight = night * moonFull * moonUp * (1 - over * 0.75) * (1 - fog * 0.85);

    fogColor.set(0.55, 0.6, 0.65).scaleToRef(day * (1 - over * 0.35), fogColor);
    const k = day * (1 - over * 0.45);
    Color3.LerpToRef(fogColor, skyHaze.set(0.62 * k, 0.69 * k, 0.78 * k), 1 - fog, scene.fogColor);
    scene.fogDensity = 0.000055 + fog * 0.0045 + rain * 0.0004;
    scene.clearColor = new Color4(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);

    // ночью и в сумерках «солнцем» служит луна (или слабый свет неба)
    const src = el > 0.02 ? sunDir : moonDir.y > 0.05 ? moonDir : new Vector3(0.3, 0.8, 0.25).normalize();
    sun.direction.copyFrom(src).scaleInPlace(-1);
    sun.position.copyFrom(shipPos).addInPlace(src.scale(70)); sun.position.y += 8;
    sun.diffuse.set(1, 0.62 + 0.33 * low, 0.4 + 0.45 * low);
    if (el <= 0.02) sun.diffuse.set(0.6, 0.7, 1);
    sun.specular.copyFrom(sun.diffuse);
    sun.intensity = 3.0 * (1 - over * 0.75) * (1 - fog * 0.6) * clamp(el * 8 + 0.3, 0, 1) + night * 0.2 + moonLight * 0.35;
    hemi.diffuse.set(0.72, 0.82, 1); hemi.groundColor.set(0.28, 0.24, 0.19); hemi.specular.set(0.06, 0.07, 0.09);
    hemi.intensity = 0.2 + 1.05 * day * (1 - over * 0.2) + moonLight * 0.25;
    lantern.intensity = (night > 0.2 || fog > 0.5) ? 14 : 0;
    lantern.setEnabled(lantern.intensity > 0); // днём лишний источник только замедляет шейдеры
  }
  return {
    update, setQuality, sunDir, moonDir, fogColor, lantern,
    get moonPhase() { return moonPhase; },
    addCaster(mesh) { casters.add(mesh); shadow?.addShadowCaster(mesh, false); mesh.receiveShadows = true; },
    removeCaster(mesh) { casters.delete(mesh); shadow?.removeShadowCaster(mesh, false); }
  };
}
