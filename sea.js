// Вода по мотивам пена «Oceanara» (Julibe, codepen.io/Julibe/pen/GgjjpeB).
// Форма волн и окраска восходят к шейдеру «Seascape» (Alexander Alekseev / TDM), лицензия CC BY-NC-SA 3.0.
// Высота считается дважды — здесь (качка судов, камера) и в шейдере, формулы обязаны совпадать.

const L = 64 * Math.PI;   // период рисунка: кратен периоду |sin|, поэтому сдвиги можно брать по модулю без швов
const NL = 201;           // ячеек шума на период (ячейка ≈ 1, как в оригинале)
const FREQ = 0.16, SPEED = 0.8, OCT = 5;
const fract = v => v - Math.floor(v), mix = (a, b, t) => a + (b - a) * t, mod = (v, m) => v - m * Math.floor(v / m);

function hash(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = a;
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const h = (p, q) => hash(mod(p, NL), mod(q, NL));
  return -1 + 2 * mix(mix(h(i, j), h(i + 1, j), ux), mix(h(i, j + 1), h(i + 1, j + 1), ux), uy);
}
export function octave(x, y, choppy) {
  const n = noise(x * NL / L, y * NL / L);
  x += n; y += n;
  let wx = 1 - Math.abs(Math.sin(x)), wy = 1 - Math.abs(Math.sin(y));
  wx = mix(wx, Math.abs(Math.cos(x)), wx); wy = mix(wy, Math.abs(Math.cos(y)), wy);
  return Math.pow(Math.max(0, 1 - Math.pow(wx * wy, 0.65)), choppy);
}

// средняя высота октавы: вычитается, чтобы уровень моря оставался нулевым при любом ветре
const MEAN = (() => {
  const t = [];
  for (let c = 1; c <= 6.001; c += 0.25) {
    let s = 0; const n = 70;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += octave((i + 0.37) / n * L, (j + 0.71) / n * L, c);
    t.push(s / n / n);
  }
  return c => { const u = Math.max(0, Math.min(t.length - 1.001, (c - 1) * 4)), i = Math.floor(u); return mix(t[i], t[i + 1], u - i); };
})();

export function createSea() {
  const s = {
    B: Array.from({ length: OCT }, () => [0, 0, 0, 0]),  // матрица «метры от судна → координаты октавы»
    O: Array.from({ length: OCT }, () => [0, 0]),        // накопленный сдвиг рисунка
    T: Array.from({ length: OCT }, (_, i) => mod(FREQ * 1.9 ** i, L)),
    A: new Array(OCT).fill(0), C: new Array(OCT).fill(4), M: new Array(OCT).fill(0),
    origin: [0, 0], height: 0.4
  };
  let ready = false;
  // angle — направление ветра в радианах, drift — скорость бега волн, м/с
  s.update = (ox, oz, angle, height, choppy, drift, dt) => {
    const ca = Math.cos(angle), sa = Math.sin(angle);
    let mx = ready ? ox - s.origin[0] : 0, mz = ready ? oz - s.origin[1] : 0;
    if (Math.hypot(mx, mz) > 2000) mx = mz = 0;   // загрузка или переброска судна
    mx += sa * drift * dt; mz -= ca * drift * dt;  // волны идут по ветру
    s.origin[0] = ox; s.origin[1] = oz; s.height = height; ready = true;
    // база: поворот по ветру и сжатие 0.75 по одной оси, как uv.x в оригинале
    let a = 0.75 * ca, b = 0.75 * sa, c = -sa, d = ca, f = FREQ, amp = height, ch = choppy;
    for (let i = 0; i < OCT; i++) {
      const B = s.B[i]; B[0] = a * f; B[1] = b * f; B[2] = c * f; B[3] = d * f;
      s.O[i][0] = mod(s.O[i][0] + B[0] * mx + B[1] * mz, L);
      s.O[i][1] = mod(s.O[i][1] + B[2] * mx + B[3] * mz, L);
      s.T[i] = mod(s.T[i] + f * SPEED * dt, L);
      s.A[i] = amp; s.C[i] = ch; s.M[i] = MEAN(ch);
      [a, b, c, d] = [1.6 * a + 1.2 * c, 1.6 * b + 1.2 * d, -1.2 * a + 1.6 * c, -1.2 * b + 1.6 * d];
      f *= 1.9; amp *= 0.22; ch = mix(ch, 1, 0.2);
    }
  };
  // высота воды в точке мира (двух крупных октав для качки достаточно)
  s.y = (x, z) => {
    const dx = x - s.origin[0], dz = z - s.origin[1];
    let h = 0;
    for (let i = 0; i < 2; i++) {
      const B = s.B[i], qx = B[0] * dx + B[1] * dz + s.O[i][0], qy = B[2] * dx + B[3] * dz + s.O[i][1], t = s.T[i];
      h += s.A[i] * (octave(qx + t, qy + t, s.C[i]) + octave(qx - t, qy - t, s.C[i]) - 2 * s.M[i]);
    }
    return h;
  };
  return s;
}

export const SEA_GLSL = `
  uniform vec4 B[5]; uniform vec2 O[5]; uniform float T[5], A[5], C[5], M[5];
  float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  float seaNoise(vec2 p){ vec2 i=floor(p), f=p-i; f=f*f*(3.0-2.0*f);
    vec2 a=mod(i,${NL}.0), b=mod(i+1.0,${NL}.0);
    return -1.0+2.0*mix(mix(h21(a),h21(vec2(b.x,a.y)),f.x), mix(h21(vec2(a.x,b.y)),h21(b),f.x), f.y); }
  float seaOctave(vec2 q, float choppy){
    q+=seaNoise(q*${(NL / L).toFixed(10)});
    vec2 w=1.0-abs(sin(q)); w=mix(w,abs(cos(q)),w);
    return pow(max(0.0,1.0-pow(w.x*w.y,0.65)),choppy); }
  // d — метры от судна, i — номер октавы
  float seaLayer(int i, vec2 d){
    vec2 q=vec2(dot(B[i].xy,d), dot(B[i].zw,d))+O[i];
    return A[i]*(seaOctave(q+T[i],C[i])+seaOctave(q-T[i],C[i])-2.0*M[i]); }
  // длина волны октавы в метрах
  float seaLen(int i){ return 3.14159265/length(B[i].zw); }`;
