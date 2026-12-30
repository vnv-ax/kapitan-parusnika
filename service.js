// Служба: припасы по норме, узлы судна, предписания, деньги, репутация, люди в гавани
import * as G from './sim.js';
import * as C from './crew.js';
import { PORTS, depth } from './world.js';
import { ROLES, makePerson, fullName, postName, knit, knitOne, suggestWatches, rnd, irnd, pick, clamp, DEEDS, record } from './people.js';

const S = () => G.S;
export const PUD = 16.38, FUNT = 0.4095, VEDRO = 12.3, CHARKA = 0.123;
// на человека в морской месяц (28 дней), кг или литры — по уставу 1720 г.
export const NORM = {
  suh: { n: 'сухари', v: 18.45 }, pea: { n: 'горох', v: 4.1 }, grech: { n: 'крупа гречневая', v: 2.05 }, oat: { n: 'крупа овсяная', v: 4.1 },
  beef: { n: 'солонина говяжья', v: 2.05 }, pork: { n: 'солонина свиная', v: 2.05 }, fish: { n: 'рыба сушёная', v: 1.64 }, butter: { n: 'масло коровье', v: 2.46 },
  beer: { n: 'пиво', v: 86.1, liq: true }, vodka: { n: 'вино хлебное', v: 1.968, liq: true }, vinegar: { n: 'уксус', v: 0.77, liq: true }, salt: { n: 'соль', v: 0.614 }, water: { n: 'вода', v: 56, liq: true }
};
export function amount(k, v) {
  if (NORM[k].liq) return k === 'vodka' ? `${Math.round(v / CHARKA)} чарок` : k === 'vinegar' ? `${v.toFixed(1)} л` : `${(v / VEDRO).toFixed(1)} ведра`;
  const p = Math.floor(v / PUD), f = Math.round((v - p * PUD) / FUNT);
  return p ? `${p} пуд. ${f} ф.` : `${f} ф.`;
}
export const daysLeft = () => { const n = C.alive(S()).length || 1; return Math.min(...['suh', 'beef', 'oat', 'water'].map(k => S().stores[k] / (NORM[k].v / 28 * n * (k === 'beef' || k === 'oat' ? 1 : 1)))); };

export const REP = { srok: 'сроки', imush: 'сбережение казённого имущества', order: 'порядок в команде' };
export function rep(k, d) { S().rep[k] = clamp(S().rep[k] + d); }
export const repSum = () => (S().rep.srok + S().rep.imush + S().rep.order) / 3;
export const repWord = v => v >= 72 ? 'отменное' : v >= 58 ? 'доброе' : v >= 42 ? 'посредственное' : v >= 28 ? 'худое' : 'весьма дурное';
export const authWord = v => v >= 75 ? 'непререкаемый' : v >= 55 ? 'твёрдый' : v >= 40 ? 'шаткий' : v >= 25 ? 'низкий' : 'ничтожный';

export function init() {
  const s = S();
  s.auth = G.AUTH_START; s.authLog = []; s.rep = { srok: 50, imush: 50, order: 50 }; s.purse = 40; s.requests = []; s.incidents = []; s.losses = [];
  s.stores = {}; s.book = {}; for (const k in NORM) s.stores[k] = s.book[k] = NORM[k].v * C.alive(s).length * (k === 'water' ? 0.7 : 1);
  s.mat = { hemp: 120, canvas: 80, wood: 40 }; s.mats0 = { hemp: 120, canvas: 80, wood: 40 };
  s.visits = { [s.port]: s.t }; s.rot = 0; s.nextPay = G.timeOf(6, 1); s.lastMeal = 0; s.charkaDay = 0; s.promise = null; s.defer = null;
  makeOffers(); makeRecruits(); weight();
}
function weight() {
  const s = S(); let m = 12000; // пушечки, канаты, балласт сверх корпуса
  for (const k in s.stores) m += s.stores[k];
  if (s.task?.loaded) m += s.task.mass * 1000;
  s.ship.load = m;
}

