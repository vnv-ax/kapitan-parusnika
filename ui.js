import * as G from './sim.js';
import * as K from './cases.js';
import * as V from './service.js';
import * as E from './events.js';
import * as C from './crew.js';
import { ROLES, SKILLS, DEEDS, NATION, fullName, postName, makeCrew, CREW_MIN, CREW_MAX, word, bodyWord, vigWord, dryWord, foodWord, trustWord, artelWord, wage, knowsRel, RECORD_MAX } from './people.js';
import { portraitEl, PORTRAIT_PALETTES, drawPortrait } from './portraits.js';
import { PORTS, SHOALS, CHART, M, P, chartPx } from './world.js';
import { createGfx, PRESETS } from './gfx.js';
import { createModelViewer } from './render/viewer.js';
import { NOTES } from './notes.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SAVE = 'kapitan-neva-v3', CFG = 'kapitan-neva-cfg';
const load = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const mobile = matchMedia('(pointer:coarse)').matches || innerWidth < 700;
const cfg = Object.assign({ preset: mobile ? 'low' : 'high', sound: false, big: false, crewSize: 24 }, load(CFG));
cfg.crewSize = Math.max(CREW_MIN, Math.min(CREW_MAX, cfg.crewSize | 0 || CREW_MIN));
const crewWord = n => (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? 'человека' : 'человек'; // 24 человека, 25 человек
const gfxOpt = () => ({ ...PRESETS[cfg.preset], ...(cfg.custom || {}) });

let gfx, S, running = false, tab = null;

// ---------- приказы ----------
const cmd = (t, f, k = '') => ({ t, f, k });
const SPEEDS = [[1, 'Я на шканцах (×1)', 'обычное время'], [10, 'Побуду у борта (×10)', 'ускорить'], [60, 'Буду у себя (×60)', 'ускорить ждать каюта'], [300, 'Разбудить, если что (×300)', 'ускорить спать']];
function addressees() {
  const port = !!S.port, parts = Object.entries(V.PARTS);
  const officer = [
    cmd('Проблемы в коллективе', () => open('cases'), 'дело суд расследование жалоба проступок'), cmd('Доложить обстановку', status), cmd('Доложить предписания', offers, 'задание почта груз'),
    ...(port && !S.task ? S.offers.map((o, i) => cmd(`Принять предписание №${i + 1}`, () => V.acceptTask(i), o.toName)) : []),
    ...(port && !S.task ? S.offers.map((o, i) => o.passengers && cmd(`Принять №${i + 1} без пассажиров`, () => V.acceptTask(i, true), 'отказать')).filter(Boolean) : []),
    cmd('Грузить груз', V.loadCargo, 'принять трюм'), cmd('Сдать груз', V.deliver, 'почту доставить'),
    cmd('Принять припасы', V.replenish, 'пополнение вода провизия комиссар'), cmd('Доложить припасы', stores), cmd('Купить свежего хлеба (на свои)', () => V.buy('bread')),
    cmd('Купить людям тулупы (на свои)', () => V.buy('tulup'), 'тепло'), cmd('Купить снадобья хворым (на свои)', () => V.buy('meds'), 'лечить малина'),
    cmd('Выдать команде чарку', () => V.payPromise() || V.vodka(), 'водка вино'),
    cmd('Роспись вахт', () => open('watch'), 'смена'), cmd('Поворот оверштаг', () => G.maneuver('tack')), cmd('Поворот фордевинд', () => G.maneuver('jibe')), cmd('Лечь в дрейф', G.heaveTo, 'остановиться'),
    cmd('Доложить о команде', () => open('crew'), 'экипаж нанять списать'), cmd('Лечить больных', treat), cmd('Как здоровье и дух команды?', health),
    ...SPEEDS.map(([k, t, w]) => cmd(t, () => speed(k), w)), cmd('Разбудить на рассвете', waitDawn, 'ждать до утра')
  ];
  const nav = [
    ...PORTS.filter(p => p.id !== S.port).map(p => cmd(`Вести в ${p.id === 'sist' ? 'деревню Систу' : p.id === 'narva' ? 'Нарву' : p.name}`, () => G.followRoute(p.id), 'курс маршрут проложить')),
    cmd('Подать карту', () => open('chart')), cmd('Взять пеленг', G.takeBearing, 'место где мы маяк'), cmd('Бросить лаг', G.heaveLog, 'скорость ход'), cmd('Какой ветер?', G.windReport)
  ];
  const helm = [
    cmd('Так держать!', G.steady), cmd('Один румб правее', () => G.turnBy(1)), cmd('Один румб левее', () => G.turnBy(-1)),
    cmd('Два румба правее', () => G.turnBy(2)), cmd('Два румба левее', () => G.turnBy(-2)), cmd('Четыре румба правее', () => G.turnBy(4)), cmd('Четыре румба левее', () => G.turnBy(-4)),
    cmd('Право на борт!', () => G.turnBy(8)), cmd('Лево на борт!', () => G.turnBy(-8)),
    cmd('Держать круто к ветру', () => G.holdWind(65), 'бейдевинд'), cmd('Держать вполветра', () => G.holdWind(95), 'галфвинд'), cmd('Держать в бакштаг', () => G.holdWind(135)), cmd('Идти на фордевинд', () => G.holdWind(175)),
    cmd('Завести верп', G.refloat, 'мель сняться шлюпка'),
    ...G.RUMBS.map((r, i) => cmd(`Курс ${r}`, () => G.setCourse(i * 11.25)))
  ];
  const bosun = [
    cmd('Свистать всех наверх!', () => G.allHands(true), 'аврал'), cmd('Подвахтенные вниз', () => G.allHands(false), 'отдых'),
    cmd('Сняться с якоря', G.weighAnchor, 'шпиль отплытие'), cmd('Отдать якорь', G.dropAnchor, 'стать'),
    ...Object.entries(G.SAILS).flatMap(([k, s]) => [cmd(`Поставить ${s.name}`, () => G.setSail(k, true), 'парус'), cmd(`Убрать ${s.name}`, () => G.setSail(k, false), 'парус')]),
    cmd('Убрать все паруса', () => Object.keys(G.SAILS).forEach(k => (S.ship.sails[k] || G.busy('sail_' + k)) && G.setSail(k, false, true))),
    cmd('Взять риф', () => G.reef(1), 'убавить'), cmd('Отдать риф', () => G.reef(-1), 'прибавить'),
    cmd('Выбрать шкоты', () => trim(-6)), cmd('Потравить шкоты', () => trim(8)), cmd('Шкоты по ветру', () => trim(null)),
    cmd('Осмотреть такелаж и паруса', V.inspectRig, 'износ проверить'),
    ...['standing', 'running', 'sails', 'anchors'].map(k => cmd(`Чинить ${V.PARTS[k]}`, () => V.repair(k), 'ремонт')),
    cmd('Наградить людей словом: чарка на рейде', V.promise, 'обещать')
  ];
  const list = [
    ['Шхипер', 'michman', officer], ['Штурман', 'navigator', nav], ['Квартирмейстер', 'helm', helm], ['Боцман', 'bosun', bosun],
    ['Вперёдсмотрящий', 'sailor', [cmd('Что видно?', G.lookout, 'горизонт паруса берег')]],
    ['Лотовой', 'sailor', [cmd('Бросить лот', G.heaveLead, 'глубина мель')]],
    ['Плотник', 'carpenter', [cmd('К помпам!', () => G.pump(true), 'вода трюм течь откачать'), cmd('Помпы оставить', () => G.pump(false)), cmd('Осмотреть корпус', V.inspectHull, 'помпа шлюпка износ'), ...['hull', 'spars', 'pump', 'boat'].map(k => cmd(`Чинить: ${V.PARTS[k]}`, () => V.repair(k), 'ремонт'))]],
    ['Кашевар', 'cook', [cmd('Кормить команду', V.dinner, 'обед каша котёл')]],
    ['Писарь', 'clerk', [cmd('Подать прошение об отсрочке', V.askDelay, 'срок контора'), ...parts.map(([k, n]) => cmd(`Просить в конторе замену: ${n}`, () => V.request(k), 'прошение')),
      cmd('Записать в шканечный журнал', () => open('log'), 'запись'), cmd('Подать рапорт о службе (смотр)', askReview, 'окончить кампанию оценка')]],
    ['Вестовой', null, [cmd('Подать шканечный журнал', () => open('log')), cmd('Подать штурманский журнал', () => open('nlog')), cmd('Доклады', () => open('talk')), cmd('Подать карту', () => open('chart')), cmd('Подать предписание', () => open('task'), 'задание'),
      cmd('Припасы и судно', () => open('stores'), 'износ провизия'), cmd('Моя служба', () => open('service'), 'репутация авторитет деньги'), cmd('Записки капитана', () => open('notes'), 'устав'),
      cmd('Я выйду наверх сам', onDeck, 'на палубу личное участие'), cmd('Подать мне вина', V.captainDrinks, 'чарка капитану'),
      cmd('Как устроено судно', () => open('ship'), 'кутер катер постбот ластка палуба'), cmd('Настройки графики', () => open('opt'), 'телефон качество'),
      ...['michman', 'navigator', 'bosun', 'mate', 'helm', 'carpenter', 'sailmaker', 'cook', 'clerk', 'cadet', 'boy', 'sailor'].map(r => cmd(`Позвать ко мне: ${ROLES[r].post}`, () => V.audience(r), 'приём каюта поговорить принять')),
      cmd('Вид с кормы', () => gfx.setView('aft')), cmd('Вид с борта', () => gfx.setView('side')), cmd('Вид с бушприта', () => gfx.setView('bow')), cmd('Вид с высоты', () => gfx.setView('top')), cmd('Осмотреть палубу', () => gfx.setView('above')), cmd('Осмотреть паруса', () => gfx.setView('sails')), cmd('Смотреть на море', () => gfx.setView('sea'), 'с подветренного борта'), cmd('Вид со шканцев (глазами капитана)', () => gfx.setView('deck'), 'первое лицо')]]
  ];
  return list.map(([title, role, cmds]) => {
    const p = role && G.byRole(role)[0];
    return { title, name: p && !['Вперёдсмотрящий', 'Лотовой'].includes(title) ? p.last : '', vacant: role && !p && role !== 'sailor', cmds };
  });
}
function trim(d) {
  S.ship.trim = d === null ? 0 : Math.max(-20, Math.min(50, S.ship.trim + d));
  G.report(G.by('bosun'), d === null ? 'Есть, шкоты по ветру.' : d < 0 ? 'Выбрали шкоты.' : 'Потравили шкоты.');
}
function speed(k, quiet = false) {
  S.scale = k; S.waitTo = null; timeInd();
  if (!quiet) G.report(G.by('michman'), k === 1 ? 'Есть, ваше благородие.' : 'Есть! О важном доложу.');
}
function speedStep(d) {
  const i = SPEEDS.findIndex(([k]) => k >= S.scale);
  speed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 0 : i) + d))][0], true);
}
function timeInd() {
  const el = $('timeInd');
  if (!el) return;
  el.hidden = !(S && running) || S.scale === 1;
  if (!el.hidden) el.textContent = `×${S.scale}`;
}
function waitDawn() {
  const t = Math.floor(S.t / 86400) * 86400 + 5 * 3600;
  S.waitTo = t > S.t + 1800 ? t : t + 86400; S.scale = 300;
  G.report('Вестовой', 'Разбужу в пятом часу, а коли что случится — раньше.');
}
function onDeck() {
  S.captainOn = 1;
  const heavy = S.wind.spd > 11 || S.ship.aground || S.jobs.some(j => j.id === 'kedge');
  if (heavy && G.flag('deck', 12 * 3600)) { G.auth(5, 'сам вышел наверх в тяжёлую минуту'); C.trust(S, 4); }
  G.report(G.by('bosun'), heavy ? 'Капитан на палубе! Веселей, ребята!' : 'Честь имею. Всё по порядку, ваше благородие.');
}
function askReview() {
  if (!S.port) return G.report(G.by('clerk'), 'Рапорт подают в гавани.');
  E.evaluate(); showOver();
}
function treat() {
  const sick = S.crew.filter(p => p.sick), doc = C.doctor(S);
  if (!sick.length) return G.report(G.by('michman'), 'Больных нет.');
  sick.forEach(p => p.treated = true);
  G.report(doc, `Лекаря нет, пользую как умею: ${sick.map(p => `${p.last} (${p.sick.kind})`).join(', ')}. Тепло, уксус, малина и покой.`);
}
function status() {
  const s = S.ship, sails = Object.entries(G.SAILS).filter(([k]) => s.sails[k]).map(([, v]) => v.name);
  G.report(G.by('michman'), `${G.dateStr()} ${G.timeStr()}, ${G.bells()}. ${s.anchored ? 'Стоим на якоре' : `Ход ${(s.u * G.KN).toFixed(1)} узла, курс ${G.rumb(s.hdg)}`}. Ветер ${G.windText()}. Паруса: ${sails.join(', ') || 'убраны'}${s.reefs ? `, рифов ${s.reefs}` : ''}. ${s.water > 15 ? 'В трюме вода.' : 'Трюм сух.'} Дух в кубрике: ${C.moodWord(C.mood(S))}.`);
}
function offers() {
  if (S.task) return G.report(G.by('michman'), `Исполняем: доставить ${S.task.t} — ${S.task.toName}. ${S.task.loaded ? `Осталось ${Math.max(0, Math.round((S.task.due - S.t) / 3600))} часов.` : 'Груз ещё не принят.'}`);
  if (!S.port) return G.report(G.by('michman'), 'Предписаний на руках нет. Получим в гавани.');
  if (!S.offers.length) V.makeOffers();
  G.report(G.by('michman'), S.offers.map((o, i) => `№${i + 1}: ${o.t} — ${o.toName}, срок ${o.hours} ч${o.passengers ? `, с пассажирами (${o.passengers.who})` : ''}.`).join(' '));
}
function stores() {
  G.report(G.by('michman'), `Сухарей ${V.amount('suh', S.stores.suh)}, солонины ${V.amount('beef', S.stores.beef + S.stores.pork)}, воды ${V.amount('water', S.stores.water)}, пива ${V.amount('beer', S.stores.beer)}, вина ${V.amount('vodka', S.stores.vodka)}. Хватит дней на ${Math.floor(V.daysLeft())}.`);
}
function health() {
  const sick = S.crew.filter(p => p.sick), a = C.alive(S), av = k => a.reduce((x, p) => x + p[k], 0) / a.length;
  G.report(C.doctor(S), (sick.length ? `Хворают: ${sick.map(p => p.last).join(', ')}. ` : 'Все здоровы. ') + (av('vig') < 45 ? 'Люди измотаны. ' : '') + (av('dry') < 55 ? 'Многие мокры. ' : '') + (av('food') < 45 ? 'Голодны. ' : '') + `Дух: ${C.moodWord(C.mood(S))}.`);
}

