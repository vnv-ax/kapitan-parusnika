// Море, ветер, ход судна, штурман и приказы на палубе. Без графики: модуль гоняется в Node.
import { PORTS, ROUTE, LANDMARKS, SHOALS, depth, shore, buildGrid, P } from './world.js';
import { ROLES, makeCrew, CREW_MAX, fullName, rnd, irnd, pick, clamp, record } from './people.js';
import * as C from './crew.js';

export const D2R = Math.PI / 180;
export const wrap = a => ((a + 540) % 360) - 180;
export const norm = a => ((a % 360) + 360) % 360;
export const bearing = (a, b) => norm(Math.atan2(b.x - a.x, -(b.z - a.z)) / D2R);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const RUMBS = ['норд','норд-тень-ост','норд-норд-ост','норд-ост-тень-норд','норд-ост','норд-ост-тень-ост','ост-норд-ост','ост-тень-норд','ост','ост-тень-зюйд','ост-зюйд-ост','зюйд-ост-тень-ост','зюйд-ост','зюйд-ост-тень-зюйд','зюйд-зюйд-ост','зюйд-тень-ост','зюйд','зюйд-тень-вест','зюйд-зюйд-вест','зюйд-вест-тень-зюйд','зюйд-вест','зюйд-вест-тень-вест','вест-зюйд-вест','вест-тень-зюйд','вест','вест-тень-норд','вест-норд-вест','норд-вест-тень-вест','норд-вест','норд-вест-тень-норд','норд-норд-вест','норд-тень-вест'];
export const rumb = a => RUMBS[Math.round(norm(a) / 11.25) % 32];
export const KN = 1.944, MILE = 1852, SAZHEN = 2.13;
const BASE = Date.UTC(1765, 0, 1) / 1000; // игровое время — секунды от 1 января 1765 г.
export const timeOf = (m, d, h = 0) => Date.UTC(1765, m - 1, d, h) / 1000 - BASE;

export const SAILS = {
  main: { name: 'грот', area: 150, time: 240, men: 6 },
  stay: { name: 'стаксель', area: 55, time: 100, men: 3 },
  jib: { name: 'кливер', area: 65, time: 110, men: 3 },
  top: { name: 'топсель', area: 110, time: 300, men: 4 },
  square: { name: 'брифок с лиселями', area: 260, time: 420, men: 6 }
};
export const BEAUFORT = v => v < 1.5 ? 'штиль' : v < 3.4 ? 'тихий ветер' : v < 5.5 ? 'лёгкий ветер' : v < 8 ? 'умеренный ветер' : v < 10.8 ? 'свежий ветер' : v < 13.9 ? 'сильный ветер' : v < 17.2 ? 'крепкий ветер' : v < 20.8 ? 'очень крепкий ветер' : 'шторм';

export let S = null;
export const hooks = { tick: [], arrive: [], wreck: [], aground: [], freed: [], over: [] };
const listeners = [];
export const onReport = f => listeners.push(f);

export function newGame(crew) {
  buildGrid();
  const port = PORTS[0];
  const t0 = timeOf(5, 1, 5);
  S = {
    v: 2, t: t0, scale: 1,
    crew: crew || makeCrew(),
    ship: { x: port.x, z: port.z, hdg: 50, u: 0, lee: 0, r: 0, heel: 0, heelR: 0, rudder: 0,
      sails: { main: 0, stay: 0, jib: 0, top: 0, square: 0 }, reefs: 0, trim: 0, side: 1, anchored: true, aground: false, water: 8, load: 20000 },
    gear: Object.fromEntries(['hull', 'spars', 'standing', 'running', 'sails', 'anchors', 'pump', 'boat'].map(k => { const v = Math.round(rnd(82, 96)); return [k, { v, k: v, at: timeOf(5, 1, 4) }]; })),
    helm: { mode: 'course', course: 250, man: null },
    wind: { dir: 50, spd: 5, tDir: 50, tSpd: 5.5, gust: 0, next: 9000, peak: 5 },
    fog: 0, fogT: 0, rain: 0, overcast: 0.25,
    jobs: [], cards: [], port: 'kron', task: null, offers: [], done: 0,
    log: [], nlog: [], reports: [], recruits: [], flags: {}, cool: {},
    allHandsOn: false, pumping: false, watchOk: false, captainOn: 0, tulup: false, nurses: {},
    pos: { x: port.x, z: port.z }, err: 0, marks: [], traffic: null, lastHour: Math.floor(t0 / 3600), lastNeed: t0, over: null
  };
  for (const p of S.crew) if (!p.record?.length) record(p, t0, 'Зачислен на кутер «Ластка».');
  S.complement = CREW_MAX; // штат, до которого можно пополняться (не зависит от стартового размера команды)
  warmRoute();
  initTraffic();
  return S;
}
export function loadGame(data) {
  buildGrid(); S = data; S.scale = 1; S.jobs = []; /* функции работ не сохраняются */
  // миграция старых сейвов: не давать игровым часам «догонять» прошлое одним прыжком
  if (!S.lastNeed || S.lastNeed < S.t - 3600) S.lastNeed = S.t;
  if (!S.lastHour) S.lastHour = Math.floor(S.t / 3600);
  S.complement = Math.max(S.complement || 0, CREW_MAX);
  warmRoute();
  S.ship.heelR ||= 0;
  S.nurses ||= {}; S.flags ||= {}; S.flags.relKnown ||= {}; S.flags.leaves ||= {};
  for (const p of S.crew) {
    if (!p.record) p.record = p.rec || [];
    if (p.merits == null) p.merits = p.record.filter(r => r.text.startsWith('Работал чисто')).length;
    if (!p.rel) p.rel = {};
  }
  return S;
}

// ---------- люди и сообщения ----------
export const byRole = r => S.crew.filter(p => p.role === r && C.fit(p));
export function by(role) {
  return byRole(role)[0] || (role === 'mate' && byRole('bosun')[0]) || byRole('michman')[0] || S.crew.find(C.fit) || S.crew[0];
}
export const timeStr = (t = S.t) => new Date((BASE + t) * 1000).toISOString().slice(11, 16);
const MONTHS = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
export const dateOf = (t = S.t) => new Date((BASE + t) * 1000);
export const dateShort = (t = S.t) => `${dateOf(t).getUTCDate()} ${MONTHS[dateOf(t).getUTCMonth()]}`;
export const dateStr = (t = S.t) => `${dateShort(t)} ${dateOf(t).getUTCFullYear()} г.`;
export const month = (t = S.t) => dateOf(t).getUTCMonth() + 1;
export function bells(t = S.t) {
  const m = Math.floor(t / 60) % 240, n = Math.floor(m / 30) || 8;
  return n + (n === 1 ? ' склянка' : n < 5 ? ' склянки' : ' склянок');
}
// высота солнца на 60-й параллели, радианы
export function sunEl(t = S.t) {
  const day = dateOf(t), doy = (day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 864e5;
  const dec = 23.44 * D2R * Math.sin(2 * Math.PI * (doy - 81) / 365), lat = 60 * D2R, H = ((t % 86400) / 3600 - 12) * 15 * D2R;
  return Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H));
}
export const darkness = (t = S.t) => clamp((-0.01 - sunEl(t)) / 0.2, 0, 1);
export const visibility = () => Math.max(300, 18000 * (1 - S.fog * 0.97) * (1 - darkness() * 0.8) * (1 - S.rain * 0.6));