// ---------- пища ----------
const DISH = [['мясо с овсяной кашей', 'мясо с овсяной кашей'], ['гречневая каша', 'варёный горох'], ['мясо с овсяной кашей', 'мясо с овсяной кашей'], ['гречневая каша', 'варёный горох'], ['мясо с овсяной кашей', 'мясо с овсяной кашей'], ['рыба с горохом', 'гречневая каша'], ['мясо с овсяной кашей', 'мясо с овсяной кашей']];
export const dishToday = evening => DISH[G.dateOf().getUTCDay()][evening ? 1 : 0];
export function meal(evening, ordered) {
  const s = S(), n = C.alive(s).length;
  const rough = G.waveHeight() > 1.5;
  let short = 0;
  for (const k in NORM) {
    if (k === 'vodka' || k === 'water') continue;
    const q = NORM[k].v / 28 / 2 * n;
    if (k !== 'beer' && s.stores[k] < q) short++;
    s.stores[k] = Math.max(0, s.stores[k] - q); s.book[k] = Math.max(0, s.book[k] - q);
  }
  s.stores.water = Math.max(0, s.stores.water - n); s.book.water = Math.max(0, s.book.water - n);
  const charka = evening && s.stores.vodka > CHARKA * n * 0.5 && G.dateOf().getUTCDate() % 2 === 0;
  if (charka) { s.stores.vodka = Math.max(0, s.stores.vodka - CHARKA * n); s.book.vodka -= CHARKA * n; }
  const cook = s.crew.find(p => p.role === 'cook' && C.fit(p)), art = cook ? cook.sk.cook : 25;
  for (const p of C.alive(s)) {
    p.food = clamp(p.food + (short > 3 ? 10 : rough ? 25 : 38));
    if (!rough) p.dry = clamp(p.dry + 6);
    p.mood = clamp(p.mood + (rough ? -1 : (art - 40) / 30) + (charka ? 2 : 0) - (s.stores.beer < 5 ? 1.5 : 0) - (short ? 2 : 0));
    if (charka) p.hmel = Math.min(1, p.hmel + 0.2);
  }
  if (s.rot > 0 && Math.random() < 0.3) { const p = pick(C.alive(s).filter(C.fit)); if (p) { p.sick = { kind: 'отравился гнильём', sev: 1, since: s.t, news: true }; p.hp = clamp(p.hp - 15, 5); record(p, s.t, `Слёг: ${p.sick.kind}.`); } s.rot--; }
  if (ordered || rough) G.report(G.by('cook'), rough ? 'Волна, котла не развести: роздал сухари всухомятку.' : `Готово: ${dishToday(evening)}.`);
  if (short && G.flag('short', 86400)) { G.report(G.by('michman'), 'Припасы на исходе, ваше благородие, людей кормим впроголодь.', 2); rep('order', -3); }
  weight();
}
export function dinner() {
  if (!G.flag('dinner', 4 * 3600)) return G.report(G.by('cook'), 'Недавно кормили, котёл ещё не остыл.');
  G.work({ id: 'meal', label: 'Варим пищу', key: 'cook', men: 1, diff: G.waveHeight() > 1.5 ? 60 : 10, time: 1800, role: 'cook', retry: true, ok: () => meal(true, true) });
  G.report(G.by('cook'), 'Есть развести огонь под котлом!');
}
export function vodka() {
  const s = S(), n = C.alive(s).length;
  if (s.stores.vodka < CHARKA * n) return G.report(G.by('michman'), 'Вина в бочке не осталось.');
  if (!G.flag('vodka', 8 * 3600)) return G.report(G.by('michman'), 'Чарку уже давали, ваше благородие. Не будем баловать.');
  s.stores.vodka -= CHARKA * n; s.book.vodka -= CHARKA * n;
  for (const p of C.alive(s)) { p.hmel = Math.min(1, p.hmel + 0.3); p.mood = clamp(p.mood + 8); p.dry = clamp(p.dry + 5); }
  G.report(G.by('michman'), 'Команда благодарит за чарку! «Рады стараться!»');
}
export function captainDrinks() {
  G.auth(S().flags.drank && S().t - S().flags.drank < 6 * 3600 ? -8 : -2, 'капитан пил вино');
  S().flags.drank = S().t;
  G.report('Вестовой', 'Подаю, ваше благородие… (на шканцах это заметили).');
}
export function buy(what) {
  const s = S();
  if (!s.port) return G.report(G.by('michman'), 'Купить можно только в гавани.');
  const item = { tulup: [22, 'тулупы для всей команды'], bread: [2, 'свежий хлеб'], meds: [3, 'сбитень, малину и уксус для хворых'] }[what];
  if (what === 'tulup' && s.tulup) return G.report(G.by('michman'), 'Тулупы уже на борту.');
  if (what === 'bread' && s.breadAt && s.t - s.breadAt < 86400) return G.report(G.by('michman'), 'Свежий хлеб уже брали нынче, ваше благородие.');
  if (s.purse < item[0]) return G.report('Вестовой', `В вашей шкатулке всего ${s.purse.toFixed(0)} руб., а надо ${item[0]}.`);
  s.purse -= item[0];
  if (what === 'tulup') { s.tulup = true; C.trust(s, 6, 0, -3); }
  if (what === 'bread') { s.breadAt = s.t; C.cheer(s, 9, C.alive(s)); C.trust(s, 2); C.alive(s).forEach(p => p.food = 100); }
  if (what === 'meds') C.alive(s).filter(p => p.sick).forEach(p => { p.treated = true; p.hp = clamp(p.hp + 10); });
  G.report(G.by('michman'), `Куплено на ваши деньги: ${item[1]} (${item[0]} руб.). Люди это запомнят.`, 1);
  G.journal(`На собственные деньги командира куплено: ${item[1]}.`);
}

// ---------- припасы ----------
export function replenish() {
  const s = S();
  if (!s.port) return G.report(G.by('michman'), 'До гавани пополняться нечем.');
  if (s.port !== 'kron') {
    G.work({ id: 'stores', label: 'Берём воду и хлеб на берегу', key: 'boat', men: 4, diff: 20, time: 3 * 3600, role: 'helm', ok: () => { const n = C.alive(s).length; for (const k of ['water', 'suh']) { s.stores[k] = s.book[k] = Math.max(s.stores[k], NORM[k].v / 2 * n); } weight(); G.report(G.by('michman'), 'Приняли воду и сухари. Прочее — только из кронштадтских магазинов.', 1); } });
    return G.report(G.by('michman'), 'Отправляю шлюпку на берег.');
  }
  if (G.busy('stores') || S().cards.length) return G.report(G.by('michman'), 'Уже принимаем, ваше благородие!');
  G.work({ id: 'stores', label: 'Принимаем припасы из магазинов', key: 'letters', men: 0, diff: 0, time: 4 * 3600, role: 'michman', retry: true,
    ok: () => {
      const n = C.alive(s).length;
      for (const k in NORM) { s.stores[k] = s.book[k] = Math.max(s.stores[k], NORM[k].v * n * (k === 'water' ? 0.7 : 1)); }
      for (const k in s.mat) s.mat[k] = Math.max(s.mat[k], s.mats0[k]);
      s.rot = 0; weight();
      G.report(G.by('michman'), `Приняли на месяц по уставу: сухарей ${amount('suh', s.stores.suh)}, солонины ${amount('beef', s.stores.beef + s.stores.pork)}, пива ${amount('beer', s.stores.beer)}.`, 1);
      G.journal('Приняли провизию и шхиперские припасы.');
      if (Math.random() < 0.3) G.card('rot');
      else if (Math.random() < 0.35) G.card('beer');
    } });
  G.report(G.by('michman'), 'Отправляю шлюпку к комиссару за припасами.');
}