// ---------- строка приказов ----------
const input = $('order'), sug = $('sug');
const fold = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[!?.«»()]/g, '');
let items = [], sel = 0, history = [], hi = 0;
const noKeyboard = mobile;
if (noKeyboard) {
  input.readOnly = true;
  input.setAttribute('inputmode', 'none');
  input.tabIndex = -1;
}
function suggest() {
  const raw = input.value, q = fold(raw).trim(), A = addressees();
  items = [];
  const own = raw.match(/^\s*записать\s*[:,]\s*(.*)$/i);
  if (own) { if (own[1].trim()) items = [{ label: 'Записать в шканечный журнал', sub: own[1].trim().slice(0, 60), run: () => { G.journal(own[1].trim(), true); say('Вы', own[1].trim(), 'me', 'журнал'); input.value = ''; input.blur(); sug.hidden = true; } }]; sel = 0; return draw(); }
  const comma = raw.indexOf(',');
  const who = comma >= 0 ? A.find(a => fold(a.title).startsWith(fold(raw.slice(0, comma)).trim()) || (a.name && fold(a.name) === fold(raw.slice(0, comma)).trim())) : null;
  const match = (c, words) => words.every(w => fold(c.t + ' ' + (c.k || '')).includes(w));
  if (who) {
    const words = fold(raw.slice(comma + 1)).split(/\s+/).filter(Boolean);
    const back = { label: '← Ко всем', sub: 'назад', back: true, run: () => { input.value = ''; suggest(); sug.hidden = false; if (!mobile) input.focus(); } };
    items = [back, ...who.cmds.filter(c => match(c, words)).map(c => ({ label: c.t, run: () => fire(who, c) }))];
  } else {
    const heads = A.filter(a => !q || fold(a.title).split(' ').some(w => w.startsWith(q)) || fold(a.title).startsWith(q) || (a.name && fold(a.name).startsWith(q)));
    items = heads.map(a => ({ label: a.title, sub: a.vacant ? 'должность пуста' : a.name, head: true, run: () => { input.value = a.title + ', '; if (mobile) { input.blur(); suggest(); sug.hidden = false; } else { input.focus(); suggest(); } } }));
    if (q) {
      const words = q.split(/\s+/);
      for (const a of A) for (const c of a.cmds) if (match(c, words)) items.push({ label: c.t, sub: a.title, run: () => fire(a, c) });
    }
  }
  items = items.slice(0, 80); sel = 0; draw();
}
function draw() {
  sug.textContent = '';
  sug.hidden = !items.length;
  items.forEach((it, i) => {
    const b = el('button', (i === sel ? 'sel ' : '') + (it.head ? 'head' : ''), it.label);
    b.type = 'button'; b.setAttribute('role', 'option');
    if (it.sub) b.append(el('small', '', it.sub));
    b.addEventListener('pointerdown', e => e.preventDefault()); // не терять фокус строки
    b.addEventListener('click', it.run);
    sug.append(b);
  });
  sug.scrollTop = 0;
}
function fire(a, c) {
  const text = `${a.title}, ${c.t.toLowerCase()}`;
  say('Вы', c.t, 'me', a.title);
  history.push(text); hi = history.length;
  input.value = ''; close(); input.blur(); sug.hidden = true;
  if (a.vacant) G.report(G.by('michman'), `Должность «${a.title}» пуста, исполняем кем есть.`);
  c.f();
}
input.addEventListener('focus', () => { if (noKeyboard) { input.blur(); return; } suggest(); });
input.addEventListener('input', suggest);
input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) sug.hidden = true; }, 150));
if (noKeyboard) {
  input.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (sug.hidden) { suggest(); sug.hidden = !items.length; draw(); }
    else { input.value = ''; sug.hidden = true; }
  });
}
input.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!input.value && history.length && (e.key === 'ArrowUp' && sel === 0)) { hi = Math.max(0, hi - 1); input.value = history[hi]; suggest(); return; }
    sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % (items.length || 1); draw(); sug.children[sel]?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (!sug.hidden) items[sel]?.run(); }
  else if (e.key === 'Tab' && items.length) { e.preventDefault(); items[sel].run(); }
  else if (e.key === 'Escape') { input.value = ''; input.blur(); sug.hidden = true; }
});
// ---------- карманные часы: поверх любого экрана по «Ч» или «X» ----------
const watchBox = $('watch');
let watchViewer = null, watchTimer = 0, watchHands = null;
// стрелки модели: arrow — часовая, arrow2 — минутная, arrow1 — секундная.
// Числа — центр циферблата и угол стрелки в модели (0° — вверх, отсчёт по часовой).
const WATCH_DIAL = { x: -0.332, y: -0.189 };
const WATCH_HANDS = [['arrow', 119.73, 0], ['arrow2', -24.75, 1], ['arrow1', 29.31, 2]];
function watchHandsInit() {
  const sc = watchViewer?.scene;
  if (!sc) return;
  watchHands = [];
  for (const [name, a0, kind] of WATCH_HANDS) {
    const node = sc.getNodeByName(name);
    if (node) watchHands.push({ node, a0, kind });
  }
}
function watchHandsSync() {
  if (!watchHands?.length || !S) return;
  const [hh, mm] = G.timeStr().split(':').map(Number);
  const ss = ((S.t % 60) + 60) % 60;
  const ang = [((hh % 12) + mm / 60) * 30, (mm + ss / 60) * 6, ss * 6];
  const cx = WATCH_DIAL.x, cy = WATCH_DIAL.y;
  for (const h of watchHands) {
    // поворот вокруг центра циферблата: сам узел стоит в начале координат модели
    const phi = -(ang[h.kind] - h.a0) * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
    h.node.rotation.z = phi;
    h.node.position.x = cx - (cx * c - cy * s);
    h.node.position.y = cy - (cx * s + cy * c);
  }
}
function watchTick() {
  $('watchtime').textContent = G.timeStr();
  $('watchdate').textContent = G.dateShort();
  $('watchbells').textContent = G.bells();
  watchHandsSync();
}
function watchShow() {
  watchBox.hidden = false;
  watchTick();
  clearInterval(watchTimer); watchTimer = setInterval(watchTick, 1000);
  if (!watchViewer && !watchBox.dataset.fail) {
    try {
      watchViewer = createModelViewer($('watchview'), './pocket_watch.glb', { baseY: Math.PI, yaw: 0, pitch: 0.08, dist: 2.8, bg: [0.055, 0.075, 0.098, 1] });
      watchViewer.ready.then(() => { watchHandsInit(); watchHandsSync(); }).catch(() => { watchBox.dataset.fail = 1; $('watchdate').textContent = 'Модель часов не загрузилась'; });
    } catch { watchBox.dataset.fail = 1; $('watchdate').textContent = 'Модель часов не загрузилась'; }
  }
  watchViewer?.start();
}
function watchHide() {
  watchBox.hidden = true;
  clearInterval(watchTimer);
  watchViewer?.stop();
}
const toggleWatch = () => watchBox.hidden ? watchShow() : watchHide();
$('watchx').onclick = watchHide;
watchBox.addEventListener('pointerdown', e => { if (e.target === watchBox) watchHide(); });

addEventListener('keydown', e => {
  if (!running) return;
  const active = document.activeElement;
  const typing = active === input || active?.tagName === 'INPUT' || active?.tagName === 'TEXTAREA' || active?.isContentEditable;
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'KeyX' || e.key === 'x' || e.key === 'X' || e.key === 'ч' || e.key === 'Ч')) {
    e.preventDefault(); toggleWatch(); return;
  }
  if (!watchBox.hidden) { if (e.key === 'Escape') { e.preventDefault(); watchHide(); } return; }
  if (!$('card').hidden) return;
  if (typing) return;
  if (e.key === '-' || e.key === '_') speedStep(-1);
  else if (e.key === '+' || e.key === '=') speedStep(1);
  else if (e.key === '0') speed(1);
  else if (e.key === 'Escape') close();
  else if (e.key === 'Enter' && document.activeElement === document.body) { e.preventDefault(); close(); if (!noKeyboard) input.focus(); else { suggest(); sug.hidden = !items.length; draw(); } }
  else return;
  e.preventDefault(); timeInd();
});

// ---------- доклады ----------
function say(who, text, cls = '', to) {
  const box = $('talk');
  const d = el('p', cls); d.append(el('b', '', to ? `Вы → ${to}: ` : who + ': '), text);
  box.append(d);
  while (box.children.length > (innerWidth < 700 ? 3 : 4)) box.firstChild.remove();
  setTimeout(() => d.classList.add('old'), 7000 + text.length * 55);
  setTimeout(() => d.remove(), 9000 + text.length * 55);
}

