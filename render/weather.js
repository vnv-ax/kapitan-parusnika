// WeatherRenderer: небо (рассеяние света), облака, тучи, звёзды, луна, дождь и зарницы на волнах ветра.
// Всё берётся из snapshot.weather и времени суток — своих погодных правил здесь нет.
import { Effect, ShaderMaterial, ProceduralTexture, MeshBuilder, Mesh, VertexData, VertexBuffer, Constants, Texture, Vector2, Color3 } from '../vendor/babylon.js';
import { D2R } from '../sim.js';

Effect.ShadersStore.bkSkyLutPixelShader = `
precision highp float;
varying vec2 vUV; uniform vec3 sunDir;
const float Re=6371.0, Ra=6471.0, Hr=8.0, Hm=1.2;
const vec3 bR=vec3(0.0058,0.0135,0.0331), bM=vec3(0.003), bMe=vec3(0.0044), bO=vec3(0.00065,0.00188,0.00008);
float sph(vec3 o,vec3 d,float r){ float b=dot(o,d); float c=dot(o,o)-r*r; float q=b*b-c; return q<0.0?-1.0:-b+sqrt(q); }
vec3 dens(float h){ return vec3(exp(-h/Hr), exp(-h/Hm), max(0.0,1.0-abs(h-25.0)/15.0)); }
void main(){
  float az=(vUV.x-0.5)*6.2831853, el=vUV.y*vUV.y*1.5707963;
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
  gl_FragColor=vec4(20.0*(pR*bR*sR+pM*bM*sM),1.0);
}`;

// общее для неба и воды
export const SKY_COMMON = `
uniform sampler2D skyMap; uniform float over,night,fog; uniform vec3 fogC;
vec3 skyColor(vec3 d){
  float el=asin(clamp(d.y,0.0,1.0)); vec2 uv=vec2(atan(d.x,-d.z)/6.2831853+0.5, sqrt(el/1.5707963));
  vec3 c=texture2D(skyMap,vec2(uv.x,max(uv.y,0.012))).rgb;
  float l=dot(c,vec3(0.3,0.55,0.15));
  c=mix(c,vec3(l)*vec3(0.78,0.83,0.9)+0.015,over*0.85);
  c=1.0-exp(-c*1.25);
  c+=night*vec3(0.008,0.014,0.03);
  return mix(c,fogC,fog*(1.0-smoothstep(0.0,0.7,d.y)));
}
vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,0.0),vec3(0.41666))-0.055, step(vec3(0.0031308),c)); }`;

Effect.ShadersStore.bkSkyVertexShader = `
precision highp float; attribute vec3 position; uniform mat4 view, projection; varying vec3 vD;
void main(){ vD=position; vec4 p=projection*vec4(mat3(view)*position,1.0); gl_Position=p.xyww; }`;