// ---------- узлы судна ----------
export const PARTS = { hull: 'корпус', spars: 'рангоут', standing: 'стоячий такелаж', running: 'бегучий такелаж', sails: 'паруса', anchors: 'якоря и канаты', pump: 'помпа', boat: 'шлюпка' };
export const partWord = v => v > 80 ? 'исправен' : v > 60 ? 'потёрт' : v > 40 ? 'ветх' : v > 20 ? 'опасен' : 'негоден';
const FIX = { hull: ['carpenter', 'wood', 'wood'], spars: ['carpenter', 'wood', 'wood'], standing: ['bosun', 'rig', 'hemp'], running: ['bosun', 'rig', 'hemp'], sails: ['sailmaker', 'sails', 'canvas'], anchors: ['bosun', 'rig', 'hemp'], pump: ['carpenter', 'wood', 'wood'], boat: ['carpenter', 'wood', 'wood'] };
export function inspect(parts, who, quiet) {
  const s = S(), p = who || G.by('bosun'), skill = Math.max(p.sk.rig, p.sk.wood);
  const bad = [];
  for (const k of parts) {
    const g = s.gear[k], e = (100 - skill) * 0.2;
    g.k = clamp(g.v + rnd(-e, e)); g.at = s.t;
    if (g.k < 60) bad.push(`${PARTS[k]} ${partWord(g.k)}`);
  }
  if (!quiet || bad.length) G.report(p, bad.length ? `Осмотрел: ${bad.join(', ')}.` : 'Осмотрел: всё в исправности.', bad.length && quiet ? 1 : 0);
}
export const inspectRig = () => inspect(['spars', 'standing', 'running', 'sails', 'anchors'], G.by('bosun'));
export const inspectHull = () => inspect(['hull', 'pump', 'boat'], G.by('carpenter'));
export function repair(k) {
  const s = S(), [role, key, mat] = FIX[k], g = s.gear[k];
  if (g.v > 92) return G.report(G.by(role), 'Чинить нечего, всё исправно.');
  if (s.mat[mat] < 10) return G.report(G.by(role), 'Нет материала, надо пополнить в гавани.', 1);
  const who = G.by(role);
  G.work({ id: 'rep_' + k, label: `Чиним: ${PARTS[k]}`, key, men: 2, diff: 25 + (s.port ? 0 : G.waveHeight() * 8), time: 3 * 3600, role,
    ok: () => { const gain = 10 + C.eff(who, key) * 0.3; g.v = Math.min(s.port ? 95 : 85, g.v + gain); g.k = g.v; g.at = s.t; s.mat[mat] -= 10; G.report(who, `Починка окончена: ${PARTS[k]} теперь ${partWord(g.v)}.`, 1); } });
  G.report(who, 'Есть, принимаюсь за дело.');
}
export function request(k) {
  const s = S();
  if (s.port !== 'kron') return G.report(G.by('michman'), 'Прошения в контору подают в Кронштадте.');
  if (s.requests.some(r => r.k === k)) return G.report(G.by('michman'), 'Прошение уже подано, ждём ответа.');
  s.requests.push({ k, due: s.t + rnd(1, 4) * 86400 });
  G.report(G.by('clerk'), `Прошение о замене (${PARTS[k]}) отнесено в контору. Ответят не сразу.`, 1);
  G.journal(`Подано прошение в контору: заменить ${PARTS[k]}.`);
}
function wear(h) {
  const s = S(), sea = !s.ship.anchored, w = S().wind.spd, g = s.gear;
  const gale = sea && w > 11 ? (w - 11) * 0.06 : 0;
  const c = G.canvas(), press = 0.4 + 0.6 * c; // чем больше полотна в шторм, тем сильнее износ
  g.standing.v = clamp(g.standing.v - (0.012 + (sea ? 0.01 : 0) + gale * 0.6 * press) * h);
  g.running.v = clamp(g.running.v - (0.01 + (sea ? 0.025 : 0) + gale * press) * h);
  g.sails.v = clamp(g.sails.v - ((sea ? 0.015 : 0.003) + gale * 0.8 * c * c + s.rain * 0.01) * h);
  g.spars.v = clamp(g.spars.v - (0.003 + gale * 0.3 * press) * h);
  g.hull.v = clamp(g.hull.v - (0.004 + (sea ? 0.006 : 0)) * h);
  g.pump.v = clamp(g.pump.v - (s.pumping ? 0.25 : 0.003) * h);
  g.anchors.v = clamp(g.anchors.v - (s.ship.anchored && w > 11 ? 0.1 : 0.003) * h);
  g.boat.v = clamp(g.boat.v - 0.005 * h);
  // отказ ветхой снасти
  if (sea && w > 8) {
    if (g.running.v < 45 && Math.random() < h * (45 - g.running.v) / 200) { const k = pick(Object.keys(G.SAILS).filter(k => s.ship.sails[k])); if (k) { s.ship.sails[k] = 0; g.running.v = clamp(g.running.v - 6); G.report(G.by('bosun'), `Лопнул фал, ${G.SAILS[k].name} слетел! Ветхая снасть.`, 2); G.navLog('Лопнул фал.'); } }
    if (g.standing.v < 35 && Math.random() < h * (35 - g.standing.v) / 300) { g.spars.v = clamp(g.spars.v - 30); G.report(G.by('bosun'), 'Лопнула ванта! Мачта заходила, убавьте парусов!', 2); G.navLog('Лопнула ванта.'); }
    if (g.hull.v < 55 && Math.random() < h * (55 - g.hull.v) / 300) { s.ship.water = clamp(s.ship.water + 12); G.report(G.by('carpenter'), 'Открылась течь, паз разошёлся.', 2); }
  }
}

