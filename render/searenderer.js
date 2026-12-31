// SeaRenderer: волны, отражения, пена, кильватерный след и брызги.
// Высота воды берётся из sea.js — того же расчёта, по которому качается судно.
import { Effect, ShaderMaterial, EffectRenderer, EffectWrapper, RawTexture, ThinTexture as ThinTex, MirrorTexture, Plane, ParticleSystem, DynamicTexture, Color4, Color3, Vector2, Vector3, Vector4, Constants, Texture } from '../vendor/babylon.js';
import { shore, BOUNDS } from '../world.js';
import { wrap, D2R } from '../sim.js';
import { createSea, SEA_GLSL } from '../sea.js';
import { SKY_COMMON } from './weather.js';
import { clamp, meshFrom, gridData, updateGrid, canvasTexture } from './util.js';

const RIP = 220; // метров в окне ряби

Effect.ShadersStore.bkRipplePixelShader = `
precision highp float;
varying vec2 vUV; uniform sampler2D src; uniform vec2 shift; uniform float px; uniform vec4 drops[6];
void main(){
  vec2 u=vUV+shift; vec4 c=texture2D(src,u);
  float n=texture2D(src,u+vec2(px,0)).r+texture2D(src,u-vec2(px,0)).r+texture2D(src,u+vec2(0,px)).r+texture2D(src,u-vec2(0,px)).r;
  float h=(n*0.5-c.g)*0.988;
  float foam=c.b*0.993;
  for(int i=0;i<6;i++){ vec4 d=drops[i]; if(d.w!=0.0||d.z>0.0){ float r=length(vUV-d.xy)/max(d.z,0.0001); float g=exp(-r*r); h+=d.w*g; foam=max(foam,g*min(abs(d.w)*9.0,1.0)); } }
  float edge=smoothstep(0.0,0.06,min(min(vUV.x,vUV.y),min(1.0-vUV.x,1.0-vUV.y)));
  if(u.x<0.0||u.x>1.0||u.y<0.0||u.y>1.0){h=0.0;foam=0.0;}
  gl_FragColor=vec4(h*edge,c.r*edge,foam*edge,1.0);
}`;

Effect.ShadersStore.bkWaterVertexShader = `
precision highp float; attribute vec3 position;
uniform mat4 world, viewProjection; uniform vec2 camRel; uniform float spacing;
varying vec3 vW; varying vec2 vB, vD; varying float vFade; ${SEA_GLSL}
void main(){
  vec3 p=(world*vec4(position,1.0)).xyz; vB=p.xz; vD=position.xz+camRel;
  float dist=length(position.xz); vFade=1.0-smoothstep(250.0,1400.0,dist);
  for(int i=0;i<2;i++){ float w=1.0-smoothstep(0.25,0.55,dist*spacing/seaLen(i)); if(w>0.0) p.y+=seaLayer(i,vD)*w; }
  vW=p; gl_Position=viewProjection*vec4(p,1.0);
}`;