export function report(p, text, level = 0) {
  const who = typeof p === 'string' ? p : p ? `${ROLES[p.role].post} ${p.last}` : 'С берега';
  const r = { t: S.t, who, text, level };
  S.reports.push(r); if (S.reports.length > 300) S.reports.shift();
  if (level >= 2 && S.scale > 1) { S.scale = 1; S.reports.push({ t: S.t, who: 'Вестовой', text: 'Ваше благородие, извольте выйти наверх!', level: 1 }); }
  listeners.forEach(f => f(r));
}
export const windText = () => `${rumb(S.wind.dir)}, ${BEAUFORT(S.wind.spd)}`;
export const drift = () => Math.round(Math.atan2(Math.abs(S.ship.lee), Math.max(0.3, S.ship.u)) / D2R);
// шканечный журнал — капитанский, в нём то, что капитан решил записать
export function journal(text, own) {
  S.log.push({ t: S.t, text, own }); if (S.log.length > 500) S.log.shift();
}
// штурманский журнал — как было
export function navLog(text) {
  const s = S.ship;
  S.nlog.push({ t: S.t, wind: windText(), course: rumb(s.hdg), kn: +(s.u * KN).toFixed(1), drift: drift(), depth: Math.round(depth(s.x, s.z) / SAZHEN), text });
  if (S.nlog.length > 700) S.nlog.shift();
}
export function flag(k, period) { if (S.t - (S.cool[k] ?? -1e12) < period) return false; S.cool[k] = S.t; return true; }
export function card(id, ctx = {}) {
  if (S.cards.some(c => c.id === id)) return false;
  S.cards.push({ id, ctx, t: S.t }); S.scale = 1; return true;
}

// ---------- авторитет ----------
// Молодой капитан приходит на судно без имени: авторитет только предстоит заслужить.
export const AUTH_START = 20;
export function auth(d, why) {
  S.auth = clamp((S.auth ?? AUTH_START) + d);
  if (why) { (S.authLog ||= []).push({ t: S.t, d, why }); if (S.authLog.length > 60) S.authLog.shift(); }
}

// ---------- работы ----------
export const busy = id => S.jobs.some(j => j.id === id);
export function job(id, label, seconds, done, who) {
  if (busy(id)) { report(by(who || 'bosun'), 'Уже делаем, ваше благородие!'); return false; }
  S.jobs.push({ id, label, left: seconds, done, who });
  return true;
}
// Работа партией: умение людей против трудности. Исход решён запасом.
export function work(o) {
  if (busy(o.id)) { report(by(o.role || 'bosun'), 'Уже делаем, ваше благородие!'); return false; }
  let extra = 0;
  const a = S.auth ?? AUTH_START;
  if (a < 35 && !o.retry && Math.random() < (35 - a) / 30) { extra = rnd(60, 180); report(by(o.role || 'bosun'), pick(['Виноват, ваше благородие, как изволили сказать?', 'Прямо сейчас прикажете? Люди только прилегли…'])); }
  if (a < 30 && S.allHandsOn) extra += 60;
  const r = C.attempt(S, o.key, o.men, o.diff, o.all);
  const slowMood = C.stage(C.mood(S)) >= 2 ? 1.35 : 1;
  const k = { clean: 0.8, slow: 1.35, fail: 1.3, bad: 1.1 }[r.grade];
  if (r.missing > 0) report(by('bosun'), `Людей не хватает: надо ${o.men}, есть ${r.team.length}. Прикажите свистать всех наверх.`, 1);
  job(o.id, o.label, o.time * k * slowMood + extra, () => {
    C.learn(S, r.team, o.key);
    for (const m of r.team) {
      if (r.grade === 'clean') m.merits = (m.merits || 0) + 1; // счётчик заслуг для производства
      record(m, S.t, r.grade === 'clean' ? `Работал чисто: ${o.label.toLowerCase()}.` : r.grade === 'slow' ? `Работал мешкотно: ${o.label.toLowerCase()}.` : `Сорвалось: ${o.label.toLowerCase()}.`);
    }
    if (r.grade === 'clean') C.bond(r.team); // чистая работа вместе сближает
    if (r.grade === 'clean' || r.grade === 'slow') { if (r.grade === 'clean' && r.margin > 18 && r.team[0]) C.reveal(r.team[0], 'diligent'); return o.ok(r); }
    if (r.grade === 'bad') {
      const w = C.weakest(r.team, o.key);
      const hurt = w && C.injure(S, w, o.aloft && S.wind.spd > 11);
      S.gear.running.v = clamp(S.gear.running.v - rnd(4, 10));
      if (o.bad) o.bad(r);
      if (hurt) report(by('bosun'), `Беда, ваше благородие: ${hurt}!`, 2);
      if (o.aloft && S.wind.spd > 13 && w && Math.random() < 0.3) hooks.over.forEach(f => f(w));
      navLog(`${o.label}: сорвалось.${hurt ? ' ' + hurt + '.' : ''}`);
    }
    if (!o.retry) { report(by('bosun'), `${o.label} — не вышло, заводим сызнова.`, 1); work({ ...o, retry: true }); }
    else report(by('bosun'), `${o.label} — опять не вышло. Дайте людям роздых или кличьте всех.`, 1);
  }, o.role || 'bosun');
  const j0 = S.jobs.find(j => j.id === o.id);
  if (j0) j0.team = r.team.map(p => p.id); // кто именно взят в партию — для фигурок на палубе
  return true;
}
const rough = () => S.wind.spd * 1.6 + darkness() * 10 + S.rain * 8;
const cap = s => s[0].toUpperCase() + s.slice(1);
function countermand(id) {
  const i = S.jobs.findIndex(j => j.id === id);
  if (i >= 0) { S.jobs.splice(i, 1); auth(-3, 'отменил собственный приказ на полдороге'); return true; }
  return false;
}
export function setSail(k, on, quiet) {
  const s = S.ship, sl = SAILS[k], id = 'sail_' + k;
  const pend = S.jobs.find(j => j.id === id);
  if (pend) { if (pend.on === on) { if (!quiet) report(by('bosun'), 'Уже делаем, ваше благородие!'); return; } countermand(id); if (!!s.sails[k] === on) return; }
  if (!!s.sails[k] === on) { if (!quiet) report(by('bosun'), `${cap(sl.name)} уже ${on ? 'стоит' : 'убран'}.`); return; }
  if (on && S.gear.sails.v < 15) return report(by('sailmaker'), 'Парусина в клочьях, ставить нечего. Дозвольте сперва починить.', 1);
  work({ id, label: `${on ? 'Ставим' : 'Убираем'} ${sl.name}`, key: 'sails', men: sl.men, diff: (on ? 25 : 20) + rough(), time: sl.time * (on ? 1 : 0.6), aloft: k !== 'stay' && k !== 'jib',
    ok: () => { s.sails[k] = on ? 1 : 0; report(by('bosun'), on ? `${cap(sl.name)} поставлен!` : `${cap(sl.name)} убран!`); },
    bad: () => { S.gear.sails.v = clamp(S.gear.sails.v - rnd(6, 16)); } });
  const j = S.jobs.find(j => j.id === id); if (j) j.on = on;
  if (!quiet) report(by('bosun'), `Есть ${on ? 'ставить' : 'убрать'} ${sl.name}!` + (on && s.anchored ? ' Только мы на якоре: прикажите сняться, иначе не пойдём.' : ''));
}
export function reef(d) {
  const s = S.ship, n = s.reefs + d;
  if (n < 0 || n > 2) return report(by('bosun'), d > 0 ? 'Все рифы уже взяты!' : 'Рифы отданы, грот полный.');
  if (work({ id: 'reef', label: d > 0 ? 'Берём риф' : 'Отдаём риф', key: 'sails', men: 6, diff: (d > 0 ? 30 : 22) + rough(), time: 360, aloft: true,
    ok: () => { s.reefs = n; report(by('bosun'), n ? `На гроте взято рифов: ${n}.` : 'Рифы отданы.'); journal(n ? `Взяли ${n}-й риф.` : 'Отдали рифы.'); },
    bad: () => { S.gear.sails.v = clamp(S.gear.sails.v - rnd(8, 18)); } }))
    report(by('bosun'), d > 0 ? 'Есть брать риф! Марсовые, на гик!' : 'Есть отдавать риф!');
}
export function weighAnchor() {
  const s = S.ship;
  if (!s.anchored) return report(by('bosun'), 'Якорь и так на кате, ваше благородие.');
  if (S.over) return;
  if (s.aground) return report(by('bosun'), 'Сперва стянуться с мели.');
  if (work({ id: 'anchor', label: 'Снимаемся с якоря', all: true, key: 'rig', men: 8, diff: 25 + rough() * 0.7, time: 700,
    ok: () => { s.anchored = false; S.port = null; S.helm.man = null; if (!s.sails.stay) setSail('stay', true, true); if (!s.sails.main) setSail('main', true, true);
      report(by('bosun'), 'Якорь встал! Ставим стаксель и грот.', 1); journal('Снялись с якоря.'); navLog('Снялись с якоря.'); } }))
    report(by('bosun'), 'Пошёл шпиль! Есть сниматься с якоря!');
}
export function dropAnchor() {
  const s = S.ship;
  if (s.anchored) return report(by('bosun'), 'Уже стоим на якоре.');
  if (depth(s.x, s.z) > 45) return report(by('bosun'), 'Глубоко, канат не достанет!');
  if (work({ id: 'anchor', label: 'Отдаём якорь', all: true, key: 'rig', men: 4, diff: 18 + rough() * 0.6, time: 120,
    ok: () => {
      if (s.u > 2 || (S.gear.anchors.v < 40 && S.wind.spd > 11)) { s.u *= 0.6; S.gear.anchors.v = clamp(S.gear.anchors.v - 15); S.gear.hull.v = clamp(S.gear.hull.v - 3); report(by('bosun'), 'Канат рвануло! Повредили клюз и канат.', 2); }
      s.anchored = true; S.helm.man = null;
      const p = PORTS.find(p => dist(s, p) < p.r);
      if (p) arrive(p); else { report(by('bosun'), `Якорь забрал. Глубина ${sazh()} сажен.`, 1); journal('Стали на якорь.'); navLog('Стали на якорь.'); }
    } })) report(by('bosun'), 'Отдать якорь! Есть!');
}
export const sazh = () => Math.max(1, Math.round(depth(S.ship.x, S.ship.z) / SAZHEN));
function arrive(p) {
  S.port = p.id;
  S.pos = { x: S.ship.x, z: S.ship.z }; S.err = 0;
  report(by('michman'), `Стали на якорь: ${p.name}.`, 2);
  journal(`Пришли на рейд: ${p.name}.`); navLog(`Пришли на рейд: ${p.name}.`);
  S.visits ||= {};
  const fresh = S.t - (S.visits[p.id] ?? -1e12) > 86400; // переотдать якорь — не новый приход
  if (fresh) S.visits[p.id] = S.t;
  hooks.arrive.forEach(f => f(p, fresh));
}