// ---------- предписания ----------
const CARGO = [
  { kind: 'mail', t: 'казённые пакеты под сургучными печатями', mass: 0.05, days: 1.9 },
  { kind: 'mail', t: 'почту и «Санктпетербургские ведомости»', mass: 0.3, days: 2.8 },
  { kind: 'cargo', t: '40 кулей ржаной муки', mass: 6, days: 5, dry: true },
  { kind: 'cargo', t: '25 бочек солонины', mass: 8, days: 6 },
  { kind: 'cargo', t: 'ящики со стеклом и посудой', mass: 3, days: 5, fragile: true },
  { kind: 'cargo', t: 'бухты пенькового каната', mass: 7, days: 6 },
  { kind: 'cargo', t: 'якоря и скобяное железо', mass: 14, days: 7 }
];
export function makeOffers() {
  const s = S(), here = s.port || 'kron', dests = PORTS.filter(p => p.id !== here), sum = repSum();
  const list = [0, 1, 2].map(i => {
    const c = i === 0 ? CARGO[irnd(0, 1)] : pick(CARGO.slice(2));
    if (i === 0 && sum < 35) return null; // пакеты дурному командиру не доверяют
    const to = i === 0 ? (here === 'narva' ? PORTS[0] : PORTS[2]) : pick(dests);
    const km = Math.hypot(to.x - PORTS.find(p => p.id === here).x, to.z - PORTS.find(p => p.id === here).z) / 1000;
    const hours = Math.round(c.days * 24 * (0.4 + km / 150) * (sum > 65 ? 1.1 : 1));
    const passengers = i === 0 && Math.random() < 0.55 ? { n: irnd(1, 3), who: pick(['чиновника Адмиралтейств-коллегии', 'асессора с семейством', 'пехотного капитана с денщиком', 'иноземного мастера']), fee: irnd(3, 7) } : null;
    return { ...c, from: here, to: to.id, toName: to.name, hours, passengers };
  }).filter(Boolean);
  s.offers = list;
}
export function acceptTask(i, noPass) {
  const s = S();
  if (!s.port) return G.report(G.by('michman'), 'Предписания выдают только в гавани.');
  if (s.task) return G.report(G.by('michman'), 'Сперва исполним принятое предписание.');
  const o = s.offers[i]; if (!o) return;
  s.task = { ...o, due: s.t + o.hours * 3600, wet: 0, broke: 0, loaded: false };
  s.offers = [];
  if (o.passengers) {
    if (noPass) { s.task.passengers = null; rep('order', -6); G.report(G.by('clerk'), 'В конторе недовольны: пассажиров вы не взяли, о том записали.', 1); G.journal('Отказался принять казённых пассажиров.'); }
  }
  G.report(G.by('michman'), `Принято: доставить ${o.t} — ${o.toName}${s.task.passengers ? `, с ними ${o.passengers.who}` : ''}. Срок ${o.hours} часов. Прикажите грузить.`, 1);
  G.journal(`Получено предписание: доставить ${o.t}, ${o.toName}.`);
}
export function loadCargo() {
  const s = S(), t = s.task;
  if (!s.port) return G.report(G.by('michman'), 'В море грузить неоткуда.');
  if (!t) return G.report(G.by('michman'), 'Предписания нет, грузить нечего. Сперва примите предписание.');
  if (t.loaded) return G.report(G.by('michman'), 'Груз уже в трюме.');
  if (G.busy('load')) {
    const j = s.jobs.find(j => j.id === 'load');
    return G.report(G.by('michman'), `Груз уже грузим, до конца примерно ${j ? Math.max(1, Math.round(j.left / 60)) : '?'} мин.`);
  }
  G.work({ id: 'load', label: 'Грузим', all: true, key: 'boat', men: 6, diff: 15 + S().wind.spd, time: 1800 + t.mass * 600, role: 'michman',
    ok: () => { t.loaded = true; weight(); G.report(G.by('michman'), 'Груз принят и уложен, люки задраены.' + (t.passengers ? ' Пассажиры на борту.' : ''), 1); G.journal('Приняли груз.'); if (Math.random() < 0.25 && !t.extraAsked) { t.extraAsked = true; G.card('unlisted'); } } });
  G.report(G.by('michman'), 'Есть принять груз! Тали на гик!');
}
export function askDelay() {
  const s = S(), t = s.task;
  if (!t) return G.report(G.by('michman'), 'Отсрочивать нечего.');
  if (t.asked) return G.report(G.by('clerk'), 'Вторую отсрочку просить не велено.');
  if (!s.port) return G.report(G.by('clerk'), 'Прошение об отсрочке можно подать только в гавани.');
  t.asked = true; s.defer = { due: s.t + rnd(2, 8) * 3600 };
  G.report(G.by('clerk'), 'Подал прошение об отсрочке. Ждём ответа конторы.', 1);
}
export function deliver() {
  const s = S(), t = s.task;
  if (!t || !t.loaded) return G.report(G.by('michman'), 'Сдавать нечего.');
  if (s.port !== t.to) return G.report(G.by('michman'), `Груз назначен в пункт «${t.toName}», мы не там.`);
  if (G.busy('unload')) {
    const j = s.jobs.find(j => j.id === 'unload');
    return G.report(G.by('michman'), `Груз уже сдаём, до конца примерно ${j ? Math.max(1, Math.round(j.left / 60)) : '?'} мин.`);
  }
  G.work({ id: 'unload', label: 'Сдаём груз', all: true, key: 'boat', men: 6, diff: 15 + s.wind.spd, time: 1500 + t.mass * 500, role: 'michman',
    ok: () => {
      const late = s.t > t.due, notes = [];
      if (late) { const d = (s.t - t.due) / 3600; rep('srok', -6 - Math.min(14, d / 4)); notes.push('с опозданием'); }
      else { rep('srok', 8); G.auth(3, 'предписание исполнено в срок'); }
      if ((t.dry && t.wet > 25) || (t.fragile && t.broke > 25)) { rep('imush', -10); const fine = Math.min(s.purse, 8); s.purse -= fine; notes.push(`груз попорчен, вычтено ${fine} руб.`); }
      else rep('imush', 4);
      if (t.passengers) { s.purse += t.passengers.fee; G.report('Вестовой', `Пассажиры заплатили ${t.passengers.fee} руб.`); }
      if (t.unlisted) { s.purse += t.unlisted; if (Math.random() < 0.3) { rep('order', -15); rep('imush', -8); notes.push('обнаружены неучтённые пассажиры'); } }
      s.done++; s.task = null; weight();
      G.report('С берега', notes.length ? `Приняли, но с замечаниями: ${notes.join(', ')}.` : 'Комендант доволен: всё в срок и в целости.', 1);
      G.journal(notes.length ? `Груз сдан (${notes.join(', ')}).` : 'Груз сдан исправно.');
      C.cheer(s, notes.length ? -3 : 6);
      makeOffers();
    } });
  G.report(G.by('michman'), 'Есть сдавать! Шлюпку к борту!');
}

