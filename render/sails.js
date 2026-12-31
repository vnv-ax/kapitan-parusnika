// SailRenderer: паруса — отдельные объекты. Форма и положение целиком берутся из состояния судна:
// s.sails (какие стоят), s.reefs, s.boom/side/awa (угол), s.luff/anchored (заполаскивание), ветер.
import { MeshBuilder, TransformNode, Vector3, Color3, Quaternion } from '../vendor/babylon.js';
import { wrap, D2R } from '../sim.js';
import { clamp, matte, pbr, meshFrom, gridData, updateGrid, canvasTexture } from './util.js';
import { MAST_Z } from './ship.js';

const V = (x, y, z) => new Vector3(x, y, z);
const lerp3 = (a, b, t) => Vector3.Lerp(a, b, t);

export function createSailRenderer(scene, ship, lighting, sea, opt) {
  const root = ship.root;
  // полотно из сшитых полос, заплаты, ликтрос
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cloth = canvasTexture(scene, 512, 512, (x, w, h) => {
    x.fillStyle = '#d9cfb2'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 43) { x.fillStyle = `rgba(120,100,62,${0.02 + rnd() * 0.08})`; x.fillRect(i, 0, 43, h); }
    for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(${90 + rnd() * 60},${80 + rnd() * 50},55,0.07)`; x.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 12, 1 + rnd() * 3); }
    x.strokeStyle = 'rgba(95,78,48,0.55)'; x.lineWidth = 2;
    for (let i = 0; i <= w; i += 43) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, h); x.stroke(); x.beginPath(); x.moveTo(i + 5, 0); x.lineTo(i + 5, h); x.lineWidth = 1; x.stroke(); x.lineWidth = 2; }
    for (let i = 0; i < 6; i++) { const px = rnd() * 440, py = rnd() * 440; x.fillStyle = 'rgba(150,130,90,0.22)'; x.fillRect(px, py, 30 + rnd() * 40, 24 + rnd() * 30); x.strokeRect(px, py, 30, 24); }
    x.lineWidth = 12; x.strokeStyle = 'rgba(122,100,66,0.75)'; x.strokeRect(0, 0, w, h);
  }, { clamp: true });
  const reefed = canvasTexture(scene, 512, 512, (x, w, h) => {
    x.drawImage(cloth.getContext().canvas, 0, 0);
    // риф-банты с риф-штертами — две линии по низу грота
    for (const f of [0.17, 0.33]) {
      const y = h * f; // v = 0 у нижней шкаторины; после invertY это низ паруса
      x.fillStyle = 'rgba(150,128,88,0.45)'; x.fillRect(0, h - y - 7, w, 14);
      x.strokeStyle = '#5b4a2e'; x.lineWidth = 3;
      for (let i = 14; i < w; i += 30) { x.beginPath(); x.moveTo(i, h - y); x.lineTo(i - 3, h - y + 20); x.stroke(); }
    }
  }, { clamp: true });

  function clothMat(name, tex) {
    const m = pbr(scene, name, new Color3(1, 1, 1), 0.95);
    m.albedoTexture = tex; m.backFaceCulling = false; m.twoSidedLighting = true;
    m.emissiveTexture = tex; m.emissiveColor = new Color3(0.1, 0.09, 0.07); // свет, прошедший сквозь полотно
    return m;
  }
  const canvasMat = clothMat('canvas', cloth), mainMat = clothMat('canvasMain', reefed);
  const spar = pbr(scene, 'spar', '#4a3420', 0.7), ropeMat = matte(scene, 'rig', '#4a3b26');

  const NU = 20, NV = 24;
  function mkSail(name, mat) {
    const data = gridData(NU, NV);
    for (let i = 0; i < data.positions.length; i += 3) { data.positions[i] = i % 7; data.positions[i + 1] = i % 5; }
    const mesh = meshFrom(scene, 'sail_' + name, data, true);
    mesh.material = mat; mesh.parent = root; mesh.alwaysSelectAsActiveMesh = true;
    lighting.addCaster(mesh); sea.reflect(mesh);
    return { mesh, data };
  }
  const sails = { main: mkSail('main', mainMat), stay: mkSail('stay', canvasMat), jib: mkSail('jib', canvasMat), top: mkSail('top', canvasMat), square: mkSail('square', canvasMat) };
  const show = { main: 0, stay: 0, jib: 0, top: 0, square: 0 };

  // углы паруса: A (низ-перед), B (низ-зад), C (верх-зад), D (верх-перед)
  function fill(sail, A, B, C, D, camber, leeX, flutter, t, grow, bulge = 0, roach = 0) {
    const p = sail.data.positions;
    const n = Vector3.Cross(B.subtract(A), D.subtract(A)).normalize();
    if (n.x * leeX < 0) n.scaleInPlace(-1);
    for (let j = 0, k = 0; j <= NV; j++) for (let i = 0; i <= NU; i++, k += 3) {
      const u = i / NU, v = j / NV;
      const bot = lerp3(A, B, u), top = lerp3(D, C, u), q = lerp3(bot, top, v * grow);
      q.y += roach * Math.sin(Math.PI * u) * (1 - v); // выгиб нижней шкаторины
      const belly = camber * Math.pow(Math.sin(Math.PI * u), 0.85) * Math.sin(Math.PI * (0.08 + v * 0.84)) * grow;
      const fl = flutter * Math.sin(u * 14 - t * 17 + v * 5) * u * Math.sin(Math.PI * v)
        + Math.sin(u * 23 + v * 11 - t * 6) * 0.012 * (camber !== 0 || bulge !== 0 ? 1 : 0);
      const off = belly + fl;
      p[k] = q.x + n.x * off; p[k + 1] = q.y + n.y * off;
      p[k + 2] = q.z + n.z * off + bulge * Math.pow(Math.sin(Math.PI * u), 0.8) * Math.sin(Math.PI * (0.1 + v * 0.8)) * grow;
    }
    updateGrid(sail.mesh, sail.data);
  }

  const furlMat = clothMat('canvasFurled', cloth);
  furlMat.albedoColor = new Color3(0.42, 0.38, 0.3); furlMat.emissiveColor = new Color3(0, 0, 0);
  // убранный парус лежит скаткой на своём рангоуте
  function mkRoll(name, radius) {
    const m = MeshBuilder.CreateCylinder(name, { height: 1, diameter: 1, tessellation: 9, subdivisions: 1 }, scene);
    m.material = furlMat; m.parent = root; lighting.addCaster(m);
    return (a, b, amount) => {
      m.setEnabled(amount > 0.03);
      if (amount <= 0.03) return;
      const d = b.subtract(a), len = d.length();
      m.position.copyFrom(a).addInPlace(d.scale(0.5));
      m.scaling.set(radius * 2 * amount, len, radius * 2 * amount);
      d.normalize();
      const axis = Vector3.Cross(Vector3.Up(), d), ang = Math.acos(clamp(d.y, -1, 1));
      if (axis.lengthSquared() > 1e-6) m.rotationQuaternion = Quaternion.RotationAxis(axis.normalize(), ang);
    };
  }
  const rolls = { main: mkRoll('furl_main', 0.27), stay: mkRoll('furl_stay', 0.14), jib: mkRoll('furl_jib', 0.14) };

  // бегучий такелаж: шкоты, фалы, брасы — тянутся за парусами
  function mkLine(radius = 0.028) {
    let path = [V(0, 0, 0), V(0, 1, 0)];
    let tube = MeshBuilder.CreateTube('line', { path, radius, tessellation: 4, updatable: true }, scene);
    tube.material = ropeMat; tube.parent = root; tube.alwaysSelectAsActiveMesh = true;
    return {
      set(a, b, on = true) {
        tube.setEnabled(on);
        if (!on) return;
        path[0].copyFrom(a); path[1].copyFrom(b);
        tube = MeshBuilder.CreateTube('line', { path, instance: tube });
      }
    };
  }
  const lines = { mainSheet: mkLine(0.045), peakHal: mkLine(), stayP: mkLine(), stayS: mkLine(), jibP: mkLine(), jibS: mkLine(), braceP: mkLine(), braceS: mkLine(), sqP: mkLine(), sqS: mkLine() };

  const yard = MeshBuilder.CreateCylinder('yard', { height: 10.6, diameterTop: 0.14, diameterBottom: 0.14, tessellation: 8 }, scene);
  const yardPivot = new TransformNode('yardPivot', scene);
  yardPivot.parent = root; yard.parent = yardPivot; yard.rotation.z = Math.PI / 2; yard.material = spar;
  lighting.addCaster(yard); sea.reflect(yard);

  // флаги
  const flagTex = canvasTexture(scene, 96, 64, x => { x.fillStyle = '#f2efe6'; x.fillRect(0, 0, 96, 64); x.strokeStyle = '#1d3f8f'; x.lineWidth = 10; x.beginPath(); x.moveTo(0, 0); x.lineTo(96, 64); x.moveTo(96, 0); x.lineTo(0, 64); x.stroke(); }, { clamp: true });
  function mkFlag(name, w, h, mat) {
    const data = gridData(14, 2), mesh = meshFrom(scene, name, data, true);
    mesh.material = mat; mesh.parent = root; mesh.alwaysSelectAsActiveMesh = true; sea.reflect(mesh);
    mat.backFaceCulling = false; mat.twoSidedLighting = true;
    return {
      mesh,
      wave(t, stiff) {
        const p = data.positions;
        for (let j = 0, k = 0; j <= 2; j++) for (let i = 0; i <= 14; i++, k += 3) {
          const x = w * i / 14;
          p[k] = x; p[k + 1] = (j / 2 - 0.5) * h - (1 - stiff) * x * x * 0.08;
          p[k + 2] = Math.sin(x * 2.1 - t * (5 + stiff * 8)) * 0.14 * x * (0.4 + 0.6 * (1 - stiff * 0.5));
        }
        updateGrid(mesh, data);
      }
    };
  }
  const ensignMat = matte(scene, 'ensign', '#ffffff', { emissiveColor: new Color3(0.12, 0.12, 0.12) }); ensignMat.diffuseTexture = flagTex;
  const ensign = mkFlag('ensign', 3.4, 2.2, ensignMat);
  const pennant = mkFlag('pennant', 6, 0.45, matte(scene, 'pennant', '#c03a2a', { emissiveColor: new Color3(0.14, 0, 0) }));
  pennant.mesh.position.set(0, 29.4, -3);

  function update(snap, dt, time) {
    const s = snap.ship, wind = snap.weather.windSpd;
    const side = s.side || 1, beta = (s.boom ?? 20) * D2R;
    for (const k in show) show[k] += clamp((s.sails[k] || 0) - show[k], -dt * 0.7 * snap.scale, dt * 0.7 * snap.scale);
    const luff = s.luff || s.anchored ? clamp(wind / 9, 0.15, 1) : 0;
    const bel = k => (luff ? 0.15 : clamp(0.4 + wind * 0.07, 0.4, 1.4)) * k;
    const lee = side;
    const boomA = -side * (show.main > 0.02 ? beta : 0.05);
    ship.boom.rotation.y += wrap((boomA - ship.boom.rotation.y) / D2R) * D2R * Math.min(1, dt * 2.5);
    const ry = ship.boom.rotation.y;
    const R = (z, y) => V(Math.sin(ry) * (z - MAST_Z), y, MAST_Z + Math.cos(ry) * (z - MAST_Z));
    const peak = R(-8.8, 21), throat = V(0, 18.6, -1.4);
    ensign.mesh.position.set(R(-8.8, 0).x, 20, R(-8.8, 0).z);

    const rf = (s.reefs || 0) * 0.16;
    const tack = V(0, 3.8 + rf * 12, -0.6), clew = R(-15.4, 4.5 + rf * 10);
    sails.main.mesh.setEnabled(show.main > 0.02);
    if (show.main > 0.02) fill(sails.main, lerp3(peak, clew, show.main), lerp3(throat, tack, show.main), throat, peak, bel(1.3), lee, luff * 0.7, time, 1);
    rolls.main(R(-1.2, 4.05), R(-13.5, 4.75), 1 - show.main * (1 - rf * 1.6));
    lines.mainSheet.set(R(-13.6, 4.4), V(-lee * 0.5, 2.6, -12.4));
    lines.peakHal.set(peak, V(0, 25.5, -1.2));

    const stayT = V(0, 5.6, 7.2), stayH = V(0, 17.4, -0.2), stayC = V(lee * Math.sin(Math.max(beta, 0.3)) * 5.5, 3.6, 7.2 - Math.cos(beta) * 7);
    sails.stay.mesh.setEnabled(show.stay > 0.02);
    if (show.stay > 0.02) fill(sails.stay, stayT, stayC, stayH, stayH, bel(0.9), lee, luff * 0.6, time, show.stay, 0, -0.35);
    rolls.stay(stayT, lerp3(stayT, stayH, 0.3), 1 - show.stay);
    lines.stayP.set(stayC, V(2.6, 2.8, -1.5), show.stay > 0.9 && lee > 0);
    lines.stayS.set(stayC, V(-2.6, 2.8, -1.5), show.stay > 0.9 && lee < 0);

    const jibT = V(0, 6.1, 18.4), jibH = V(0, 19, 1.7), jibC = V(lee * Math.sin(Math.max(beta, 0.2)) * 8, 5.1, 18.4 - Math.cos(beta) * 12.4);
    sails.jib.mesh.setEnabled(show.jib > 0.02);
    if (show.jib > 0.02) fill(sails.jib, jibT, jibC, jibH, jibH, bel(1.1), lee, luff * 0.8, time, show.jib, 0, -0.45);
    rolls.jib(jibT, lerp3(jibT, jibH, 0.3), 1 - show.jib);
    lines.jibP.set(jibC, V(2.9, 2.9, 1.8), show.jib > 0.9 && lee > 0);
    lines.jibS.set(jibC, V(-2.9, 2.9, 1.8), show.jib > 0.9 && lee < 0);

    const br = clamp((180 - Math.abs(s.awa || 180)) / 2, 0, 42) * D2R * side, cs = Math.cos(br), sn = Math.sin(br);
    const Y = (x, y, z) => V(cs * x, y, z - sn * x);
    sails.top.mesh.setEnabled(show.top > 0.02);
    if (ship.furledTopsail) ship.furledTopsail.setEnabled(show.top < 0.5);
    if (show.top > 0.02) {
      const A = Y(-4.6, 13.6, -0.3), B = Y(4.6, 13.6, -0.3), C = Y(3, 22, -1.6), D = Y(-3, 22, -1.6);
      const bulge = (Math.abs(s.awa || 0) > 75 ? 1.3 : -0.5) * show.top;
      fill(sails.top, lerp3(C, B, show.top), lerp3(D, A, show.top), D, C, 0, 0, luff * 0.25, time, 1, bulge);
    }
    const sqOn = show.square > 0.02 || snap.jobs.some(j => j.id === 'sail_square');
    yardPivot.position.set(0, 13.45, 0.2); yard.setEnabled(sqOn);
    if (sqOn) yardPivot.rotation.y = br;
    sails.square.mesh.setEnabled(show.square > 0.02);
    if (show.square > 0.02) {
      const D = Y(-5, 13.4, 0.2), C = Y(5, 13.4, 0.2), g = show.square;
      fill(sails.square, lerp3(D, Y(-4.4, 4.8, 0.8), g), lerp3(C, Y(4.4, 4.8, 0.8), g), C, D, 0, 0, luff * 0.25, time, 1, 1.6 * g, 0.5 * g);
    }
    lines.braceP.set(Y(5.2, 13.45, 0.2), V(1.8, 3.2, -9), sqOn);
    lines.braceS.set(Y(-5.2, 13.45, 0.2), V(-1.8, 3.2, -9), sqOn);
    lines.sqP.set(Y(4.4, 4.8, 0.8), V(2.8, 2.7, -3), show.square > 0.9);
    lines.sqS.set(Y(-4.4, 4.8, 0.8), V(-2.8, 2.7, -3), show.square > 0.9);

    const awa = (s.awa || 0) * D2R, stream = Math.atan2(Math.cos(awa), Math.sin(awa));
    pennant.mesh.rotation.y = stream; ensign.mesh.rotation.y = stream;
    const stiff = clamp((s.aws || wind) / 11, 0.1, 1);
    pennant.wave(time, stiff); ensign.wave(time + 1, stiff);
  }
  return { update };
}