// ---------- журнал и прочие листы ----------
const TABS = { log: 'Шканечный журнал', nlog: 'Штурманский', talk: 'Доклады', task: 'Предписание', cases: 'Проблемы в коллективе', chart: 'Карта', crew: 'Экипаж', watch: 'Вахты', stores: 'Припасы и судно', service: 'Служба', notes: 'Записки капитана', ship: 'Устройство', opt: 'Настройки' };
let dossier = null; // чьё личное дело открыто
function open(name) {
  tab = name; if (name !== 'watch') wsel = null;
  if (name !== 'crew') dossier = null;
  $('book').hidden = false; input.blur(); sug.hidden = true;
  const nav = $('tabs'); nav.textContent = '';
  for (const [k, v] of Object.entries(TABS)) { const n = k === 'cases' && S.cases ? K.openCases().length : 0; const b = el('button', k === name ? 'on' : '', n ? `${v} (${n})` : v); b.onclick = () => open(k); nav.append(b); }
  const x = el('button', 'x', '×'); x.setAttribute('aria-label', 'Закрыть'); x.onclick = close; nav.prepend(x);
  render();
  nav.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function close() {
  if (wdrag) { wclearOver(); wendGesture(); }
  dropBarViewer();
  tab = null; wsel = null; wpage = null; wconfirmAuto = false; $('book').hidden = true;
}
const when = t => `${G.dateShort(t)} ${G.timeStr(t)}`;
const leftHM = s => { const m = Math.max(1, Math.round(s / 60)); const h = Math.floor(m / 60); return h ? `${h} ч ${m % 60} м` : `${m} м`; };
let barViewer = null, barTimer = 0;
function dropBarViewer() {
  if (barTimer) { clearInterval(barTimer); barTimer = 0; }
  if (barViewer) { barViewer.dispose(); barViewer = null; }
}
function render() {
  dropBarViewer();
  const page = $('page'); const top = page.scrollTop; page.textContent = '';
  page.classList.toggle('chartpage', tab === 'chart');
  page.classList.toggle('watchpage', tab === 'watch');
  wpage = null;
  const h = t => page.append(el('h2', '', t)), p = (t, c) => page.append(el('p', c || '', t));
  const table = (head, rows) => {
    const w = el('div', 'scroll'), t = el('table'), tr = el('tr'); head.forEach(c => tr.append(el('th', '', c))); t.append(tr);
    rows.forEach(r => { const tr = el('tr'); r.forEach(c => { const td = el('td'); td.append(c); tr.append(td); }); t.append(tr); });
    w.append(t); page.append(w);
  };
  const btn = (t, f, dis) => { const b = el('button', 'act', t); b.disabled = !!dis; b.onclick = () => { f(); render(); }; return b; };
  if (tab === 'log') {
    h('Шканечный журнал кутера «Ластка»'); p('Здесь то, что записали вы. На разборе его сличат со штурманским и спросят свидетелей.');
    const r = el('div', 'row'), i = el('input', 'note'); i.placeholder = 'Своими словами…'; i.setAttribute('aria-label', 'Запись в журнал');
    i.onkeydown = e => e.stopPropagation();
    r.append(i, btn('Записать', () => { if (i.value.trim()) G.journal(i.value.trim(), true); })); page.append(r);
    table(['Число и час', 'Запись'], [...S.log].reverse().map(r => [when(r.t), r.text]));
  } else if (tab === 'nlog') {
    h('Штурманский журнал'); p('Штурман пишет как было. Изменить его вы не вправе.');
    table(['Число и час', 'Ветер', 'Курс', 'Ход, уз.', 'Дрейф, °', 'Глубина, саж.', 'Происшествия'], [...S.nlog].reverse().map(r => [when(r.t), r.wind, r.course, String(r.kn), String(r.drift), String(r.depth), r.text]));
  } else if (tab === 'talk') {
    h('Доклады подчинённых');
    table(['Число и час', 'Кто', 'Доклад'], [...S.reports].reverse().map(r => [when(r.t), r.who, r.text]));
  } else if (tab === 'task') {
    h('Предписание');
    const t = S.task;
    if (t) {
      const loading = S.jobs.find(j => j.id === 'load');
      const unloading = S.jobs.find(j => j.id === 'unload');
      p(`Доставить ${t.t}.`);
      p(`Пункт назначения: ${t.toName}. Груз ${t.loaded ? 'в трюме' : loading ? `на берегу, идёт погрузка (ещё ~${Math.max(1, Math.round(loading.left / 60))} мин)` : 'ещё на берегу'}. Срок: до ${when(t.due)}, осталось ${Math.max(0, (t.due - S.t) / 3600).toFixed(0)} ч.`);
      if (unloading) p(`Идёт сдача груза (ещё ~${Math.max(1, Math.round(unloading.left / 60))} мин).`);
      if (t.passengers) p(`Пассажиры: ${t.passengers.who}.`); if (t.dry) p('Муку беречь от воды: трюм держать сухим.'); if (t.fragile) p('Груз хрупкий: не допускать большого крена.');
    }
    else if (S.port) { if (!S.offers.length) V.makeOffers(); p('Почтмейстер порта предлагает на выбор:'); table(['Что доставить', 'Куда', 'Срок', ''], S.offers.map((o, i) => { const d = el('div'); d.append(btn('Принять', () => V.acceptTask(i))); if (o.passengers) d.append(' ', btn('Без пассажиров', () => V.acceptTask(i, true))); return [o.t + (o.passengers ? ` и ${o.passengers.who} (плата ${o.passengers.fee} руб.)` : ''), o.toName, `${o.hours} ч`, d]; })); }
    else p('Новые предписания получают в гавани.');
    h('Порядок службы'); p('1. Утвердить роспись вахт. 2. Принять предписание. 3. Принять припасы и груз. 4. Боцману сняться с якоря. 5. Штурману вести либо командовать рулевому самому. 6. На рейде убрать паруса и отдать якорь. 7. Сдать груз.');
  } else if (tab === 'cases') {
    casesPage(page, h, p, btn);
  } else if (tab === 'chart') {
    chartView(page);
  } else if (tab === 'crew') {
    if (dossier) dossierPage(page);
    else {
      h(`Экипаж: ${C.alive(S).length} человек`);
      // дух трёх артелей — каждой отдельной строкой, только словами
      const sailors = C.sailors(S);
      [[1, 'Первая артель'], [2, 'Вторая артель'], [3, 'Третья артель']].forEach(([a, name]) => {
        const m = sailors.filter(q => q.artel === a);
        if (m.length) page.append(el('p', 'moodline', `${name} — ${artelWord(m.reduce((x, q) => x + q.mood, 0) / m.length)}.`));
      });
      const card = (q, extra) => {
        const d = el('div', 'card pcard');
        const head = el('div', 'phead'); head.append(portraitEl(q, 72));
        const tt = el('div');
        tt.append(el('h3', '', fullName(q)), el('p', 'role', `${postName(q)} · ${q.age} лет · служит ${q.service}-й год · ${q.origin}`));
        tt.append(el('p', 'role', `${ARTEL_TITLE[q.artel] || 'Вне артели'} · ${C.WATCH_ORD[q.watch]} вахта`));
        head.append(tt); d.append(head);
        const sk = Object.entries(q.sk).filter(([k, v]) => ROLES[q.role].main.includes(k) || v >= 55).map(([k, v]) => `${SKILLS[k]}: ${word(v)}`);
        d.append(el('p', '', sk.join(' · ')), el('p', '', `сила: ${bodyWord(q.str)} · ловкость: ${bodyWord(q.agi)} · зрение: ${bodyWord(q.eye)}`));
        if (q.known.length) d.append(el('p', 'traits', 'Замечено: ' + q.known.map(k => DEEDS[k]).join('; ') + '.'));
        const st = [q.sick && `${q.sick.kind}${q.sick.sev > 1 ? ' (тяжко)' : ''}`, q.vig < 40 && vigWord(q.vig), q.dry < 40 && dryWord(q.dry), q.food < 40 && foodWord(q.food), q.hmel > 0.35 && 'хмелен'].filter(Boolean);
        if (st.length) d.append(el('p', 'warn', st.join(', ')));
        const leaveTill = S.flags.leaves && S.flags.leaves[q.id];
        const st2 = [C.onLeave(S, q) && `в отпуску на берегу, вернётся через ${leftHM(leaveTill - S.t)}`, S.nurses && S.nurses[q.id] && 'смотрит за больным'].filter(Boolean);
        if (st2.length) d.append(el('p', 'role', st2.join(' · ')));
        d.append(relLine(q));
        d.append(...extra); return d;
      };
      const g = el('div', 'cards'); C.alive(S).forEach(q => { const up = V.promotable(q); g.append(card(q, [btn('Личное дело', () => { dossier = q.id; }), ' ', btn('Списать на берег', () => V.dismiss(q.id), !S.port), ...(up ? [' ', btn(up, () => V.promote(q.id), !S.port)] : [])])); }); page.append(g);
      h('Желающие поступить на службу'); if (!S.port) p('Нанимать можно только в гавани.');
      const g2 = el('div', 'cards'); S.recruits.forEach((q, i) => g2.append(card(q, [btn('Зачислить', () => V.hire(i), !S.port)]))); page.append(g2);
    }
  } else if (tab === 'watch') {
    h('Роспись на три вахты'); p(`Вахты сменяются каждые четыре часа. Сейчас на палубе ${C.WATCH_ORD[C.watchNow(S.t)]}, до смены ${leftHM(14400 - (S.t % 14400))}. ${S.watchOk ? 'Роспись утверждена и прибита у мачты.' : 'Роспись не утверждена: люди толпятся на палубе и не высыпаются.'}`, S.watchOk ? '' : 'warn');
    p('На вахте нужны начальник и рулевой: без доброго рулевого судно рыщет, а без начальника работа идёт тяжелее и люди скорее выдыхаются.', 'mute');
    watchBoard(page);
  } else if (tab === 'stores') {
    h('Припасы'); p(`Норма на человека в 28 дней по уставу. Хватит примерно на ${Math.floor(V.daysLeft())} дней. За каждый пуд отвечаете вы.`);
    table(['Припас', 'По книге', 'Норма на команду в месяц'], Object.entries(V.NORM).map(([k, n]) => [n.n, V.amount(k, S.book[k] > 0 ? S.book[k] : 0), V.amount(k, n.v * C.alive(S).length)]));
    const r = el('div', 'row'); r.append(btn('Проверить наличность', () => {
      const gap = Object.keys(V.NORM).filter(k => S.book[k] - S.stores[k] > (k === 'vodka' ? 0.3 : 1));
      G.report(G.by('michman'), gap.length ? 'Недостача против книги: ' + gap.map(k => `${V.NORM[k].n} ${V.amount(k, S.book[k] - S.stores[k])}`).join(', ') + '.' : 'Всё сходится с книгой.', gap.length ? 1 : 0);
    }), btn('Принять припасы', V.replenish, !S.port)); page.append(r);
    p(`Шхиперские материалы: пенька ${Math.round(S.mat.hemp)}, парусина ${Math.round(S.mat.canvas)}, лес ${Math.round(S.mat.wood)} (на каждую починку уходит 10).`);
    h('Узлы судна'); p('Показано то, что видели при последнем осмотре. С тех пор могло измениться.');
    table(['Узел', 'Состояние', 'Осмотрен', ''], Object.entries(V.PARTS).map(([k, n]) => { const g = S.gear[k], d = el('div'); d.append(btn('Чинить', () => V.repair(k)), ' ', btn('Прошение в контору', () => V.request(k), S.port !== 'kron')); return [n, V.partWord(g.k), when(g.at), d]; }));
  } else if (tab === 'service') {
    h('Ваша служба'); if (S.rank) p('Представлены к чину капитан-лейтенанта.');
    p(`Авторитет в команде: ${V.authWord(S.auth)}.`);
    table(['Адмиралтейство судит', 'Мнение'], Object.entries(V.REP).map(([k, n]) => [n, V.repWord(S.rep[k])]));
    p(`Дух в кубрике: ${C.moodWord(C.mood(S))}. Исполнено предписаний: ${S.done}. В вашей шкатулке ${S.purse.toFixed(0)} рублей.`);
    if (S.losses.length) p('Погибли: ' + S.losses.map(l => `${l.name}, ${l.how}`).join('; ') + '.', 'warn');
    h('Что о вас говорят'); table(['Когда', 'За что'], [...S.authLog].reverse().slice(0, 20).map(a => [when(a.t), `${a.d > 0 ? '▲' : '▼'} ${a.why}`]));
    const r = el('div', 'row'); r.append(btn('Подать рапорт о службе (смотр)', askReview, !S.port)); page.append(r);
  } else if (tab === 'notes') {
    h('Записки капитана'); p('Выписки из Морского устава 1720 года и того, что надлежит помнить.');
    for (const [t, lines] of NOTES) { page.append(el('h3', '', t)); lines.forEach(l => p(l)); }
    p('Допущения игры: лёгкий постбот «Ластка» (переделанный из взятого у шведов кутера «Snapp Opp») и линия на Нарву выбраны для игры и по документам 1765 года не проверены.');
  } else if (tab === 'ship') shipPage(page);
  else if (tab === 'opt') options(page);
  page.scrollTop = top;
  if (tab === 'watch' && wfocus) {
    const id = wfocus; wfocus = null;
    [...page.querySelectorAll('.wcard2,.wtile')].find(c => c.dataset.id === id)?.focus({ preventScroll: true });
  }
}

// ---------- проблемы в коллективе ----------
const casesSig = () => [S.caseRev || 0, ...(S.cases ? K.openCases() : []).map(c => c.pending ? leftHM(c.pending.at - S.t) : '')].join('|');
let trial = null, face = null, shownSig = ''; // открытый приговор и первый из пары на очной ставке
function casesPage(page, h, p, btn) {
  shownSig = casesSig();
  h('Проблемы в коллективе');
  p('Разбирайте дела по Уставу морскому: дознание, статья, приговор. Капитан сам чинит только телесные наказания нижних чинов; смерть, галеры, лишение чина и дела офицеров — воинский суд. За самосуд и неправый суд отвечают перед командой и Адмиралтейством.', 'mute');
  const open = S.cases ? K.openCases() : [];
  if (!open.length) p('Пока всё тихо.', 'mute');
  const row = (...kids) => { const r = el('div', 'row'); r.append(...kids); page.append(r); return r; };
  const verdictTag = (c, o) => c.advice?.clerk && o.legal ? ' · по уставу' : '';
  const advice = (c, busy) => {
    row(btn('Совет офицеров', () => K.askOfficers(c.id), busy), btn('Спросить писаря', () => K.askClerk(c.id), busy));
    if (c.advice?.officers?.length) c.advice.officers.forEach(a => p(`${a.who}: «${a.say}»`, 'mute'));
    if (c.advice?.clerk && c.advice.clerkText) c.advice.clerkText.split('\n').forEach(l => p(l, 'mute'));
  };
  for (const c of open) {
    const box = el('h3', '', c.title); page.append(box);
    p(c.complaint); p(c.law, 'mute');
    const who = c.who.map(id => S.crew.find(q => q.id === id)).filter(Boolean);
    if (c.court) {
      const q = S.crew.find(z => z.id === c.court.pid);
      p(`Дело у воинского суда${q ? `: судят ${K.nm(q)}` : ''}. Решение будет объявлено не раньше ${when(c.court.at)}${S.port ? ' или по прибытии в гавань' : ''}.`, 'warn');
      if (c.notes.length) c.notes.slice().reverse().forEach(n => p(`${when(n.t)} — ${n.text}`));
      continue;
    }
    if (c.type === 'minor') {
      const q = who[0];
      advice(c, false);
      if (q && !(c.acquitted || []).includes(q.id)) {
        row(...K.verdicts(c, q.id).map(o => btn(o.t + verdictTag(c, o), () => K.judge(c.id, q.id, o.id))));
      }
      if (c.notes.length) c.notes.slice().reverse().forEach(n => p(`${when(n.t)} — ${n.text}`));
      continue;
    }
    const busy = !!c.pending;
    if (busy) p(`Идёт: ${K.ACTIONS[c.pending.a].t.toLowerCase()}, ещё ${leftHM(c.pending.at - S.t)}.`, 'warn');
    row(btn(c.type === 'sub' ? 'Осмотреть побои' : 'Осмотреть место', () => K.act(c.id, 'scene'), busy || K.wasDone(c, 'scene')),
      btn('Расспросить кубрик', () => K.act(c.id, 'rumor'), busy || K.wasDone(c, 'rumor')));
    advice(c, busy);
    for (const q of who) {
      const acquitted = (c.acquitted || []).includes(q.id);
      const first = face?.c === c.id ? face.q : null;
      const faceBtn = first === q.id ? btn('Отменить ставку', () => { face = null; })
        : first ? btn(`Свести с ${S.crew.find(z => z.id === first)?.last}`, () => { K.act(c.id, 'face', first, q.id); face = null; }, busy || K.wasDone(c, 'face', first, q.id))
          : btn('Очная ставка', () => { face = { c: c.id, q: q.id }; }, busy);
      const r = row(el('span', '', K.nm(q) + (acquitted ? ' (оправдан)' : '')), btn('Допросить', () => K.act(c.id, 'ask', q.id), busy || K.wasDone(c, 'ask', q.id)),
        btn('Обыскать', () => K.act(c.id, 'search', q.id), busy || K.wasDone(c, 'search', q.id)), faceBtn,
        btn('Обвинить', () => { trial = { c: c.id, q: q.id }; }, acquitted));
      r.title = fullName(q);
    }
    if (trial?.c === c.id) {
      const q = who.find(z => z.id === trial.q);
      if (q) {
        const opts = K.verdicts(c, q.id);
        p(`Приговор: ${K.nm(q)}.`);
        if (opts.length) row(...opts.map(o => btn(o.t + verdictTag(c, o), () => { K.judge(c.id, q.id, o.id); trial = null; })), btn('Отмена', () => { trial = null; }));
        else { trial = null; }
      } else trial = null;
    }
    if (c.notes.length) c.notes.slice().reverse().forEach(n => p(`${when(n.t)} — ${n.text}`));
    row(btn('Замять дело (без суда)', () => K.drop(c.id)));
  }
  const closed = (S.cases || []).filter(c => c.closed).reverse().slice(0, 8);
  if (closed.length) { h('Решённые дела'); closed.forEach(c => p(`${when(c.closed.t)} — ${c.title}: ${c.closed.how}.`, 'mute')); }
}

// ---------- личное дело ----------
const SICK_WORD = sev => sev > 1 ? 'хворает тяжко' : 'хворает';
const ARTEL_TITLE = ['', 'Первая артель', 'Вторая артель', 'Третья артель'];
const MOOD_WORD = q => q.mood >= 70 ? 'весел' : q.mood >= 55 ? 'спокоен' : q.mood >= 40 ? 'ворчит' : q.mood >= 28 ? 'работает спустя рукава' : 'на грани отказа';
function dossierPage(page) {
  const q = S.crew.find(p => p.id === dossier);
  if (!q) { dossier = null; render(); return; }
  const h = t => page.append(el('h2', '', t));
  const para = (t, cls) => page.append(el('p', cls || '', t));
  const btn = (t, f, dis) => { const b = el('button', 'act', t); b.disabled = !!dis; b.onclick = () => { f(); render(); }; return b; };
  const r = el('div', 'row'); r.append(btn('← Ко всему экипажу', () => { dossier = null; })); page.append(r);

  // ---- шапка: портрет, должность, статья, годы службы, откуда, артель
  const head = el('div', 'dossier');
  head.append(portraitEl(q, 120));
  const tt = el('div', 'dinfo');
  tt.append(el('h2', '', fullName(q)));
  tt.append(el('p', 'role', `${postName(q)} · ${q.age} лет · служит ${q.service}-й год · ${q.origin}`));
  tt.append(el('p', 'role', `${ARTEL_TITLE[q.artel] || 'Вне артели'} · ${C.WATCH_ORD[q.watch]} вахта · жалованье ${wage(q)} руб. в месяц`));
  tt.append(el('p', '', `На душе: ${MOOD_WORD(q)}. Капитану ${trustWord(q.trust)}.`));
  const body = [vigWord(q.vig), dryWord(q.dry), foodWord(q.food), q.hmel > 0.35 && 'хмелен', q.hp < 60 && 'слаб телом'].filter(Boolean).join(', ');
  tt.append(el('p', '', `Телом: ${body}.`));
  if (q.sick) tt.append(el('p', 'warn', `${SICK_WORD(q.sick.sev)}: ${q.sick.kind}.`));
  const leaveTill = S.flags.leaves && S.flags.leaves[q.id];
  if (C.onLeave(S, q)) tt.append(el('p', '', `В отпуску на берегу, воротится ${when(leaveTill)}.`));
  const nurseFor = S.nurses && S.nurses[q.id] ? S.crew.find(p => p.id === S.nurses[q.id]) : null;
  if (nurseFor) tt.append(el('p', '', `Сиделка при ${postName(nurseFor)} ${nurseFor.last}; снят с вахты.`));
  const caresFor = Object.entries(S.nurses || {}).filter(([, sid]) => sid === q.id).map(([nid]) => S.crew.find(p => p.id === nid)).filter(Boolean);
  if (caresFor.length) tt.append(el('p', '', `Смотрит за больным: ${caresFor.map(s => `${postName(s)} ${s.last}`).join(', ')}.`));
  head.append(tt); page.append(head);

  // ---- хворь и уход за больным
  if (q.sick) {
    h('Лечение');
    const nurseId = Object.keys(S.nurses || {}).find(nid => S.nurses[nid] === q.id);
    const cands = C.alive(S).filter(n => n.id !== q.id && !n.sick && !ROLES[n.role].officer && C.fit(n));
    if (cands.length) {
      const rr = el('div', 'row');
      const sel = el('select'); sel.setAttribute('aria-label', 'Кого приставить смотреть за больным');
      const doc = C.doctor(S);
      cands.forEach(n => { const o = el('option', '', `${postName(n)} ${n.last}${doc && doc.id === n.id ? ' (лекарь)' : ''}`); o.value = n.id; sel.append(o); });
      if (nurseId && cands.some(n => n.id === nurseId)) sel.value = nurseId;
      rr.append(sel, btn(nurseId ? 'Сменить сиделку' : 'Смотреть за больным', () => V.nurse(q.id, sel.value)));
      if (nurseId) rr.append(btn('Отставить сиделку', () => V.unnurse(nurseId)));
      page.append(rr);
      para('Сиделка снимается с вахты и глядит за хворым: дело идёт на поправку скорее, зато на палубе рук меньше — особенно если это лекарь.', 'mute');
    } else para('Приставить к больному некого: все годные люди при деле.', 'mute');
    if (nurseId) { const n = S.crew.find(p => p.id === nurseId); if (n) para(`Сейчас смотрит ${postName(n)} ${n.last}.`); }
  } else if (caresFor.length) {
    h('Уход за больным');
    para(`Сейчас смотрит за ${caresFor.map(s => `${postName(s)} ${s.last}`).join(', ')}; снят с вахты.`);
    const rr = el('div', 'row');
    for (const s of caresFor) rr.append(btn(`Вернуть на вахту (${s.last})`, () => { const nid = Object.keys(S.nurses || {}).find(k => S.nurses[k] === s.id); if (nid) V.unnurse(nid); }));
    page.append(rr);
  }

  // ---- умения полосами
  h('Умения');
  const bars = el('div', 'sbars');
  const weakSkills = C.watchWeak(q);
  for (const k of Object.keys(SKILLS)) {
    const v = q.sk[k] || 0, main = ROLES[q.role].main.includes(k);
    if (!main && v < 55) continue;
    const row = el('div', 'sbar' + (weakSkills.includes(k) ? ' weak' : ''));
    row.append(el('span', 'slabel', SKILLS[k]));
    const track = el('span', 'strack'), fill = el('i', main ? 'main' : '');
    fill.style.width = Math.max(2, Math.min(100, v)) + '%'; track.append(fill); row.append(track);
    row.append(el('span', 'sword', word(v)));
    bars.append(row);
  }
  page.append(bars);
  para(`Сила: ${bodyWord(q.str)} · ловкость: ${bodyWord(q.agi)} · зрение: ${bodyWord(q.eye)}`, 'mute');

  // ---- черты: известные — словами, скрытые — «???»
  h('Что примечено');
  const traits = el('ul', 'traits-list');
  for (const k of Object.keys(DEEDS)) {
    const seen = q.known.includes(k);
    traits.append(el('li', seen ? '' : 'unknown', seen ? DEEDS[k] : '???'));
  }
  page.append(traits);
  if (q.known.length < Object.keys(DEEDS).length) para('О прочем капитан ещё не ведает: «???». Говорят в кубрике разное — стоит позвать человека на приём и спросить.', 'mute');

  // ---- отношения: только те, о которых капитан уже знает (приём, записки)
  h('С кем водится');
  const rels = Object.entries(q.rel || {}).map(([id, v]) => [S.crew.find(p => p.id === id), v]).filter(([o, v]) => o && o.hp > 0 && (v === 0 || knowsRel(S, q.id, o.id)));
  const friends = rels.filter(([, v]) => v > 0), foes = rels.filter(([, v]) => v < 0), mates = rels.filter(([, v]) => !v);
  if (friends.length || foes.length || mates.length) {
    const ul = el('ul', 'rels');
    friends.forEach(([o]) => ul.append(el('li', '', `В дружбе с ${postName(o)} ${o.last}.`)));
    mates.forEach(([o]) => ul.append(el('li', '', `Общается с ${postName(o)} ${o.last}.`)));
    foes.forEach(([o]) => ul.append(el('li', 'warn', `В ссоре с ${postName(o)} ${o.last}.`)));
    page.append(ul);
  } else para('Покуда не примечено, с кем водится, с кем в ссоре. О том говорят на приёме или пишут в записках из кубрика.', 'mute');
  if (foes.length) {
    const rr = el('div', 'row');
    for (const [o] of foes.slice(0, 3)) rr.append(btn(`Развести по вахтам с ${o.last}`, () => V.separate(q.id, o.id)));
    page.append(rr);
  }

  // ---- служба, заслуги и производство
  h('Служба и отличие');
  para(`Чистых работ в заслугу: ${V.merits(q)}. Жалованье: ${wage(q)} руб. в месяц.`);
  const hint = V.promoteHint(q);
  if (hint) para(hint, 'mute');
  const up = V.promotable(q);
  if (up) {
    const rr = el('div', 'row');
    rr.append(btn(up, () => V.promote(q.id), !S.port));
    if (!S.port) rr.append(el('span', '', 'Производят в гавани.'));
    page.append(rr);
  }

  // ---- воля капитана: поощрить рублём или записать в дело
  h('Воля капитана');
  const rowAward = el('div', 'row');
  rowAward.append(el('span', '', `В шкатулке ${S.purse.toFixed(0)} руб.`));
  const sumIn = el('input', 'note sum'); sumIn.type = 'number'; sumIn.min = '1'; sumIn.step = '1'; sumIn.value = '2';
  sumIn.setAttribute('aria-label', 'Сколько рублей пожаловать'); sumIn.onkeydown = e => e.stopPropagation();
  rowAward.append(sumIn, btn('Поощрить рублём', () => { const sum = Math.floor(+sumIn.value); if (sum > 0) V.award(q.id, sum); }));
  page.append(rowAward);
  para('Деньгам рад не всякий: кого-то рубль купит, кто-то лишь пожмёт плечами или станет меньше вас уважать, а офицер оскорбится. Да и дома щедрости не оценят.', 'mute');
  const rowNote = el('div', 'row');
  const noteIn = el('input', 'note'); noteIn.placeholder = 'Своими словами…'; noteIn.maxLength = 120;
  noteIn.setAttribute('aria-label', 'Пометка в личное дело');
  noteIn.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') { V.note(q.id, noteIn.value); render(); } };
  rowNote.append(noteIn, btn('Записать в дело', () => V.note(q.id, noteIn.value)));
  page.append(rowNote);

  // ---- лента службы
  h('Лента службы');
  const recList = ((q.record && q.record.length ? q.record : q.rec) || []).slice(-RECORD_MAX);
  if (!recList.length) para('Покуда пусто.', 'mute');
  else {
    const ul = el('ul', 'record');
    for (const rec of [...recList].reverse()) {
      const li = el('li'); li.append(el('time', '', when(rec.t)), el('span', '', rec.text)); ul.append(li);
    }
    page.append(ul);
  }
}

const W_TITLE = ['Первая вахта', 'Вторая вахта', 'Третья вахта'];
const STATION_WORD = { chief: 'начальник', helm: 'рулевой', lookout: 'вперёдсмотрящий', lot: 'лотовой', orderly: 'вестовой' };
const WHINT = 'Поднимите карточку и перенесите в вахту внизу — она покажет, что выйдет. На телефоне карточку берут долгим нажатием. Наведите на портрет в вахте — увидите всё о человеке. Красным — вахта не готова или человек болен, не годен, слаб в своей должности; «поменять вахту» — силы на исходе. «Общается» — кто держится вместе; «дружит» и «в ссоре» — что уже примечено на приёме или записками из кубрика.';
let wsel = null;    // кого переносим касанием
let wfocus = null;  // на какую карточку вернуть фокус после перерисовки
let wdrag = null;   // текущее перетаскивание
let wclickAt = 0;   // когда закончилось перетаскивание (чтобы не считать его щелчком)
let wpage = null;   // части открытого листа вахт: столбики, список, подсказка, нижняя строка
let wconfirmAuto = false; // ждём подтверждения «составить заново»

function wmove(id, to, focus) {
  const p = S.crew.find(q => q.id === id);
  if (!p || p.watch === to) return false;
  const from = p.watch;
  p.watch = to; S.watchOk = false;
  wsel = null; wfocus = focus ? id : null; wconfirmAuto = false;
  if (!wpage) { render(); return true; }
  // перерисовываем только две затронутые вахты — прочие портреты не мигают
  fillCol(wpage.cols[from], from);
  fillCol(wpage.cols[to], to);
  const wline = wpage.page.querySelector(`.wcard2[data-id="${p.id}"] .wc-w`);
  if (wline) wline.textContent = `${ARTEL_TITLE[p.artel] || 'Вне артели'} · ${W_TITLE[p.watch].toLowerCase()}`;
  wrefresh();
  return true;
}

// Как человек связан с выбранным: друзья — тёмная рамка, ссора — красная, приятели — серая
function wRelWith(p) {
  if (!wsel || wsel === p.id) return '';
  const s = S.crew.find(q => q.id === wsel); if (!s) return '';
  const v = s.rel[p.id]; if (v === undefined) return '';
  if (v !== 0 && !knowsRel(S, s.id, p.id)) return '';
  return v > 0 ? 'rel-friend' : v < 0 ? 'rel-foe' : 'rel-mate';
}
const stMap = st => { const m = new Map(); for (const k of ['chief', 'helm', 'lookout', 'lot', 'orderly']) if (st[k]) m.set(st[k].id, STATION_WORD[k]); return m; };

function refreshHint() {
  if (!wpage) return;
  const p = wsel && S.crew.find(q => q.id === wsel), hint = wpage.hint;
  if (p) { hint.textContent = `Куда назначить: ${fullName(p)}? Нажмите на вахту внизу, перетащите карточку, нажмите 1, 2, 3 или ← →. Рамкой отмечены те, с кем он водится: тёмной — друзья, красной — ссора, серой — приятели.`; hint.classList.add('on'); }
  else { hint.textContent = WHINT; hint.classList.remove('on'); }
}

// Нижняя липкая строка: утвердить роспись и составить заново (с подтверждением)
function fillFoot() {
  if (!wpage || !wpage.foot) return;
  const bar = wpage.foot; bar.textContent = '';
  const act = (t, f) => { const b = el('button', 'act', t); b.onclick = f; return b; };
  if (wconfirmAuto) {
    bar.append(el('span', 'wfnote', 'Затереть ручную роспись и составить заново?'), act('Да, заново', () => { wconfirmAuto = false; V.autoWatches(); render(); }), act('Отмена', () => { wconfirmAuto = false; fillFoot(); }));
    return;
  }
  bar.append(act('Утвердить роспись', () => { wconfirmAuto = false; V.approveWatches(); render(); }), act('Составить заново', () => { wconfirmAuto = true; fillFoot(); }));
  bar.append(el('span', 'wfnote' + (S.watchOk ? '' : ' warn'), S.watchOk ? 'Роспись утверждена' : 'Роспись не утверждена'));
}

// Один столбик вахты: шапка, требования, портреты с должностями
function fillCol(col, w) {
  const cur = C.watchNow(S.t), alive = C.alive(S);
  const members = alive.filter(p => p.watch === w), ev = C.watchEval(members, S), st = C.watchStations(members, S);
  const stations = stMap(st), selFrom = wsel && alive.find(p => p.id === wsel)?.watch;
  col.className = 'wcol' + (w === cur ? ' cur' : '') + (ev.bad ? ' bad' : '') + (wsel && selFrom !== w ? ' drop-ready' : '');
  col.dataset.w = w; col.textContent = '';
  const head = el('div', 'whead');
  head.append(el('h3', '', W_TITLE[w]), el('span', 'wtag' + (ev.bad ? ' bad' : ''), ev.bad ? 'не готова' : 'в порядке'));
  if (w === cur) head.append(el('span', 'wnow', 'сейчас на палубе'));
  const reqs = el('div', 'wreqs'); fillReqs(reqs, ev, st);
  const prev = el('div', 'wpreview'); prev.hidden = true;
  const list = el('div', 'wgrid');
  if (!members.length) list.append(el('div', 'wempty', wsel ? 'Нажмите, чтобы назначить сюда' : 'Пусто — перенесите сюда людей'));
  members.forEach(p => list.append(watchTile(p, stations.get(p.id))));
  col.append(head, reqs, prev, list);
  col.onclick = e => {
    if (Date.now() - wclickAt < 400 || !wsel || e.target.closest('.wtile,.wcard2')) return;
    wmove(wsel, w, false);
  };
}

// Обновляем выбор, подсветку связей и подсказку без перерисовки портретов
function wrefresh() {
  if (!wpage) return;
  hideTip();
  refreshHint();
  const alive = C.alive(S);
  wpage.roster.classList.toggle('assigning', !!wsel);
  wpage.board.classList.toggle('assigning', !!wsel);
  const from = wsel && alive.find(q => q.id === wsel)?.watch;
  for (const node of wpage.page.querySelectorAll('.wcard2,.wtile')) {
    const q = S.crew.find(c => c.id === node.dataset.id); if (!q) continue;
    node.classList.toggle('sel', wsel === q.id);
    node.classList.remove('rel-friend', 'rel-foe', 'rel-mate');
    const rc = wRelWith(q); if (rc) node.classList.add(rc);
    if (node.classList.contains('wcard2')) node.classList.toggle('bad', C.watchMisfit(q).length > 0 || C.onLeave(S, q) || !!(S.nurses && S.nurses[q.id]));
  }
  wpage.cols.forEach((col, w) => { if (col) col.classList.toggle('drop-ready', !!wsel && from !== w); });
  fillFoot();
  if (wfocus) { const id = wfocus; wfocus = null; wpage.page.querySelector(`.wcard2[data-id="${id}"],.wtile[data-id="${id}"]`)?.focus({ preventScroll: true }); }
}

function wcolAt(x, y) {
  const e = document.elementFromPoint(x, y);
  if (!e) return null;
  const drop = e.closest('.wdrop');
  if (drop) return wpage?.cols[+drop.dataset.w] || null;
  return e.closest('.wcol');
}

function refreshReqs(col, ev) {
  const rq = col.querySelector('.wreqs');
  if (rq) fillReqs(rq, ev, C.watchStations(C.alive(S).filter(p => p.watch === +col.dataset.w), S));
  const tag = col.querySelector('.wtag');
  if (tag) { tag.textContent = ev.bad ? 'не готова' : 'в порядке'; tag.className = 'wtag' + (ev.bad ? ' bad' : ''); }
}

function wclearOver() {
  document.querySelectorAll('.wdrop.on').forEach(x => x.classList.remove('on'));
  document.querySelectorAll('.wcol.over-ok,.wcol.over-bad').forEach(c => {
    c.classList.remove('over-ok', 'over-bad');
    const pv = c.querySelector('.wpreview');
    if (pv) { pv.hidden = true; pv.textContent = ''; pv.className = 'wpreview'; }
    if (S) refreshReqs(c, C.watchEval(C.alive(S).filter(p => p.watch === +c.dataset.w), S));
  });
}

// Коротко о вахте: сколько годных, кто начальник и рулевой
function wsum(ev, w) {
  const ch = ev.chief[0];
  const hl = ev.helms.slice().sort((a, b) => b.sk.helm - a.sk.helm)[0];
  return `${W_TITLE[w].toLowerCase()}: головных ${ev.able.length} из ${C.WATCH_MIN}, начальник — ${ch ? `${postName(ch)} ${ch.last}` : 'нет'}, рулевой — ${hl ? `${postName(hl)} ${hl.last}` : 'нет'}`;
}
// Что станет с обеими вахтами, если перенести человека в to
function wPreview(p, to) {
  const alive = C.alive(S), from = p.watch;
  const tgt = C.watchEval(alive.filter(q => q.watch === to || q.id === p.id), S);
  const src = C.watchEval(alive.filter(q => q.watch === from && q.id !== p.id), S);
  const bad = tgt.bad || src.bad || C.watchMisfit(p).length > 0;
  const notes = [], own = C.watchMisfit(p);
  if (tgt.bad) notes.push(`${W_TITLE[to].toLowerCase()}: ${tgt.issues.map(i => i.text).join(', ')}`);
  if (src.bad) notes.push(`${W_TITLE[from].toLowerCase()}: ${src.issues.map(i => i.text).join(', ')}`);
  if (own.length) notes.push(`${p.last}: ${own.join('; ')}`);
  return { bad, tgt, text: `После переноса — ${wsum(tgt, to)}; ${wsum(src, from)}.` + (notes.length ? ' Замечания: ' + notes.join('; ') + '.' : '') };
}

function wdragTouch(e) { if (wdrag && wdrag.active) e.preventDefault(); }

function wdragMoveAt(x, y) {
  const d = wdrag; if (!d || !d.active) return;
  d.x = x; d.y = y;
  d.ghost.style.left = Math.round(x - d.ox) + 'px';
  d.ghost.style.top = Math.round(y - d.oy) + 'px';
  const col = wcolAt(x, y);
  if (col === d.hover) return;
  wclearOver(); d.hover = col;
  document.querySelectorAll('.wdrop').forEach(x => x.classList.toggle('on', !!col && +x.dataset.w === +col.dataset.w));
  if (!col) return;
  const to = +col.dataset.w, pv = col.querySelector('.wpreview');
  if (to === d.from || !pv) return;
  const pr = wPreview(d.p, to);
  col.classList.add(pr.bad ? 'over-bad' : 'over-ok');
  pv.textContent = pr.text; pv.hidden = false; pv.className = 'wpreview ' + (pr.bad ? 'bad' : 'ok');
  refreshReqs(col, pr.tgt); // требования показываем такими, какими они станут после переноса
}

function wstartDrag(d) {
  if (wdrag !== d || d.active) return;
  const p = S.crew.find(q => q.id === d.id); if (!p) return wendGesture();
  d.active = true; clearTimeout(d.timer); d.p = p;
  d.card.classList.add('dragging');
  document.body.classList.add('wdragging', 'wassigning');
  hideTip();
  const r = d.card.getBoundingClientRect();
  d.ox = d.touch ? Math.min(Math.max(d.sx - r.left, 14), Math.max(14, r.width - 14)) : d.sx - r.left;
  d.oy = d.touch ? 18 : d.sy - r.top;
  // на сенсоре — три крупные цели у нижнего края: палец не закрывает столбики
  if (d.touch) {
    const bar = el('div', 'wdropbar');
    for (let w = 0; w < 3; w++) { const b = el('div', 'wdrop' + (w === d.from ? ' here' : ''), W_TITLE[w].split(' ')[0].toLowerCase()); b.dataset.w = w; bar.append(b); }
    document.body.append(bar); d.dropbar = bar;
  }
  const g = d.card.cloneNode(true);
  g.classList.remove('dragging', 'sel', 'tired', 'bad'); g.classList.add('wghost');
  g.style.width = r.width + 'px';
  // клоны не копируют рисунок канвы — перерисовываем портрет в «тени»
  const srcCv = d.card.querySelectorAll('canvas'), dstCv = g.querySelectorAll('canvas');
  srcCv.forEach((cv, i) => { const t = dstCv[i]; if (!t) return; t.width = cv.width; t.height = cv.height; t.getContext('2d').drawImage(cv, 0, 0); });
  g.removeAttribute('tabindex'); g.setAttribute('aria-hidden', 'true');
  document.body.append(g);
  d.ghost = g;
  try { navigator.vibrate?.(8); } catch {}
  d.scrollTimer = setInterval(() => {
    if (!wdrag || !wdrag.active) return;
    const pg = $('page'), r2 = pg.getBoundingClientRect();
    let dy = 0;
    if (wdrag.y < r2.top + 56) dy = -14;
    else if (wdrag.y > Math.min(r2.bottom, innerHeight - (wdrag.dropbar ? 130 : 72))) dy = 14;
    if (dy) { const before = pg.scrollTop; pg.scrollTop += dy; if (pg.scrollTop !== before) wdragMoveAt(wdrag.x, wdrag.y); }
  }, 30);
  wdragMoveAt(d.x, d.y);
}

function wendGesture() {
  const d = wdrag; if (!d) return null;
  clearTimeout(d.timer); clearInterval(d.scrollTimer);
  window.removeEventListener('pointermove', wdragMove);
  window.removeEventListener('pointerup', wdragUp);
  window.removeEventListener('pointercancel', wdragCancel);
  window.removeEventListener('touchmove', wdragTouch);
  if (d.ghost) d.ghost.remove();
  if (d.dropbar) d.dropbar.remove();
  if (d.card) d.card.classList.remove('dragging');
  document.body.classList.remove('wdragging', 'wassigning');
  hideTip();
  wdrag = null;
  return d;
}

function wdragMove(e) {
  const d = wdrag; if (!d || e.pointerId !== d.pid) return;
  d.x = e.clientX; d.y = e.clientY;
  if (!d.active) {
    if (Math.hypot(d.x - d.sx, d.y - d.sy) > (d.touch ? 9 : 6)) {
      if (d.touch) { wclearOver(); wendGesture(); return; } // до долгого нажатия это прокрутка страницы
      wstartDrag(d);
    }
    return;
  }
  e.preventDefault();
  wdragMoveAt(d.x, d.y);
}

function wdragUp(e) {
  const d = wdrag; if (!d || e.pointerId !== d.pid) return;
  const active = d.active, id = d.id, from = d.from, x = e.clientX, y = e.clientY;
  const col = active ? wcolAt(x, y) : null;
  wclearOver(); wendGesture();
  if (!active) return; // простое касание — его обработает click
  wclickAt = Date.now();
  if (col) { const to = +col.dataset.w; if (to !== from) wmove(id, to, false); }
}

function wdragCancel(e) {
  const d = wdrag; if (d && (e.pointerId === undefined || e.pointerId === d.pid)) { wclearOver(); wendGesture(); }
}

// ---------- карточки и отметки о связях ----------
// Старшинство должностей: от офицеров к матросам; внутри должности — по опытности
const RANK_ORD = ['michman', 'navigator', 'bosun', 'mate', 'helm', 'cadet', 'sailmaker', 'carpenter', 'clerk', 'cook', 'sailor', 'boy'];
const rankIdx = p => { const i = RANK_ORD.indexOf(p.role); return i < 0 ? 99 : i; };
const expOf = p => p.service * 10 + Math.round(Object.values(p.sk).reduce((a, v) => a + v, 0) / 10);
function rosterSort(a, b) {
  return rankIdx(a) - rankIdx(b) || (a.role === 'sailor' ? a.rank - b.rank : 0) || expOf(b) - expOf(a) || b.age - a.age;
}
// что капитан уже знает о связях человека: дружба, ссора, приятельство
function relInfo(p) {
  const g = { friends: [], foes: [], mates: [] };
  for (const [id, v] of Object.entries(p.rel || {})) {
    const o = S.crew.find(q => q.id === id);
    if (!o || o.hp <= 0) continue;
    // приятельство видно на палубе; дружба и ссора — только то, что уже примечено
    if (v !== 0 && !knowsRel(S, p.id, o.id)) continue;
    (v > 0 ? g.friends : v < 0 ? g.foes : g.mates).push(o);
  }
  const by = (a, b) => a.last.localeCompare(b.last, 'ru');
  for (const a of [g.friends, g.foes, g.mates]) a.sort(by);
  return g;
}
function relLine(p) {
  const g = relInfo(p), box = el('div', 'wrel');
  const add = (cls, label, arr) => { if (arr.length) box.append(el('span', cls, `${label}: ${arr.map(o => o.last).join(', ')}`)); };
  add('rfr', 'дружит', g.friends); add('rfoe', 'в ссоре', g.foes); add('rfa', 'общается', g.mates);
  if (!box.children.length) box.append(el('span', 'rnone', 'связи в кубрике не примечены'));
  return box;
}

// всё о человеке словами: умения, тело, замеченные черты, связи, годность и бодрость
function fillWatchInfo(box, p) {
  const R = ROLES[p.role];
  const sk = Object.entries(p.sk).filter(([k, v]) => R.main.includes(k) || v >= 55).map(([k, v]) => `${SKILLS[k]}: ${word(v)}`);
  const weak = new Set(C.watchWeak(p)), skLine = el('p', 'winfo');
  let firstSk = true;
  for (const [k, v] of Object.entries(p.sk).filter(([k, v]) => R.main.includes(k) || v >= 55)) {
    if (!firstSk) skLine.append(' · '); firstSk = false;
    skLine.append(el('span', weak.has(k) ? 'wkw' : '', `${SKILLS[k]}: ${word(v)}`));
  }
  box.append(skLine);
  box.append(el('p', 'winfo', `сила: ${bodyWord(p.str)} · ловкость: ${bodyWord(p.agi)} · зрение: ${bodyWord(p.eye)}`));
  if (p.known.length) box.append(el('p', 'winfo wt', 'Замечено: ' + p.known.map(k => DEEDS[k]).join('; ') + '.'));
  box.append(relLine(p));
  const bad = C.watchMisfit(p);
  if (C.onLeave(S, p)) bad.push(`в отпуску на берегу, вернётся через ${leftHM((S.flags.leaves[p.id] || 0) - S.t)}`);
  if (S.nurses && S.nurses[p.id]) bad.push('смотрит за больным');
  if (bad.length) box.append(el('p', 'winfo warn', bad.join('; ') + '.'));
  const tired = p.vig < 45 && !bad.length;
  const st = [`бодрость: ${vigWord(p.vig)}`];
  if (p.dry < 40) st.push(dryWord(p.dry));
  if (p.food < 40) st.push(foodWord(p.food));
  if (p.hmel > 0.35) st.push('хмелен');
  box.append(el('p', 'winfo ' + (tired ? 'warn' : 'wmute'), st.join(' · ') + (tired ? ' — поменять вахту' : '')));
  return bad;
}
function watchHead(p, size) {
  const head = el('div', 'wc-head');
  head.append(portraitEl(p, size));
  const tt = el('div', 'wc-tt');
  tt.append(el('b', '', fullName(p)), el('small', '', `${postName(p)} · ${p.age} лет · служит ${p.service}-й год`));
  tt.append(el('small', 'wc-w', `${ARTEL_TITLE[p.artel] || 'Вне артели'} · ${W_TITLE[p.watch].toLowerCase()}`));
  tt.append(el('small', '', p.origin));
  head.append(tt);
  return head;
}

// общее для карточки в списке и портрета в вахте: выбор и перетаскивание
function bindWatchNode(node, p) {
  node.addEventListener('click', () => {
    if (Date.now() - wclickAt < 400) return;
    if (wsel && wsel !== p.id) { // выбранного человека несём в вахту нажатой карточки
      const s = S.crew.find(q => q.id === wsel);
      if (s && s.watch !== p.watch) { wmove(wsel, p.watch, false); return; }
    }
    wsel = wsel === p.id ? null : p.id; wfocus = p.id; hideTip();
    wrefresh();
    // на сенсоре справка по наведению недоступна: касание плитки показывает её и даёт листать
    if (wsel === p.id && mobile && node.classList.contains('wtile')) showTip(p, node, true);
  });
  node.addEventListener('keydown', e => {
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      e.preventDefault(); e.stopPropagation();
      wmove(p.id, +e.key - 1, true);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault(); e.stopPropagation();
      wmove(p.id, (p.watch + (e.key === 'ArrowRight' ? 1 : 2)) % 3, true);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault(); e.stopPropagation();
      wsel = wsel === p.id ? null : p.id; wfocus = p.id; hideTip(); render();
    } else if (e.key === 'Escape' && wsel) {
      e.preventDefault(); e.stopPropagation();
      wsel = null; wfocus = p.id; hideTip(); wrefresh();
    }
  });
  node.addEventListener('contextmenu', e => e.preventDefault());
  node.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    hideTip();
    if (wdrag) { wclearOver(); wendGesture(); }
    const d = { id: p.id, from: p.watch, card: node, ghost: null, pid: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, touch: e.pointerType !== 'mouse', active: false, hover: null, timer: 0, scrollTimer: 0 };
    wdrag = d;
    window.addEventListener('pointermove', wdragMove);
    window.addEventListener('pointerup', wdragUp);
    window.addEventListener('pointercancel', wdragCancel);
    window.addEventListener('touchmove', wdragTouch, { passive: false });
    if (d.touch) d.timer = setTimeout(() => wstartDrag(d), 280); // долгое нажатие — взять карточку
  });
}