// ---------- люди в гавани ----------
export function makeRecruits() {
  const roles = ['sailor', 'sailor', 'sailor', 'cadet', pick(['michman', 'navigator']), pick(['bosun', 'mate', 'helm', 'carpenter', 'sailmaker', 'cook'])];
  const used = new Set(S().crew.map(p => p.last));
  S().recruits = roles.map(r => makePerson(r, repSum() > 65 ? 1 : 0, used));
}
export function hire(i) {
  const s = S();
  if (!s.port) return G.report(G.by('michman'), 'Нанимать можно только в гавани.');
  const p = s.recruits[i]; if (!p) return;
  if (C.alive(s).filter(c => c.role === p.role).length >= ROLES[p.role].max) return G.report(G.by('michman'), `Место занято (${ROLES[p.role].post}). Сперва кого-нибудь спишите.`);
  if (s.crew.length >= s.complement) return G.report(G.by('michman'), 'В кубрике нет места.');
  p.artel = 1 + Math.floor(Math.random() * 3); p.watch = irnd(0, 2);
  s.recruits.splice(i, 1); s.crew.push(p); s.watchOk = false;
  knitOne(p, s.crew);
  record(p, s.t, 'Зачислен на кутер «Ластка».');
  G.report(p, `${fullName(p)} прибыл для прохождения службы! Роспись вахт надобно утвердить заново.`, 1);
  G.journal(`Зачислен: ${postName(p)} ${fullName(p)}.`);
}
export function remove(p) {
  const s = S();
  // выбывший не должен оставлять после себя «вечную сиделку» или числиться за больным
  if (s.nurses) {
    delete s.nurses[p.id];
    for (const [nid, sid] of Object.entries(s.nurses)) if (sid === p.id) {
      delete s.nurses[nid];
      const n = s.crew.find(c => c.id === nid);
      if (n) record(n, s.t, `Снят с сиделки: ${p.last} выбыл.`);
    }
  }
  s.crew = s.crew.filter(c => c !== p);
}
export function dismiss(id) {
  const s = S();
  if (!s.port) return G.report(G.by('michman'), 'Списать на берег можно только в гавани.');
  if (s.crew.length <= 10) return G.report(G.by('michman'), 'Без людей кутер не уведём, ваше благородие.');
  const p = s.crew.find(p => p.id === id); if (!p) return;
  G.hooks.dismiss?.forEach(f => f(p));
  remove(p);
  if (p.t.weight > 60) C.trust(s, -4, 0, 5); 
  G.report(G.by('michman'), `${fullName(p)} списан на берег.`, 1);
  G.journal(`Списан на берег ${postName(p)} ${fullName(p)}.`);
}
// заслуги: сколько чистых работ в деле (для производства); счётчик растёт в sim.js work()
export const MERIT = { sailor1: 3, mate: 4, helmMate: 5, bosun: 6 };
export const merits = p => p.merits ?? (p.record || []).filter(r => r.text.startsWith('Работал чисто')).length;
export function promotable(p) {
  if (p.role === 'sailor') {
    if (p.rank === 2) return (p.sk.sails + p.sk.helm) / 2 >= 45 && merits(p) >= MERIT.sailor1 ? 'Произвести в матросы 1-й статьи' : null;
    if (p.sk.helm >= 60 && C.alive(S()).filter(c => c.role === 'helm').length < 3) return 'Произвести в квартирмейстеры';
    return C.alive(S()).filter(c => c.role === 'mate').length < 2 && merits(p) >= MERIT.mate ? 'Произвести в боцманматы' : null;
  }
  if (p.role === 'mate') return C.alive(S()).some(c => c.role === 'bosun') || merits(p) < MERIT.bosun ? null : 'Произвести в боцмана';
  if (p.role === 'helm') return C.alive(S()).filter(c => c.role === 'mate').length < 2 && merits(p) >= MERIT.helmMate ? 'Произвести в боцманматы' : null;
  return null;
}
// чего не хватает до следующего чина — для личного дела
export function promoteHint(p) {
  const s = S(), m = merits(p), cl = C.alive(s);
  if (p.role === 'sailor' && p.rank === 2) {
    const need = [];
    if ((p.sk.sails + p.sk.helm) / 2 < 45) need.push('паруса и руль ещё слабы');
    if (m < MERIT.sailor1) need.push(`чистых работ ${m} из ${MERIT.sailor1}`);
    return need.length ? `До 1-й статьи: ${need.join(', ')}.` : 'Достоин производства в матросы 1-й статьи.';
  }
  if (p.role === 'sailor') {
    const helmVac = cl.filter(c => c.role === 'helm').length < 3, mateVac = cl.filter(c => c.role === 'mate').length < 2;
    if (helmVac && p.sk.helm >= 60) return 'Достоин производства в квартирмейстеры.';
    if (mateVac && m < MERIT.mate) return `До боцманмата: чистых работ ${m} из ${MERIT.mate}.`;
    if (helmVac) return `До квартирмейстера: руль ${p.sk.helm} из 60 или чистых работ ${m} из ${MERIT.mate} в боцманматы.`;
    return 'Вакансий унтеров нет; ждать перемены в штате.';
  }
  if (p.role === 'helm') return cl.filter(c => c.role === 'mate').length < 2 && m >= MERIT.helmMate ? 'Достоин производства в боцманматы.' : `До боцманмата: чистых работ ${m} из ${MERIT.helmMate}${cl.filter(c => c.role === 'mate').length >= 2 ? '; вакансии нет' : ''}.`;
  if (p.role === 'mate') return cl.some(c => c.role === 'bosun') ? 'Место боцмана занято.' : m >= MERIT.bosun ? 'Достоин производства в боцманы.' : `До боцмана: чистых работ ${m} из ${MERIT.bosun}.`;
  return '';
}
export function promote(id) {
  const s = S(), p = s.crew.find(p => p.id === id); if (!p || !promotable(p) || !s.port) return;
  const was = postName(p);
  if (p.role === 'sailor' && p.rank === 2) { p.rank = 1; p.t.weight = clamp(p.t.weight + 10); }
  else if (p.role === 'sailor' && p.sk.helm >= 60 && C.alive(s).filter(c => c.role === 'helm').length < 3) { p.role = 'helm'; p.rank = 0; p.t.weight = clamp(p.t.weight + 10); }
  else if (p.role === 'sailor' || p.role === 'helm') { p.role = 'mate'; p.rank = 0; p.t.weight = clamp(p.t.weight + 20); }
  else if (p.role === 'mate') { p.role = 'bosun'; p.t.weight = clamp(p.t.weight + 20); }
  p.trust = clamp(p.trust + 15); p.mood = clamp(p.mood + 15); G.auth(2, 'наградил достойного');
  record(p, s.t, `Произведён: ${postName(p)} (был ${was}; заслуг ${merits(p)}).`);
  G.report(p, `Покорнейше благодарю, ваше благородие!`, 1);
  G.journal(`${fullName(p)} произведён: ${postName(p)}.`);
}