// ---------- руль ----------
export function setCourse(c, who) {
  S.helm.mode = 'course'; S.helm.course = norm(c); S.helm.man = null;
  report(who || by('helm'), `Есть курс ${rumb(c)}!` + (Math.abs(wrap(S.wind.dir - c)) < 62 ? ' Только он против ветра, паруса заполощут.' : ''));
}
export function turnBy(rumbs) {
  const base = S.helm.mode === 'course' ? S.helm.course : S.ship.hdg;
  S.helm.mode = 'course'; S.helm.man = null; S.helm.course = norm(base + rumbs * 11.25);
  report(by('helm'), `Есть ${rumbs > 0 ? 'правее' : 'левее'}! На румбе будет ${rumb(S.helm.course)}.`);
}
export function steady() { setCourse(S.ship.hdg); }
export function holdWind(angle) {
  const side = wrap(S.wind.dir - S.ship.hdg) >= 0 ? 1 : -1;
  S.helm.mode = 'wind'; S.helm.twa = angle * side; S.helm.man = null;
  report(by('helm'), angle < 80 ? 'Есть держать круто к ветру!' : angle < 110 ? 'Есть держать вполветра!' : angle < 160 ? 'Есть держать в бакштаг!' : 'Есть идти на фордевинд!');
}
// оверштаг требует шести человек на шкотах; при неудаче — уваливаемся и идём через фордевинд
function startTack(side, target) {
  const r = C.attempt(S, 'sails', 6, 25 + S.wind.spd * 2.5 + darkness() * 8);
  C.learn(S, r.team, 'sails');
  if (r.grade === 'fail' || r.grade === 'bad') {
    report(by('michman'), 'Замешкались на шкотах — оверштаг сорван! Поворачиваем через фордевинд, теряем место.', 1);
    navLog('Оверштаг не удался, поворот через фордевинд.');
    if (r.grade === 'bad') { const w = C.weakest(r.team, 'sails'), h = w && C.injure(S, w); S.gear.running.v = clamp(S.gear.running.v - 8); if (h) report(by('bosun'), `${h}!`, 2); }
    S.helm.man = { kind: 'jibe', target, dir: -side, t: 0 };
  } else S.helm.man = { kind: 'tack', target, dir: side, t: 0, clean: r.grade === 'clean' };
}
export function maneuver(kind) {
  const s = S.ship, rel = wrap(S.wind.dir - s.hdg), side = rel >= 0 ? 1 : -1;
  if (s.anchored) return report(by('helm'), 'Стоим на якоре, ваше благородие!');
  if (kind === 'tack') {
    if (Math.abs(rel) > 130) return report(by('michman'), 'Идём полным ветром — для оверштага сперва приведитесь.');
    report(by('michman'), 'К повороту оверштаг! По местам стоять!');
    startTack(side, norm(S.wind.dir + side * 68));
  } else {
    if (s.sails.main && S.wind.spd > 11 && !S.allHandsOn) report(by('bosun'), 'Ветер крепок, гик может перебросить с ударом!', 1);
    S.helm.man = { kind, target: norm(S.wind.dir + side * 140), dir: -side, t: 0 };
    report(by('michman'), 'Поворот через фордевинд! Гика-шкот выбрать!');
  }
  S.helm.mode = 'course'; S.helm.course = S.helm.man.target;
}

// ---------- прокладка: кратчайший по времени путь с учётом ветра и глубин ----------
const CS = 600, X0 = P(850, 0).x, Z0 = P(0, 420).z;
const GW = Math.ceil((P(2500, 0).x - X0) / CS), GH = Math.ceil((P(0, 1530).z - Z0) / CS);
const DIRS = [[0,-1],[1,-2],[1,-1],[2,-1],[1,0],[2,1],[1,1],[1,2],[0,1],[-1,2],[-1,1],[-2,1],[-1,0],[-2,-1],[-1,-1],[-1,-2]]
  .map(([i, j]) => ({ i, j, len: Math.hypot(i, j) * CS, b: norm(Math.atan2(i, -j) / D2R) }));