// карточка в верхнем списке: как в экипаже, только мельче
function rosterCard(p) {
  const rc = wRelWith(p);
  const card = el('div', 'wcard2' + (wsel === p.id ? ' sel' : '') + (rc ? ' ' + rc : ''));
  card.dataset.id = p.id; card.tabIndex = 0; card.setAttribute('role', 'button');
  card.title = 'Перетащите в вахту; касание выбирает, клавиши 1, 2, 3 и стрелки ← → переносят';
  card.append(watchHead(p, 44));
  const info = el('div', 'wc-info');
  const bad = fillWatchInfo(info, p);
  if (bad.length) card.classList.add('bad');
  card.append(info);
  card.setAttribute('aria-label', `${fullName(p)}, ${postName(p)}, ${W_TITLE[p.watch].toLowerCase()}. ${bad.join('; ') || 'годен'}. Клавиши 1, 2, 3 или стрелки влево и вправо — перевести в другую вахту.`);
  bindWatchNode(card, p);
  return card;
}

// портрет в столбике вахты; при наведении — всё то же, что на карточке
function watchTile(p, station) {
  const bad = C.watchMisfit(p).length || C.onLeave(S, p) || (S.nurses && S.nurses[p.id]);
  const rc = wRelWith(p);
  const tile = el('div', 'wtile' + (wsel === p.id ? ' sel' : '') + (bad ? ' bad' : '') + (rc ? ' ' + rc : ''));
  tile.dataset.id = p.id; tile.tabIndex = 0; tile.setAttribute('role', 'button');
  tile.setAttribute('aria-label', `${fullName(p)}, ${postName(p)}${station ? ', ' + station : ''}. Наведите — вся справка; клавиши 1, 2, 3 или стрелки влево и вправо — перевести в другую вахту.`);
  tile.append(portraitEl(p, 48), el('span', 'wtn', p.last), el('span', 'wtp', postName(p)));
  if (station) tile.append(el('span', 'wts', station));
  tile.addEventListener('mouseenter', () => { if (!wdrag?.active) showTip(p, tile); });
  tile.addEventListener('mouseleave', hideTip);
  tile.addEventListener('focus', () => { if (tile.matches(':focus-visible')) showTip(p, tile); });
  tile.addEventListener('blur', hideTip);
  bindWatchNode(tile, p);
  return tile;
}