// ---------- личное дело ----------
// Кому рубль в радость, а кому в обиду. Нрав капитану не виден: судить приходится по ответу.
export function moneyType(p) {
  if (ROLES[p.role].officer) return 'officer';
  const t = p.t;
  const bad = [t.disc < 45, t.honest < 40, t.thirst > 65, t.temper > 70, t.brave < 35].filter(Boolean).length;
  const good = [t.disc >= 65, t.honest >= 65, t.thirst < 35, t.temper < 45, t.brave >= 65].filter(Boolean).length;
  const skilled = Math.max(...ROLES[p.role].main.map(k => p.sk[k])) >= 60;
  if (!skilled && bad > good) return 'greedy';
  if (skilled && good > bad) return t.honest >= 65 && t.disc >= 65 ? 'proud' : 'steady';
  return 'plain';
}
export const WIFE_LIMIT = 15; // руб. за 30 дней, после которых пишет жена
export function award(id, sum) {
  const s = S(), p = s.crew.find(p => p.id === id); if (!p || !(sum > 0)) return;
  if (s.purse < sum) return G.report(G.by('clerk'), `В шкатулке всего ${s.purse.toFixed(0)} рублей, ваше благородие.`);
  const kind = moneyType(p);
  if (kind === 'officer') { // офицер денег не берёт
    p.trust = clamp(p.trust - 8); p.mood = clamp(p.mood - 6); p.grudge = clamp(p.grudge + 10);
    G.auth(-3, 'предлагал офицеру деньги');
    record(p, s.t, `Оскорблён: капитан предлагал ему ${sum} руб.`);
    return G.report(p, pick(['Я служу не за подачки, сударь. Извольте взять назад.', 'Вы меня с лакеем спутали, ваше благородие? Денег не приму.']), 1);
  }
  s.purse -= sum;
  record(p, s.t, `Пожаловано из капитанской шкатулки ${sum} руб.`);
  if (kind === 'greedy') {
    if (s.t - (p.paidAt ?? -1e12) < 7 * 86400) G.report(p, 'Благодарствую… прошлый-то рубль уж весь вышел.', 1);
    else {
      p.paidAt = s.t; p.trust = clamp(p.trust + 10); p.mood = clamp(p.mood + 10); p.grudge = clamp(p.grudge - 10);
      const seen = [[p.t.thirst > 65, 'thirsty'], [p.t.disc < 45, 'slack'], [p.t.honest < 40, 'liar'], [p.t.temper > 70, 'hot'], [p.t.brave < 35, 'timid']].find(([is, k]) => is && !p.known.includes(k));
      if (seen) C.reveal(p, seen[1]);
      G.report(p, pick(['Вот это по-нашему! Век не забуду, ваше благородие!', 'Отец родной! Уж я для вас расстараюсь!']), 1);
    }
  } else if (kind === 'proud') {
    G.auth(-2, 'сорил деньгами перед дельными людьми');
    G.report(p, 'Взять возьму, коли приказываете… а только служим мы не за рубль.', 1);
  } else G.report(p, 'Благодарствую, ваше благородие.', 1);
  // щедрость бьёт по семье
  const month = (s.given ||= []).filter(g => s.t - g.t < 30 * 86400);
  const before = month.reduce((a, g) => a + g.sum, 0);
  month.push({ t: s.t, sum }); s.given = month;
  if (Math.floor((before + sum) / WIFE_LIMIT) > Math.floor(before / WIFE_LIMIT)) G.card('wife', { total: before + sum });
}
export function note(id, text) {
  const t = (text || '').trim(); if (!t) return;
  const p = S().crew.find(p => p.id === id); if (!p) return;
  record(p, S().t, `Собственноручно: ${t.slice(0, 120)}`);
}
// сиделка при больном: кто-то снимается с вахты и глядит за хворым
export function nurse(sickId, nurseId) {
  const s = S(), sick = s.crew.find(p => p.id === sickId), n = s.crew.find(p => p.id === nurseId);
  if (!sick || !sick.sick) return;
  if (!n || n.id === sickId || ROLES[n.role].officer || n.sick || !C.fit(n)) return G.report(G.by('michman'), 'Нешто этот годен в сиделки, ваше благородие?');
  s.nurses ||= {};
  for (const k of Object.keys(s.nurses)) if (s.nurses[k] === sickId) delete s.nurses[k];
  if (s.nurses[nurseId]) {
    const old = s.crew.find(p => p.id === s.nurses[nurseId]);
    if (old) record(old, s.t, `Сиделка ${n.last} переведена к другому больному.`);
    delete s.nurses[nurseId];
  }
  s.nurses[nurseId] = sickId;
  record(n, s.t, `Посажен сиделкой при ${postName(sick)} ${sick.last}.`);
  record(sick, s.t, `За больным смотрит ${postName(n)} ${n.last}.`);
  const doc = C.doctor(s);
  G.report(G.by('bosun'), `Есть. ${fullName(n)} сойдёт с вахты и будет глядеть при ${postName(sick)} ${sick.last}.` + (doc && doc.id === n.id ? ' Только лекарь у нас один — на палубе рук убудет.' : ''));
}
export function unnurse(nurseId) {
  const s = S(), n = s.crew.find(p => p.id === nurseId); if (!n || !s.nurses || !s.nurses[nurseId]) return;
  const sick = s.crew.find(p => p.id === s.nurses[nurseId]);
  delete s.nurses[nurseId];
  record(n, s.t, `Снят с сиделки${sick ? ' при ' + sick.last : ''}.`);
  if (sick && sick.sick) record(sick, s.t, `Сиделка ${n.last} возвращена на вахту.`);
  G.report(G.by('bosun'), `${fullName(n)} воротился на вахту.`);
}
// развести ссорящихся по разным вахтам — чтобы в одну партию не попадали.
// otherId — обидчик из драки: его вахту обходим в первую голову; вернёт true, если перевёл.
export function separate(id, otherId) {
  const s = S(), p = s.crew.find(q => q.id === id); if (!p) return false;
  const foes = C.alive(s).filter(q => p.rel[q.id] < 0);
  if (!foes.length) { G.report(G.by('bosun'), `За ${p.last} ссоры не примечено, ваше благородие.`); return false; }
  const other = otherId ? s.crew.find(q => q.id === otherId) : null;
  const noFoes = w => !foes.some(q => q.watch === w), noOther = w => !(other && other.watch === w);
  let w = [0, 1, 2].find(w => w !== p.watch && noFoes(w) && noOther(w));   // чистая вахта: ни недругов, ни обидчика
  if (w === undefined) w = [0, 1, 2].find(w => w !== p.watch && noOther(w)); // хотя бы прочь от обидчика
  if (w === undefined) w = [0, 1, 2].find(w => w !== p.watch && noFoes(w)); // прочь от прочих недругов
  if (w === undefined && other) w = [0, 1, 2].find(w => w !== other.watch); // только не в вахту обидчика
  if (w === undefined || w === p.watch) { G.report(G.by('bosun'), `Везде у ${p.last} недруги, ваше благородие — не развести.`); return false; }
  const from = p.watch;
  p.watch = w; s.watchOk = false;
  const away = other ? [other] : foes;
  const W_TO = ['в первую', 'во вторую', 'в третью'];
  record(p, s.t, `По распоряжению переведён из ${C.WATCH_IN[from]} вахты ${W_TO[w]} — врозь с обидчиками: ${away.map(q => q.last).join(' и ')}.`);
  G.report(G.by('michman'), `Есть. ${p.last} переведён из ${C.WATCH_IN[from]} вахты ${W_TO[w]}. Роспись надобно утвердить сызнова.`);
  return true;
}