let cost = null;
function grid() {
  if (cost) return cost;
  cost = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = X0 + (i + 0.5) * CS, z = Z0 + (j + 0.5) * CS, d = shore(x, z);
    let reefGap = 1e9; for (const s of SHOALS) reefGap = Math.min(reefGap, Math.hypot(x - s.x, z - s.z) - s.r); // запас от гряд на ошибку счисления
    cost[j * GW + i] = depth(x, z) < 5 || d < 350 || reefGap < 700 ? 0 : d < 700 || reefGap < 2200 ? 2 : d < 1100 ? 1.25 : 1;
  }
  return cost;
}
function warmRoute() { grid(); } // сетка строится при загрузке, а не рывком в море
const best = new Float64Array(GW * GH * 16), first = new Int8Array(GW * GH * 16);
// куча на типизированных массивах: прокладка идёт часто и не должна тормозить кадр
const HN = 1 << 20, hf = new Float64Array(HN), hc = new Float64Array(HN), hk = new Int32Array(HN);
const speedAt = t => t < 62 ? 0 : t < 75 ? 0.7 : t < 90 ? 0.9 : t < 150 ? 1 : 0.75;
export function plan(from, hdg, to, W) {
  const G = grid();
  best.fill(Infinity); first.fill(-1);
  let size = 0;
  const push = (f, c, k) => { if (size >= HN) return; let n = size++; while (n) { const p = (n - 1) >> 1; if (hf[p] <= f) break; hf[n] = hf[p]; hc[n] = hc[p]; hk[n] = hk[p]; n = p; } hf[n] = f; hc[n] = c; hk[n] = k; };
  const si = clamp(Math.floor((from.x - X0) / CS), 0, GW - 1), sj = clamp(Math.floor((from.z - Z0) / CS), 0, GH - 1);
  let sk = 0, bs = 1e9; DIRS.forEach((d, n) => { const e = Math.abs(wrap(d.b - hdg)); if (e < bs) { bs = e; sk = n; } });
  const start = (sj * GW + si) * 16 + sk; best[start] = 0; push(0, 0, start);
  const sp = DIRS.map(d => speedAt(Math.abs(wrap(W - d.b)))), tk = DIRS.map(d => Math.sign(wrap(W - d.b))), upw = DIRS.map(d => Math.abs(wrap(W - d.b)) < 110);
  while (size) {
    const c = hc[0], k = hk[0];
    const lf = hf[--size], lc = hc[size], lk = hk[size];
    let n0 = 0;
    for (;;) { let m = 2 * n0 + 1; if (m >= size) break; if (m + 1 < size && hf[m + 1] < hf[m]) m++; if (hf[m] >= lf) break; hf[n0] = hf[m]; hc[n0] = hc[m]; hk[n0] = hk[m]; n0 = m; }
    hf[n0] = lf; hc[n0] = lc; hk[n0] = lk;
    if (c > best[k]) continue;
    const cell = k >> 4, d0 = k & 15, i = cell % GW, j = (cell / GW) | 0;
    if (Math.hypot(X0 + (i + 0.5) * CS - to.x, Z0 + (j + 0.5) * CS - to.z) < 650) return first[k];
    for (let n = 0; n < 16; n++) {
      if (!sp[n]) continue;
      const d = DIRS[n], ni = i + d.i, nj = j + d.j;
      if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
      const tc = G[nj * GW + ni]; if (!tc) continue;
      if (Math.abs(d.i) > 1 || Math.abs(d.j) > 1) if (!G[(j + Math.trunc(d.j / 2)) * GW + i + Math.trunc(d.i / 2)]) continue;
      let turn = Math.abs(d.b - DIRS[d0].b); if (turn > 180) turn = 360 - turn;
      let pen = turn * 3;
      if (turn > 5 && tk[d0] !== tk[n] && upw[n]) pen += 1600;
      const nk = (nj * GW + ni) * 16 + n, nc = c + d.len * tc / sp[n] + pen;
      if (nc < best[nk]) { best[nk] = nc; first[nk] = first[k] < 0 ? n : first[k]; push(nc + 1.25 * Math.hypot(X0 + (ni + 0.5) * CS - to.x, Z0 + (nj + 0.5) * CS - to.z), nc, nk); }
    }
  }
  return -1;
}
export function followRoute(portId, auto) { // auto — приказ из карточки или возврат на курс
  const s = S.ship, p = PORTS.find(p => p.id === portId);
  const foul = S.wind.spd > 10.8 || S.fog > 0.5 || darkness() > 0.6;
  if (!auto && foul && (S.auth ?? AUTH_START) < 30 && !S.flags.argued) {
    S.flags.argued = true;
    return report(by('navigator'), 'Дозвольте возразить, ваше благородие: по такой погоде я бы этим путём не пошёл… Прикажете всё же вести?', 1);
  }
  S.flags.argued = false;
  S.helm = { mode: 'route', course: s.hdg, dest: portId, next: 0, man: null };
  report(by('navigator'), `Есть прокладывать курс: ${p.name}. При противном ветре пойдём в лавировку.`, 1);
  journal(`Приказано штурману вести судно: ${p.name}.`); navLog(`Легли на путь: ${p.name}.`);
  if (s.anchored) report(by('navigator'), 'Только мы ещё на якоре. Прикажите боцману сниматься.', 1);
}
function routeCourse() {
  const s = S.ship, h = S.helm, W = S.wind.dir, p = PORTS.find(p => p.id === h.dest);
  if (dist(s, p) < 750) {
    h.mode = 'luff'; h.man = null; h.course = S.wind.dir; // приводимся носом к ветру, чтобы погасить ход
    report(by('navigator'), 'Пришли на рейд, привожу к ветру. Прикажите убрать паруса и отдать якорь.', 2);
    return h.course;
  }
  if (s.anchored) return s.hdg; // пока на якоре, поворотов не затеваем
  if (h.man) return h.man.target;
  const hd = (h.goal ?? s.hdg) * D2R;
  const seen = darkness() < 0.5 && S.fog < 0.5 || S.leadWatch > S.t; // мель видят глазом или чуют лотом
  const danger = seen && h.goal != null && depth(s.x + Math.sin(hd) * 450, s.z - Math.cos(hd) * 450) < 4;
  if (S.t < h.next && Math.abs(wrap(W - (h.w ?? W))) < 14 && !danger) return h.goal ?? s.hdg;
  // на большом ускорении в открытом море считаем реже (меньше рывков), у берега и мелей — как обычно
  const open = shore(s.x, s.z) > 6000 && SHOALS.every(m => dist(s, m) > 8000);
  h.next = S.t + (open ? Math.max(600, S.scale * 6) : 600); h.w = W;
  // штурман ведёт по счислению, а не по правде; дальний путь — по фарватеру, от точки к точке
  let aim = p;
  if (h.dest === 'narva' || h.dest === 'kron') {
    const step = h.dest === 'narva' ? 1 : -1;
    let i = 0; ROUTE.forEach((q, k) => { if (dist(q, S.pos) < dist(ROUTE[i], S.pos)) i = k; });
    if (dist(ROUTE[i], S.pos) < 9000) { while (ROUTE[i + step] && dist(ROUTE[i], S.pos) < 7000) i += step; aim = ROUTE[i]; }
  }
  let n = plan(S.pos, s.hdg, aim, W);
  if (n < 0 && aim !== p) n = plan(S.pos, s.hdg, p, W);
  if (n < 0) { if (flag('noway', 3600)) report(by('navigator'), 'Не нахожу чистого пути, держу прежний курс.', 1); return h.goal ?? s.hdg; }
  const goal = DIRS[n].b;
  const r0 = wrap(W - s.hdg), r1 = wrap(W - goal);
  if (Math.sign(r0) !== Math.sign(r1) && Math.abs(r1) < 105 && Math.abs(r0) < 120 && Math.abs(wrap(goal - s.hdg)) > 50) {
    startTack(Math.sign(r0) || 1, goal);
    if (flag('tackrep', 1500)) report(by('navigator'), 'Ложимся на другой галс.');
  }
  return h.goal = goal;
}
export function allHands(on) {
  S.allHandsOn = on;
  report(by('bosun'), on ? 'Свистать всех наверх! Пошёл все наверх!' : 'Подвахтенные — вниз!');
}
export function pump(on) {
  if (on && S.gear.pump.v < 15) return report(by('carpenter'), 'Помпа сломана, чинить надо!', 2);
  S.pumping = on;
  report(by('carpenter'), on ? 'К помпам! Качаем.' : 'Помпы оставить.');
}
export function heaveLead() {
  const d = depth(S.ship.x, S.ship.z), m = byRole('boy')[0] || by('sailor');
  const err = (100 - m.sk.lead) / 100 * 0.25, v = d * (1 + rnd(-err, err));
  report(m, v > 45 ? 'Пронесло! Дна не достал.' : `Глубина ${Math.max(1, Math.round(v / SAZHEN))} сажен!` + (v < 6 ? ' Мелко, ваше благородие!' : ''), v < 6 ? 2 : 0);
  // по глубине у берега штурман поправляет счисление
  if (v < 30) S.err = Math.min(S.err, Math.max(300, S.err * (0.9 - m.sk.lead / 500))); // лот не ухудшает счисление
}
export function heaveLog() {
  const s = S.ship;
  report(by('navigator'), s.u < 0.2 ? 'Судно хода не имеет.' : `Лаг показал ${(s.u * KN).toFixed(1)} узла, дрейфа ${drift()} градусов.`);
}
// пеленг по маяку или приметному берегу — место уточняется
export function takeBearing() {
  const s = S.ship, p = by('navigator'), vis = visibility();
  const marks = LANDMARKS.map(m => ({ ...m, d: dist(s, m), light: !!m.light }))
    .filter(m => m.d < (m.light && S.fog < 0.5 ? 22000 : Math.min(vis, 9000))).sort((a, b) => (b.light - a.light) || a.d - b.d);
  if (!marks.length) return report(p, S.fog > 0.5 ? 'Туман, берегов не видно. Идём по счислению.' : darkness() > 0.5 ? 'Темно, приметных мест не различить. Идём по счислению.' : 'Приметных берегов не видно. Идём по счислению.');
  const m = marks[0], acc = (100 - p.sk.nav) * 5 + (m.light ? 60 : 250);
  S.pos = { x: s.x + rnd(-acc, acc) / 2, z: s.z + rnd(-acc, acc) / 2 }; S.err = acc;
  report(p, `Взял пеленг: ${m.name} на ${rumb(bearing(s, m))}, ${(m.d / MILE).toFixed(1)} мили. Место на карте уточнено.`);
  navLog(`Пеленг: ${m.name}.`);
}
export function windReport() {
  const s = S.ship, rel = wrap(S.wind.dir - s.hdg);
  const g = Math.abs(rel) < 45 ? 'прямо в лоб' : Math.abs(rel) < 80 ? 'бейдевинд' : Math.abs(rel) < 105 ? 'галфвинд' : Math.abs(rel) < 160 ? 'бакштаг' : 'фордевинд';
  report(by('michman'), `Ветер ${windText()}, около ${Math.round(S.wind.spd / 0.3048)} футов в секунду. Курс ${rumb(s.hdg)}, ${g}, ${rel >= 0 ? 'правый' : 'левый'} галс.`);
}
// Барометр: по должности показание снимает штурман — за ним погода и наблюдения.
// Коли штурман негоден, за него читает шхипер, и грубее: неискусный глаз ошибается сильнее.
export function barometerReading(t = S.t) {
  const p = by('navigator');
  const owner = S.crew.some(q => q.role === 'navigator' && C.fit(q));
  const skill = p ? p.sk.nav : 10;
  const slot = Math.floor(t / 1800); // показание обновляют раз в полчаса
  const wob = Math.sin(slot * 12.9898 + 4.1414) * 0.5 + 0.5;
  const trueMm = 761 - S.overcast * 8.5 - Math.max(0, S.wind.spd - 4) * 1.15 - S.rain * 2; // давление по погоде, мм рт. ст.
  const mm = trueMm + (100 - skill) * 0.045 * (wob * 2 - 1);
  const inches = mm / 25.4;
  return {
    by: p, owner, skill,
    inches,
    text: inches.toFixed(2).replace('.', ','),
    word: inches < 29.3 ? 'к буре и сильному ветру' : inches < 29.55 ? 'к дождю и ветру' : inches < 29.8 ? 'к перемене' : 'к ясной погоде'
  };
}
export function lookout() {
  const s = S.ship, items = [], w = byRole('cadet')[0] || by('sailor'), vis = visibility() * (0.6 + w.sk.lead / 150 + w.eye / 300);
  for (const t of S.traffic || []) { const d = dist(s, t); if (d < vis) items.push(`${t.name} на ${rumb(bearing(s, t))}`); }
  LANDMARKS.filter(m => dist(s, m) < Math.min(vis, 9000)).slice(0, 3).forEach(m => items.push(`${m.name} на ${rumb(bearing(s, m))}`));
  const seenReefs = new Set();
  if (darkness() < 0.6) SHOALS.forEach(h => { if (!seenReefs.has(h.name) && dist(s, h) < h.r + 900 && S.fog < 0.5) { seenReefs.add(h.name); items.push(`буруны на ${rumb(bearing(s, h))}`); if (!S.marks.includes(h.name)) { S.marks.push(h.name); journal(`Замечена ${h.name}, нанесена на карту.`, true); } } });
  report(w, items.length ? 'Вижу: ' + items.join('; ') + '.' : 'Горизонт чист!');
}
export function heaveTo() {
  S.jobs = S.jobs.filter(j => !j.id.startsWith('sail_'));
  setSail('jib', false, true); setSail('top', false, true); setSail('square', false, true); setSail('stay', false, true);
  S.helm.mode = 'wind'; S.helm.twa = 62 * (wrap(S.wind.dir - S.ship.hdg) >= 0 ? 1 : -1); S.helm.man = null;
  S.ship.trim = 30;
  report(by('michman'), 'Ложимся в дрейф: передние паруса долой, грота-шкот потравить.', 1);
}
export function refloat() {
  const s = S.ship;
  if (!s.aground) return report(by('bosun'), 'Мы на чистой воде.');
  if (work({ id: 'kedge', label: 'Завозим верп', all: true, key: 'boat', men: 6, diff: 30 + S.wind.spd * 2.5, time: 2400, role: 'helm',
    ok: () => {
      for (let r = 80; r <= 4000; r += 80) for (let a = 0; a < 360; a += 15) {
        const x = s.x + Math.sin(a * D2R) * r, z = s.z - Math.cos(a * D2R) * r;
        if (depth(x, z) > 6) { s.x = x; s.z = z; s.hdg = a; S.helm.course = a; S.helm.mode = 'course'; s.aground = false; s.u = 0; s.anchored = true; report(by('bosun'), 'Стянулись на глубокую воду! Стоим на верпе.', 2); navLog('Снялись с мели завозом верпа.'); hooks.freed.forEach(f => f()); return; }
      }
    } })) report(by('helm'), 'Верп в шлюпку, завозим на глубину!');
}

