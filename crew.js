// Команда в деле: вахты, формула «умение × бодрость × сухость × хмель», сон, пища, здоровье, настрой
import { ROLES, rnd, pick, clamp, fullName, postName, record } from './people.js';

export const alive = S => S.crew.filter(p => p.hp > 0);
export const fit = p => p.hp > 30 && !(p.sick && p.sick.sev > 1) && !p.over;
export const watchNow = t => Math.floor(t / 14400) % 3;
export const onLeave = (S, p) => !!(S.flags.leaves && S.flags.leaves[p.id] > S.t);
export const onDeck = (S, p) => fit(p) && !onLeave(S, p) && !(S.nurses && S.nurses[p.id]) && (S.allHandsOn || p.watch === watchNow(S.t) || (!S.watchOk && p.vig > 10));

// ---------- роспись вахт ----------
// Устав: каждую треть людей капитан отдаёт под начало офицера или унтера; на вахте нужен рулевой.
export const WATCH_ORD = ['первая', 'вторая', 'третья'];      // «на палубе первая»
export const WATCH_IN = ['первой', 'второй', 'третьей'];       // «в первой вахте»
export const WATCH_MIN = 5;
export const watchAble = (p, S) => fit(p) && !p.sick && !(S && S.flags && onLeave(S, p)) && !(S && S.nurses && S.nurses[p.id]); // выйдет ли на палубу в свою вахту
export const watchChief = p => ROLES[p.role].officer || p.role === 'bosun' || p.role === 'mate';
// Навыки, которые не по должности: подсвечиваются красным на карточке
export function watchWeak(p) {
  const s = p.sk, w = [];
  if (p.role === 'helm' && s.helm < 45) w.push('helm');
  else if (['bosun', 'mate', 'sailmaker'].includes(p.role) && Math.max(s.sails, s.rig) < 45) w.push('sails', 'rig');
  else if (p.role === 'michman' && s.rig < 40) w.push('rig');
  else if (p.role === 'navigator' && s.nav < 45) w.push('nav');
  return w;
}
// Почему человек плохо годится для вахты: болезнь, немощь, несоответствие должности и навыков
export function watchMisfit(p) {
  const why = [], s = p.sk;
  if (p.over) why.push('за бортом');
  else if (p.sick) why.push(`болен${p.sick.sev > 1 ? ' тяжко' : ''}: ${p.sick.kind}`);
  else if (!fit(p)) why.push('не годен к службе');
  if (p.role === 'helm' && s.helm < 45) why.push('квартирмейстер, а руль слаб');
  else if (['bosun', 'mate', 'sailmaker'].includes(p.role) && Math.max(s.sails, s.rig) < 45) why.push(`${postName(p)}, а паруса и такелаж слабы`);
  else if (p.role === 'michman' && s.rig < 40) why.push(`${postName(p)}, а такелаж слаб`);
  else if (p.role === 'navigator' && s.nav < 45) why.push(`${postName(p)}, а навигация слаба`);
  return why;
}
// Состав вахты: старший (офицер или унтер), рулевой (руль ≥ 45) и не меньше пяти годных людей
export function watchEval(members, S) {
  const able = members.filter(p => watchAble(p, S)), chief = able.filter(watchChief), helms = able.filter(p => p.sk.helm >= 45);
  const issues = [];
  if (!chief.length) issues.push({ key: 'chief', text: 'нет офицера или унтера' });
  if (!helms.length) issues.push({ key: 'helm', text: 'некому стоять на руле (нужен навык руля от 45)' });
  if (able.length < WATCH_MIN) issues.push({ key: 'men', text: `мало годных людей: ${able.length} из ${WATCH_MIN}` });
  return { members, able, chief, helms, issues, bad: issues.length > 0 };
}
// ---------- должности в вахте ----------
// Штат вахты как в приказах: начальник, рулевой, вперёдсмотрящий, лотовой, вестовой.
// Распределяется по составу вахты автоматически; кому не хватило людей — должность вакантна.
const SENIORITY = { michman: 0, navigator: 1, bosun: 2, mate: 3 };
const subordinate = p => !ROLES[p.role].officer && p.role !== 'bosun' && p.role !== 'mate'; // на станциях — не начальство
export function watchStations(members, S) {
  const able = members.filter(p => watchAble(p, S));
  const stable = a => [...a].sort((x, y) => x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  const chief = stable(able.filter(watchChief).sort((a, b) => (SENIORITY[a.role] ?? 9) - (SENIORITY[b.role] ?? 9)))[0] || null;
  const used = new Set(chief ? [chief.id] : []);
  const rest = () => able.filter(p => !used.has(p.id));
  const isHelm = p => p.role === 'helm' ? 0 : 1;
  const helm = stable(rest().filter(p => p.sk.helm >= 45).sort((a, b) => isHelm(a) - isHelm(b) || b.sk.helm - a.sk.helm))[0] || null;
  if (helm) used.add(helm.id);
  const bestLead = () => stable(rest().filter(subordinate).sort((a, b) => b.sk.lead - a.sk.lead))[0] || null;
  const lookout = bestLead(); if (lookout) used.add(lookout.id);
  const lot = bestLead(); if (lot) used.add(lot.id);
  const orderly = stable(rest().filter(p => p.role === 'boy').sort((a, b) => a.age - b.age))[0]
    || stable(rest().filter(p => p.role === 'sailor').sort((a, b) => a.age - b.age))[0] || null;
  return { chief, helm, lookout, lot, orderly };
}
// Рулевой и начальник нынешней вахты: на них держатся управление судном и порядок работ
export function watchHelm(S) {
  const cur = watchNow(S.t);
  return S.crew.filter(p => p.watch === cur && watchAble(p, S) && p.sk.helm >= 45).sort((a, b) => b.sk.helm - a.sk.helm)[0] || null;
}
export function watchChiefOn(S) {
  const cur = watchNow(S.t);
  return watchStations(S.crew.filter(p => p.watch === cur), S).chief;
}
export const vigMult = v => v >= 70 ? 1 : v >= 40 ? 0.8 : v >= 15 ? 0.6 : 0.35;
export function eff(p, key) {
  return p.sk[key] * vigMult(p.vig) * (p.dry < 40 ? 0.9 : 1) * (p.hmel > 0.35 ? 0.8 : 1) * (p.hp < 60 ? 0.85 : 1);
}
// Партия на работу: лучшие из наличных; боцман прибавляет до шести; каждый недостающий — минус пятнадцать
export function party(S, key, men, all) { // all — авральная работа: якорь, груз, шлюпка
  const boss = S.crew.find(p => p.role === 'bosun' && onDeck(S, p));
  const pool = S.crew.filter(p => (all ? fit(p) && !onLeave(S, p) : onDeck(S, p)) && !ROLES[p.role].officer && p.role !== 'bosun');
  pool.sort((a, b) => eff(b, key) - eff(a, key));
  const team = pool.slice(0, men);
  const bonus = boss ? Math.min(6, eff(boss, 'rig') / 10) : 0;
  const avg = team.length ? team.reduce((a, p) => a + eff(p, key), 0) / team.length : 0;
  // начальник вахты на палубе подгоняет работу; без него руки опускаются
  const chief = watchChiefOn(S);
  const chiefHere = !!chief && (all ? fit(chief) && !onLeave(S, chief) : onDeck(S, chief));
  const order = chiefHere ? 2 + eff(chief, 'lead') / 25 : -2;
  // ссорящиеся в одной партии работе не помогают, друзья работают заодно, приятели — чуть спорее
  let feud = 0;
  for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) {
    const v = team[i].rel[team[j].id];
    feud += v < 0 ? -4 : v > 0 ? 2 : v === 0 ? 1 : 0;
  }
  return { team, boss, score: avg + bonus + order + (S.captainOn ? 5 : 0) - 15 * (men - team.length) + Math.max(-12, Math.min(8, feud)), missing: men - team.length };
}
export function attempt(S, key, men, diff, all) {
  const c = party(S, key, men, all);
  const margin = men ? c.score - diff + rnd(-5, 5) : 20;
  const grade = margin >= 10 ? 'clean' : margin >= 0 ? 'slow' : margin >= -15 ? 'fail' : 'bad';
  for (const p of c.team) p.vig = clamp(p.vig - 2);
  return { ...c, margin, grade };
}
export const weakest = (team, key) => [...team].sort((a, b) => eff(a, key) - eff(b, key))[0];
export const learn = (S, team, key, k = 1) => {
  const master = Math.max(0, ...S.crew.filter(p => fit(p)).map(p => p.sk[key]));
  for (const p of team) if (p.sk[key] < master - 5 && Math.random() < 0.25 * k) p.sk[key] = Math.min(95, p.sk[key] + 1);
};
export const reveal = (p, k) => { if (p && !p.known.includes(k)) p.known.push(k); };
// Совместная чистая работа сближает: враги мирятся, добрые приятели становятся друзьями
export function bond(team) {
  for (let i = 0; i < team.length; i++) for (let j = i + 1; j < team.length; j++) {
    const a = team[i], b = team[j], v = a.rel[b.id];
    if (v === undefined && Math.random() < 0.12) a.rel[b.id] = b.rel[a.id] = 1;
    else if (v < 0 && Math.random() < 0.1) a.rel[b.id] = b.rel[a.id] = 0;
  }
}