// ---------- вахты ----------
export function approveWatches() {
  const s = S(), warn = [];
  for (let w = 0; w < 3; w++) {
    const e = C.watchEval(C.alive(s).filter(p => p.watch === w), s), name = C.WATCH_IN[w];
    if (!e.chief.length) warn.push(`в ${name} вахте нет ни офицера, ни унтера`);
    if (!e.helms.length) warn.push(`в ${name} вахте некому толком стоять на руле`);
    if (e.able.length < C.WATCH_MIN) warn.push(`в ${name} вахте мало годных людей: ${e.able.length} из ${C.WATCH_MIN}`);
  }
  s.watchOk = true;
  if (warn.length) {
    // роспись с нарушениями утверждать можно, но за это спросят: порядок и авторитет страдают
    rep('order', -Math.min(8, warn.length * 2));
    G.auth(-Math.min(4, warn.length), 'утвердил роспись вахт с нарушениями');
    G.journal(`Утверждена роспись вахт с нарушениями: ${warn.join('; ')}.`, true);
  } else G.journal('Утверждена роспись вахт; прибита у мачты.');
  G.report(G.by('michman'), warn.length ? `Роспись прибита у мачты. Дозвольте заметить: ${warn.join('; ')}. О том запишут в журнал, и взыскание не миновать.` : 'Роспись прибита у мачты. Всякий знает своё место.', warn.length ? 1 : 0);
}
export function autoWatches() { suggestWatches(S().crew); S().watchOk = false; G.report(G.by('michman'), 'Составил роспись заново. Извольте утвердить.'); }

