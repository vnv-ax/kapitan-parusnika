import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shore, BOUNDS, buildGrid, VILLAGES, LANDMARKS, P, PORTS } from './world.js';
import { wrap, D2R, waveHeight, dateOf, sunEl } from './sim.js';
import { createCrewGfx } from './sailors.js';
import { createSea, SEA_GLSL } from './sea.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const PRESETS = {
  low:  { px: 0.75, sky: [192, 96, 8, 4],  water: 110, oct: 2, trees: 1500, ripple: 0,   traffic: 900,  fps: 30, clouds: 0, aa: false },
  mid:  { px: 1.0,  sky: [320, 160, 12, 5], water: 170, oct: 3, trees: 4500, ripple: 192, traffic: 2200, fps: 45, clouds: 1, aa: true },
  high: { px: 1.6,  sky: [512, 256, 24, 8], water: 260, oct: 4, trees: 11000, ripple: 384, traffic: 5000, fps: 60, clouds: 1, aa: true }
};

export function createGfx(canvas, opt) {
  buildGrid();
  let Q = { ...opt };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 40000);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.2), hemi = new THREE.HemisphereLight(0xbfd8ff, 0x3a3226, 1.3);
  scene.add(sun, hemi);
  scene.fog = new THREE.FogExp2(0x9fb4c8, 0.00006);

  // ===== небо: рассеяние Рэлея и Ми с озоном (по разбору M. Heckel), считается в текстуру =====
  const sunDir = new THREE.Vector3(0.4, 0.5, 0.3).normalize();
  const fsVert = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), ortho = new THREE.Camera(), quadScene = new THREE.Scene();
  quadScene.add(quad);
  let skyRT, skyMat;
  function makeSky() {
    const [w, h, steps, light] = Q.sky;
    skyRT?.dispose(); skyMat?.dispose();
    skyRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
    skyRT.texture.wrapS = THREE.RepeatWrapping;
    skyMat = new THREE.ShaderMaterial({
      defines: { STEPS: steps, LSTEPS: light }, uniforms: { sunDir: { value: sunDir } }, vertexShader: fsVert,
      fragmentShader: `
      varying vec2 vUv; uniform vec3 sunDir;
      const float Re=6371.0, Ra=6471.0, Hr=8.0, Hm=1.2;
      const vec3 bR=vec3(0.0058,0.0135,0.0331), bM=vec3(0.003), bMe=vec3(0.0044), bO=vec3(0.00065,0.00188,0.00008);
      float sph(vec3 o,vec3 d,float r){ float b=dot(o,d); float c=dot(o,o)-r*r; float q=b*b-c; return q<0.0?-1.0:-b+sqrt(q); }
      vec3 dens(float h){ return vec3(exp(-h/Hr), exp(-h/Hm), max(0.0,1.0-abs(h-25.0)/15.0)); }
      void main(){
        float az=(vUv.x-0.5)*6.2831853, el=vUv.y*vUv.y*1.5707963;
        vec3 d=vec3(cos(el)*sin(az), sin(el), -cos(el)*cos(az));
        vec3 o=vec3(0.0,Re+0.01,0.0);
        float ds=min(sph(o,d,Ra),600.0)/float(STEPS);
        vec3 od=vec3(0.0), sR=vec3(0.0), sM=vec3(0.0);
        for(int i=0;i<STEPS;i++){
          vec3 p=o+d*(float(i)+0.5)*ds; float h=length(p)-Re; vec3 dn=dens(h)*ds; od+=dn;
          float lds=sph(p,sunDir,Ra)/float(LSTEPS); vec3 old=vec3(0.0); float vis=1.0;
          for(int j=0;j<LSTEPS;j++){ vec3 q=p+sunDir*(float(j)+0.5)*lds; float lh=length(q)-Re; if(lh<0.0) vis=0.0; old+=dens(max(lh,0.0))*lds; }
          vec3 tau=bR*(od.x+old.x)+bMe*(od.y+old.y)+bO*(od.z+old.z);
          vec3 T=exp(-tau)*vis; sR+=T*dn.x; sM+=T*dn.y;
        }
        float mu=dot(d,sunDir), g=0.76;
        float pR=0.0596831*(1.0+mu*mu);
        float pM=0.1193662*((1.0-g*g)*(1.0+mu*mu))/((2.0+g*g)*pow(1.0+g*g-2.0*g*mu,1.5));
        vec3 c=20.0*(pR*bR*sR+pM*bM*sM);
        gl_FragColor=vec4(c,1.0);
      }`
    });
    skyUni.map.value = skyRT.texture; if (waterMat) waterMat.uniforms.sky.value = skyRT.texture;
    lastSky = -1e9;
  }
  const moonDir = new THREE.Vector3(0, -1, 0);
  const skyUni = { map: { value: null }, sunDir: { value: sunDir }, moonDir: { value: moonDir }, moonPhase: { value: 0.2 }, over: { value: 0.2 }, t: { value: 0 }, clouds: { value: 1 }, drift: { value: new THREE.Vector2() }, night: { value: 0 }, fogC: { value: new THREE.Color() }, fog: { value: 0 } };
  const skyCommon = `
    uniform sampler2D map; uniform float over,night,fog; uniform vec3 fogC;
    vec3 skyColor(vec3 d){
      float el=asin(clamp(d.y,0.0,1.0)); vec2 uv=vec2(atan(d.x,-d.z)/6.2831853+0.5, sqrt(el/1.5707963));
      vec3 c=texture2D(map,vec2(uv.x,max(uv.y,0.012))).rgb;
      float l=dot(c,vec3(0.3,0.55,0.15));
      c=mix(c,vec3(l)*vec3(0.78,0.83,0.9)+0.015,over*0.85);
      c=1.0-exp(-c*1.25);
      c+=night*vec3(0.008,0.014,0.03);
      return mix(c,fogC,fog*(1.0-smoothstep(0.0,0.7,d.y)));
    }`;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
    uniforms: skyUni, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0); gl_Position=p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 sunDir,moonDir; uniform float t,clouds,moonPhase; uniform vec2 drift; ${skyCommon}
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.0),f.x),f.y); }
      float fbm(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+17.0; a*=0.5;} return s; }
      vec2 sph(vec3 d){ return vec2(atan(d.z,d.x), asin(clamp(d.y,-1.0,1.0))); }
      vec3 starLayer(vec3 d, float scale, float threshold, float size, float tw){
        vec2 p = sph(d);
        float cy = max(abs(cos(p.y)), 0.08);
        vec2 g = vec2(p.x * scale * 0.3183099, p.y * scale * 0.6366198);
        g.x *= cy;
        vec2 id = floor(g);
        vec2 f = fract(g) - 0.5;
        float r = h(id);
        if (r < threshold) return vec3(0.0);
        vec2 j = vec2(h(id + 17.3), h(id + 91.7)) - 0.5;
        float d2 = dot(f - j * 0.7, f - j * 0.7);
        float m = smoothstep(size, 0.0, d2);
        float twk = 1.0 - tw + tw * (0.65 + 0.35 * sin(t * (1.2 + r * 3.5) + r * 60.0));
        float mag = mix(0.35, 1.25, pow((r - threshold) / max(0.0001, 1.0 - threshold), 1.7));
        vec3 tint = mix(vec3(1.0, 0.95, 0.86), vec3(0.82, 0.9, 1.0), h(id + 3.1));
        return tint * m * mag * twk;
      }
      void main(){
        vec3 d=normalize(vD); vec3 c=skyColor(d);
        float mu=max(dot(d,sunDir),0.0);
        c+=vec3(1.0,0.85,0.6)*(smoothstep(0.99985,0.99995,mu)*4.0+pow(mu,600.0)*0.5)*(1.0-over)*(1.0-fog);

        float nvis = smoothstep(0.05, 0.45, night) * (1.0 - over) * (1.0 - fog);
        if(nvis>0.001 && d.y>-0.05){
          float skyFade = smoothstep(-0.03, 0.18, d.y);
          // Млечный Путь: мягкая шумовая полоса
          vec2 sp = sph(d);
          float band = exp(-pow(abs(sp.y - 0.35 * sin(sp.x * 1.4 + 0.6)) * 1.9, 2.0));
          float milky = fbm(vec2(sp.x * 2.2, sp.y * 4.0) + 3.0) * band;
          vec3 stars = vec3(0.0);
          stars += starLayer(d, 90.0, 0.992, 0.010, 0.18) * 1.5;
          stars += starLayer(d, 150.0, 0.986, 0.006, 0.28) * 1.0;
          stars += starLayer(d, 240.0, 0.983, 0.0035, 0.35) * 0.72;
          stars += starLayer(d, 360.0, 0.989, 0.0020, 0.22) * 0.55;
          c += stars * nvis * skyFade;
          c += vec3(0.55, 0.62, 0.85) * milky * 0.12 * nvis * skyFade;
          c += vec3(0.85, 0.86, 0.95) * milky * 0.05 * nvis * skyFade;
        }

        // Луна
        vec3 md = normalize(moonDir);
        float moonAbove = smoothstep(-0.08, 0.04, md.y);
        if(moonAbove>0.001){
          float mcos = max(dot(d, md), 0.0);
          float mdist = acos(clamp(mcos, -1.0, 1.0));
          float phase = moonPhase;
          float full = 1.0 - abs(phase - 0.5) * 2.0; // 0 новолуние, 1 полнолуние
          float mvis = moonAbove * (1.0 - fog * 0.85) * (1.0 - over * 0.75) * (0.2 + 0.8 * smoothstep(0.0, 0.35, night));
          // свечение ореола
          c += vec3(0.60, 0.68, 0.90) * (pow(mcos, 80.0) * 0.25 + pow(mcos, 900.0) * 0.55) * mvis * (0.18 + 0.82 * full);
          // диск луны
          float disc = 1.0 - smoothstep(0.0085, 0.0105, mdist);
          if(disc > 0.0){
            // простая фаза: сдвинутая "тень" по локальной оси
            vec3 up = abs(md.y) < 0.99 ? vec3(0.0,1.0,0.0) : vec3(1.0,0.0,0.0);
            vec3 rt = normalize(cross(up, md));
            vec2 lp = vec2(dot(d, rt), dot(d, up - md * dot(up, md)));
            lp = (lp / 0.0105) * 1.2;
            float k = (phase - 0.5) * 2.0; // -1..1
            float shade = smoothstep(-0.18, 0.18, lp.x + k * 1.15);
            float lit = mix(shade, 1.0 - shade, step(0.5, phase));
            lit = mix(lit, 1.0, smoothstep(0.86, 1.0, full));
            lit = max(lit, 0.03);
            vec3 mcol = vec3(0.92, 0.93, 0.96) * (0.55 + 0.45 * lit);
            mcol *= 0.55 + 0.45 * full;
            c = mix(c, mcol, disc * mvis);
          }
          // лунный свет слегка подсвечивает ночное небо
          c += vec3(0.03, 0.045, 0.07) * pow(mcos, 8.0) * mvis * full * (1.0 - night * 0.2);
        }

        if(clouds>0.5 && d.y>0.0){
          vec2 uv=d.xz/(d.y+0.12)*1.4-drift;
          float f=fbm(uv); float cov=smoothstep(0.72-over*0.5,0.95-over*0.35,f);
          vec3 lit=mix(vec3(0.95,0.93,0.9),vec3(0.36,0.4,0.47),over)*(1.0-night*0.92)*(0.75+0.5*fbm(uv*2.3));
          lit*=mix(vec3(1.0,0.6,0.4),vec3(1.0),smoothstep(0.0,0.25,sunDir.y));
          // лёгкая подсветка облаков луной ночью
          float moonGlow = max(dot(normalize(moonDir), vec3(0.0,1.0,0.0)), 0.0) * (1.0 - abs(moonPhase - 0.5) * 2.0);
          lit += vec3(0.05, 0.07, 0.11) * moonGlow * night;
          c=mix(c,lit,cov*smoothstep(0.0,0.18,d.y)*(1.0-fog));
        }
        gl_FragColor=vec4(c,1.0);
        #include <colorspace_fragment>
      }`
  }));
  dome.frustumCulled = false; dome.renderOrder = -10; scene.add(dome);

  // ===== рябь от форштевня и кильватер: волновое уравнение на двух текстурах =====
  const RIP = 220; // метров в окне
  let ripA, ripB, ripMat, ripCenter = new THREE.Vector2(1e9, 0);
  function makeRipple() {
    ripA?.dispose(); ripB?.dispose(); ripA = ripB = null;
    if (!Q.ripple) return;
    const mk = () => new THREE.WebGLRenderTarget(Q.ripple, Q.ripple, { type: THREE.HalfFloatType, depthBuffer: false });
    ripA = mk(); ripB = mk();
    ripMat = new THREE.ShaderMaterial({
      uniforms: { src: { value: null }, shift: { value: new THREE.Vector2() }, px: { value: 1 / Q.ripple }, drops: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4()) } },
      vertexShader: fsVert,
      fragmentShader: `varying vec2 vUv; uniform sampler2D src; uniform vec2 shift; uniform float px; uniform vec4 drops[6];
        void main(){
          vec2 u=vUv+shift; vec4 c=texture2D(src,u);
          float n=texture2D(src,u+vec2(px,0)).r+texture2D(src,u-vec2(px,0)).r+texture2D(src,u+vec2(0,px)).r+texture2D(src,u-vec2(0,px)).r;
          float h=(n*0.5-c.g)*0.988;
          float foam=c.b*0.992;
          for(int i=0;i<6;i++){ vec4 d=drops[i]; if(d.w!=0.0||d.z>0.0){ float r=length(vUv-d.xy)/max(d.z,0.0001); float g=exp(-r*r); h+=d.w*g; foam=max(foam,g*min(abs(d.w)*9.0,1.0)); } }
          float edge=smoothstep(0.0,0.06,min(min(vUv.x,vUv.y),min(1.0-vUv.x,1.0-vUv.y)));
          if(u.x<0.0||u.x>1.0||u.y<0.0||u.y>1.0){h=0.0;foam=0.0;}
          gl_FragColor=vec4(h*edge,c.r*edge,foam*edge,1.0);
        }`
    });
    ripCenter.set(1e9, 0);
  }
  let ripAcc = 0;
  function stepRipple(S, dt) {
    if (!ripA) return;
    ripAcc += dt; if (ripAcc < 1 / 30) return; ripAcc = 0;
    const s = S.ship, texel = RIP / Q.ripple;
    const cx = Math.round(s.x / texel) * texel, cz = Math.round(s.z / texel) * texel;
    let sx = (cx - ripCenter.x) / RIP, sz = (cz - ripCenter.y) / RIP;
    if (Math.abs(sx) > 0.5 || Math.abs(sz) > 0.5) sx = sz = 2;
    ripCenter.set(cx, cz);
    const d = ripMat.uniforms.drops.value;
    const h = s.hdg * D2R, fx = Math.sin(h), fz = -Math.cos(h), v = Math.min(1, Math.hypot(s.u, s.lee) / 4.5) * Math.min(1, S.scale === 1 ? 1 : 0.6);
    const at = (i, along, across, r, a) => d[i].set((s.x + fx * along - fz * across - cx) / RIP + 0.5, (s.z + fz * along + fx * across - cz) / RIP + 0.5, r / RIP, a);
    at(0, 10, 0, 1.8, 0.11 * v); at(1, 6, 2.8, 1.5, -0.05 * v); at(2, 6, -2.8, 1.5, -0.05 * v); at(3, -14, 1, 2.2, 0.07 * v); at(4, -14, -1, 2.2, -0.05 * v); at(5, -3, 0, 3, -0.02 * v);
    ripMat.uniforms.src.value = ripA.texture; ripMat.uniforms.shift.value.set(sx, sz);
    quad.material = ripMat; renderer.setRenderTarget(ripB); renderer.render(quadScene, ortho); renderer.setRenderTarget(null);
    [ripA, ripB] = [ripB, ripA];
  }

  // ===== море =====
  const shoreTex = (() => {
    const w = 1024, h = 560, data = new Uint8Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = clamp(shore(BOUNDS.x0 + (i + 0.5) / w * (BOUNDS.x1 - BOUNDS.x0), BOUNDS.z0 + (j + 0.5) / h * (BOUNDS.z1 - BOUNDS.z0)) / 600, 0, 1) * 255;
    const t = new THREE.DataTexture(data, w, h, THREE.RedFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  })();
  const sea = createSea();
  const seaU = { B: { value: sea.B.map(() => new THREE.Vector4()) }, O: { value: sea.O.map(() => new THREE.Vector2()) }, T: { value: sea.T }, A: { value: sea.A }, C: { value: sea.C }, M: { value: sea.M } };
  const camRel = { value: new THREE.Vector2() }, flow = { value: new THREE.Vector2() };
  let waveDir = null, waveAmp = 0.5;
  function updateWaves(S, dt) {
    const target = S.wind.dir;
    waveDir = waveDir === null ? target : waveDir + wrap(target - waveDir) * Math.min(1, dt / 8);
    waveAmp += (waveHeight(S.wind.spd) - waveAmp) * Math.min(1, dt / 5);
    // высота и острота гребней растут с ветром
    sea.update(S.ship.x, S.ship.z, waveDir * D2R, 0.18 + waveAmp * 0.6, clamp(3.2 + S.wind.spd * 0.12, 3.2, 5), 1 + Math.sqrt(S.wind.spd) * 0.6, dt);
    sea.B.forEach((b, i) => { seaU.B.value[i].fromArray(b); seaU.O.value[i].fromArray(sea.O[i]); });
    const a = waveDir * D2R; flow.value.x -= Math.sin(a) * dt; flow.value.y += Math.cos(a) * dt;
  }
  const waveY = sea.y;
  let waterMat, water;
  function makeWater() {
    const N = Q.water, R = Math.round(N * 0.8), pos = [], idx = [];
    for (let i = 0; i <= R; i++) { const r = i === 0 ? 0 : 1.5 * Math.pow(12000 / 1.5, i / R); for (let j = 0; j <= N; j++) { const a = j / N * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); } }
    for (let i = 0; i < R; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    if (water) { scene.remove(water); water.geometry.dispose(); waterMat.dispose(); }
    const spacing = Math.max(Math.PI * 2 / N, Math.pow(12000 / 1.5, 1 / R) - 1); // шаг сетки на метр удаления
    waterMat = new THREE.ShaderMaterial({
      defines: { OCT: Q.oct },
      uniforms: {
        ...seaU, camRel, flow, sky: { value: skyRT?.texture }, map: skyUni.map, over: skyUni.over, night: skyUni.night, fog: skyUni.fog, fogC: skyUni.fogC, sunDir: skyUni.sunDir,
        t: skyUni.t, shoreMap: { value: shoreTex }, bb: { value: new THREE.Vector4(BOUNDS.x0, BOUNDS.z0, BOUNDS.x1 - BOUNDS.x0, BOUNDS.z1 - BOUNDS.z0) },
        rip: { value: null }, ripC: { value: ripCenter }, ripOn: { value: 0 }, ripPx: { value: 1 }, wind: { value: 6 }, hazeK: { value: 0.0001 }, spacing: { value: spacing }
      },
      vertexShader: `uniform vec2 camRel; uniform float spacing; varying vec3 vW; varying vec2 vB, vD; varying float vFade; ${SEA_GLSL}
        void main(){
          vec3 p=(modelMatrix*vec4(position,1.0)).xyz; vB=p.xz; vD=position.xz+camRel;
          float dist=length(position.xz); vFade=1.0-smoothstep(250.0,1400.0,dist);
          // октава гаснет, когда сетка уже не может её передать
          for(int i=0;i<2;i++){ float w=1.0-smoothstep(0.25,0.55,dist*spacing/seaLen(i)); if(w>0.0) p.y+=seaLayer(i,vD)*w; }
          vW=p; gl_Position=projectionMatrix*viewMatrix*vec4(p,1.0);
        }`,
      fragmentShader: `uniform vec2 flow; uniform vec3 sunDir; uniform float t,wind,ripOn,ripPx,hazeK; uniform sampler2D shoreMap,rip; uniform vec4 bb; uniform vec2 ripC;
        varying vec3 vW; varying vec2 vB, vD; varying float vFade; ${skyCommon} ${SEA_GLSL}
        void main(){
          vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
          // нормаль по полной высоте; мелкие октавы гаснут, когда становятся меньше пикселя
          float px=max(length(dFdx(vD)),length(dFdy(vD)));
          float e=max(0.04,px*0.7), y=0.0, yx=0.0, yz=0.0;
          for(int i=0;i<OCT;i++){
            float w=1.0-smoothstep(0.3,1.0,px/seaLen(i)); if(w<=0.0) continue;
            y+=seaLayer(i,vD)*w; yx+=seaLayer(i,vD+vec2(e,0.0))*w; yz+=seaLayer(i,vD+vec2(0.0,e))*w;
          }
          vec2 sl=vec2(yx-y,yz-y)/e;
          float foam=0.0;
          if(ripOn>0.5){
            vec2 u=(vB-ripC)/220.0+0.5;
            if(u.x>0.0&&u.x<1.0&&u.y>0.0&&u.y<1.0){
              float c=texture2D(rip,u).r;
              sl+=vec2(texture2D(rip,u+vec2(ripPx,0)).r-c, texture2D(rip,u+vec2(0,ripPx)).r-c)*2.6;
              foam=smoothstep(0.05,0.7,texture2D(rip,u).b)*(0.8+0.4*seaNoise(vB*1.7));
            }
          }
          vec3 N=normalize(vec3(-sl.x,1.0,-sl.y));
          vec3 R=reflect(-V,N); R.y=abs(R.y);
          // дальше — окраска как в Oceanara; расчёт в её гамме (итог там pow(c,0.65)), в конце перевод в линейную
          float F=min(pow(clamp(1.0-dot(N,V),0.0,1.0),3.0),0.5);
          float day=clamp(sunDir.y*3.5+0.06,0.07,1.0);
          float sd=texture2D(shoreMap,(vB-bb.xy)/bb.zw).r;
          vec3 base=mix(vec3(0.0,0.01,0.04), mix(vec3(0.0,0.09,0.18),vec3(0.035,0.08,0.11),over), day);
          vec3 water=mix(vec3(0.1,0.15,0.2), mix(vec3(0.0,1.0,1.0),vec3(0.22,0.5,0.55),over), day);
          base=mix(vec3(0.11,0.14,0.08)*day,base,smoothstep(0.0,0.45,sd));
          vec3 col=base+pow(max(dot(N,sunDir)*0.4+0.6,0.0),80.0)*water*0.12;
          col=mix(col, pow(skyColor(R),vec3(0.7)), F);
          col+=water*max(y+0.25*A[0],0.0)*0.18*max(1.0-dist*dist*0.00004,0.0);
          float sh=max(90.0,3000.0/max(dist,1.0));
          col+=vec3(pow(max(dot(reflect(-V,N),sunDir),0.0),sh)*min((sh+8.0)/(8.0*3.14159265),6.0)*0.22)*(1.0-over)*(1.0-fog)*(1.0-night)*step(0.0,sunDir.y);
          vec3 c=pow(max(col,0.0),vec3(1.43));
          float cap=smoothstep(0.55,1.05,y/(A[0]*1.1+0.05))*smoothstep(8.0,16.0,wind);
          cap*=smoothstep(-0.1,0.6,seaNoise(vB*0.33+t*0.3)*0.6+seaNoise(vB*1.9)*0.4)*vFade;
          float surf=(1.0-smoothstep(0.0,0.07,sd))*smoothstep(0.0,0.7,seaNoise(vB*0.23+vec2(t*0.35,0.0)));
          c=mix(c,vec3(0.75,0.8,0.82)*day,clamp(foam*0.75+cap+surf*0.6,0.0,0.9));
          float hz=1.0-exp(-dist*hazeK);
          c=mix(c,skyColor(normalize(vec3(-V.x,0.012,-V.z))),hz);
          gl_FragColor=vec4(c,1.0);
          #include <colorspace_fragment>
        }`
    });
    water = new THREE.Mesh(g, waterMat); water.frustumCulled = false; scene.add(water);
  }

  // ===== берега =====
  const land = new THREE.Group(); scene.add(land);
  const rand = (() => { let a = 12345; return () => (a = (a * 16807) % 2147483647) / 2147483647; })();
  const landY = (x, z) => { const d = -shore(x, z); if (d < -40) return -6; const r = Math.sin(x * 0.004) * Math.cos(z * 0.0053) + Math.sin(x * 0.0017 + z * 0.0023); return d < 0 ? d * 0.12 : Math.min(d * 0.05, 7) + Math.min(38, Math.max(0, d - 200) * 0.008) * (1 + r * 0.6) + (d > 20 ? r * 1.4 : 0); };
  (() => {
    const step = 300, nx = Math.ceil((BOUNDS.x1 - BOUNDS.x0) / step), nz = Math.ceil((BOUNDS.z1 - BOUNDS.z0) / step);
    const pos = [], col = [], idx = [], c = new THREE.Color();
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = BOUNDS.x0 + i * step, z = BOUNDS.z0 + j * step, y = landY(x, z), d = -shore(x, z);
      pos.push(x, y, z);
      if (d < 45) c.setRGB(0.36, 0.3, 0.19); else c.setRGB(0.045, 0.085, 0.032).offsetHSL((rand() - 0.5) * 0.04, 0, (rand() - 0.5) * 0.02);
      col.push(c.r, c.g, c.b);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + nx + 1;
      if (Math.max(pos[a * 3 + 1], pos[a * 3 + 4], pos[b * 3 + 1], pos[b * 3 + 4]) <= -3) continue;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    land.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })));
  })();
  let trees, treeAt = new THREE.Vector2(1e9, 0);
  const TREE_R = 5200, TREE_CELL = 70;
  const hash = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
  function makeTrees(cx = treeAt.x, cz = treeAt.y) {
    if (trees) { land.remove(trees); trees.geometry.dispose(); trees.dispose(); trees = null; }
    treeAt.set(cx, cz);
    if (cx > 1e8) return;
    const g = new THREE.ConeGeometry(5, 17, 6, 1, true); g.translate(0, 9, 0);
    const pts = [], n = Math.ceil(TREE_R / TREE_CELL), ci = Math.round(cx / TREE_CELL), cj = Math.round(cz / TREE_CELL);
    for (let dj = -n; dj <= n; dj++) for (let di = -n; di <= n; di++) {
      const i = ci + di, j = cj + dj;
      const x = (i + hash(i, j, 1)) * TREE_CELL, z = (j + hash(i, j, 2)) * TREE_CELL, d = -shore(x, z);
      if (d < 35 || d > 900 || Math.hypot(x - cx, z - cz) > TREE_R) continue;
      if (VILLAGES.some(([px, py]) => Math.hypot(x - P(px, py).x, z - P(px, py).z) < 160)) continue;
      pts.push([x, z, Math.hypot(x - cx, z - cz), i, j]);
    }
    pts.sort((a, b) => a[2] - b[2]); pts.length = Math.min(pts.length, Q.trees);
    trees = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0xffffff }), pts.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    pts.forEach(([x, z, , i, j], k) => { const sc = 0.6 + hash(i, j, 3) * 0.8; m.makeScale(sc, sc * (0.8 + hash(i, j, 4) * 0.5), sc).setPosition(x, landY(x, z) - 1.5, z); trees.setMatrixAt(k, m); trees.setColorAt(k, c.setRGB(0.02 + hash(i, j, 5) * 0.02, 0.055 + hash(i, j, 6) * 0.035, 0.025)); });
    trees.frustumCulled = false; land.add(trees);
  }
  const lamps = [];
  (() => { // избы, крепость, маяк, причалы
    const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2e }), roof = new THREE.MeshLambertMaterial({ color: 0x3a2a22 }),
      stone = new THREE.MeshLambertMaterial({ color: 0x9a938a }), white = new THREE.MeshLambertMaterial({ color: 0xd9d4c5 }), red = new THREE.MeshLambertMaterial({ color: 0x7a3022 }),
      glow = new THREE.MeshBasicMaterial({ color: 0xffc766 }), green = new THREE.MeshLambertMaterial({ color: 0x39594a });
    const add = (g, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; land.add(o); return o; };
    const box = new THREE.BoxGeometry(1, 1, 1), pyr = new THREE.ConeGeometry(0.75, 1, 4).rotateY(Math.PI / 4);
    for (const [px, py, n] of VILLAGES) {
      const c = P(px, py);
      for (let i = 0; i < n; i++) {
        const x = c.x + (rand() - 0.5) * 220, z = c.z + (rand() - 0.5) * 150; if (shore(x, z) > -12) continue;
        const y = landY(x, z), a = rand() * 3, big = n > 20;
        const b = add(box, big && rand() < 0.5 ? white : wood, x, y + 2.5, z, a); b.scale.set(9 + rand() * 6, 5 + (big ? rand() * 4 : 0), 7);
        add(pyr, big ? red : roof, x, y + 5 + b.scale.y / 2 + 1.5, z, a).scale.set(b.scale.x, 3.5, 8);
        if (rand() < 0.3) lamps.push(add(box, glow, x, y + 3, z + 4));
      }
    }
    const K = P(2410, 698), ky = Math.max(2, landY(K.x, K.z));
    add(box, white, K.x, ky + 14, K.z).scale.set(26, 26, 26);
    add(new THREE.SphereGeometry(12, 12, 8, 0, 7, 0, Math.PI / 2), green, K.x, ky + 27, K.z);
    add(new THREE.ConeGeometry(1.5, 18, 6), glow, K.x, ky + 47, K.z);
    for (let i = 0; i < 9; i++) { const o = P(2392, 712), b = add(box, stone, o.x + (i - 4) * 140, 1, o.z); b.scale.set(110, 5, 12); }
    const T = P(2252, 612); add(new THREE.CylinderGeometry(22, 28, 5, 10), stone, T.x, 1.5, T.z); add(new THREE.CylinderGeometry(5, 8, 30, 10), white, T.x, 19, T.z); add(new THREE.CylinderGeometry(4, 4, 5, 8), glow, T.x, 36.5, T.z); add(new THREE.ConeGeometry(5.5, 5, 8), red, T.x, 41.5, T.z);
    for (const p of PORTS) { // деревянная пристань от берега
      let best = null; for (let a = 0; a < 6.3; a += 0.25) for (let r = 100; r < 5000; r += 40) if (shore(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r) < 0) { if (!best || r < best.r) best = { a, r }; break; }
      if (!best) continue;
      const b = add(box, wood, p.x + Math.cos(best.a) * (best.r - 45), 1.2, p.z + Math.sin(best.a) * (best.r - 45), -best.a); b.scale.set(100, 1.2, 7);
    }
  })();

  // ===== корабли =====
  const loader = new GLTFLoader();
  const cache = {};
  const loadModel = name => cache[name] ??= loader.loadAsync(`./${name}.glb`).then(g => {
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.computeVertexNormals();
      const m = o.material, sail = /sail/i.test(m.name), rope = /rope|rigging/i.test(m.name);
      o.material = new THREE.MeshLambertMaterial({ name: m.name, map: m.map, color: sail ? 0xcfc6ae : m.color, side: THREE.DoubleSide, flatShading: !sail, alphaTest: m.alphaTest, emissive: sail ? 0x1c1a14 : 0x000000 });
      if (rope) o.userData.rope = true;
    });
    return g.scene;
  });
  const YAW = { cutter: 0, chebeck: 0, dutch: 0, hemmema: Math.PI, frigate: -Math.PI / 2, galliot: Math.PI / 2 };
  const SCALE = { galliot: 9.5 };
  let fleet = [];
  function setTraffic(list) {
    fleet.forEach(f => scene.remove(f.obj)); fleet = [];
    for (const t of list) {
      const obj = new THREE.Group(); obj.rotation.order = 'YXZ'; scene.add(obj);
      const f = { t, obj, phase: fleet.length * 1.9 }; fleet.push(f);
      loadModel(t.model).then(src => {
        const c = src.clone(); c.rotation.y = YAW[t.model]; c.scale.setScalar(SCALE[t.model] || 1);
        if (t.moored && t.model !== 'hemmema') c.traverse(o => {
          if (!o.isMesh) return;
          const m = (o.material?.name || '').toLowerCase();
          const sail = /sail|cloth|canvas/.test(m) || (t.model === 'galliot' && /^(acmat_0|acmat_1|acmat_2|acmat_6|acmat_7|acmat_10)$/.test(m));
          if (sail) o.visible = false;
        });
        obj.add(c);
      }).catch(e => console.warn(e));
    }
  }

  // ===== кутер игрока =====
  const ship = new THREE.Group(); ship.rotation.order = 'YXZ'; scene.add(ship);
  const crewGfx = createCrewGfx(ship, (x, z) => deckY(x, z), () => (boomG ? boomG.rotation.y : 0));
  let cutter = null, boomG = null, furled = null, ropes = [];
  const MAST_Z = -0.6;
  function canvasTex() {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
    x.fillStyle = '#d8cfb4'; x.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) { x.fillStyle = `rgba(${90 + Math.random() * 60},${80 + Math.random() * 50},${55},0.06)`; x.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 9, 2 + Math.random() * 5); }
    x.strokeStyle = 'rgba(90,75,50,0.35)'; for (let i = 0; i <= 256; i += 25) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 256); x.stroke(); }
    x.lineWidth = 7; x.strokeStyle = 'rgba(120,100,70,0.6)'; x.strokeRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  const sailMat = new THREE.MeshLambertMaterial({ map: canvasTex(), side: THREE.DoubleSide, emissive: 0x24211a });
  const SEG = 12;
  function mkSail() {
    const g = new THREE.PlaneGeometry(1, 1, SEG, SEG);
    const m = new THREE.Mesh(g, sailMat); m.frustumCulled = false; ship.add(m); return m;
  }
  const sails = { main: mkSail(), stay: mkSail(), jib: mkSail(), top: mkSail(), square: mkSail() };
  const sqYard = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 10.6, 6).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x4a3420 })); ship.add(sqYard);
  const show = { main: 0, stay: 0, jib: 0, top: 0, square: 0 };
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const tmp = [V3(), V3(), V3(), V3(), V3()];
  // углы паруса: A (низ-перед), B (низ-зад), C (верх-зад), D (верх-перед)
  function fillSail(mesh, A, B, C, D, camber, leeX, flutter, t, grow) {
    const p = mesh.geometry.attributes.position, uv = mesh.geometry.attributes.uv;
    const [a, b, n, bot, top] = tmp;
    n.subVectors(B, A).cross(a.subVectors(D, A)).normalize();
    if (n.x * leeX < 0) n.negate();
    for (let i = 0; i < p.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      bot.lerpVectors(A, B, u); top.lerpVectors(D, C, u);
      a.lerpVectors(bot, top, v * grow);
      const belly = camber * Math.sin(Math.PI * u) * Math.sin(Math.PI * (0.08 + v * 0.84)) * grow;
      const fl = flutter * Math.sin(u * 14 - t * 17 + v * 5) * u * Math.sin(Math.PI * v);
      b.copy(n).multiplyScalar(belly + fl); a.add(b);
      p.setXYZ(i, a.x, a.y, a.z);
    }
    p.needsUpdate = true; mesh.geometry.computeVertexNormals();
  }
  // флаги
  const flagTex = (() => { const c = document.createElement('canvas'); c.width = 96; c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#f2efe6'; x.fillRect(0, 0, 96, 64); x.strokeStyle = '#1d3f8f'; x.lineWidth = 10; x.beginPath(); x.moveTo(0, 0); x.lineTo(96, 64); x.moveTo(96, 0); x.lineTo(0, 64); x.stroke(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const mkFlag = (w, h, mat) => { const g = new THREE.PlaneGeometry(w, h, 12, 2); g.translate(w / 2, 0, 0); const m = new THREE.Mesh(g, mat); m.userData.base = g.attributes.position.array.slice(); m.frustumCulled = false; ship.add(m); return m; };
  const ensign = mkFlag(3.4, 2.2, new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide, emissive: 0x222222 }));
  const pennant = mkFlag(6, 0.45, new THREE.MeshLambertMaterial({ color: 0xc03a2a, side: THREE.DoubleSide, emissive: 0x220000 }));
  pennant.position.set(0, 29.4, -3);
  function wave(f, t, stiff) { const p = f.geometry.attributes.position, b = f.userData.base; for (let i = 0; i < p.count; i++) { const x = b[i * 3]; p.setXYZ(i, x, b[i * 3 + 1] - (1 - stiff) * x * x * 0.08, Math.sin(x * 2.1 - t * (5 + stiff * 8)) * 0.14 * x * (0.4 + 0.6 * (1 - stiff * 0.5))); } p.needsUpdate = true; }

  const cable = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(27), 3)), new THREE.LineBasicMaterial({ color: 0x2a2014 }));
  cable.frustumCulled = false; scene.add(cable);
  let deckY = () => 2.0;
  const peak0 = a => ({ x: Math.sin(a) * (-8.8 - MAST_Z), z: MAST_Z + Math.cos(a) * (-8.8 - MAST_Z) });
  const ready = loadModel('cutter').then(src => {
    cutter = src;
    boomG = new THREE.Group(); boomG.position.set(0, 0, MAST_Z);
    const spars = [];
    cutter.traverse(o => { if (o.name === 'boom' || o.name === 'gaff') spars.push(o); if (o.name === 'furled_top') furled = o; if (o.userData.rope) ropes.push(o); });
    if (furled) furled.position.y -= 0.16; // оторвать свёрнутый топсель от планки — иначе мерцают (z-fighting)
    ship.add(cutter); ship.add(boomG);
    ship.updateMatrixWorld(true);
    spars.forEach(o => boomG.attach(o));
    const rc = new THREE.Raycaster(), hull = [];
    cutter.traverse(o => { if (o.isMesh && /Wood0[23]/.test(o.material.name)) hull.push(o); });
    const memo = {};
    deckY = (x, z) => {
      const k = `${Math.round(x)},${Math.round(z)}`; if (k in memo) return memo[k];
      const m = ship.matrixWorld, o = V3(x, 3.4, z).applyMatrix4(m), d = V3(0, -1, 0).transformDirection(m);
      rc.set(o, d); const h = rc.intersectObjects(hull, false)[0];
      return memo[k] = h ? clamp(3.4 - h.distance, 0.9, 3) : 1.8;
    };
  });

  // ===== дождь =====
  const RN = 1400, rainPos = new Float32Array(RN * 6);
  const rainG = new THREE.BufferGeometry(); rainG.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rain = new THREE.LineSegments(rainG, new THREE.LineBasicMaterial({ color: 0xaabbcc, transparent: true, opacity: 0.35 })); rain.frustumCulled = false; scene.add(rain);
  const drops = Array.from({ length: RN }, () => [Math.random() * 90 - 45, Math.random() * 40, Math.random() * 90 - 45]);

  // ===== камера =====
  const cam = { mode: 'orbit', az: 0.55, world: null, rel: true, el: 0.15, dist: 54, look: 0 };
  const pointers = new Map(); let pinch = 0;
  canvas.addEventListener('pointerdown', e => { pointers.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); canvas.dispatchEvent(new CustomEvent('seatap')); });
  canvas.addEventListener('pointermove', e => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY;
    if (pointers.size === 1) { cam.az -= dx * 0.005; cam.el = clamp(cam.el + dy * 0.003, cam.mode === 'deck' ? -0.5 : 0.02, 1.35); }
    else { const [a, b] = [...pointers.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) cam.dist = clamp(cam.dist * pinch / d, 24, 260); pinch = d; }
  });
  const up = e => { pointers.delete(e.pointerId); pinch = 0; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = clamp(cam.dist * Math.exp(e.deltaY * 0.001), 24, 260); }, { passive: false });
  const camTarget = V3();
  function setView(v) {
    cam.rel = true;
    if (v === 'deck') { cam.mode = 'deck'; cam.az = 0; cam.el = 0.02; }
    else { cam.mode = 'orbit'; cam.az = v === 'side' ? 1.57 : v === 'bow' ? 2.7 : 0.55; cam.el = v === 'top' ? 1.1 : 0.19; cam.dist = v === 'side' ? 80 : v === 'top' ? 150 : 54; }
  }

  // доля разрешения от Q.px: автоподбор в ui.js снижает её, если кадры не успевают
  let dyn = 1;
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * Q.px * dyn / (devicePixelRatio > 1.5 ? 1.25 : 1));
    renderer.setSize(w, h, false); camera.aspect = w / h;
    camera.fov = w < h ? 68 : 50; camera.updateProjectionMatrix();
  }

  let lastSky = -1e9, lastSunY = 9, time = 0;
  function sunAt(S) {
    const day = dateOf(S.t), doy = (day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 864e5;
    const h = (S.t % 86400) / 3600, lat = 60 * D2R, dec = 23.44 * D2R * Math.sin(2 * Math.PI * (doy - 81) / 365), H = (h - 12) * 15 * D2R;
    const el = sunEl(S.t);
    const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(lat) - Math.tan(dec) * Math.cos(lat)) + Math.PI;
    sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    // простая лунная орбита: достаточно правдоподобия для неба, не астрономический альманах
    const d = S.t / 86400;
    const phase = ((d / 29.530588853) % 1 + 1) % 1; // 0 новолуние, 0.5 полнолуние
    const mDec = 20 * D2R * Math.sin(2 * Math.PI * d / 27.321661);
    const mH = ((h - 12) * 15 + phase * 360) * D2R;
    const mEl = Math.asin(Math.sin(lat) * Math.sin(mDec) + Math.cos(lat) * Math.cos(mDec) * Math.cos(mH));
    const mAz = Math.atan2(Math.sin(mH), Math.cos(mH) * Math.sin(lat) - Math.tan(mDec) * Math.cos(lat)) + Math.PI;
    moonDir.set(Math.sin(mAz) * Math.cos(mEl), Math.sin(mEl), -Math.cos(mAz) * Math.cos(mEl));
    skyUni.moonPhase.value = phase;
    return el;
  }
  const fogCol = new THREE.Color();

  function frame(S, dt) {
    time += dt;
    const s = S.ship, el = sunAt(S);
    const night = clamp((-0.01 - el) / 0.2, 0, 1), over = S.overcast, fog = S.fog;
    skyUni.over.value = over; skyUni.night.value = night; skyUni.fog.value = fog * 0.95; skyUni.t.value = time % 3600; skyUni.clouds.value = Q.clouds;
    const dayL = 1 - night * 0.9;
    fogCol.setRGB(0.55, 0.6, 0.65).multiplyScalar(dayL * (1 - over * 0.35));
    skyUni.fogC.value.copy(fogCol);
    scene.fog.color.copy(fogCol).lerp(new THREE.Color(0.35, 0.47, 0.63).multiplyScalar(dayL * (1 - over * 0.45)), 1 - fog);
    const haze = 0.000055 + fog * 0.0045 + S.rain * 0.0004;
    scene.fog.density = haze;
    sun.position.copy(sunDir).multiplyScalar(100); if (el < 0.02) sun.position.set(30, 60, 20);
    const low = clamp(el / 0.3, 0, 1);
    const moonFull = 1 - Math.abs(skyUni.moonPhase.value - 0.5) * 2;
    const moonUp = clamp(moonDir.y * 3 + 0.1, 0, 1);
    const moonLight = night * moonFull * moonUp * (1 - over * 0.75) * (1 - fog * 0.85);
    sun.color.setRGB(1, 0.62 + 0.33 * low, 0.4 + 0.45 * low);
    sun.intensity = (2.4 * (1 - over * 0.75) * clamp(el * 8 + 0.3, 0, 1)) + night * 0.18 + moonLight * 0.22;
    hemi.intensity = 0.3 + 1.3 * dayL * (1 - over * 0.25) + moonLight * 0.22;
    lamps.forEach(l => l.visible = night > 0.2 || fog > 0.5);

    if (time - lastSky > 1 && (Math.abs(sunDir.y - lastSunY) > 0.004 || lastSky < 0)) {
      lastSky = time; lastSunY = sunDir.y;
      quad.material = skyMat; renderer.setRenderTarget(skyRT); renderer.render(quadScene, ortho); renderer.setRenderTarget(null);
    }
    const dr = skyUni.drift.value; dr.x -= Math.sin(S.wind.dir * D2R) * S.wind.spd * dt * 0.0006; dr.y += Math.cos(S.wind.dir * D2R) * S.wind.spd * dt * 0.0006;
    updateWaves(S, dt);
    stepRipple(S, dt);
    const wu = waterMat.uniforms;
    wu.wind.value = S.wind.spd; wu.hazeK.value = 0.00009 + fog * 0.0045 + S.rain * 0.0005;
    wu.ripOn.value = ripA ? 1 : 0; if (ripA) { wu.rip.value = ripA.texture; wu.ripPx.value = 1 / Q.ripple; }

    // кутер «Ластка»
    const h = s.hdg * D2R, fx = Math.sin(h), fz = -Math.cos(h);
    const yB = waveY(s.x + fx * 11, s.z + fz * 11), yS = waveY(s.x - fx * 11, s.z - fz * 11), yP = waveY(s.x + fz * 3, s.z - fx * 3), ySt = waveY(s.x - fz * 3, s.z + fx * 3);
    const still = s.aground ? 0 : 1;
    ship.position.set(s.x, (yB + yS + yP + ySt) * 0.22 * still + (s.aground ? 0.5 : -s.water * 0.006), s.z);
    ship.rotation.set(-Math.atan2(yB - yS, 22) * 0.8 * still, Math.PI - h, -s.heel * D2R + Math.atan2(yP - ySt, 6) * 0.25 * still + (s.aground ? 0.09 : 0));

    const side = s.side || 1, beta = (s.boom ?? 20) * D2R;
    for (const k in show) show[k] += clamp((s.sails[k] || 0) - show[k], -dt * 0.7 * S.scale, dt * 0.7 * S.scale);
    const luff = s.luff || s.anchored ? clamp(S.wind.spd / 9, 0.15, 1) : 0;
    const bel = k => (luff ? 0.15 : clamp(0.4 + S.wind.spd * 0.07, 0.4, 1.4)) * k;
    const lee = side; // +x — левый борт
    // грот и гик
    const boomA = -side * (show.main > 0.02 ? beta : 0.05);
    if (boomG) boomG.rotation.y += wrap((boomA - boomG.rotation.y) / D2R) * D2R * Math.min(1, dt * 2.5);
    const ry = boomG ? boomG.rotation.y : boomA;
    const R = (z, y) => V3(Math.sin(ry) * (z - MAST_Z), y, MAST_Z + Math.cos(ry) * (z - MAST_Z));
    ensign.position.set(peak0(ry).x, 20, peak0(ry).z);
    const rf = s.reefs * 0.16;
    const tack = V3(0, 3.8 + rf * 12, -0.6), clew = R(-15.4, 4.5 + rf * 10), peak = R(-8.8, 21), throat = V3(0, 18.6, -1.4);
    sails.main.visible = show.main > 0.02;
    if (sails.main.visible) fillSail(sails.main, peak.clone().lerp(clew, show.main), throat.clone().lerp(tack, show.main), throat, peak, bel(1.3), lee, luff * 0.7, time, 1);
    sails.stay.visible = show.stay > 0.02;
    if (sails.stay.visible) { const T = V3(0, 5.6, 7.2), H = V3(0, 17.4, -0.2), C = V3(lee * Math.sin(Math.max(beta, 0.3)) * 5.5, 3.6, 7.2 - Math.cos(beta) * 7); fillSail(sails.stay, T, C, H, H, bel(0.9), lee, luff * 0.6, time, show.stay); }
    sails.jib.visible = show.jib > 0.02;
    if (sails.jib.visible) { const T = V3(0, 6.1, 18.4), H = V3(0, 19, 1.7), C = V3(lee * Math.sin(Math.max(beta, 0.2)) * 8, 5.1, 18.4 - Math.cos(beta) * 12.4); fillSail(sails.jib, T, C, H, H, bel(1.1), lee, luff * 0.8, time, show.jib); }
    sails.top.visible = show.top > 0.02;
    if (furled) furled.visible = show.top < 0.5;
    if (sails.top.visible) {
      const br = clamp((180 - Math.abs(s.awa || 180)) / 2, 0, 42) * D2R * side, cs = Math.cos(br), sn = Math.sin(br);
      const Y = (x, y, z) => V3(cs * x, y, z - sn * x);
      const A = Y(-4.6, 13.6, -0.3), B = Y(4.6, 13.6, -0.3), C = Y(3, 22, -1.6), D = Y(-3, 22, -1.6);
      fillSail(sails.top, C.clone().lerp(B, show.top), D.clone().lerp(A, show.top), D, C, 0, 0, 0, time, 1);
      const p = sails.top.geometry.attributes.position, uv = sails.top.geometry.attributes.uv;
      const fill = Math.abs(s.awa || 0) > 75 ? 1.3 : -0.5;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + fill * Math.sin(Math.PI * uv.getX(i)) * Math.sin(Math.PI * uv.getY(i)) * show.top);
      p.needsUpdate = true; sails.top.geometry.computeVertexNormals();
    }
    // брифок-рей: только пока парус поднят или его ставят/убирают (иначе висит в воздухе и мерцает с такелажем)
    const sqOn = show.square > 0.02 || (S.jobs || []).some(j => j.id === 'sail_square');
    sqYard.visible = sqOn;
    sqYard.position.set(0, 13.45, 0.2);
    if (sqOn && !sails.square.visible) sqYard.rotation.y = clamp((180 - Math.abs(s.awa || 180)) / 2, 0, 42) * D2R * side;
    sails.square.visible = show.square > 0.02;
    if (sails.square.visible) {
      const br = clamp((180 - Math.abs(s.awa || 180)) / 2, 0, 42) * D2R * side, cs = Math.cos(br), sn = Math.sin(br);
      const Y = (x, y, z) => V3(cs * x, y, z - sn * x);
      const D = Y(-5, 13.4, 0.2), C = Y(5, 13.4, 0.2), g = show.square;
      const A = D.clone().lerp(Y(-4.4, 4.8, 0.8), g), B = C.clone().lerp(Y(4.4, 4.8, 0.8), g);
      fillSail(sails.square, A, B, C, D, 0, 0, 0, time, 1);
      const p = sails.square.geometry.attributes.position, uv = sails.square.geometry.attributes.uv;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + 1.6 * Math.sin(Math.PI * uv.getX(i)) * Math.sin(Math.PI * uv.getY(i)) * g);
      p.needsUpdate = true; sails.square.geometry.computeVertexNormals();
      sqYard.position.set(0, 13.45, 0.2); sqYard.rotation.y = br;
    }
    // флаги по вымпельному ветру
    const awa = (s.awa || 0) * D2R;
    const stream = Math.atan2(Math.cos(awa), Math.sin(awa)); // локально: куда полощет
    pennant.rotation.y = stream; ensign.rotation.y = stream;
    const stiff = clamp((s.aws || S.wind.spd) / 11, 0.1, 1);
    wave(pennant, time, stiff); wave(ensign, time + 1, stiff);
    ropes.forEach(r => r.visible = cam.dist < 180);
    // якорный канат — видно, что стоим
    cable.visible = !!s.anchored;
    if (cable.visible) {
      ship.updateMatrixWorld();
      const bow = V3(0.6, 2.2, 14).applyMatrix4(ship.matrixWorld), wd = S.wind.dir * D2R, pos = cable.geometry.attributes.position;
      for (let i = 0; i <= 8; i++) { const k = i / 8; pos.setXYZ(i, bow.x + Math.sin(wd) * 26 * k, bow.y * (1 - k) * (1 - k) - 0.6 * k, bow.z - Math.cos(wd) * 26 * k); }
      pos.needsUpdate = true;
    }

    // люди на палубе: каждый — по своей должности и вахте
    crewGfx.update(S, dt, time);

    // прочие суда
    for (const f of fleet) {
      const t = f.t, d = Math.hypot(t.x - s.x, t.z - s.z);
      f.obj.visible = d < Q.traffic;
      if (!f.obj.visible) continue;
      const wy = waveY(t.x, t.z);
      f.obj.position.set(t.x, wy, t.z);
      const roll = Math.sin(time * 0.7 + f.phase) * 0.02 * Math.min(1, waveAmp) + (t.moored ? 0 : -Math.sign(wrap(S.wind.dir - t.hdg)) * S.wind.spd * 0.008);
      const pitch = Math.sin(time * 0.9 + f.phase * 1.7) * 0.015 * Math.min(1, waveAmp);
      f.obj.rotation.set(pitch, Math.PI - t.hdg * D2R, roll);
    }

    // камера
    const yaw = Math.PI - h;
    if (cam.mode === 'deck') {
      ship.updateMatrixWorld();
      camera.position.set(-1.1, deckY(-1, -11) + 1.9, -11.2).applyMatrix4(ship.matrixWorld);
      const a = yaw + cam.az;
      camTarget.set(Math.sin(a) * Math.cos(cam.el), -Math.sin(cam.el) * 0.8 + 0.06, Math.cos(a) * Math.cos(cam.el)).add(camera.position);
      camera.lookAt(camTarget);
    } else {
      if (cam.rel) { cam.world = yaw + Math.PI + cam.az; cam.rel = false; } // ракурс задаётся от судна один раз
      else cam.world += cam.az - cam.lastAz;
      cam.lastAz = cam.az;
      const a = cam.world, narrow = camera.aspect < 0.8 ? 1.5 : 1;
      const D = cam.dist * narrow;
      camTarget.set(s.x, 9, s.z);
      camera.position.set(s.x + Math.sin(a) * Math.cos(cam.el) * D, 6 + Math.sin(cam.el) * D, s.z + Math.cos(a) * Math.cos(cam.el) * D);
      camera.position.y = Math.max(camera.position.y, waveY(camera.position.x, camera.position.z) + 2.5);
      camera.lookAt(camTarget);
    }
    water.position.set(camera.position.x, 0, camera.position.z);
    camRel.value.set(camera.position.x - sea.origin[0], camera.position.z - sea.origin[1]);
    if (Math.hypot(s.x - treeAt.x, s.z - treeAt.y) > 1400) makeTrees(s.x, s.z);

    // дождь
    rain.visible = S.rain > 0.05;
    if (rain.visible) {
      const wx = -Math.sin(S.wind.dir * D2R) * S.wind.spd, wz = Math.cos(S.wind.dir * D2R) * S.wind.spd, c = camera.position;
      rainG.setDrawRange(0, Math.floor(RN * S.rain) * 2);
      drops.forEach((d, i) => { d[1] -= dt * 28; if (d[1] < 0) d[1] += 40; const x = c.x + d[0], y = c.y - 15 + d[1], z = c.z + d[2]; rainPos.set([x, y, z, x - wx * 0.05, y + 1.3, z - wz * 0.05], i * 6); });
      rainG.attributes.position.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  makeSky(); makeRipple(); makeWater(); makeTrees(); resize();
  addEventListener('resize', resize);
  return {
    frame, setTraffic, setView, ready, scene,
    zoomTo(d) { cam.dist = clamp(d, 6, 260); },
    setQuality(q) { const old = Q; Q = { ...q }; if (old.water !== Q.water || old.oct !== Q.oct) makeWater(); if (old.trees !== Q.trees) makeTrees(); if (old.sky[0] !== Q.sky[0]) makeSky(); if (old.ripple !== Q.ripple) makeRipple(); resize(); },
    setScale(k) { k = clamp(k, 0.3, 1); if (Math.abs(k - dyn) < 0.002) return; dyn = k; resize(); },
    get fps() { return Q.fps; }, get scale() { return dyn; }, get opt() { return Q; }, renderer
  };
}