// всплывающая справка о человеке
let wtip = null;
function hideTip() { if (wtip) wtip.hidden = true; }
function showTip(p, anchor, touch) {
  if (!wtip) { wtip = el('div', 'wtip'); wtip.setAttribute('role', 'tooltip'); document.body.append(wtip); }
  wtip.textContent = '';
  wtip.classList.toggle('touch', !!touch); // на сенсоре справку можно листать
  const d = el('div', 'wtip-in');
  d.append(watchHead(p, 72));
  const info = el('div', 'wc-info'); fillWatchInfo(info, p); d.append(info);
  wtip.append(d); wtip.hidden = false;
  const r = anchor.getBoundingClientRect(), tr = wtip.getBoundingClientRect();
  let left, top;
  if (touch) { left = Math.max(8, (innerWidth - tr.width) / 2); top = Math.max(8, innerHeight - tr.height - 12); }
  else {
    left = r.right + 10; top = r.top - 8;
    if (left + tr.width > innerWidth - 8) left = r.left - tr.width - 10;
    left = Math.max(8, Math.min(innerWidth - tr.width - 8, left));
    top = Math.max(8, Math.min(innerHeight - tr.height - 8, top));
  }
  wtip.style.left = Math.round(left) + 'px'; wtip.style.top = Math.round(top) + 'px';
}