// ---------- личный приём в каюте ----------
export function audience(role) {
  const s = S();
  const p = C.alive(s).filter(q => q.role === role).sort((a, b) => b.t.weight - a.t.weight)[0];
  if (!p) return G.report('Вестовой', 'Такого на борту нет, ваше благородие.');
  G.card('audience', { p: p.id });
}

// ---------- гавань и часы ----------
G.hooks.arrive.push((p, fresh) => {
  const s = S(), t = s.task;
  if (t && t.loaded && t.to === s.port) G.report(G.by('michman'), 'Груз доставлен по назначению. Прикажете сдавать?', 1);
  if (!t && (fresh || s.offers[0]?.from !== s.port)) makeOffers();
  if (fresh) makeRecruits();
});
G.hooks.afterStorm = () => { if (C.alive(S()).some(p => p.role === 'bosun')) inspect(['spars', 'standing', 'running', 'sails'], G.by('bosun'), true); };
G.hooks.tick.push(h => {
  const s = S(), sh = s.ship;
  C.needs(s, h, { night: G.darkness() > 0.5, wave: G.waveHeight(), anchored: sh.anchored, calm: s.wind.spd < 9 });
  wear(h);
  const now = G.dateOf(), hour = now.getUTCHours(), mealKey = now.getUTCDate() * 100 + (hour >= 18 ? 18 : hour >= 7 ? 7 : 0);
  if ((hour === 7 || hour === 18) && s.lastMeal !== mealKey) { s.lastMeal = mealKey; if (!G.busy('meal')) meal(hour === 18); }
  if (hour === 6 && G.flag('morning', 20 * 3600)) inspect(['spars', 'standing', 'running'], G.by('bosun'), true);
  for (const p of s.crew) if (p.sick?.news) { p.sick.news = false; G.report(G.by('michman'), `${fullName(p)}: ${p.sick.kind}${p.sick.sev > 1 ? ', дело плохо' : ''}. Прикажите лечить.`, 1); }
  // мелкая кража припасов нечистыми на руку
  for (const p of C.alive(s)) if (p.t.honest < 30 && Math.random() < h * 0.008) { const k = pick(['vodka', 'butter', 'pork', 'suh']); s.stores[k] = Math.max(0, s.stores[k] - (k === 'vodka' ? CHARKA * irnd(2, 6) : rnd(0.8, 3))); }
  const t = s.task;
  if (t && t.loaded) {
    if (sh.water > 30 || (s.rain > 0.5 && G.waveHeight() > 1.4)) t.wet = clamp(t.wet + h * 12);
    if (Math.abs(sh.heel) > 22) t.broke = clamp(t.broke + h * 25);
  }
  if (t && s.t > t.due && !t.lateTold) { t.lateTold = true; G.report(G.by('michman'), 'Срок доставки вышел, ваше благородие.', 1); }
  if (s.defer && s.t >= s.defer.due && t) {
    s.defer = null;
    if (Math.random() * 100 < s.rep.srok + (s.wind.spd > 11 ? 25 : 0)) { t.due += 36 * 3600; rep('srok', -2); G.report(G.by('clerk'), 'Контора даёт отсрочку на тридцать шесть часов.', 1); }
    else { rep('srok', -4); G.report(G.by('clerk'), 'В отсрочке отказано.', 1); }
  }
  for (const r of [...s.requests]) if (s.t >= r.due && s.port === 'kron') {
    s.requests.splice(s.requests.indexOf(r), 1);
    if (Math.random() * 100 < repSum() + 20) { s.gear[r.k].v = s.gear[r.k].k = 97; s.gear[r.k].at = s.t; G.report(G.by('clerk'), `Из конторы доставили: ${PARTS[r.k]} заменён.`, 1); G.journal(`Заменён ${PARTS[r.k]}.`); }
    else G.report(G.by('clerk'), `Контора отказала в замене (${PARTS[r.k]}): в магазинах нет.`, 1);
  }
  if (s.t >= s.nextPay) { s.nextPay += 28 * 86400; s.purse += 30; G.report('Вестовой', 'Выдано жалованье: 30 рублей.'); }
  if (s.promise && !s.promise.due && s.ship.anchored && s.port) {
    s.promise.due = s.t + 6 * 3600;
    G.report(G.by('bosun'), 'Ваше благородие, на рейде. Люди помнят про обещанную чарку.', 1);
  }
  if (s.promise?.due && s.t > s.promise.due) { s.promise = null; G.auth(-8, 'не сдержал обещания'); C.trust(s, -8, 0, 8); G.report(G.by('bosun'), 'Обещанной чарки люди так и не дождались.', 1); }
  weight();
});
export function promise() {
  const s = S();
  if (s.promise) return G.report(G.by('bosun'), 'Уже обещано, ваше благородие.');
  if (!G.flag('promise', 86400)) return G.report(G.by('bosun'), 'Нынче уже сулили, ваше благородие. Второй раз за сутки не поверят.');
  s.promise = { t: s.t };
  for (const p of C.alive(s)) p.mood = clamp(p.mood + 6 + (p.trust - 50) / 10);
  G.report(G.by('bosun'), '«Ребята, капитан сулит чарку на рейде!» — Повеселели.');
}
export function payPromise() {
  const s = S();
  if (!s.promise) return false;
  if (!s.ship.anchored) return false;
  if (s.stores.vodka < CHARKA * C.alive(s).length) return false; // пустой бочкой слова не сдержать
  s.promise = null; delete s.cool.vodka; vodka(); G.auth(5, 'сдержал обещание'); C.trust(s, 5);
  return true;
}