// ---------- погода ----------
function weather(dt) {
  const w = S.wind;
  w.next -= dt;
  if (w.next <= 0) {
    w.next = rnd(7000, 24000);
    const r = Math.random();
    w.tSpd = (r < 0.1 ? rnd(1, 3) : r < 0.55 ? rnd(4, 7.5) : r < 0.83 ? rnd(7.5, 11) : r < 0.95 ? rnd(11, 14.5) : rnd(15, 20));
    if (S.done === 0 && S.t < timeOf(5, 8)) w.tSpd = Math.min(w.tSpd, 11);
    w.tDir = norm(w.tDir + rnd(-70, 70) + wrap(245 - w.tDir) * 0.15);
    const hour = Math.floor(S.t / 3600) % 24;
    S.fogT = w.tSpd < 6 && (hour < 9 || hour > 21) && Math.random() < 0.3 ? rnd(0.5, 1) : 0;
    if (w.tSpd > w.spd + 3) hooks.squall?.(w.tSpd);
  }
  const k = 1 - Math.exp(-dt / 1800);
  w.spd += (w.tSpd - w.spd) * k;
  w.dir = norm(w.dir + wrap(w.tDir - w.dir) * k);
  w.gust = (Math.sin(S.t * 0.13) * 0.5 + Math.sin(S.t * 0.047 + 2) * 0.5) * 0.12 * w.spd;
  S.fog += (S.fogT - S.fog) * (1 - Math.exp(-dt / 900));
  S.overcast += (clamp((w.spd - 4) / 11, 0.15, 1) - S.overcast) * (1 - Math.exp(-dt / 900));
  S.rain += ((w.spd > 12 ? clamp((w.spd - 12) / 5, 0, 1) : 0) - S.rain) * (1 - Math.exp(-dt / 600));
  // после крепкого ветра боцман осматривает такелаж
  if (w.spd > 12) w.peak = Math.max(w.peak, w.spd);
  else if (w.peak > 12 && w.spd < 10) { w.peak = 0; hooks.afterStorm?.(); }
}
export const waveHeight = (v = S.wind.spd) => clamp(0.009 * v * v, 0.08, 2.6);