function fillReqs(box, e, st) {
  box.textContent = '';
  const rows = [
    [st.chief, 'Начальник', st.chief ? `${postName(st.chief)} ${st.chief.last}` : 'вакантно', 'По уставу каждой вахте даётся офицер или унтер-офицер', true],
    [st.helm, 'Рулевой', st.helm ? `${postName(st.helm)} ${st.helm.last} (руль: ${word(st.helm.sk.helm)})` : 'вакантно', 'Рулевой — годный человек с навыком руля не ниже 45', true],
    [st.lookout, 'Вперёдсмотрящий', st.lookout ? `${postName(st.lookout)} ${st.lookout.last}` : 'вакантно', 'Годный человек с острым глазом на бак: паруса, берег, огни', false],
    [st.lot, 'Лотовой', st.lot ? `${postName(st.lot)} ${st.lot.last}` : 'вакантно', 'Бросает лот и мерит глубину', false],
    [st.orderly, 'Вестовой', st.orderly ? `${postName(st.orderly)} ${st.orderly.last}` : 'вакантно', 'Служит при капитане: подаёт журналы, карты, будит к вахте', false],
    [e.able.length >= C.WATCH_MIN, 'Годных людей', e.able.length >= C.WATCH_MIN ? String(e.able.length) : `${e.able.length} из ${C.WATCH_MIN}`, 'Больные и негодные в счёт не идут', true]
  ];
  for (const [p, label, text, tip, must] of rows) {
    const s = el('span', 'wreq ' + (p ? 'ok' : must ? 'bad' : 'vac'), `${label}: ${text}`);
    s.title = tip; box.append(s);
  }
}