Effect.ShadersStore.bkWaterFragmentShader = `
precision highp float;
uniform vec3 camPos, sunDir, moonDir; uniform float t,wind,storm,rain,ripOn,ripPx,hazeK,mirrorOn,moonK;
uniform sampler2D shoreMap,rip,mirror; uniform vec4 bb; uniform vec2 ripC, screen;
varying vec3 vW; varying vec2 vB, vD; varying float vFade; ${SKY_COMMON} ${SEA_GLSL}
void main(){
  vec3 V=camPos-vW; float dist=length(V); V/=dist;
  float px=max(length(dFdx(vD)),length(dFdy(vD)));
  float e=max(0.04,px*0.7), y=0.0, yx=0.0, yz=0.0;
  for(int i=0;i<OCT;i++){
    float w=1.0-smoothstep(0.3,1.0,px/seaLen(i)); if(w<=0.0) continue;
    y+=seaLayer(i,vD)*w; yx+=seaLayer(i,vD+vec2(e,0.0))*w; yz+=seaLayer(i,vD+vec2(0.0,e))*w;
  }
  vec2 sl=vec2(yx-y,yz-y)/e;
  float foam=0.0;
  if(ripOn>0.5){
    vec2 u=(vB-ripC)/${RIP}.0+0.5;
    if(u.x>0.0&&u.x<1.0&&u.y>0.0&&u.y<1.0){
      float c=texture2D(rip,u).r;
      sl+=vec2(texture2D(rip,u+vec2(ripPx,0)).r-c, texture2D(rip,u+vec2(0,ripPx)).r-c)*2.6;
      foam=smoothstep(0.05,0.7,texture2D(rip,u).b)*(0.8+0.4*seaNoise(vB*1.7));
    }
  }
  // мелкая ветровая рябь и круги от дождя
  float near=1.0-smoothstep(20.0,220.0,dist);
  if(near>0.0){
    vec2 q=vB*1.3+vec2(t*0.9,t*0.55);
    float a=seaNoise(q);
    sl+=vec2(seaNoise(q+vec2(0.15,0.0))-a, seaNoise(q+vec2(0.0,0.15))-a)*(0.25+min(wind,14.0)*0.045)*near;
    if(rain>0.02){
      vec2 g=vB*1.6, id=floor(g), f=fract(g)-0.5;
      float ph=fract(t*1.3+h21(id)); float r=length(f);
      float ring=sin((r-ph*0.5)*40.0)*smoothstep(0.09,0.0,abs(r-ph*0.5))*(1.0-ph);
      sl+=normalize(f+1e-4)*ring*rain*0.8*near;
    }
  }
  vec3 N=normalize(vec3(-sl.x,1.0,-sl.y));
  vec3 R=reflect(-V,N); R.y=abs(R.y);
  float F=min(0.02+0.98*pow(clamp(1.0-dot(N,V),0.0,1.0),4.0),0.6);
  float day=clamp(sunDir.y*3.5+0.06,0.07,1.0);
  float sd=texture2D(shoreMap,(vB-bb.xy)/bb.zw).r;
  float gloom=max(over,storm);
  vec3 base=mix(vec3(0.0,0.01,0.04), mix(vec3(0.0,0.085,0.15),vec3(0.032,0.07,0.085),gloom), day);
  vec3 water=mix(vec3(0.1,0.15,0.2), mix(vec3(0.02,0.82,0.85),vec3(0.2,0.45,0.46),gloom), day);
  base=mix(vec3(0.11,0.14,0.08)*day,base,smoothstep(0.0,0.45,sd));
  vec3 col=base+pow(max(dot(N,sunDir)*0.4+0.6,0.0),80.0)*water*0.12;
  vec3 refl=pow(skyColor(R),vec3(0.7));
  if(mirrorOn>0.5){
    vec2 su=gl_FragCoord.xy/screen; su.x+=N.x*0.06; su.y+=N.z*0.09;
    vec4 m=texture2D(mirror,clamp(su,0.001,0.999));
    refl=mix(refl,m.rgb*0.8,m.a*0.85);
  }
  col=mix(col, refl, F);
  // свет сквозь гребень против солнца
  float sss=pow(max(dot(-V,vec3(sunDir.x,0.0,sunDir.z)),0.0),3.0)*clamp(y*1.4+0.15,0.0,1.0)*step(0.0,sunDir.y);
  col+=water*(max(y+0.25*A[0],0.0)*0.18+sss*0.12*(1.0-gloom))*max(1.0-dist*dist*0.00004,0.0);
  float sh=max(90.0,3000.0/max(dist,1.0));
  col+=vec3(1.0,0.9,0.72)*pow(max(dot(reflect(-V,N),sunDir),0.0),sh)*min((sh+8.0)/(8.0*3.14159265),6.0)*0.26*(1.0-over)*(1.0-fog)*(1.0-night)*step(0.0,sunDir.y);
  col+=vec3(0.45,0.55,0.8)*pow(max(dot(reflect(-V,N),normalize(moonDir)),0.0),160.0)*moonK;
  vec3 c=pow(max(col,0.0),vec3(1.43));
  float crest=y/(A[0]*1.1+0.05);
  float cap=smoothstep(0.55-storm*0.2,1.05,crest)*smoothstep(8.0,16.0,wind);
  cap*=smoothstep(-0.1,0.6,seaNoise(vB*0.33+t*0.3)*0.6+seaNoise(vB*1.9)*0.4)*vFade;
  // полосы пены по ветру в шторм
  float streak=smoothstep(0.35,0.8,seaNoise(vec2(dot(B[0].xy,vD)*9.0, dot(B[0].zw,vD)*1.2)+O[0]*3.0))*storm*storm*vFade*0.35;
  float surf=(1.0-smoothstep(0.0,0.07,sd))*smoothstep(0.0,0.7,seaNoise(vB*0.23+vec2(t*0.35,0.0)));
  c=mix(c,vec3(0.75,0.8,0.82)*day,clamp(foam*0.75+cap+streak+surf*0.6,0.0,0.9));
  float hz=1.0-exp(-dist*hazeK);
  c=mix(c,skyColor(normalize(vec3(-V.x,0.012,-V.z))),hz);
  gl_FragColor=vec4(toSRGB(c),1.0);
}`;