Effect.ShadersStore.bkSkyFragmentShader = `
precision highp float;
varying vec3 vD; uniform vec3 sunDir,moonDir; uniform float t,clouds,moonPhase,storm; uniform vec2 drift; ${SKY_COMMON}
float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.0),f.x),f.y); }
float fbm(vec2 p){ float a=0.5,s=0.0; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+17.0; a*=0.5;} return s; }
vec3 starLayer(vec2 p, float scale, float threshold, float size, float tw){
  vec2 g=vec2(p.x*scale*0.3183099*max(abs(cos(p.y)),0.08), p.y*scale*0.6366198);
  vec2 id=floor(g), f=fract(g)-0.5; float r=h(id);
  if(r<threshold) return vec3(0.0);
  vec2 j=vec2(h(id+17.3),h(id+91.7))-0.5;
  float m=smoothstep(size,0.0,dot(f-j*0.7,f-j*0.7));
  float twk=1.0-tw+tw*(0.65+0.35*sin(t*(1.2+r*3.5)+r*60.0));
  return mix(vec3(1.0,0.95,0.86),vec3(0.82,0.9,1.0),h(id+3.1))*m*mix(0.35,1.25,pow((r-threshold)/max(0.0001,1.0-threshold),1.7))*twk;
}
void main(){
  vec3 d=normalize(vD); vec3 c=skyColor(d);
  float mu=max(dot(d,sunDir),0.0);
  c+=vec3(1.0,0.85,0.6)*(smoothstep(0.99985,0.99995,mu)*4.0+pow(mu,600.0)*0.5+pow(mu,12.0)*0.05)*(1.0-over)*(1.0-fog);
  float nvis=smoothstep(0.05,0.45,night)*(1.0-over)*(1.0-fog);
  if(nvis>0.001 && d.y>-0.05){
    vec2 sp=vec2(atan(d.z,d.x), asin(clamp(d.y,-1.0,1.0)));
    float fade=smoothstep(-0.03,0.18,d.y);
    float milky=fbm(vec2(sp.x*2.2,sp.y*4.0)+3.0)*exp(-pow(abs(sp.y-0.35*sin(sp.x*1.4+0.6))*1.9,2.0));
    vec3 stars=starLayer(sp,90.0,0.992,0.010,0.18)*1.5+starLayer(sp,150.0,0.986,0.006,0.28)
      +starLayer(sp,240.0,0.983,0.0035,0.35)*0.72+starLayer(sp,360.0,0.989,0.0020,0.22)*0.55;
    c+=(stars+vec3(0.6,0.66,0.9)*milky*0.15)*nvis*fade;
  }
  vec3 md=normalize(moonDir);
  float moonAbove=smoothstep(-0.08,0.04,md.y);
  if(moonAbove>0.001){
    float mcos=max(dot(d,md),0.0), mdist=acos(clamp(mcos,-1.0,1.0));
    float full=1.0-abs(moonPhase-0.5)*2.0;
    float mvis=moonAbove*(1.0-fog*0.85)*(1.0-over*0.75)*(0.2+0.8*smoothstep(0.0,0.35,night));
    c+=vec3(0.60,0.68,0.90)*(pow(mcos,80.0)*0.25+pow(mcos,900.0)*0.55)*mvis*(0.18+0.82*full);
    float disc=1.0-smoothstep(0.0085,0.0105,mdist);
    if(disc>0.0){
      vec3 up=abs(md.y)<0.99?vec3(0.0,1.0,0.0):vec3(1.0,0.0,0.0);
      vec3 rt=normalize(cross(up,md));
      vec2 lp=vec2(dot(d,rt),dot(d,up-md*dot(up,md)))/0.0105*1.2;
      float shade=smoothstep(-0.18,0.18,lp.x+(moonPhase-0.5)*2.3);
      float lit=max(mix(mix(shade,1.0-shade,step(0.5,moonPhase)),1.0,smoothstep(0.86,1.0,full)),0.03);
      c=mix(c,vec3(0.92,0.93,0.96)*(0.55+0.45*lit)*(0.55+0.45*full),disc*mvis);
    }
  }
  if(clouds>0.5 && d.y>0.0){
    vec2 uv=d.xz/(d.y+0.12)*1.4-drift;
    float f=fbm(uv+fbm(uv*1.7)*0.35); float cov=smoothstep(0.76-over*0.55,1.02-over*0.38,f);
    float detail=fbm(uv*2.3), toSun=clamp((f-fbm(uv+sunDir.xz*0.18))*3.0+0.5,0.0,1.0);
    vec3 lit=mix(vec3(0.95,0.93,0.9),vec3(0.36,0.4,0.47),over)*(1.0-night*0.92)*(0.6+0.4*detail+0.3*toSun);
    lit*=mix(vec3(1.0,0.6,0.4),vec3(1.0),smoothstep(0.0,0.25,sunDir.y));
    lit*=1.0-storm*over*0.55*smoothstep(0.35,0.75,fbm(uv*0.6+5.0));
    lit+=vec3(0.05,0.07,0.11)*max(md.y,0.0)*(1.0-abs(moonPhase-0.5)*2.0)*night;
    c=mix(c,lit,cov*smoothstep(0.0,0.18,d.y)*(1.0-fog));
  }
  gl_FragColor=vec4(toSRGB(c),1.0);
}`;