export const sailors = S => alive(S).filter(p => !ROLES[p.role].officer);
export const mood = S => { const a = sailors(S); return a.length ? a.reduce((s, p) => s + p.mood, 0) / a.length : 50; };
export const moodWord = m => m >= 70 ? 'бодрый' : m >= 55 ? 'ровный' : m >= 40 ? 'ворчат' : m >= 28 ? 'работают спустя рукава' : m >= 15 ? 'готовы жаловаться' : 'на грани отказа';
export const stage = m => m >= 55 ? 0 : m >= 40 ? 1 : m >= 28 ? 2 : m >= 15 ? 3 : 4;
export function cheer(S, d, who) { for (const p of who || sailors(S)) p.mood = clamp(p.mood + d); }
export function trust(S, d, f = 0, g = 0, who) { for (const p of who || sailors(S)) { p.trust = clamp(p.trust + d); p.fear = clamp(p.fear + f); p.grudge = clamp(p.grudge + g); } }
export const elder = (S, artel) => sailors(S).filter(p => p.artel === artel).sort((a, b) => b.t.weight - a.t.weight)[0];
export const doctor = S => alive(S).filter(fit).sort((a, b) => b.sk.cook - a.sk.cook)[0];

// раз в 10 игровых минут
export function needs(S, h, env) {
  const { night, wave, anchored, calm } = env;
  const cur = watchNow(S.t);
  // есть ли в вахте начальник: при нём служба идёт спорее, без него люди выдыхаются
  const chiefOk = [0, 1, 2].map(w => !!watchStations(alive(S).filter(p => p.watch === w), S).chief);
  for (const p of alive(S)) {
    const nursing = !!(S.nurses && S.nurses[p.id]) && S.crew.some(c => c.id === S.nurses[p.id] && c.sick);
    const up = !p.sick && !onLeave(S, p) && !nursing && (S.allHandsOn || p.watch === cur || !S.watchOk);
    const work = (S.allHandsOn ? 6 : anchored && calm ? 1 : night ? 4 : 3) * (chiefOk[p.watch] ? 0.95 : 1.15);
    p.vig = clamp(p.vig + (up ? -work * (S.watchOk ? 1 : 0.7) : (wave > 1.3 ? 5 : 9)) * h);
    const wet = up ? (S.rain * 14 + Math.max(0, wave - 0.6) * 7 + (night ? 1.5 : 0) + (env.cold ? 1.5 : 0)) * (S.tulup ? 0.4 : 1) : -14;
    p.dry = clamp(p.dry - (wet || (up ? -2 : -14)) * h);
    p.food = clamp(p.food - 3.2 * h);
    p.hmel = Math.max(0, p.hmel - 0.12 * h);
    p.fear = clamp(p.fear - 0.08 * h); p.grudge = clamp(p.grudge - 0.05 * h);
    if (!p.sick && p.dry < 30 && Math.random() < 0.006 * h * (env.cold ? 2 : 1)) { p.sick = { kind: 'горячка', sev: Math.random() < 0.3 ? 2 : 1, since: S.t, news: true }; record(p, S.t, 'Слёг: горячка.'); }
    if (p.sick) {
      // сиделка у больного: скорее на ноги, но сиделка снята с работ (S.nurses: id сиделки -> за кем смотрит)
      const hasNurse = Object.entries(S.nurses || {}).some(([nid, sid]) => sid === p.id && S.crew.some(c => c.id === nid && c.hp > 0 && fit(c)));
      const nurse = hasNurse ? 0.3 : 0;
      const care = Math.min(0.9, (doctor(S)?.sk.cook || 20) / 100) + nurse, warm = p.dry > 50 ? 1 : 0.3;
      if (p.sick.sev > 1) p.hp = clamp(p.hp - (1.1 - care - (p.treated ? 0.35 : 0) - warm * 0.2) * h);
      if (p.hp <= 0) continue; // умер: выздороветь уже не может, оформит events.js
      if (Math.random() < h * (0.012 + care * 0.03 + (p.treated ? 0.02 : 0)) * warm) {
        if (p.sick.sev > 1) p.sick.sev = 1;
        else {
          record(p, S.t, `Оправился (${p.sick.kind}).`);
          p.sick = null; p.treated = false;
          // больной встал — сиделка возвращается на вахту
          for (const [nid, sid] of Object.entries(S.nurses || {})) if (sid === p.id) {
            delete S.nurses[nid];
            const n = S.crew.find(c => c.id === nid);
            if (n && n.hp > 0) { record(n, S.t, `Снят с сиделки: ${p.last} оправился.`); }
          }
        }
      }
    } else if (!up && p.food > 40) p.hp = clamp(p.hp + 0.8 * h);
    if (p.hp < 100 && !p.sick) p.hp = clamp(p.hp + 0.15 * h);
    // настрой
    const rel = Object.entries(p.rel).reduce((a, [id, v]) => { const q = S.crew.find(c => c.id === id); return a + (q ? (v === 0 ? 0.4 : v * (q.artel === p.artel ? 4 : 1.5)) : 0); }, 0);
    const goal = clamp(58 + (p.food - 60) * 0.3 + (p.vig - 60) * 0.3 + (p.dry - 65) * 0.2 + (p.trust - 50) * 0.5 - p.grudge * 0.35 + rel + (anchored ? 2 : 4));
    p.mood = clamp(p.mood + (goal - p.mood) * Math.min(1, 0.07 * h));
  }
}
export function injure(S, p, severe) {
  if (!p) return null;
  p.hp = clamp(p.hp - rnd(severe ? 30 : 12, severe ? 55 : 30), 5);
  p.sick = { kind: pick(severe ? ['сорвал спину','упал с реи и расшибся','раздробил руку блоком'] : ['расшиб руку о блок','сорвал спину','зашиб ногу']), sev: severe ? 2 : 1, since: S.t };
  record(p, S.t, `Травма: ${p.sick.kind}.`);
  return `${fullName(p)} ${p.sick.kind}`;
}