Effect.ShadersStore.bkWakeVertexShader = 'precision highp float; attribute vec3 position; attribute vec2 uv; attribute vec4 color; uniform mat4 viewProjection; varying vec2 vUv, vP; varying float vA; void main(){ vUv=uv; vP=position.xz; vA=color.a; gl_Position=viewProjection*vec4(position,1.0); }';
Effect.ShadersStore.bkWakeFragmentShader = `precision highp float; varying vec2 vUv, vP; varying float vA; uniform float t, day;
float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.0),f.x),f.y); }
void main(){
  float e=abs(vUv.x*2.0-1.0);
  float body=smoothstep(1.0,0.55,e)*(0.45+0.55*smoothstep(0.15,0.75,e));
  float tex=smoothstep(0.35,0.8,n(vP*1.6+t*0.4)*0.6+n(vP*4.3-t*0.7)*0.4);
  gl_FragColor=vec4(vec3(0.86,0.91,0.93)*day, vA*body*tex);
}`;

export function createSeaRenderer(scene, weather, lighting, opt) {
  let q = opt;
  const engine = scene.getEngine();
  const sea = createSea();
  const camRel = new Vector2(), ripCenter = new Vector2(1e9, 0), origin = { x: 0, z: 0 };
  const height = (x, z) => sea.y(x + origin.x, z + origin.z);
  let waveDir = null, waveAmp = 0.5, time = 0;

  const shoreTex = (() => {
    const w = 1024, h = 560, data = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[(j * w + i) * 4] = clamp(shore(BOUNDS.x0 + (i + 0.5) / w * (BOUNDS.x1 - BOUNDS.x0), BOUNDS.z0 + (j + 0.5) / h * (BOUNDS.z1 - BOUNDS.z0)) / 600, 0, 1) * 255;
    const t = RawTexture.CreateRGBATexture(data, w, h, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE; return t;
  })();
  const blank = RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene, false, false, Texture.BILINEAR_SAMPLINGMODE);

  // --- рябь от форштевня и кильватер: волновое уравнение ---
  let rip = null;
  const effects = new EffectRenderer(engine);
  const wrapper = new EffectWrapper({ engine, name: 'ripple', fragmentShader: Effect.ShadersStore.bkRipplePixelShader, uniforms: ['shift', 'px', 'drops'], samplers: ['src'] });
  const dropData = new Float32Array(24), shift = new Vector2();
  let ripSrc = null;
  wrapper.onApplyObservable.add(() => { const e = wrapper.effect; e.setTexture('src', ripSrc); e.setVector2('shift', shift); e.setFloat('px', 1 / q.ripple); e.setArray4('drops', dropData); });
  function makeRipple() {
    rip?.forEach(r => r.rt.dispose()); rip = null;
    if (!q.ripple) return;
    rip = [0, 1].map(() => {
      const rt = engine.createRenderTargetTexture(q.ripple, { generateDepthBuffer: false, generateMipMaps: false, type: Constants.TEXTURETYPE_HALF_FLOAT, samplingMode: Constants.TEXTURE_BILINEAR_SAMPLINGMODE });
      rt.texture.wrapU = rt.texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      engine.bindFramebuffer(rt); engine.clear(new Color4(0, 0, 0, 0), true, false); engine.unBindFramebuffer(rt);
      return { rt, tex: null };
    });
    rip.forEach(r => { r.tex = new ThinTex(r.rt.texture); });
    ripCenter.set(1e9, 0);
  }
  let ripAcc = 0;
  function stepRipple(snap, dt) {
    if (!rip || !wrapper.effect?.isReady()) return;
    ripAcc += dt; if (ripAcc < 1 / 30) return; ripAcc = 0;
    const s = snap.ship, texel = RIP / q.ripple;
    const cx = Math.round(s.x / texel) * texel, cz = Math.round(s.z / texel) * texel;
    let sx = (cx - ripCenter.x) / RIP, sz = (cz - ripCenter.y) / RIP;
    if (Math.abs(sx) > 0.5 || Math.abs(sz) > 0.5) sx = sz = 2;
    ripCenter.set(cx, cz); shift.set(sx, sz);
    const h = s.hdg * D2R, fx = Math.sin(h), fz = -Math.cos(h), v = Math.min(1, Math.hypot(s.u, s.lee) / 4.5) * (snap.scale === 1 ? 1 : 0.6);
    const at = (i, along, across, r, a) => dropData.set([(s.x + fx * along - fz * across - cx) / RIP + 0.5, (s.z + fz * along + fx * across - cz) / RIP + 0.5, r / RIP, a], i * 4);
    at(0, 10, 0, 1.8, 0.11 * v); at(1, 6, 2.8, 1.5, -0.05 * v); at(2, 6, -2.8, 1.5, -0.05 * v); at(3, -14, 1, 2.2, 0.07 * v); at(4, -14, -1, 2.2, -0.05 * v); at(5, -3, 0, 3, -0.02 * v);
    ripSrc = rip[0].tex;
    effects.render(wrapper, rip[1].rt);
    rip.reverse();
  }

  // --- поверхность воды ---
  let water = null, mat = null, unregister = null;
  function makeWater() {
    unregister?.(); water?.dispose(); mat?.dispose();
    const N = q.water, R = Math.round(N * 0.8), positions = [], indices = [];
    for (let i = 0; i <= R; i++) { const r = i === 0 ? 0 : 1.5 * Math.pow(12000 / 1.5, i / R); for (let j = 0; j <= N; j++) { const a = j / N * Math.PI * 2; positions.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
    for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; indices.push(a, a + 1, b, a + 1, b + 1, b); }
    water = meshFrom(scene, 'water', { positions, indices, normals: [] });
    water.alwaysSelectAsActiveMesh = true; water.isPickable = false;
    mat = new ShaderMaterial('water', scene, { vertex: 'bkWater', fragment: 'bkWater' }, {
      attributes: ['position'],
      uniforms: ['world', 'viewProjection', 'camRel', 'spacing', 'B', 'O', 'T', 'A', 'C', 'M', 'camPos', 'sunDir', 'moonDir', 'moonK', 't', 'wind', 'storm', 'rain', 'ripOn', 'ripPx', 'hazeK', 'mirrorOn', 'bb', 'ripC', 'screen', 'over', 'night', 'fog', 'fogC'],
      samplers: ['skyMap', 'shoreMap', 'rip', 'mirror'],
      defines: [`#define OCT ${q.oct}`]
    });
    mat.backFaceCulling = false;
    mat.setFloat('spacing', Math.max(Math.PI * 2 / N, Math.pow(12000 / 1.5, 1 / R) - 1));
    mat.setTexture('shoreMap', shoreTex); mat.setTexture('rip', blank); mat.setTexture('mirror', mirror || blank);
    mat.setVector4('bb', new Vector4(BOUNDS.x0, BOUNDS.z0, BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0));
    unregister = weather.register(mat);
    water.material = mat;
  }

  // --- отражение судна в воде (высокий профиль) ---
  let mirror = null; const reflected = [];
  function makeMirror() {
    mirror?.dispose(); mirror = null;
    if (q.mirror) {
      mirror = new MirrorTexture('mirror', q.mirror, scene, true);
      mirror.mirrorPlane = new Plane(0, -1, 0, 0.05);
      mirror.clearColor = new Color4(0, 0, 0, 0);
      mirror.renderList = reflected;
      scene.customRenderTargets.push(mirror);
    }
    scene.customRenderTargets = scene.customRenderTargets.filter(t => t === mirror);
    mat?.setTexture('mirror', mirror || blank);
  }

  // --- след за кормой ---
  const WN = 90, wakeData = gridData(2, WN);
  wakeData.colors = new Float32Array((WN + 1) * 3 * 4);
  const wake = meshFrom(scene, 'wake', wakeData, true);
  const wakeMat = new ShaderMaterial('wake', scene, { vertex: 'bkWake', fragment: 'bkWake' }, { attributes: ['position', 'uv', 'color'], uniforms: ['viewProjection', 't', 'day'], needAlphaBlending: true });
  wakeMat.disableDepthWrite = true; wakeMat.backFaceCulling = false; wakeMat.zOffset = -2;
  wake.material = wakeMat; wake.alwaysSelectAsActiveMesh = true; wake.hasVertexAlpha = true; wake.isPickable = false;
  let trail = [];
  function stepWake(snap, dt) {
    const s = snap.ship, h = s.hdg * D2R, x = s.x - Math.sin(h) * 13, z = s.z + Math.cos(h) * 13;
    const speed = Math.hypot(s.u, s.lee);
    const head = trail[0];
    if (head && Math.hypot(head.x - x, head.z - z) > 60) trail = [];
    if (!trail.length || Math.hypot(trail[0].x - x, trail[0].z - z) > 1.6) trail.unshift({ x, z, age: 0, k: clamp((speed - 0.3) / 3, 0, 1) });
    if (trail.length > WN + 1) trail.length = WN + 1;
    for (const p of trail) p.age += dt;
    const P = wakeData.positions, C = wakeData.colors;
    for (let j = 0; j <= WN; j++) {
      const p = trail[Math.min(j, trail.length - 1)] || { x, z, age: 99, k: 0 };
      const a = trail[Math.max(0, Math.min(j, trail.length - 1) - 1)] || p, b = trail[Math.min(j + 1, trail.length - 1)] || p;
      let dx = a.x - b.x, dz = a.z - b.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const width = 2.2 + Math.min(p.age, 30) * 0.22;
      const alpha = p.k * Math.max(0, 1 - p.age / 34) * (1 - j / WN) * 0.8;
      for (let i = 0; i < 3; i++) {
        const o = (i - 1) * width, px = p.x - dz * o, pz = p.z + dx * o, n = j * 3 + i;
        P.set([px, height(px, pz) + 0.08, pz], n * 3); C.set([1, 1, 1, alpha], n * 4);
      }
    }
    wake.updateVerticesData('position', P); wake.updateVerticesData('color', C);
    wakeMat.setFloat('t', time % 1000); wakeMat.setFloat('day', clamp(1 - snap.night * 0.85, 0.12, 1));
  }

  // --- брызги у форштевня ---
  const dot = canvasTexture(scene, 32, 32, c => { const g = c.createRadialGradient(16, 16, 1, 16, 16, 15); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, 32, 32); }, { clamp: true });
  dot.hasAlpha = true;
  const spray = new ParticleSystem('spray', 700, scene);
  spray.particleTexture = dot; spray.emitter = new Vector3(); spray.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  spray.minLifeTime = 0.35; spray.maxLifeTime = 1.1; spray.minSize = 0.12; spray.maxSize = 0.55;
  spray.gravity = new Vector3(0, -9.8, 0); spray.minEmitPower = 1; spray.maxEmitPower = 1; spray.updateSpeed = 1 / 60;
  spray.emitRate = 0; spray.start();

  function update(snap, camera, dt) {
    time += dt;
    const w = snap.weather, s = snap.ship;
    const target = w.windDir;
    waveDir = waveDir === null ? target : waveDir + wrap(target - waveDir) * Math.min(1, dt / 8);
    waveAmp += (w.waveHeight - waveAmp) * Math.min(1, dt / 5);
    // те же параметры волны, что и в прежней версии: от них зависит качка
    sea.update(s.ax, s.az, waveDir * D2R, 0.18 + waveAmp * 0.6, clamp(3.2 + w.windSpd * 0.12, 3.2, 5), 1 + Math.sqrt(w.windSpd) * 0.6, dt);
    stepRipple(snap, dt);
    stepWake(snap, dt);

    const h = s.hdg * D2R, fx = Math.sin(h), fz = -Math.cos(h);
    const v = Math.max(0, s.u);
    const bx = s.x + fx * 12.5, bz = s.z + fz * 12.5;
    spray.emitter.set(bx, height(bx, bz) + 0.5, bz);
    spray.emitRate = q.spray && v > 1.2 && !s.aground && !s.anchored ? (v - 1.2) * (25 + waveAmp * 110) * q.spray : 0;
    const up = 1.6 + v * 0.35 + waveAmp;
    spray.direction1.set(fx * v * 0.5 - fz * 2.4, up, fz * v * 0.5 + fx * 2.4);
    spray.direction2.set(fx * v * 0.5 + fz * 2.4, up * 1.5, fz * v * 0.5 - fx * 2.4);
    const day = clamp(1 - snap.night * 0.85, 0.12, 1);
    spray.color1.set(0.92 * day, 0.95 * day, day, 0.55); spray.color2.set(0.8 * day, 0.88 * day, 0.92 * day, 0.35); spray.colorDead.set(day, day, day, 0);
  }
  // вызывается после того, как камера встала на место
  function place(snap, camera) {
    const w = snap.weather;
    water.position.set(camera.position.x, 0, camera.position.z);
    camRel.set(camera.position.x + origin.x - sea.origin[0], camera.position.z + origin.z - sea.origin[1]);
    mat.setVector4('bb', new Vector4(BOUNDS.x0 - origin.x, BOUNDS.z0 - origin.z, BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0));
    mat.setVector2('camRel', camRel); mat.setVector3('camPos', camera.position);
    mat.setArray4('B', sea.B.flat()); mat.setArray2('O', sea.O.flat());
    mat.setFloats('T', sea.T); mat.setFloats('A', sea.A); mat.setFloats('C', sea.C); mat.setFloats('M', sea.M);
    mat.setVector3('moonDir', lighting.moonDir);
    mat.setFloat('moonK', snap.night * (1 - Math.abs(lighting.moonPhase - 0.5) * 2) * (1 - w.overcast) * (lighting.moonDir.y > 0 ? 0.7 : 0));
    mat.setFloat('t', time % 3600); mat.setFloat('wind', w.windSpd); mat.setFloat('storm', w.storm); mat.setFloat('rain', w.rain);
    mat.setFloat('hazeK', 0.00009 + w.fog * 0.0045 + w.rain * 0.0005);
    mat.setFloat('ripOn', rip ? 1 : 0); mat.setVector2('ripC', ripCenter);
    mat.setTexture('rip', rip ? rip[0].tex : blank); if (rip) mat.setFloat('ripPx', 1 / q.ripple);
    mat.setFloat('mirrorOn', mirror ? 1 : 0); mat.setVector2('screen', new Vector2(engine.getRenderWidth(), engine.getRenderHeight()));
  }

  makeRipple(); makeMirror(); makeWater();
  return {
    update, place, height,
    rebase(dx, dz) {
      origin.x += dx; origin.z += dz;
      for (const p of trail) { p.x -= dx; p.z -= dz; }
      ripCenter.x -= dx; ripCenter.y -= dz; spray.reset();
    }, get waveAmp() { return waveAmp; },
    reflect(mesh) { reflected.push(mesh); },
    unreflect(mesh) { const i = reflected.indexOf(mesh); if (i >= 0) reflected.splice(i, 1); },
    setQuality(next) {
      const old = q; q = next;
      if (old.mirror !== q.mirror) makeMirror();
      if (old.water !== q.water || old.oct !== q.oct) makeWater();
      if (old.ripple !== q.ripple) makeRipple();
    }
  };
}