export function createWeather(scene, lighting, opt) {
  let q = opt, lut = null, lastSunY = 9, sinceSky = 9;
  const drift = new Vector2();
  const dome = MeshBuilder.CreateSphere('sky', { diameter: 2, segments: 24, sideOrientation: Mesh.DOUBLESIDE }, scene);
  const mat = new ShaderMaterial('sky', scene, { vertex: 'bkSky', fragment: 'bkSky' }, {
    attributes: ['position'],
    uniforms: ['view', 'projection', 'sunDir', 'moonDir', 't', 'clouds', 'moonPhase', 'storm', 'drift', 'over', 'night', 'fog', 'fogC'],
    samplers: ['skyMap']
  });
  mat.disableDepthWrite = true; mat.backFaceCulling = false;
  dome.material = mat; dome.alwaysSelectAsActiveMesh = true; dome.isPickable = false;

  const users = new Set([mat]); // материалы, читающие карту неба
  function makeLut() {
    const [w, h, steps, light] = q.sky;
    lut?.dispose();
    lut = new ProceduralTexture('skyLut', { width: w, height: h }, 'bkSkyLut', scene, { generateMipMaps: false, type: Constants.TEXTURETYPE_HALF_FLOAT });
    lut.setVector3('sunDir', lighting.sunDir);
    lut.defines = `#define STEPS ${steps}\n#define LSTEPS ${light}\n`;
    lut.wrapU = Texture.WRAP_ADDRESSMODE; lut.wrapV = Texture.CLAMP_ADDRESSMODE;
    lut.anisotropicFilteringLevel = 1; // иначе на шве азимута виден пунктир
    lut.refreshRate = 0;
    users.forEach(m => m.setTexture('skyMap', lut));
    lastSunY = 9;
  }
  makeLut();

  // дождь: косые струи вокруг наблюдателя
  const RN = 1800, rainPos = new Float32Array(RN * 6), drops = Array.from({ length: RN }, () => [Math.random() * 80 - 40, Math.random() * 36, Math.random() * 80 - 40]);
  const rain = new Mesh('rain', scene);
  const vd = new VertexData(); vd.positions = rainPos; vd.indices = Array.from({ length: RN * 2 }, (_, i) => i); vd.applyToMesh(rain, true);
  const rainMat = new ShaderMaterial('rain', scene, { vertex: 'bkRain', fragment: 'bkRain' }, { attributes: ['position'], uniforms: ['viewProjection', 'alpha', 'color'], needAlphaBlending: true });
  Effect.ShadersStore.bkRainVertexShader = 'precision highp float; attribute vec3 position; uniform mat4 viewProjection; void main(){ gl_Position=viewProjection*vec4(position,1.0); }';
  Effect.ShadersStore.bkRainFragmentShader = 'precision highp float; uniform float alpha; uniform vec3 color; void main(){ gl_FragColor=vec4(color,alpha); }';
  rainMat.fillMode = Constants.MATERIAL_LineListDrawMode; rainMat.disableDepthWrite = true;
  rain.material = rainMat; rain.alwaysSelectAsActiveMesh = true; rain.isPickable = false; rain.setEnabled(false);

  let time = 0;
  function update(snap, camPos, dt) {
    time += dt; sinceSky += dt;
    const w = snap.weather, sunDir = lighting.sunDir;
    if (sinceSky > 1 && Math.abs(sunDir.y - lastSunY) > 0.004) {
      sinceSky = 0; lastSunY = sunDir.y; lut.setVector3('sunDir', sunDir); lut.resetRefreshCounter();
    }
    drift.x -= Math.sin(w.windDir * D2R) * w.windSpd * dt * 0.0006; drift.y += Math.cos(w.windDir * D2R) * w.windSpd * dt * 0.0006;
    for (const m of users) apply(m, snap);
    mat.setVector3('moonDir', lighting.moonDir); mat.setFloat('moonPhase', lighting.moonPhase);
    mat.setVector2('drift', drift); mat.setFloat('clouds', q.clouds); mat.setFloat('t', time % 3600); mat.setFloat('storm', w.storm);

    rain.setEnabled(w.rain > 0.05);
    if (w.rain > 0.05) {
      const wx = -Math.sin(w.windDir * D2R) * w.windSpd, wz = Math.cos(w.windDir * D2R) * w.windSpd, c = camPos;
      const n = Math.floor(RN * Math.min(1, w.rain) * (q.rain ?? 1));
      rainPos.fill(0);
      for (let i = 0; i < n; i++) {
        const d = drops[i]; d[1] -= dt * 26; if (d[1] < 0) d[1] += 36;
        const x = c.x + d[0], y = c.y - 14 + d[1], z = c.z + d[2];
        rainPos.set([x, y, z, x - wx * 0.05, y + 1.2, z - wz * 0.05], i * 6);
      }
      rain.updateVerticesData(VertexBuffer.PositionKind, rainPos);
      const day = 1 - snap.night * 0.7;
      rainMat.setFloat('alpha', 0.34); rainMat.setColor3('color', new Color3(0.66 * day, 0.73 * day, 0.82 * day));
    }
  }
  function apply(m, snap) {
    const w = snap.weather;
    m.setFloat('over', w.overcast); m.setFloat('night', snap.night); m.setFloat('fog', w.fog * 0.95);
    m.setColor3('fogC', lighting.fogColor); m.setVector3('sunDir', lighting.sunDir);
  }
  return {
    update,
    register(m) { users.add(m); m.setTexture('skyMap', lut); return () => users.delete(m); },
    setQuality(next) { const old = q; q = next; if (old.sky[0] !== q.sky[0]) makeLut(); }
  };
}