// ---------- гидродинамика ----------
const RHO_AIR = 1.225, RHO_W = 1025;
const LOA = 28;             // длина корпуса, м (для моментов инерции)
const RUDDER_AREA = 1.20;   // площадь пера руля, м²
const RUDDER_ARM = -12.5;   // плечо руля от центра тяжести, м (за кормой)
const CE_HEIGHT = 10.5;     // высота центра парусности, м
const GM = 0.65;            // метацентрическая высота, м
function sailCoef(alpha) {
  if (alpha <= 0) return [0, 0.12];
  const cl = alpha < 8 ? alpha / 8 * 0.6 : alpha < 27 ? 0.6 + (alpha - 8) / 19 * 0.85 : 1.45 * Math.cos(clamp((alpha - 27) / 63, 0, 1) * Math.PI / 2);
  return [cl, 0.09 + 1.25 * Math.sin(Math.min(alpha, 90) * D2R) ** 2];
}
function physics(dt) {
  const s = S.ship, w = S.wind, h = S.helm, G = S.gear;
  const hd = s.hdg * D2R, fx = Math.sin(hd), fz = -Math.cos(hd), sx = Math.cos(hd), sz = Math.sin(hd);
  const V = w.spd + w.gust, wx = -Math.sin(w.dir * D2R) * V, wz = Math.cos(w.dir * D2R) * V;
  const rx = wx - (fx * s.u + sx * s.lee), rz = wz - (fz * s.u + sz * s.lee);
  const aws = Math.hypot(rx, rz);
  const awaS = Math.atan2(-(rx * sx + rz * sz), -(rx * fx + rz * fz)) / D2R; // + ветер справа
  const awa = Math.abs(awaS), side = awaS >= 0 ? 1 : -1;
  s.side = side; s.awa = awaS; s.aws = aws;
  const beta = clamp(clamp(awa - 27, 6, 82) + s.trim, 4, 88);
  s.boom = beta;
  let drive = 0, lat = 0;
  const q = 0.5 * RHO_AIR * aws * aws * (0.45 + 0.55 * G.sails.v / 100) * (0.6 + 0.4 * Math.min(G.standing.v, G.running.v, G.spars.v) / 100);
  s.luff = awa - beta < 3;
  for (const k in SAILS) {
    if (!s.sails[k]) continue;
    let A = SAILS[k].area;
    if (k === 'main') A *= 1 - 0.27 * s.reefs;
    let [cl, cd] = sailCoef(awa - beta);
    if (k === 'top') { const f = clamp((awa - 60) / 40, 0, 1); cl *= f; cd = cd * f + 0.1; }
    if (k === 'square') { const f = clamp((awa - 90) / 40, 0, 1); cl *= f * 0.5; cd = cd * f + 0.08; }
    if ((k === 'stay' || k === 'jib') && awa > 150) { cl *= 0.3; cd *= 0.4; }
    const L = q * A * cl, D = q * A * cd;
    drive += L * Math.sin(awa * D2R) - D * Math.cos(awa * D2R);
    lat += L * Math.cos(awa * D2R) + D * Math.sin(awa * D2R);
  }
  const twaRaw = wrap(w.dir - s.hdg), atwa = Math.abs(twaRaw);
  // В зоне левентика паруса не тянут: полощут и теряют подъёмную силу, а не только тягу
  const noGo = clamp((atwa - 42) / 18, 0, 1);
  drive *= noGo; lat *= noGo;
  drive -= q * 25 * Math.cos(awa * D2R); lat += q * 25 * Math.sin(awa * D2R); // корпус и такелаж

  const mass = 150000 + s.load + s.water * 900;
  const heelRad = s.heel * D2R;
  drive *= Math.cos(heelRad);

  // Сопротивление корпуса по ходу и боковое сопротивление киля
  const au = Math.abs(s.u), wave = waveHeight();
  let res = 520 * s.u * au * (1 + (au / 5.8) ** 6) + 450 * s.u;
  if (s.u > 0) res += wave * 1100 * Math.max(0, Math.cos(wrap(w.dir - s.hdg) * D2R)) * Math.min(1, s.u);
  res += 900 * Math.abs(s.r) * au; // циркуляция добавляет сопротивление
  const keel = 1 - 0.25 * Math.abs(Math.sin(heelRad));
  const kl = (19000 * au + 4000) * keel, kd = 25000;
  const Yh = -(kl * s.lee + kd * s.lee * Math.abs(s.lee));

  // Рулевой: цель автопилота и перекладка пера
  let target = h.course;
  if (h.mode === 'wind') target = norm(w.dir - h.twa);
  if (h.mode === 'route') target = routeCourse();
  if (h.mode === 'luff') target = h.course = w.dir;
  if (h.man) target = h.man.target;
  else if (h.mode === 'course' && Math.abs(wrap(w.dir - target)) < 62) {
    const side0 = wrap(w.dir - s.hdg) >= 0 ? 1 : -1;
    target = norm(w.dir - side0 * 62);
    if (!s.anchored && flag('nogo', 3600)) report(by('helm'), 'Круче к ветру не идёт, держу бейдевинд. Для лавировки прикажите оверштаг или поручите штурману.', 1);
  }
  const wh = C.watchHelm(S);
  const man = wh || byRole('helm').find(p => C.onDeck(S, p)) || by('sailor');
  const hs = C.eff(man, 'helm') * (wh ? 1 : 0.55);
  const err = wrap(target - s.hdg + Math.sin(S.t * 0.07) * (90 - hs) * 0.09 * (wh ? 1 : 1.8));
  if (!wh && !s.anchored && flag('nohelm', 7200)) report(by('michman'), 'На руле нет доброго рулевого — судно рыщет, курс держать трудно.', 1);
  const rud = h.man && Math.abs(err) > 15 ? h.man.dir : clamp(err / 22, -1, 1);
  s.rudder += (rud - s.rudder) * (1 - Math.exp(-dt / 1.1));

  // Гидродинамика руля: поток у кормы зависит от хода, боковой скорости и рыскания
  const vR = s.lee + RUDDER_ARM * s.r;
  const flowR = Math.hypot(s.u, vR);
  const delta = s.rudder * 0.65; // ≈37° максимальная перекладка
  const alphaR = clamp(delta + Math.atan2(vR, Math.max(Math.abs(s.u), 0.8)), -0.9, 0.9);
  const clR = clamp(2.4 * alphaR, -1.2, 1.2);
  const qR = 0.5 * RHO_W * RUDDER_AREA * flowR * flowR;
  const dirR = s.u >= 0 ? 1 : -1;
  const Yr = -qR * clR * dirR;
  const Xr = -qR * (0.12 * clR * clR + 0.02) * (s.u / Math.max(0.5, flowR));

  // Моменты: руль, демпфирование корпуса, погодный руль от крена
  const Nr = RUDDER_ARM * Yr;
  const Ndamp = -(140000 + 150000 * au + 18000 * au * au) * s.r;
  const Nweather = side * (s.sails.main ? 1 : 0) * Math.abs(s.heel) * 900;
  // На малом ходу команда может развернуть судно, потравив или подобрав стаксель/грот
  const rigged = Object.values(s.sails).some(Boolean);
  let Ncrew = 0;
  if (!s.anchored && !s.aground && rigged && au < 1.5 && Math.abs(s.rudder) > 0.05) {
    const k = (s.sails.jib || s.sails.stay) ? 1 : 0.4;
    Ncrew = s.rudder * (h.man ? 18000 : 12000) * k * clamp(V / 6 + 0.25, 0.25, 1.4) * clamp(1 - au / 1.5, 0, 1);
  }

  // Крен: момент парусности против восстанавливающего момента
  const Iroll = mass * 7.0;
  const Kroll = Math.max(1, mass * 9.81 * GM);
  const Broll = 0.55 * Math.sqrt(Iroll * Kroll);
  const heelMoment = side * lat * CE_HEIGHT;
  s.heelR ||= 0;
  s.heelR += (heelMoment - Kroll * Math.sin(heelRad) - Broll * s.heelR) / Iroll * dt;
  s.heel += (s.heelR / D2R) * dt;
  if (s.heel > 55) { s.heel = 55; if (s.heelR > 0) s.heelR = 0; }
  if (s.heel < -55) { s.heel = -55; if (s.heelR < 0) s.heelR = 0; }

  const mu = mass * 1.10, mv = mass * 1.55, Iz = mass * (LOA * 0.24) ** 2;
  const X = drive - res + Xr;
  const Y = -side * lat + Yh + Yr;
  const N = Nr + Ndamp + Nweather + Ncrew;

  if (s.anchored) {
    s.u = 0; s.lee = 0;
    const rs = clamp(wrap(w.dir - s.hdg) / 90, -1, 1) * 0.025;
    s.r += (rs - s.r) * (1 - Math.exp(-dt / 2));
    s.hdg = norm(s.hdg + s.r / D2R * dt);
  } else if (s.aground) {
    s.u = 0; s.lee = 0; s.r = 0;
  } else {
    // Связанные координаты: кориолисовы члены сохраняют инерцию скорости в воде
    s.u += (X / mu + s.lee * s.r) * dt;
    s.lee += (Y / mv - s.u * s.r) * dt;
    s.r += (N / Iz) * dt;
    s.u = clamp(s.u, -2, 8); s.lee = clamp(s.lee, -3, 3); s.r = clamp(s.r, -0.25, 0.25);
    s.hdg = norm(s.hdg + s.r / D2R * dt);
  }

  if (h.man) {
    h.man.t += dt;
    if (Math.abs(wrap(h.man.target - s.hdg)) < 9) {
      if (flag('turned', 900)) report(by('michman'), h.man.kind === 'tack' ? (h.man.clean ? 'Чисто повернули оверштаг!' : 'Повернули оверштаг.') : 'Через фордевинд повернули!');
      h.man = null;
    } else if (h.man.t > 180) {
      report(by('michman'), 'Не прошли носом, кутер увалился назад! Наберём ход и повторим.', 1);
      h.man = null; if (h.mode === 'course') h.course = norm(w.dir + (wrap(w.dir - s.hdg) >= 0 ? -1 : 1) * 85);
    }
  }
  // снос течением: течение Невы гонит воду на вест
  const hd2 = s.hdg * D2R, fx2 = Math.sin(hd2), fz2 = -Math.cos(hd2), sx2 = Math.cos(hd2), sz2 = Math.sin(hd2);
  const cur = s.anchored || s.aground ? 0 : 0.08;
  const vx = fx2 * s.u + sx2 * s.lee - cur, vz = fz2 * s.u + sz2 * s.lee;
  const nx = s.x + vx * dt, nz = s.z + vz * dt;
  if (!s.anchored && !s.aground) {
    if (depth(nx, nz) < 2.6) {
      const hit = Math.hypot(s.u, s.lee), dmg = 2 + hit * 5;
      G.hull.v = clamp(G.hull.v - dmg); s.water = clamp(s.water + hit * 4);
      s.u = 0; s.lee = 0; s.r = 0; s.aground = true; S.groundDmg = dmg;
      S.helm.mode = 'course'; S.helm.course = s.hdg; S.helm.man = null;
      report(by('michman'), 'Сели на мель! Прикажите квартирмейстеру завести верп.', 2); navLog('Сели на мель.');
      SHOALS.forEach(h => { if (dist(s, h) < h.r * 1.3 && !S.marks.includes(h.name)) S.marks.push(h.name); });
      hooks.aground.forEach(f => f());
    } else { s.x = nx; s.z = nz; }
  }
  // счисление: по компасу и лагу, без дрейфа и течения — оттого ошибается; ночью заметно хуже
  if (!s.anchored && !s.aground && s.u > 0.1) {
    S.pos.x += fx2 * s.u * dt; S.pos.z += fz2 * s.u * dt;
    const nv = by('navigator');
    S.err = Math.min(6000, S.err + s.u * dt * (0.015 + (100 - C.eff(nv, 'nav')) * 0.0006) * (1 + darkness() * 0.9));
  } else if (s.anchored && S.port) { S.pos = { x: s.x, z: s.z }; S.err = 0; }
}

