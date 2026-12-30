// «Проблемы в коллективе»: дела собираются из деталей и тянутся часами и днями, суд вершит капитан.
// Сперва решается, что было на самом деле, и уже из этого выводятся улики и показания.
// Всё состояние — простые данные, чтобы дело переживало сохранение. Без графики: гоняется в Node.
import * as G from './sim.js';
import * as C from './crew.js';
import * as V from './service.js';
import { ROLES, postName, fullName, rnd, irnd, pick, clamp, record, knowRel } from './people.js';

const S = () => G.S;
const person = id => S().crew.find(p => p.id === id);
export const nm = id => { const p = typeof id === 'object' ? id : person(id); return p ? `${postName(p)} ${p.last}` : 'выбывший'; };
const cn = (c, id) => person(id) ? nm(id) : c.names[id];
const cap = t => t[0].toUpperCase() + t.slice(1);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = irnd(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const H = 3600;
const MAX_OPEN = 2, MAX_MINOR = 2;
const ARTEL = ['', 'первой', 'второй', 'третьей'];
const officer = p => !!ROLES[p.role].officer;
export const novice = p => !officer(p) && (p.service <= 2 || p.role === 'boy' || p.role === 'cadet');

function ensure() {
  const s = S();
  s.cases ||= []; s.caseSeq ||= 0; s.expel ||= []; s.echo ||= [];
  return s.cases;
}
export const openCases = () => ensure().filter(c => !c.closed);
const bump = c => { c.rev = (c.rev || 0) + 1; S().caseRev = (S().caseRev || 0) + 1; };

const TRIGGERS = {
  aground: 'После того как сели на мель, в команде ищут виноватых.',
  storm: 'В шторм, пока всем было не до того, случилось неладное.',
  late: 'Срок вышел, люди злы и валят друг на друга.',
  sleep: 'Люди не спят которую вахту, и всякая мелочь кончается бедой.',
  random: 'Дело всплыло среди обычной службы.'
};

// ---------- что случается ----------
const KINDS = {
  loss: {
    sev: 2, law: 'Припасы на счету: за каждую пропажу отвечаете вы.',
    variants: [
      { title: 'Пропало вино из бочки', scene: 'затычку вынимали ножом', item: 'порожнюю фляжку, пахнущую вином' },
      { title: 'Пропали сухари', scene: 'мешок вспорот и наскоро зашит чужой ниткой', item: 'сухари, увязанные в тряпицу' },
      { title: 'Пропал плотничий инструмент', scene: 'ящик отперт без взлома', item: 'долото с клеймом плотника' }
    ],
    motives: ['need', 'drink', 'revenge']
  },
  damage: {
    sev: 3, law: 'Умышленная порча снасти губит судно и людей.',
    variants: [
      { title: 'Перерезан фал', scene: 'конец срезан ножом наполовину, а не перетёрт', item: 'нож с пеньковой трухой на лезвии' },
      { title: 'Испорчена помпа', scene: 'кожаный клапан вырван руками', item: 'лоскут кожи от клапана' },
      { title: 'Залит водой порох сигнальной пушки', scene: 'картузы облиты из ведра', item: 'мокрую ветошь в пороховой пыли' }
    ],
    motives: ['revenge', 'fear', 'clumsy']
  },
  injury: {
    sev: 3, law: 'Кто товарища изувечит, тому жестокое наказание.',
    variants: [
      { title: 'Матрос упал в трюм', scene: 'крышка люка снята и не поставлена, рядом следы потасовки', item: 'оторванную пуговицу с кафтана пострадавшего' },
      { title: 'Блок сорвался на голову', scene: 'стопор отдан рукою, сам он не отходит', item: 'стопорный клин' }
    ],
    motives: ['revenge', 'clumsy', 'drink']
  },
  post: {
    sev: 2, law: 'Кн. IV, арт. 24 и 27: за сон и самовольный уход с вахты взыскивают строго.',
    variants: [
      { title: 'Брошен пост на вахте', scene: 'фонарь погашен, на месте вахтенного примята ветошь для лежанки', item: 'кисет, набитый у самого фонаря' },
      { title: 'Приказ не исполнен', scene: 'якорный буй так и лежит непривязанный, конец брошен', item: 'свайку, забытую у каната' }
    ],
    motives: ['fear', 'drink', 'clumsy']
  }
};
export const MOTIVES = {
  need: { t: 'нужда: дома голодают', mild: true },
  drink: { t: 'пьянство', mild: false },
  revenge: { t: 'месть за старую обиду', mild: false },
  fear: { t: 'страх: робел и не посмел доложить', mild: true },
  clumsy: { t: 'неумение: хотел как лучше', mild: true }
};

// ---------- участники ----------
const pool = () => C.alive(S()).filter(p => !p.over);
const lower = () => pool().filter(p => !officer(p) && !['bosun', 'mate'].includes(p.role));
// виноватыми чаще оказываются новенькие и неумелые
function weighted(list) {
  const w = list.map(p => 1 + (novice(p) ? 2 : 0) + (p.t.disc < 40 ? 1 : 0) + (p.grudge > 30 ? 1 : 0));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  return list.find((p, i) => (r -= w[i]) < 0) || list[0];
}
const tie = (a, b, v) => { a.rel[b.id] = b.rel[a.id] = v; };

function buildCommon(kindKey, trigger) {
  const kind = KINDS[kindKey], v = pick(kind.variants);
  const low = lower(); if (low.length < 5) return null;
  const culprit = weighted(low);
  // обвиняемый из другой артели: находка на месте тем самым может его оправдать
  const others = low.filter(p => p !== culprit && p.artel !== culprit.artel);
  if (!others.length) return null;
  const guiltyAccused = Math.random() < 0.3;
  const accused = guiltyAccused ? culprit : weighted(others);
  const rest = () => shuffle(pool().filter(p => p !== culprit && p !== accused));
  const accuser = pool().find(p => (p.role === 'bosun' || p.role === 'mate') && p !== culprit && p !== accused) || rest()[0];
  const free = rest().filter(p => p !== accuser && !officer(p));
  const witness = free.sort((a, b) => b.t.honest - a.t.honest)[0];
  const liar = shuffle(free.filter(p => p !== witness))[0];
  if (!accuser || !witness || !liar) return null;

  const hindrance = guiltyAccused ? 'cover' : pick(['cover', 'slander', 'planted', 'secret']);
  if (hindrance === 'cover') tie(liar, culprit, 1);
  else if (hindrance === 'slander') tie(liar, accused, -1);
  else tie(liar, culprit, 0);
  const involved = [accused, accuser, witness, liar];
  if (!involved.includes(culprit)) involved.push(culprit);
  return {
    type: 'common', kind: kindKey, trigger, title: v.title, scene: v.scene, item: v.item, law: kind.law, sev: kind.sev,
    culprit: culprit.id, accused: accused.id, accuser: accuser.id, witness: witness.id, liar: liar.id,
    motive: pick(kind.motives), hindrance, mark: culprit.artel,
    who: shuffle(involved).map(p => p.id),
    complaint: `${TRIGGERS[trigger]} ${cap(nm(accuser))} докладывает: «${v.title}. Я так полагаю, что это ${nm(accused)}».`
  };
}

// субординация: муштра и побои. Правда одна из трёх: лютует старший, виноват нижний чин, или его подзудил третий
function buildSub(trigger) {
  const seniors = pool().filter(p => ['bosun', 'mate', 'michman', 'navigator'].includes(p.role));
  const low = lower();
  if (!seniors.length || low.length < 4) return null;
  const senior = [...seniors].sort((a, b) => b.t.temper + rnd(0, 40) - a.t.temper - rnd(0, 40))[0];
  const junior = weighted(low);
  const rest = shuffle(low.filter(p => p !== junior));
  const witness = [...rest].sort((a, b) => b.t.honest - a.t.honest)[0];
  const provoker = rest.find(p => p !== witness), liar = rest.find(p => p !== witness && p !== provoker);
  if (!provoker || !liar) return null;
  const truth = pick(['senior', 'junior', 'provoker']);
  const culprit = { senior, junior, provoker }[truth];
  tie(junior, senior, -1);
  if (truth === 'provoker') { tie(provoker, junior, 1); tie(provoker, senior, -1); }
  if (truth === 'senior') tie(liar, senior, 1); else tie(liar, junior, 1);
  const title = pick(['Побои на палубе', 'Бунт против муштры', 'Поднял руку на старшего']);
  return {
    type: 'sub', kind: 'sub', trigger, title, truth, sev: truth === 'junior' ? 3 : 2,
    law: 'Кн. I, ст. 2: нижние чины послушны унтерам и офицерам. Но и бить без вины старшему не велено.',
    culprit: culprit.id, accused: junior.id, accuser: senior.id, senior: senior.id, junior: junior.id,
    witness: witness.id, liar: liar.id, provoker: provoker.id,
    motive: truth === 'junior' ? pick(['fear', 'revenge', 'drink']) : truth === 'senior' ? pick(['drink', 'revenge']) : 'revenge',
    who: shuffle([senior, junior, witness, provoker, liar]).map(p => p.id),
    complaint: `${TRIGGERS[trigger]} ${cap(nm(senior))} докладывает: «${cap(nm(junior))} на учении ослушался и замахнулся на меня». ${cap(nm(junior))} стоит с разбитым лицом и молчит.`
  };
}

export function openCase(trigger = 'random', kind) {
  const s = S();
  if (s.over || openCases().filter(c => c.type !== 'minor').length >= MAX_OPEN) return null;
  kind ||= pick([...Object.keys(KINDS), 'sub', 'sub']);
  const c = kind === 'sub' ? buildSub(trigger) : buildCommon(kind, trigger);
  if (!c) return null;
  Object.assign(c, { id: ++s.caseSeq, t: s.t, notes: [], done: {}, found: {}, pending: null, closed: null, twistAt: s.t + rnd(20, 40) * H, lapseAt: s.t + 120 * H, rev: 0 });
  c.names = Object.fromEntries(c.who.map(id => [id, nm(id)]));
  s.cases.push(c); bump(c);
  if (s.cases.length > 30) s.cases.splice(s.cases.findIndex(x => x.closed), 1);
  for (const id of c.who) { const p = person(id); if (p) record(p, s.t, `Причастен к делу: ${c.title}.`); }
  G.report(G.by('michman'), `Ваше благородие, неладно в команде: ${c.title.toLowerCase()}. Извольте разобрать — «Проблемы в коллективе».`, 2);
  return c;
}

// ---------- мелкие проступки новичков ----------
const MINOR = [
  { t: 'проспал смену', sev: 2, law: 'Кн. IV, арт. 24.', excuse: ['стоял две вахты кряду', 'маялся животом', ''] },
  { t: 'упустил за борт ведро со снастью', sev: 1, law: 'Казённое имущество надлежит беречь.', excuse: ['волна выбила из рук', 'никто не показал, как крепить', ''] },
  { t: 'надерзил унтеру', sev: 2, law: 'Кн. I, ст. 2: послушание старшим.', excuse: ['унтер прежде огрел его линьком', 'не разобрал приказа по молодости', ''] },
  { t: 'самовольно взял сухарь из мешка', sev: 1, law: 'Припасы на счету.', excuse: ['два дня отдавал порцию больному', 'не поспел к котлу из-за вахты', ''] },
  { t: 'ушёл греться в камбуз среди вахты', sev: 2, law: 'Кн. IV, арт. 27.', excuse: ['промок до нитки', 'кашевар сам зазвал', ''] },
  { t: 'бранился при всех матерно', sev: 1, law: 'Кн. IV, арт. 5: за брань кошки.', excuse: ['зашиб руку блоком', ''] }
];
export function openMinor() {
  const s = S();
  if (s.over || openCases().filter(c => c.type === 'minor').length >= MAX_MINOR) return null;
  const busy = new Set(openCases().flatMap(c => c.who));
  const list = lower().filter(p => novice(p) && !busy.has(p.id));
  if (!list.length) return null;
  const p = pick(list), m = pick(MINOR), excuse = pick(m.excuse);
  const c = {
    type: 'minor', kind: 'minor', id: ++s.caseSeq, t: s.t, title: `${cap(nm(p))} ${m.t}`, law: m.law, sev: m.sev, culprit: p.id, accused: p.id,
    who: [p.id], excuse, notes: [], done: {}, pending: null, closed: null, lapseAt: s.t + 48 * H, rev: 0,
    complaint: `${cap(nm(p))} ${m.t}. Служит ${p.service}-й год.${excuse ? ` Говорит в оправдание: ${excuse}.` : ' Оправданий не приводит.'}`
  };
  s.cases.push(c); bump(c);
  G.report(G.by('bosun'), `${c.title}. Ждём вашего суда («Проблемы в коллективе»).`, 1);
  return c;
}

// ---------- дознание ----------
export const ACTIONS = { ask: { t: 'Допрос', h: 1 }, search: { t: 'Обыск', h: 1.5 }, scene: { t: 'Осмотр', h: 1 }, face: { t: 'Очная ставка', h: 2 }, rumor: { t: 'Расспросы в кубрике', h: 4 } };
const key = (a, x, y) => a + ':' + [x, y].filter(Boolean).sort().join('+');
export const wasDone = (c, a, x, y) => !!c.done[key(a, x, y)];
export function act(id, a, x = null, y = null) {
  const c = ensure().find(c => c.id === id);
  if (!c || c.closed || c.pending || wasDone(c, a, x, y)) return false;
  c.pending = { a, x, y, at: S().t + ACTIONS[a].h * H }; bump(c);
  return true;
}
const note = (c, text) => { c.notes.push({ t: S().t, text }); bump(c); };
// как человек говорит — по нраву
function voice(p, text) {
  const t = p.t;
  if (t.brave < 35) return `мнётся, путается в словах: «Я, ваше благородие… это… ${text}»`;
  if (t.temper > 70) return `огрызается: «Чего с меня спрашивать? ${text}»`;
  if (t.honest > 70) return `отвечает прямо: «${text}»`;
  return `говорит, глядя в палубу: «${text}»`;
}
// сколько твёрдых улик уже на руках
const proofs = c => ['mark', 'item', 'liarBroke', 'bruise', 'egg'].filter(k => c.found[k]).length;
function confess(c, p) {
  c.found.confessed = p.id;
  const m = MOTIVES[c.motive].t;
  note(c, `${nm(p)} сознаётся: «Мой грех, ваше благородие». Причина — ${m}.`);
}

function answer(c, p) {
  const f = c.found, culprit = p.id === c.culprit;
  if (c.type === 'sub') {
    if (p.id === c.senior) return voice(p, c.truth === 'senior' ? 'Учил как положено. Молодых без линька не выучишь.' : 'Он замахнулся первым, а я лишь оборонялся.');
    if (p.id === c.junior) return voice(p, c.truth === 'senior' ? 'Бьют меня каждое учение. Я только рукой заслонился.' : c.truth === 'junior' ? 'Оступился я, а меня за это… Не замахивался.' : 'Мне сказывали, что он меня со свету сжить хочет. Вот я и не стерпел.');
    if (p.id === c.witness) { if (c.truth === 'provoker') { f.named = true; return voice(p, `${cn(c, c.provoker)} всю неделю ему в уши пел, что бить будут до смерти.`); } return voice(p, c.truth === 'senior' ? 'Линёк свистел ещё до того, как парень рот открыл.' : 'Видал, как парень первый руку занёс.'); }
    if (p.id === c.liar) return voice(p, c.truth === 'senior' ? 'Всё было по уставу, никого сверх меры не трогали.' : 'Парень и пальцем не шевельнул, сам всё видел.');
    return voice(p, c.truth === 'provoker' ? 'Я? Я и близко не стоял. Мало ли что люди болтают.' : 'Ничего не видал, был на другом конце.');
  }
  if (culprit && p.id !== c.liar) return voice(p, 'Спал я. Ничего не видал и не слыхал.');
  if (p.id === c.liar) {
    if (c.hindrance === 'cover') return voice(p, `${cn(c, c.culprit)} всю ту пору был при мне, это я твёрдо помню.`);
    if (c.hindrance === 'slander') return voice(p, `Сам видал, как ${cn(c, c.accused)} там вертелся.`);
    return voice(p, 'Ничего не знаю, в чужие дела не мешаюсь.');
  }
  if (p.id === c.witness) return voice(p, `Видал в ту пору человека из ${ARTEL[c.mark]} артели, лица не разглядел.`);
  if (p.id === c.accused) return voice(p, c.hindrance === 'secret' ? 'Где был, того сказать не могу. А греха этого на мне нет.' : 'Напраслину возводят! Я там не был.');
  return voice(p, `Обвиняю по догадке: ${cn(c, c.accused)} там крутился не раз. Своими глазами дела не видал.`);
}

function resolve(c) {
  const { a, x, y } = c.pending; c.pending = null; c.done[key(a, x, y)] = true;
  const p = x && person(x), q = y && person(y);
  if ((x && !p) || (y && !q)) return note(c, 'Человек выбыл, спросить некого.');
  const f = c.found;
  if (a === 'ask') note(c, `Допрос. ${nm(p)} ${answer(c, p)}`);
  else if (a === 'scene') {
    if (c.type === 'sub') {
      f.bruise = true;
      note(c, 'Осмотр побоев. ' + (c.truth === 'senior' ? 'На спине юноши рубцы и свежие, и недельной давности: били не раз.' : c.truth === 'junior' ? 'Старых следов нет, один свежий синяк; у старшего рассечена губа.' : 'Старых следов нет. Ударил парень с размаху, будто заранее готовился.'));
    } else {
      f.mark = true;
      note(c, `Осмотр: ${c.scene}. Рядом найдена деревянная ложка с меткой ${ARTEL[c.mark]} артели.`);
    }
  } else if (a === 'search') {
    // пустой обыск — обида, а повальные обыски злят весь кубрик
    if (p.id !== c.culprit) { p.grudge = clamp(p.grudge + 8); p.trust = clamp(p.trust - 4); }
    c.searches = (c.searches || 0) + 1;
    if (c.searches === 3) { V.rep('order', -3); G.auth(-3, 'устроил повальный обыск'); note(c, 'Боцман бурчит: третий сундук перетрясли, люди обижены.'); }
    if (c.type === 'sub') {
      if (c.truth === 'senior' && p.id === c.senior) { f.item = true; note(c, `Обыск. У старшего (${nm(p)}) — линёк с навязанными узлами и порожняя фляжка.`); }
      else if (c.truth === 'provoker' && p.id === c.provoker) { f.item = true; note(c, `Обыск. ${nm(p)}: в сундучке записка без подписи: «дождёмся, парнишка сам за нас сочтётся».`); }
      else note(c, `Обыск. ${nm(p)}: ничего, что шло бы к делу.`);
    } else if (p.id === c.culprit && !f.vanished) { f.item = true; note(c, `Обыск. ${nm(p)}: нашли ${c.item}.`); }
    else if (p.id === c.accused && c.hindrance === 'planted') note(c, `Обыск. ${nm(p)}: в мешке нашли ${c.item}. Лежит на самом верху, будто напоказ.`);
    else if (p.id === c.accused && c.hindrance === 'secret') note(c, `Обыск. ${nm(p)}: припрятана лишняя порция и чистая тряпица. К делу идёт ли — неясно.`);
    else note(c, `Обыск. ${nm(p)}: ничего, что шло бы к делу.`);
  } else if (a === 'face') {
    const pair = [p, q], has = id => pair.find(z => z.id === id);
    const liar = has(c.liar), cul = has(c.culprit), acc = has(c.accused);
    const lies = c.type === 'sub' || c.hindrance === 'cover' || c.hindrance === 'slander';
    const need = 2;
    if (c.type === 'sub' && c.truth === 'provoker' && has(c.provoker) && has(c.junior)) { f.egg = true; note(c, `Очная ставка. ${nm(c.junior)} срывается: «Ты же мне и говорил бить первым!» ${cn(c, c.provoker)} молчит.`); if (proofs(c) >= need) confess(c, person(c.provoker)); }
    else if (liar && lies && !f.liarBroke && (proofs(c) >= 1 || liar.t.brave < 40)) { f.liarBroke = true; note(c, `Очная ставка. ${nm(liar)} сбивается и берёт слова назад: выгораживал ли, наговаривал ли, а сам ничего не видал.`); }
    else if (cul && proofs(c) >= need) confess(c, cul);
    else if (acc && c.hindrance === 'secret' && !cul) { f.secret = true; note(c, `Очная ставка. ${nm(acc)} наконец признаётся: в ту пору тайком носил еду хворому товарищу. Оттого и молчал.`); }
    else note(c, `Очная ставка. ${nm(p)} и ${nm(q)} стоят каждый на своём. Прижать пока нечем.`);
  } else if (a === 'rumor') {
    const rels = [];
    for (const i of c.who) for (const j of c.who) if (i < j) { const u = person(i), v = person(j); if (u && v && u.rel[j] !== undefined && u.rel[j] !== 0) rels.push([u, v, u.rel[j]]); }
    if (rels.length) {
      note(c, 'В кубрике сказывают: ' + shuffle(rels).slice(0, 2).map(([u, v, r]) => { knowRel(S(), u.id, v.id); return `${nm(u)} и ${nm(v)} — ${r > 0 ? 'приятели' : 'на ножах'}`; }).join('; ') + '.');
    } else note(c, 'В кубрике молчат: чужих не выдают.');
  }
}

function twist(c) {
  c.twistAt = null;
  const opts = ['complaint'];
  if (c.type === 'common') { if (!c.found.item) opts.push('vanish'); opts.push('second'); if (c.hindrance === 'cover' && c.liar !== c.culprit) opts.push('takes'); }
  const k = pick(opts);
  if (k === 'vanish') { c.found.vanished = true; note(c, 'Вахтенный видел, как ночью что-то бросили за борт.'); }
  else if (k === 'second' && person(c.witness)) { const w = person(c.witness); w.hp = clamp(w.hp - 12, 10); c.found.mark = true; note(c, `Свидетеля (${cn(c, c.witness)}) побили в темноте. Бивший обронил платок с меткой ${ARTEL[c.mark]} артели.`); }
  else if (k === 'takes') note(c, `${cn(c, c.liar)} является сам: «Это я, ваше благородие, боле никто». А сам из ${ARTEL[person(c.liar)?.artel] || 'другой'} артели и подробностей не знает.`);
  else if (k === 'complaint' && person(c.accused)) { V.rep('order', -4); c.found.complained = true; note(c, `${cn(c, c.accused)} грозится подать жалобу, что дело тянут и честное имя марают.`); }
  G.report(G.by('michman'), `Дело «${c.title}» принимает дурной оборот.`, 1);
}

// ---------- суд ----------
export const PUNISH = [
  { t: 'Выговор', off: 'Выговор' },
  { t: 'Лишить чарки, две вахты вне очереди', off: 'Замечание в журнале' },
  { t: 'Вычет жалованья', off: 'Вычет месячного жалованья' },
  { t: 'Кошки у мачты', off: 'Вычет двухмесячного жалованья' },
  { t: 'Списать на берег', off: 'Отрешить и списать на берег' }
];
export const punishName = (p, lvl) => officer(p) ? PUNISH[lvl].off : PUNISH[lvl].t;

export function judge(id, pid, lvl) {
  const s = S(), c = ensure().find(c => c.id === id), p = person(pid);
  if (!c || c.closed || !p) return false;
  const motiveKnown = !!c.found?.confessed;
  const mild = (motiveKnown && MOTIVES[c.motive].mild) || !!c.excuse || (c.type !== 'sub' && novice(p));
  const due = Math.max(0, c.sev - (mild ? 1 : 0));
  const name = punishName(p, lvl);
  // сразу команда судит только по тому, что видит: сурово или мягко против вины
  if (lvl < 4) {
    p.grudge = clamp(p.grudge + lvl * 7); p.fear = clamp(p.fear + lvl * 8); p.t.disc = clamp(p.t.disc + lvl * 2);
    if (lvl === 3 && !officer(p)) p.hp = clamp(p.hp - 10, 10);
    if (lvl - due >= 2) { C.trust(s, -5, 6, 4); G.auth(-3, 'наказал не по вине сурово'); }
    else if (due - lvl >= 2) { V.rep('order', -5); G.auth(-4, 'спустил тяжкую вину'); }
    else { V.rep('order', 2); G.auth(2, 'рассудил по уставу и по совести'); }
  } else {
    V.rep('order', -8); G.auth(-8, 'избавился от человека вместо суда'); C.trust(s, -4, 4, 3);
  }
  record(p, s.t, `Суд капитана по делу «${c.title}»: ${name.toLowerCase()}.`);
  G.journal(`По делу «${c.title}»: ${fullName(p)} — ${name.toLowerCase()}.`, true);
  // а прав ли был капитан, выяснится не сразу — и не всегда
  if (c.type !== 'minor') {
    const right = pid === c.culprit;
    if (!right) p.grudge = clamp(p.grudge + 15 + lvl * 5);
    if (Math.random() < 0.65) s.echo.push({ at: s.t + rnd(30, 140) * H, right, title: c.title, pid, culprit: c.culprit, lvl });
  }
  c.closed = { t: s.t, how: `${nm(p)}: ${name.toLowerCase()}` }; c.pending = null; bump(c);
  G.report(G.by('bosun'), lvl === 4 ? (s.port ? 'Есть. Собирает пожитки.' : 'Есть. Ссадим в первой гавани.') : 'Исполнено, ваше благородие.');
  if (lvl === 4) { if (s.port) V.remove(p); else s.expel.push(p.id); }
  return true;
}
export function drop(id) {
  const c = ensure().find(c => c.id === id);
  if (!c || c.closed) return;
  if (c.type === 'minor') { pardon(c); return; }
  G.auth(-3, 'оставил дело без суда'); V.rep('order', -3);
  G.journal(`Дело «${c.title}» прекращено без взыскания.`, true);
  c.closed = { t: S().t, how: 'прекращено без взыскания' }; c.pending = null; bump(c);
}

// простить мелкую вину можно, но частое прощение распускает людей
function pardon(c) {
  const s = S(), p = person(c.culprit);
  s.pardons = (s.pardons || []).filter(t => s.t - t < 7 * 24 * H); s.pardons.push(s.t);
  if (p) { p.trust = clamp(p.trust + (c.excuse ? 10 : 5)); record(p, s.t, `Прощён капитаном: ${c.title}.`); }
  if (s.pardons.length > 2) { G.auth(-3, 'всё прощает'); V.rep('order', -3); }
  c.closed = { t: s.t, how: 'прощён' }; bump(c);
}
// списать причастного вместо суда — удар по авторитету и по мнению Адмиралтейства
function expelled(p) {
  const involved = openCases().filter(c => c.who.includes(p.id));
  if (!involved.length) return;
  G.auth(-8, 'избавился от человека вместо суда'); V.rep('order', -8); C.trust(S(), -4, 4, 3);
  G.report(G.by('clerk'), 'В конторе спросят: отчего человек списан, когда дело не разобрано?', 1);
}

function echo(e) {
  const s = S(), p = person(e.pid), real = person(e.culprit);
  if (e.right) {
    G.auth(4, 'суд оказался справедлив'); C.trust(s, 3);
    G.report('Анонимная записка', `«По делу „${e.title}“ в кубрике говорят: судил по правде».`, 1);
    return;
  }
  G.auth(-10, 'осудил невиновного'); V.rep('order', -8); C.trust(s, -6, 0, 5);
  const text = `Открылось, что по делу «${e.title}» наказан невиновный${p ? ` (${fullName(p)})` : ''}. Виноват был ${real ? fullName(real) : 'уже выбывший человек'}.`;
  if (p) { p.grudge = clamp(p.grudge + 20); p.trust = clamp(p.trust - 20); record(p, s.t, `Выяснилось: по делу «${e.title}» наказан напрасно.`); }
  G.report(G.by('michman'), text, 2); G.journal(text);
}

// ---------- когда случается ----------
const spark = (k, days) => { if (!G.flag('case_' + k, days * 24 * H)) return; openCase(k); };
function tick(h) {
  const s = S(), sh = s.ship; ensure();
  if (s.over) return;
  // осмотр, допрос и прочее занимают часы
  for (const c of openCases()) {
    c.who = c.who.filter(id => person(id));
    if (!person(c.culprit)) { c.closed = { t: s.t, how: 'виновный выбыл' }; c.pending = null; bump(c); continue; }
    if (c.pending && s.t >= c.pending.at) { resolve(c); G.report(G.by('michman'), `По делу «${c.title}» есть новости.`); }
    if (c.twistAt && s.t >= c.twistAt) twist(c);
    if (s.t >= c.lapseAt) {
      const minor = c.type === 'minor';
      G.auth(minor ? -2 : -6, 'дело заглохло без суда'); V.rep('order', minor ? -2 : -5); if (!minor) C.cheer(s, -6);
      c.closed = { t: s.t, how: 'заглохло без суда' }; c.pending = null; bump(c);
      G.report(G.by('bosun'), `Дело «${c.title}» так и заглохло. Люди говорят: капитану не до нас.`, 1);
    }
  }
  const due = s.echo.filter(e => s.t >= e.at); s.echo = s.echo.filter(e => s.t < e.at); due.forEach(echo);
  if (s.port && s.expel.length) { for (const id of s.expel) { const p = person(id); if (p) { V.remove(p); G.report(G.by('michman'), `${fullName(p)} списан на берег.`, 1); } } s.expel = []; }

  // поводы
  const onSea = !sh.anchored, t = s.task;
  if (onSea && s.wind.spd > 13.9) spark('storm', 4);
  if (t && t.loaded && s.t > t.due && !t.lateCase) { t.lateCase = true; spark('late', 4); }
  if (onSea && C.sailors(s).filter(p => p.vig < 30).length >= 4) spark('sleep', 4);
  // и просто случай: один из пяти рейсов
  if (t && t.loaded && onSea) {
    if (t.caseRoll === undefined) t.caseRoll = Math.random() < 0.2 ? s.t + rnd(1, 8) * H : 0;
    if (t.caseRoll && s.t >= t.caseRoll) { t.caseRoll = 0; openCase('random'); }
  }
  if (onSea && Math.random() < h * 0.04 && G.flag('case_minor', 18 * H)) openMinor();
}
(G.hooks.dismiss ||= []).push(expelled);
G.hooks.tick.push(tick);
G.hooks.aground.push(() => spark('aground', 2));