function watchBoard(page) {
  const alive = C.alive(S);
  if (wsel && !alive.some(p => p.id === wsel)) wsel = null;
  hideTip();
  const hint = el('p', 'whint');
  page.append(hint);
  // верх: весь экипаж от офицеров к матросам, внутри должности — по опытности
  const roster = el('div', 'wroster' + (wsel ? ' assigning' : ''));
  alive.slice().sort(rosterSort).forEach(p => roster.append(rosterCard(p)));
  page.append(el('h2', '', 'Экипаж'), roster);
  page.append(el('h2', '', 'Вахты'));
  // низ: три столбика с портретами
  const board = el('div', 'wboard' + (wsel ? ' assigning' : ''));
  const cols = [el('div'), el('div'), el('div')];
  cols.forEach(col => board.append(col));
  page.append(board);
  // липкая строка внизу: утвердить роспись и составить заново
  const foot = el('div', 'wfoot');
  page.append(foot);
  wpage = { page, hint, roster, board, cols, foot };
  for (let w = 0; w < 3; w++) fillCol(cols[w], w);
  refreshHint();
  fillFoot();
}

// ---------- решения ----------
let shown = '';
function showCard() {
  const box = $('card'), c = running && !S.over ? S.cards[0] : null;
  if (!c) { if (S?.over && running) return showOver(); box.hidden = true; shown = ''; return; }
  const key = c.id + c.t + (c.council ? 'c' : '');
  if (key === shown) return;
  shown = key; input.blur(); sug.hidden = true; close();
  const d = E.cardDef(c), sec = el('section');
  sec.setAttribute('role', 'dialog'); sec.setAttribute('aria-label', d.title);
  sec.append(el('h2', '', d.title), el('p', '', d.text(c.ctx)));
  if (c.council) { const v = el('div', 'views'); c.council.forEach(m => v.append(el('p', '', `${m.who}: «${m.say}».`))); sec.append(v); }
  d.options(c.ctx).forEach((o, i) => { const b = el('button', 'act', o.t); b.onclick = () => { say('Вы', o.t, 'me', d.title); E.choose(i); shown = ''; showCard(); }; sec.append(b); });
  if (d.danger && !c.council) { const b = el('button', 'act', 'Созвать консилиум (двадцать минут)'); b.onclick = () => { E.council(); showCard(); }; sec.append(b); }
  box.textContent = ''; box.append(sec); box.hidden = false;
}
function showOver() {
  const o = S.over; if (!o || shown === 'over') return;
  shown = 'over'; close();
  const box = $('card'), sec = el('section', 'over');
  sec.append(el('h2', '', o.title)); o.lines.forEach(l => sec.append(el('p', '', l)));
  const go = (t, f) => { const b = el('button', 'act', t); b.onclick = () => { box.hidden = true; shown = ''; f(); }; sec.append(b); };
  if (o.kind === 'up' || o.kind === 'ok') go('Продолжить службу', E.resumeService);
  go('Начать новую кампанию', () => { try { localStorage.removeItem(SAVE); } catch {} running = false; intro(true); });
  box.textContent = ''; box.append(sec); box.hidden = false;
}
function shipPage(page) {
  page.append(el('h2', '', 'Постбот «Ластка»'));
  page.append(el('p', '', 'Лёгкий постбот Балтийского флота. Взят у шведов: кутер «Snapp Opp», переделанный в почтовое судно и названный «Ласткой».'));
  const box = el('div', 'scroll');
  box.innerHTML = `<svg viewBox="0 0 640 330" role="img" aria-label="Продольный разрез кутера «Ластка»" style="min-width:560px;width:100%;max-width:760px">
  <g fill="none" stroke="currentColor" stroke-width="2">
   <path d="M60 228 L560 228 Q545 275 490 292 L130 292 Q75 280 60 228Z"/><path d="M80 252 H535"/><path d="M175 252V292M300 252V292M440 252V292"/><path d="M150 228V252M420 228V252"/>
   <path d="M295 228V30" stroke-width="4"/><path d="M548 224 L630 196" stroke-width="4"/>
   <path d="M295 200 L70 205 M295 85 L140 45" /><path d="M140 45 L70 205" stroke-dasharray="4 4"/><path d="M295 45 L625 197 M295 95 L545 222" stroke-dasharray="4 4"/><path d="M245 55H345M225 120H365"/>
  </g>
  <g fill="currentColor" font-size="13">
   <text x="165" y="140">грот на гике и гафеле</text><text x="352" y="72">топсель</text><text x="420" y="160">стаксель</text><text x="530" y="150">кливер</text><text x="575" y="188">бушприт</text>
   <text x="70" y="221">шканцы, румпель</text><text x="300" y="221">шкафут</text><text x="470" y="221">бак, шпиль</text>
   <text x="90" y="246">каюта капитана</text><text x="250" y="246">кубрик и камбуз</text><text x="430" y="246">форпик: канаты</text>
   <text x="100" y="278">крюйт-камера</text><text x="190" y="278">провизия, вино</text><text x="325" y="278">трюм: груз</text><text x="447" y="278">вода, балласт</text>
   <text x="240" y="316">киль и каменный балласт</text>
  </g></svg>`;
  page.append(box);
  for (const [t, d] of [
    ['Капитан', 'Отвечает за судно, людей, припасы и предписание. Сам не тянет снастей: отдаёт приказания.'],
    ['Шхипер (мичман)', 'Припасы, груз, якоря и порядок на палубе.'],
    ['Штурман', 'Ведёт счисление по лагу и компасу, берёт пеленги, пишет свой журнал.'],
    ['Боцман и боцманмат', 'Паруса и такелаж. Каждое утро и после крепкого ветра боцман осматривает оснастку.'],
    ['Квартирмейстеры', 'Стоят у румпеля и командуют шлюпкой.'],
    ['Гардемарины и матросы', 'Шесть гардемаринов и навигаторских учеников по указу 1724 года, матросы, юнга.'],
    ['Мастеровые, писарь, кашевар', 'Плотник следит за водой и корпусом, парусник за парусами, писарь за бумагами, кашевар за котлом.'],
    ['Время на борту', 'Три вахты по четыре часа. Каждые полчаса бьют склянки, от одной до восьми. Направления считают по 32 румбам.']
  ]) { const p = el('p'); p.append(el('b', '', t + '. '), d); page.append(p); }
}
function options(page) {
  page.append(el('h2', '', 'Настройки'));
  const row = (label, opts, cur, set) => {
    const r = el('div', 'row'); r.append(el('span', '', label));
    opts.forEach(([v, t]) => { const b = el('button', v === cur ? 'act on' : 'act', t); b.onclick = () => { set(v); store(CFG, cfg); gfx.setQuality(gfxOpt()); render(); }; r.append(b); });
    page.append(r);
  };
  const o = gfxOpt(), custom = (k, v) => cfg.custom = { ...(cfg.custom || {}), [k]: v };
  row('Качество', [['low', 'Телефон'], ['mid', 'Среднее'], ['high', 'Высокое']], cfg.preset, v => { cfg.preset = v; cfg.custom = null; });
  row('Чёткость', [[0.6, 'Низкая'], [1, 'Обычная'], [1.6, 'Высокая']], o.px === 0.75 ? 0.6 : o.px, v => custom('px', v));
  row('Кадров в секунду', [[30, '30'], [45, '45'], [60, '60']], o.fps, v => custom('fps', v));
  row('Кильватерная рябь', [[0, 'Выкл'], [192, 'Вкл'], [384, 'Подробная']], o.ripple, v => custom('ripple', v));
  row('Облака', [[0, 'Выкл'], [1, 'Вкл']], o.clouds, v => custom('clouds', v));
  row('Лес на берегу', [[1500, 'Редкий'], [4500, 'Средний'], [11000, 'Густой']], o.trees, v => custom('trees', v));
  row('Тени на судне', [[0, 'Выкл'], [1024, 'Вкл'], [2048, 'Чёткие']], o.shadow, v => custom('shadow', v));
  row('Отражение в воде', [[0, 'Выкл'], [512, 'Вкл']], o.mirror, v => custom('mirror', v));
  const gpu = el('div', 'row'); gpu.append(el('span', '', 'WebGPU (проба)'));
  for (const [v, t] of [[false, 'Выкл'], [true, 'Вкл']]) { const b = el('button', v === !!cfg.webgpu ? 'act on' : 'act', t); b.onclick = () => { cfg.webgpu = v; store(CFG, cfg); if (running) store(SAVE, S); location.reload(); }; gpu.append(b); }
  page.append(gpu);
  page.append(el('p', '', `Сейчас рисует Babylon.js через ${gfx.backend}.` + (gfx.fallback ? ' WebGPU не поднялся — остались на WebGL 2.' : '')));
  row('Шум ветра и волн', [[false, 'Выкл'], [true, 'Вкл']], cfg.sound, v => { cfg.sound = v; sound(); });
  row('Крупный текст', [[false, 'Нет'], [true, 'Да']], cfg.big, v => { cfg.big = v; document.body.classList.toggle('big', v); });
  page.append(el('h2', '', 'Игра'));
  const again = el('button', 'act', 'Начать заново');
  again.onclick = () => { if (again.dataset.sure) { try { localStorage.removeItem(SAVE); } catch {} running = false; close(); intro(true); } else { again.dataset.sure = 1; again.textContent = 'Точно? Сохранение пропадёт'; } };
  page.append(again);
  page.append(el('h2', '', 'Модели кораблей'));
  page.append(el('p', '', 'Из репозитория vnv-ax/kapitan-parusnika. Изменены для игры: сетка и текстуры облегчены, паруса кутера построены заново.'));
  const ul = el('ul'); const M = 'Museovirasto (Finnish Heritage Agency)';
  for (const [name, who, lic, slug] of [
    ['Baltic cutter, Snapp Opp type', M, 'CC BY 4.0', 'baltic-cutter-snapp-opp-type-2b4afbe5ce054b2489fc11fc18e156ae'],
    ['Russian archipelago frigate Svjatoi Nikolai', M, 'CC BY 4.0', 'russian-archipelago-frigate-svjatoi-nikolai-2e0c2c37a55f48bba314c894ca5e5f0b'],
    ['Russian chebeque Minerva', M, 'CC BY 4.0', 'russian-chebeque-minerva-634837dd7f314aefa848e4c16fa5304d'],
    ['Swedish Hemmema Styrbjörn', M, 'CC BY 4.0', 'swedish-hemmema-styrbjorn-cb2b17c7a84747449ebe68326beb9fca'],
    ['Ship 07', 'agt14032013', 'CC BY 4.0', 'ship-07-aa84647ea9944776bd798aebb1522d95'],
    ['Dutch Ship Medium', 'Console Art Cybernetic', 'Sketchfab Standard', 'dutch-ship-medium-e9636c857e9e4f8690574ac3a74f8cba']]) {
    const li = el('li'), a = el('a', '', name); a.href = 'https://sketchfab.com/3d-models/' + slug; a.target = '_blank'; a.rel = 'noopener';
    li.append(a, ` — ${who}, ${lic}`); ul.append(li);
  }
  page.append(ul);
  page.append(el('p', '', 'Небо: рассеяние света по методу из статьи Максима Хеккеля. Кильватерная рябь: волновое уравнение, приём как в водных симуляциях на CodePen.'));
}
// Карта — гравюра chart.jpg; поверх неё только то, что знает штурман: счисление, пометки, замеченные мели.
const sheet = new Image();
let sheetDraw = null;
sheet.onload = () => sheetDraw?.();
sheet.src = './chart.jpg';
let view = null; // { x, y — центр в пикселях карты; k — увеличение }
function barText() {
  const r = G.barometerReading();
  const who = r.by ? `${postName(r.by)} ${r.by.last}` : '';
  const cap = who ? who[0].toUpperCase() + who.slice(1) : 'Смотрит';
  const lead = r.by?.role === 'navigator' ? `${cap} смотрит` : `${cap} за штурмана смотрит`;
  return `${lead}: ${r.text} дюйма ртутного столба — ${r.word}.`;
}
function chartView(page) {
  const c = el('canvas', 'chart'), note = el('p', 'cnote'), tools = el('div', 'ctools');
  c.setAttribute('aria-label', 'Карта Финского залива');
  note.append(el('span', '', `Круг — место по счислению, ±${(S.err / G.MILE).toFixed(1)} мили. Коснитесь — пометка.`));
  const main = el('div', 'chartmain'); main.append(c, note, tools);
  // барометр лежит сбоку от карты: его можно приблизить и покрутить
  const side = el('aside', 'barside');
  const bcv = el('canvas', 'barview');
  bcv.setAttribute('aria-label', 'Барометр: тяните, чтобы повернуть, колесо или щипок — приблизить');
  const bread = el('p', 'barread'), bhint = el('p', 'bhint', 'Показание снимает штурман. Тяните, чтобы повернуть; колесо — приблизить.');
  side.append(el('h3', '', 'Барометр'), bcv, bread, bhint);
  const split = el('div', 'chartsplit'); split.append(main, side);
  page.append(split);
  const readBar = () => { bread.textContent = barText(); };
  readBar();
  barTimer = setInterval(readBar, 1000);
  requestAnimationFrame(() => {
    if (!bcv.isConnected) return;
    try {
      barViewer = createModelViewer(bcv, './barometer.glb', { baseX: -Math.PI / 2, yaw: 0, pitch: 0.12, dist: 2.3, bg: [0.949, 0.937, 0.91, 1] });
      barViewer.ready.catch(() => { bhint.textContent = 'Модель барометра не загрузилась.'; });
      barViewer.start();
    } catch { bhint.textContent = 'Модель барометра не загрузилась.'; }
  });
  const q = chartPx(S.pos);
  const g = c.getContext('2d');
  let W = 0, H = 0;
  const fit = () => Math.min(W / CHART.w, H / CHART.h);
  const clampView = () => {
    view.k = Math.max(fit(), Math.min(4, view.k));
    // лист не уезжает за край окна; если он меньше окна — стоит посередине
    const hold = (v, size, sheet) => { const half = size / 2 / view.k; return half * 2 >= sheet ? sheet / 2 : Math.max(half, Math.min(sheet - half, v)); };
    view.x = hold(view.x, W, CHART.w); view.y = hold(view.y, H, CHART.h);
  };
  const draw = () => {
    if (!c.isConnected) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = c.clientWidth; H = c.clientHeight; c.width = W * dpr; c.height = H * dpr;
    // впервые показываем кусок Кронштадт — Нарва вокруг судна
    view ||= { x: q.x, y: q.y, k: Math.max(fit(), Math.min(W / 800, H / 600)) };
    clampView();
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const X = x => (x - view.x) * view.k + W / 2, Y = y => (y - view.y) * view.k + H / 2;
    if (sheet.complete && sheet.naturalWidth) g.drawImage(sheet, X(0), Y(0), CHART.w * view.k, CHART.h * view.k);
    const at = p => { const m = chartPx(p); return [X(m.x), Y(m.y)]; };
    const red = '#a3231a'; g.strokeStyle = red; g.fillStyle = red; g.lineWidth = 1.5;
    g.setLineDash([3, 3]);
    for (const s of SHOALS) if (S.marks.includes(s.name)) { g.beginPath(); g.arc(...at(s), s.r / M * view.k + 2, 0, 7); g.stroke(); }
    g.setLineDash([]);
    g.font = '18px "PT Serif",Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const m of S.xmarks || []) g.fillText('×', ...at(m));
    const [px, py] = at(S.pos), h = S.ship.hdg * G.D2R;
    g.beginPath(); g.arc(px, py, Math.max(6, S.err / M * view.k), 0, 7); g.stroke();
    g.beginPath(); g.arc(px, py, 2.5, 0, 7); g.fill();
    g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.sin(h) * 28, py - Math.cos(h) * 28); g.stroke();
    // ветер: стрелка туда, куда дует
    const w = S.wind.dir * G.D2R, cx = 34, cy = 34, dx = -Math.sin(w) * 16, dy = Math.cos(w) * 16;
    g.fillStyle = '#f2efe8'; g.beginPath(); g.arc(cx, cy, 24, 0, 7); g.fill();
    g.strokeStyle = g.fillStyle = '#1b1a17';
    g.beginPath(); g.moveTo(cx - dx, cy - dy); g.lineTo(cx + dx, cy + dy); g.stroke();
    g.beginPath(); g.arc(cx + dx, cy + dy, 3.5, 0, 7); g.fill();
  };
  const zoom = (f, sx = W / 2, sy = H / 2) => {
    const k = Math.max(fit(), Math.min(4, view.k * f)), ux = (sx - W / 2), uy = (sy - H / 2);
    view.x += ux / view.k - ux / k; view.y += uy / view.k - uy / k; view.k = k; draw();
  };
  for (const [t, label, f] of [['+', 'Крупнее', () => zoom(1.4)], ['−', 'Мельче', () => zoom(1 / 1.4)], ['◎', 'К судну', () => { Object.assign(view, chartPx(S.pos)); draw(); }]]) {
    const b = el('button', '', t); b.setAttribute('aria-label', label); b.onclick = f; tools.append(b);
  }
  const pts = new Map(); let moved = 0, pinch = 0;
  const local = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.onpointerdown = e => { pts.set(e.pointerId, local(e)); c.setPointerCapture(e.pointerId); if (pts.size === 1) moved = 0; else moved = 99; };
  c.onpointermove = e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const n = local(e), dx = n[0] - p[0], dy = n[1] - p[1];
    pts.set(e.pointerId, n); moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 1) { view.x -= dx / view.k; view.y -= dy / view.k; clampView(); draw(); }
    else { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; }
  };
  c.onpointercancel = e => { pts.delete(e.pointerId); pinch = 0; };
  c.onpointerup = e => {
    const tap = pts.size === 1 && moved < 6, [sx, sy] = local(e);
    pts.delete(e.pointerId); pinch = 0;
    if (!tap) return;
    const x = view.x + (sx - W / 2) / view.k, y = view.y + (sy - H / 2) / view.k;
    (S.xmarks ||= []).push(P(x, y)); if (S.xmarks.length > 30) S.xmarks.shift(); draw();
  };
  c.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), ...local(e)); }, { passive: false });
  sheetDraw = draw;
  requestAnimationFrame(draw);
  requestAnimationFrame(() => barViewer?.resize());
}
addEventListener('resize', () => tab === 'chart' && sheetDraw?.());