// ---------- другие суда ----------
function initTraffic() {
  const u = (model, name, wp, dir, off, k) => ({ model, name, x: ROUTE[wp].x, z: ROUTE[wp].z, hdg: 270, wp, dir, off, k, moored: false });
  const m = (model, name, px, py, hdg) => ({ model, name, ...P(px, py), hdg, moored: true });
  S.traffic = [
    u('chebeck', 'шебека «Минерва»', 1, 1, 400, 0.5), u('dutch', 'голландский купец «Де Хоп»', 14, -1, -500, 0.36),
    u('galliot', 'галиот «Три брата»', 8, 1, -300, 0.33), u('frigate', 'фрегат «Святой Николай»', 19, -1, 600, 0.55),
    m('frigate', 'фрегат на Кронштадтском рейде', 2352, 708, 250), m('hemmema', 'хемма на якоре', 2331, 700, 265),
    m('galliot', 'купеческий галиот', 2342, 718, 200), m('galliot', 'рыбачья лайба', 1772, 894, 40),
    m('dutch', 'купец на Нарвском рейде', 1225, 1388, 150), m('galliot', 'лесной галиот', 1240, 1405, 320)
  ];
}
function moveTraffic(dt) {
  const s = S.ship;
  for (const t of S.traffic) {
    if (t.moored) continue;
    // встречные держатся поблизости: далёкое судно сменяется новым на пути
    if (dist(t, s) > 16000 && Math.random() < dt / 2400) {
      let n = 0; ROUTE.forEach((p, i) => { if (dist(p, s) < dist(ROUTE[n], s)) n = i; });
      const w = clamp(n - t.dir * 2, 0, ROUTE.length - 1);
      if (dist(ROUTE[w], s) > 5000) { t.wp = w; t.x = ROUTE[w].x; t.z = ROUTE[w].z; }
    }
    let wp = ROUTE[t.wp];
    if (dist(t, wp) < 500) { if (t.wp + t.dir < 0 || t.wp + t.dir >= ROUTE.length) t.dir = -t.dir; t.wp += t.dir; wp = ROUTE[t.wp]; }
    let c = bearing(t, { x: wp.x + t.off * 0.4, z: wp.z + t.off * 0.4 });
    if (dist(t, s) < 300) c = norm(bearing(s, t) + 25);
    t.hdg = norm(t.hdg + clamp(wrap(c - t.hdg), -2 * dt, 2 * dt));
    const twa = Math.abs(wrap(S.wind.dir - t.hdg));
    const v = Math.min(4, S.wind.spd * t.k * (twa < 65 ? 0.5 : twa > 155 ? 0.75 : 1));
    t.x += Math.sin(t.hdg * D2R) * v * dt; t.z -= Math.cos(t.hdg * D2R) * v * dt;
  }
}

// сколько полотна поставлено: 1 — грот, стаксель и кливер без рифов
export function canvas() {
  const s = S.ship;
  return Object.keys(SAILS).reduce((a, k) => a + (s.sails[k] ? SAILS[k].area * (k === 'main' ? 1 - 0.27 * s.reefs : 1) : 0), 0) / 270;
}
export const strain = () => (S.wind.spd / 14) ** 2 * canvas(); // выше 1,5 полотно рвётся

// ---------- ход времени ----------
function ship(dt) {
  const s = S.ship, G = S.gear;
  const ready = [];
  for (const j of S.jobs) if ((j.left -= dt) <= 0) ready.push(j);
  if (ready.length) { S.jobs = S.jobs.filter(j => j.left > 0); ready.forEach(j => j.done()); }
  // вода в трюме
  const leak = (100 - G.hull.v) * 0.00002 + (Math.abs(s.heel) > 28 ? 0.004 : 0) + (S.wind.spd > 15 ? 0.0006 : 0);
  const hands = S.pumping ? 0.03 * G.pump.v / 100 : 0;
  s.water = clamp(s.water + (leak - hands) * dt);
  if (s.water > 55 && !S.pumping && flag('autopump', 3600)) { S.pumping = true; report(by('carpenter'), 'Не дождавшись приказа, поставил людей к помпам.', 2); }
  if (S.pumping && s.water < 4) { S.pumping = false; report(by('carpenter'), 'В льяле сухо, помпы оставили.'); }
  if (s.water > 30 && flag('water', 3600)) report(by('carpenter'), `Вода в трюме прибывает, ${Math.round(s.water / 3)} дюймов! Прикажите к помпам.`, 2);
  if (s.water >= 95 || G.hull.v <= 0) hooks.wreck.forEach(f => f());
  // крен и перегрузка
  const over = Math.abs(s.heel);
  if (over > 24 && flag('heel', 1800)) report(by('michman'), `Крен ${Math.round(over)} градусов! ${s.reefs < 2 && s.sails.main ? 'Прикажете взять риф?' : 'Надо убавить парусов!'}`, 2);
  const load = s.anchored || s.aground ? 0 : strain();
  if (load > 1.5 && flag('strain', 3600)) report(by('bosun'), `Паруса трещат, ваше благородие! ${s.reefs < 2 && s.sails.main ? 'Возьмите риф или уберите лишнее.' : 'Уберите лишнее.'}`, 2);
  if ((over > 29 && Math.random() < dt / 600 * (over - 27) / 8) || (load > 1.5 && Math.random() < dt / 3600 * (load - 1.5) * 0.8)) {
    const k = pick(Object.keys(SAILS).filter(k => s.sails[k]));
    if (k) { s.sails[k] = 0; G.sails.v = clamp(G.sails.v - rnd(10, 25)); G.running.v = clamp(G.running.v - rnd(4, 14)); report(by('bosun'), `${cap(SAILS[k].name)} разорвало! Убираем лохмотья.`, 2); navLog(`Шквалом изорван ${SAILS[k].name}.`); }
  }
  const rel = Math.abs(wrap(S.wind.dir - s.hdg));
  if (!s.anchored && s.sails.square && rel < 90 && !busy('sail_square') && flag('sqoff', 900)) { setSail('square', false, true); report(by('bosun'), 'Ветер зашёл круто, брифок полощет — убираем.'); }
  if (!s.anchored && !s.sails.square && s.sails.main && rel > 140 && S.wind.spd < 12 && !S.jobs.length && darkness() < 0.5 && flag('sqhint', 14400)) report(by('bosun'), 'Ветер попутный, ваше благородие. Прикажете поставить брифок с лиселями?', 1);
  if (!s.anchored && !s.aground && s.u > 0.8) {
    const hd = s.hdg * D2R;
    if (depth(s.x + Math.sin(hd) * s.u * 150, s.z - Math.cos(hd) * s.u * 150) < 4 && flag('shoal', 900) && (darkness() < 0.7 || Math.random() < 0.4)) report(by('sailor'), 'Буруны прямо по курсу! Мелко!', 2);
  }
  if (S.fog > 0.5 && !s.anchored && flag('fog', 14400)) report(by('michman'), 'Туман ложится. Прикажете бросать лот и выставить впередсмотрящего?', 1);
  const hour = Math.floor(S.t / 3600);
  if (hour !== S.lastHour) {
    S.lastHour = hour;
    if (!s.anchored) navLog(S.fog > 0.5 ? 'Туман.' : S.rain > 0.3 ? 'Дождь, шквалы.' : '');
    if (hour % 4 === 0) { if (!s.anchored) report(by('michman'), `${bells()}. Смена вахты: на палубу ${['первая', 'вторая', 'третья'][C.watchNow(S.t)]}.`); if (S.captainOn) S.captainOn = 0; }
    // сводка шхипера в шесть утра и в шесть вечера: то, что капитан запрашивал бы сам
    if (hour % 24 === 6 || hour % 24 === 18) {
      const port = S.task ? PORTS.find(p => p.id === S.task.to) : null;
      const parts = [`ветер ${windText()}, ход ${+(s.u * KN).toFixed(1)} узла`];
      if (port) parts.push(`до ${port.name} около ${Math.round(dist(s, port) / MILE)} миль`);
      if (S.task) parts.push(`до срока ${Math.max(0, Math.round((S.task.due - S.t) / 3600))} ч`);
      parts.push(`счисление с ошибкой до ${(S.err / MILE).toFixed(1)} мили`);
      const txt = parts.join(', ') + '.';
      report(by('michman'), txt[0].toUpperCase() + txt.slice(1));
    }
  }
}
export function step(realDt) {
  if (S.over || S.cards.length) return;
  let dt = Math.min(realDt, 0.1) * S.scale;
  const sub = S.scale > 20 ? 0.5 : 0.25;
  while (dt > 1e-9 && !S.cards.length && !S.over) {
    const h = Math.min(sub, dt); dt -= h;
    S.t += h; weather(h); physics(h); moveTraffic(h); ship(h);
    if (S.t - S.lastNeed >= 600) { const d = Math.min(1, (S.t - S.lastNeed) / 3600); S.lastNeed = S.t; hooks.tick.forEach(f => f(d)); }
    if (S.scale === 1 && realDt * 1 < 0) break;
  }
}