// ---------- звук ветра ----------
let audio;
function sound() {
  try {
    if (cfg.sound && !audio) {
      const ctx = new AudioContext(), buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = buf.getChannelData(0);
      let v = 0; for (let i = 0; i < d.length; i++) { v = (v + (Math.random() * 2 - 1) * 0.06) * 0.985; d[i] = v; }
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(f).connect(gain).connect(ctx.destination); src.start(); audio = { ctx, f, gain };
    }
    if (audio) cfg.sound ? audio.ctx.resume() : audio.ctx.suspend();
  } catch {}
}

// ---------- начало ----------
function intro(fresh) {
  const box = $('intro'); box.hidden = false; $('bar').hidden = true; $('talk').textContent = '';
  let crew = makeCrew(cfg.crewSize);
  const hot = window.__hot?.v === 3 ? window.__hot : null;
  const saved = !fresh && (hot || load(SAVE));
  const list = $('roster'), csize = $('csize'), csizeVal = $('csizeVal');
  csize.min = CREW_MIN; csize.max = CREW_MAX; csize.value = cfg.crewSize;
  const showSize = () => csizeVal.textContent = `${cfg.crewSize} ${crewWord(cfg.crewSize)}`;
  const show = () => {
    list.textContent = '';
    for (const p of crew) { const li = el('li'); li.append(el('b', '', fullName(p)), ` — ${postName(p)}${p.nat !== 'ru' ? ', ' + NATION[p.nat] : ''}; ${SKILLS[ROLES[p.role].main[0]]}: ${word(p.sk[ROLES[p.role].main[0]])}`); list.append(li); }
  };
  showSize(); show();
  csize.oninput = () => { cfg.crewSize = +csize.value; store(CFG, cfg); showSize(); crew = makeCrew(cfg.crewSize); show(); };
  $('reroll').onclick = () => { crew = makeCrew(cfg.crewSize); show(); };
  $('cont').hidden = !saved;
  $('go').textContent = saved ? 'Новая кампания' : 'Принять командование';
  const start = data => {
    box.hidden = true; $('bar').hidden = false; running = true;
    shown = ''; $('card').hidden = true;
    if (data) S = G.loadGame(data);
    else { S = G.newGame(crew); V.init(); G.journal('Принял командование лёгким постботом «Ластка» — бывшим шведским кутером «Snapp Opp». Стоим на Малом рейде Кронштадта.'); G.report(G.by('michman'), `Ваше благородие, команда построена, ${S.crew.length} ${crewWord(S.crew.length)}. Извольте утвердить роспись вахт и принять предписание.`, 1); }
    gfx.setTraffic(S.traffic); sound();
    if (data) G.report(G.by('michman'), 'С возвращением, ваше благородие. Начатые работы прикажите повторить.');
    say('Подсказка', 'Строка внизу — все приказы.', 'hint');
  };
  let sure = false;
  $('go').onclick = () => {
    if (saved && !sure) { sure = true; $('go').textContent = 'Точно? Сохранение пропадёт'; return; }
    start(null);
  };
  $('cont').onclick = () => start(saved);
}

async function main() {
  document.body.classList.toggle('big', cfg.big);
  try { gfx = await createGfx($('sea'), { ...gfxOpt(), webgpu: cfg.webgpu || new URLSearchParams(location.search).has('webgpu') }); }
  catch (e) { $('fail').hidden = false; $('fail').textContent = 'Не удалось запустить 3D: ' + e.message; throw e; }
  window.__gfx = gfx; window.__G = G; window.__E = E; window.__V = V;
  // дизайн-режим портретов: палитры живые — правьте цвета и зовите redraw()
  window.__portraits = { palettes: PORTRAIT_PALETTES, draw: drawPortrait, redraw: () => { if (tab) render(); } };
  G.onReport(r => say(r.who, r.text, r.level >= 2 ? 'alarm' : ''));
  gfx.canvas.addEventListener('seatap', () => { input.blur(); sug.hidden = true; });
  $('page').addEventListener('scroll', hideTip, { passive: true });
  // клавиатура телефона не должна закрывать строку
  const vv = window.visualViewport;
  if (vv) { const fit = () => document.documentElement.style.setProperty('--kb', Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px'); vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); }

  // за стартовым листом море уже живёт
  const demo = () => ({ t: G.timeOf(5, 1, 6), scale: 1, overcast: 0.25, fog: 0, rain: 0, jobs: [], allHands: false, wind: { dir: 50, spd: 6 }, ship: { x: PORTS[0].x - 2500, z: PORTS[0].z - 600, hdg: 250, u: 0, lee: 0, heel: 0, side: 1, awa: 160, boom: 70, reefs: 0, water: 0, sails: { main: 1, stay: 1, jib: 1, top: 1 } } });
  const idle = demo();
  let last = performance.now(), acc = 0, saveT = 0, pageT = 0;
  const loop = now => {
    requestAnimationFrame(loop);
    const el_ = Math.max(0, (now - last) / 1000); last = now;
    acc += Math.min(el_, 0.25);
    if (acc < 1 / gfx.fps - 0.004) return;
    const real = acc; acc = 0;
    const dt = Math.min(real, 0.05); // при провале кадра игровое время не прыгает вперёд
    if (running) {
      G.step(dt);
      if (S.waitTo && S.t >= S.waitTo) { S.waitTo = null; S.scale = 1; G.report('Вестовой', 'Ваше благородие, пятый час. Извольте вставать.', 1); }
      showCard();
      const s = S.ship;
      input.placeholder = S.scale > 1 ? `Время ×${S.scale} · ${G.dateShort()} ${G.timeStr()}` : 'Прикажите…';
      timeInd();
      if ((saveT += dt) > 5) { saveT = 0; store(SAVE, S); }
      if ((pageT += dt) > 2 && (tab === 'log' || tab === 'talk')) {
        pageT = 0;
        const note = $('page').querySelector('input.note'); // недописанную запись не стираем
        if (!note || (!note.value && document.activeElement !== note)) render();
      }
      if (tab === 'cases' && casesSig() !== shownSig) render();
      if (audio && cfg.sound) { audio.gain.gain.value = 0.25 + S.wind.spd * 0.045; audio.f.frequency.value = 200 + S.wind.spd * 45 + Math.abs(s.u) * 40; }
    } else idle.ship.x -= dt * 2;
    gfx.frame(running ? S : idle, dt);
  };
  requestAnimationFrame(loop);
  addEventListener('pagehide', () => running && store(SAVE, S));
  const boot = data => { window.__hot = data?.S; if (data?.S && data.running) { intro(false); $('cont').click(); } else intro(false); };
  gfx.ready.then(() => $('loading').hidden = true).catch(e => { $('loading').textContent = 'Модель кутера не загрузилась: ' + e.message; });
  window.claude?.hot?.snapshot?.(() => ({ S: running ? S : null, running }));
  window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data ?? {});
}
main();
