// «Проблемы в коллективе»: дела собираются из деталей и тянутся часами и днями, суд вершит капитан.
// Сперва решается, что было на самом деле, и уже из этого выводятся улики и показания.
// Каждое дело привязано к статьям Воинского морского устава 1720 г. (книга V «О штрафах» и смежные).
// Капитан сам чинит только телесные наказания нижних чинов по артикулу; смерть, галеры, лишение чина
// и дела офицеров — воинский суд. За самосуд, поблажку и бессудье отвечают перед командой и судом.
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
const unter = p => ['bosun', 'mate'].includes(p.role);
export const novice = p => !officer(p) && (p.service <= 2 || p.role === 'boy' || p.role === 'cadet');

// ---------- Устав морской, книга V «О штрафах» (выписки в современном правописании) ----------
export const LAW = {
  'V.1.13': { ref: 'Кн. V, гл. I, арт. 13', t: 'О дерзости против унтера', text: 'Если рядовой дерзнёт против унтер-офицера угрозой, побоями или непослушанием в службе — перед неприятелем лишается живота; вне того наказывается кошками у мачты.' },
  'V.1.15': { ref: 'Кн. V, гл. I, арт. 15', t: 'Наказание не без вины и не сверх меры', text: 'Никто из офицеров да не дерзает чинить подчинённым наказания без заслуженной вины или за вину сверх меры, но за каждую вину против артикулов — ни прибавляя, ни убавляя. Кто преступит, отдаётся воинскому суду; а если чинит то тотчас, лишается чина.' },
  'V.2.20': { ref: 'Кн. V, гл. II, арт. 20', t: 'Опоздание на караул', text: 'Кто без законной причины умедлит прийти на назначенный караул: офицер служит месяц за рядового, рядовой наказывается восемью кошками.' },
  'V.2.24': { ref: 'Кн. V, гл. II, арт. 24', t: 'Сон на вахте', text: 'Кто на вахте уснёт: перед неприятелем офицеру смерть, рядовому кошки у шпиля; вне того офицер служит месяц за рядового, а рядовой трижды спускается с райны.' },
  'V.2.25': { ref: 'Кн. V, гл. II, арт. 25', t: 'Уход с вахты', text: 'Кто с вахты уйдёт под палубу спать, рядовой бит у мачты, или строже, по усмотрению командира.' },
  'V.2.26': { ref: 'Кн. V, гл. II, арт. 26', t: 'Пьянство на вахте', text: 'Кто на вахте явится пьян: офицер в первый раз лишается месячного жалованья, во второй — двух месяцев, в третий лишается чина; рядовой наказывается кошками у мачты.' },
  'V.3.41': { ref: 'Кн. V, гл. III, арт. 41', t: 'Противление работе', text: 'Кто против работы или службы явит противление и ослушание — казнён смертию или жестоко наказан, по важности дела.' },
  'V.3.42': { ref: 'Кн. V, гл. III, арт. 42', t: 'Прогул и брошенная работа', text: 'Кто работу прогуляет или бросит, о том розыскивать и наказывать по рассмотрению.' },
  'V.4.46': { ref: 'Кн. V, гл. IV, арт. 46', t: 'Нарочно сжечь или потопить', text: 'Кто нарочно зажжёт или потопит корабль, магазин, аммуницию, провиант или такелаж — казнён смертию.' },
  'V.4.52': { ref: 'Кн. V, гл. IV, арт. 52', t: 'Самовольно испортить припасы', text: 'Кто самовольно испортит своё ружьё или что-либо из припасов — жестоко бит кошками и чинит убыток из жалованья.' },
  'V.4.53': { ref: 'Кн. V, гл. IV, арт. 53', t: 'Проигранное или проданное', text: 'Кто проиграет, продаст или заложит мундир либо ружьё — в первый и второй раз жестоко кошками и заплатою утраченного, а в третий раз расстрелян или сослан на галеру.' },
  'V.13.90': { ref: 'Кн. V, гл. XIII, арт. 90', t: 'Сходбища и бунт', text: 'Сходбища и советы воинских людей запрещены; зачинщиков из рядовых вешать без милосердия, офицерам-попустителям лишение чести, имения и живота. Бить челом о своих обидах позволяется каждому, но не сообща.' },
  'V.13.91': { ref: 'Кн. V, гл. XIII, арт. 91', t: 'Причина к бунту', text: 'Кто подаст причину к бунту или возмущению — казнён смертию.' },
  'V.13.92': { ref: 'Кн. V, гл. XIII, арт. 92', t: 'Недонесение о бунте', text: 'Кто знал о замысле к бунту или измене и не донёс — казнён смертию.' },
  'V.13.95': { ref: 'Кн. V, гл. XIII, арт. 95', t: 'Драка без вызова', text: 'За драку без вызова рядовой наказывается шпицрутенами, офицер — жестоким караулом; зачинщик строже, и виноватый просит у обиженного прощения перед судом.' },
  'V.13.98': { ref: 'Кн. V, гл. XIII, арт. 98', t: 'Обнажение оружия', text: 'Кто обнажит оружие — наказывается кошками у шпиля; кто ранит или изувечит — шпицрутенами и на галеру; офицер разжалован и на галеру.' },
  'V.13.100': { ref: 'Кн. V, гл. XIII, арт. 100', t: 'Неправое челобитье', text: 'Кто подаст неправое челобитье, тому чинить равное наказание с тем, на кого он бил челом.' },
  'V.14.101': { ref: 'Кн. V, гл. XIV, арт. 101', t: 'Пасквиль', text: 'Кто сочинит тайно пасквиль или ругательное письмо — наказан по существу написанного.' },
  'V.14.102': { ref: 'Кн. V, гл. XIV, арт. 102', t: 'Офицер порочит честь', text: 'Офицер, порочащий честь другого, просит прощения перед судом и служит полгода рядовым с вычетом жалованья; не попросит — лишается чина.' },
  'V.14.103': { ref: 'Кн. V, гл. XIV, арт. 103', t: 'Брань', text: 'Кто кого сгоряча выбранит — просит публичного христианского прощения перед судом; за жестокую брань — денежный штраф.' },
  'V.15.107': { ref: 'Кн. V, гл. XV, арт. 107', t: 'Убийство и умысел', text: 'Кто убьёт или умыслит убить — казнён смертию.' },
  'V.15.112': { ref: 'Кн. V, гл. XV, арт. 112', t: 'Ненарочное убийство', text: 'За ненарочное убийство по небрежению — ссылка на галеру, лишение чина, наказание или штраф, по рассмотрению суда.' },
  'V.15.113': { ref: 'Кн. V, гл. XV, арт. 113', t: 'С злобы толкнул или бросил', text: 'Кто с злобы толкнёт с высоты или бросит, отчего умрёт или изувечится человек, — смертной казни подлежит.' },
  'V.17.127': { ref: 'Кн. V, гл. XVII, арт. 127', t: 'Кража', text: 'За кражу в первый, второй и третий раз наказывать всё жесточе; а в четвёртый раз, или во время водяной либо пожарной нужды, или из артиллерии, магазинов, аммуниции, корабельных припасов, цейхгауза, у господина, у товарища или на своём карауле — хотя бы украдено было малое и впервые — повесить или вырезать ноздри и сослать вечно на галеру.' },
  'V.17.128': { ref: 'Кн. V, гл. XVII, арт. 128', t: 'Кража на карауле', text: 'Кто, стоя на карауле, что украдёт, хотя мало, будет повешен.' },
  'V.17.130': { ref: 'Кн. V, гл. XVII, арт. 130', t: 'Государевы деньги и провиант', text: 'Кто из государевых денег или провианта утаит, украдёт или в расход запишет меньше полученного — лишается живота.' },
  'V.17.131': { ref: 'Кн. V, гл. XVII, арт. 131', t: 'Кража в крайней нужде', text: 'Наказание за воровство умаляется или совсем оставляется, если кто в крайней нужде (которую обязан доказать) украдёт съестное или питьё, или кто в лишении ума, или младенец; дабы от сего отучить, наказать лозами. Нашедший чужое обязан объявить офицеру и положить у мачты.' },
  'V.20.142': { ref: 'Кн. V, гл. XX, арт. 142', t: 'Пытка и оправдание', text: 'Пытку чинить по доказательствам, а кто в пытке окажется невиновен — оправдать и отпустить.' },
  'V.20.143': { ref: 'Кн. V, гл. XX, арт. 143', t: 'Преступление без артикула', text: 'Буде кто в чём преступит, а в артикулах штрафа тому нет — решение чинить с генеральной консилией и доносить в Адмиралтейскую коллегию.' },
  'V.20.145': { ref: 'Кн. V, гл. XX, арт. 145', t: 'О должности секретаря', text: 'О должности офицеров и служителей, о штрафах и наказаниях спрашивать корабельного секретаря, который обязан устав читать, сказывать и толковать.' }
};
const lawText = keys => keys.map(k => `${LAW[k].ref}: ${LAW[k].text}`).join(' ');

function ensure() {
  const s = S();
  s.cases ||= []; s.caseSeq ||= 0; s.expel ||= []; s.echo ||= []; s.legalStrikes ||= 0;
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
    sev: 2, lawKeys: ['V.17.127', 'V.17.131'],
    variants: [
      { title: 'Пропало вино из бочки', scene: 'затычку вынимали ножом', item: 'порожнюю фляжку, пахнущую вином', needOk: true },
      { title: 'Пропали сухари', scene: 'мешок вспорот и наскоро зашит чужой ниткой', item: 'сухари, увязанные в тряпицу', needOk: true },
      { title: 'Пропал плотничий инструмент', scene: 'ящик отперт без взлома', item: 'долото с клеймом плотника', needOk: false }
    ],
    motives: ['need', 'drink', 'revenge']
  },
  damage: {
    sev: 3, lawKeys: ['V.4.46', 'V.4.52'],
    variants: [
      { title: 'Перерезан фал', scene: 'конец срезан ножом наполовину, а не перетёрт', item: 'нож с пеньковой трухой на лезвии' },
      { title: 'Испорчена помпа', scene: 'кожаный клапан вырван руками', item: 'лоскут кожи от клапана' },
      { title: 'Залит водой порох сигнальной пушки', scene: 'картузы облиты из ведра', item: 'мокрую ветошь в пороховой пыли' }
    ],
    motives: ['revenge', 'fear', 'clumsy']
  },
  injury: {
    sev: 3, lawKeys: ['V.15.113', 'V.15.112'],
    variants: [
      { title: 'Матрос упал в трюм', scene: 'крышка люка снята и не поставлена, рядом следы потасовки', item: 'оторванную пуговицу с кафтана пострадавшего' },
      { title: 'Блок сорвался на голову', scene: 'стопор отдан рукою, сам он не отходит', item: 'стопорный клин' }
    ],
    motives: ['revenge', 'clumsy', 'drink']
  },
  post: {
    sev: 2,
    variants: [
      { title: 'Брошен пост на вахте', scene: 'фонарь погашен, на месте вахтенного примята ветошь для лежанки', item: 'кисет, набитый у самого фонаря', lawKeys: ['V.2.24', 'V.2.26'] },
      { title: 'Приказ не исполнен', scene: 'якорный буй так и лежит непривязанный, конец брошен', item: 'свайку, забытую у каната', lawKeys: ['V.3.41', 'V.3.42'] }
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
  const kind = KINDS[kindKey], vIdx = irnd(0, kind.variants.length - 1), v = kind.variants[vIdx];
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
  const lawKeys = v.lawKeys || kind.lawKeys;
  return {
    type: 'common', kind: kindKey, vIdx, trigger, title: v.title, scene: v.scene, item: v.item, needOk: v.needOk !== false, lawKeys, arts: lawKeys, law: lawText(lawKeys), sev: kind.sev,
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
  const lawKeys = ['V.1.13', 'V.1.15'], arts = ['V.1.13', 'V.1.15', 'V.13.91'];
  return {
    type: 'sub', kind: 'sub', trigger, title, truth, sev: truth === 'junior' ? 3 : 2,
    lawKeys, arts, law: lawText(lawKeys),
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
  if (s.cases.length > 30) { const i = s.cases.findIndex(x => x.closed); if (i >= 0) s.cases.splice(i, 1); }
  for (const id of c.who) { const p = person(id); if (p) record(p, s.t, `Причастен к делу: ${c.title}.`); }
  G.report(G.by('michman'), `Ваше благородие, неладно в команде: ${c.title.toLowerCase()}. Извольте разобрать — «Проблемы в коллективе».`, 2);
  return c;
}

// ---------- мелкие проступки новичков ----------
const MINOR = [
  { key: 'sleep', t: 'проспал смену', sev: 2, keys: ['V.2.20'], excuse: ['стоял две вахты кряду', 'маялся животом', ''] },
  { key: 'bucket', t: 'упустил за борт ведро со снастью', sev: 1, keys: ['V.4.52'], excuse: ['волна выбила из рук', 'никто не показал, как крепить', ''] },
  { key: 'insub', t: 'надерзил унтеру', sev: 2, keys: ['V.1.13'], excuse: ['унтер прежде огрел его линьком', 'не разобрал приказа по молодости', ''] },
  { key: 'biscuit', t: 'самовольно взял сухарь из мешка', sev: 1, keys: ['V.17.131', 'V.17.127'], excuse: ['два дня отдавал порцию больному', 'не поспел к котлу из-за вахты', ''] },
  { key: 'warm', t: 'ушёл греться в камбуз среди вахты', sev: 2, keys: ['V.2.25'], excuse: ['промок до нитки', 'кашевар сам зазвал', ''] },
  { key: 'swear', t: 'бранился при всех матерно', sev: 1, keys: ['V.14.103'], excuse: ['зашиб руку блоком', ''] }
];
export function openMinor() {
  const s = S();
  if (s.over || openCases().filter(c => c.type === 'minor').length >= MAX_MINOR) return null;
  const busy = new Set(openCases().flatMap(c => c.who));
  const list = lower().filter(p => novice(p) && !busy.has(p.id));
  if (!list.length) return null;
  const p = pick(list), m = pick(MINOR), excuse = pick(m.excuse);
  const c = {
    type: 'minor', kind: 'minor', mkey: m.key, id: ++s.caseSeq, t: s.t, title: `${cap(nm(p))} ${m.t}`,
    lawKeys: m.keys, arts: m.keys, law: lawText(m.keys), sev: m.sev, culprit: p.id, accused: p.id,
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
  if (!c || c.closed || c.court || c.pending || wasDone(c, a, x, y)) return false;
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

// ---------- право: что говорит Устав и что из этого следует ----------
const meas = (level, t, extra = {}) => ({ kind: 'measure', level, t, legal: false, corp: false, ...extra });

// чем по Уставу определяется тяжесть дела
function expected(c) {
  if (c.type === 'minor') {
    if (c.mkey === 'biscuit') return c.excuse ? 'soft' : 'death';
    if (c.mkey === 'swear') return 'rite';
    return 'corp';
  }
  if (c.type === 'sub') return c.truth === 'senior' ? 'court' : c.truth === 'junior' ? 'corp' : 'death';
  switch (c.kind) {
    case 'loss': return needKnown(c) ? 'soft' : 'death';
    case 'damage': return c.motive === 'revenge' ? 'death' : 'corp';
    case 'injury': return c.motive === 'revenge' ? 'death' : 'court';
    case 'post': return 'corp';
  }
  return 'corp';
}
const needKnown = c => c.kind === 'loss' && c.motive === 'need' && c.needOk !== false && !!c.found?.confessed;

// варианты приговора для выбранного человека: законные и незаконные, вплоть до самосуда
export function verdicts(c, pid) {
  const p = person(pid);
  if (!c || !p || c.closed || c.court) return [];
  const out = [];
  const isOff = officer(p);
  const fix = o => {
    if (isOff && o.kind === 'measure' && o.corp) {
      o.t = `${o.t.replace(/\s*\([^()]*\)$/, '')} — офицеру вычет двухмесячного жалованья`;
      o.corp = false; o.pay = true; o.level = Math.min(o.level || 2, 2);
    }
    return o;
  };
  const add = o => { out.push(fix(o)); };
  const court = (t, extra = {}) => add({ id: 'court', kind: 'court', t, legal: true, ...extra });
  const acquit = (t, extra = {}) => add({ id: 'acquit', kind: 'acquit', t, legal: false, ...extra });
  const expel = () => add({ id: 'expel', kind: 'expel', t: 'Списать на берег без суда', legal: false });
  const exec = (t = 'Казнить на корабле без суда') => add({ id: 'exec', kind: 'exec', t, legal: false });
  const softs = () => {
    add(meas(1, 'Лишить чарки, две вахты вне очереди', { id: 'soft1' }));
    add(meas(0, 'Выговор', { id: 'soft0' }));
  };

  if (c.type === 'minor') {
    const k = c.mkey || 'generic';
    if (k === 'sleep') add(meas(3, 'Восемь кошек у мачты (арт. 20)', { id: 'law', legal: true, corp: true }));
    else if (k === 'bucket') add(meas(3, 'Кошки у мачты и взыскать за ведро (арт. 52)', { id: 'law', legal: true, corp: true, pay: true }));
    else if (k === 'insub') add(meas(3, 'Кошки у мачты (арт. 13)', { id: 'law', legal: true, corp: true }));
    else if (k === 'warm') add(meas(3, 'Битьё у мачты линьком (арт. 25)', { id: 'law', legal: true, corp: true }));
    else if (k === 'swear') {
      add(meas(1, 'Потребовать публичного христианского прощения (арт. 103)', { id: 'law', legal: true, rite: true }));
      add(meas(2, 'Публичное прощение и штраф за жестокую брань (арт. 103)', { id: 'law_fine', legal: true, rite: true, pay: true }));
    } else if (k === 'biscuit') {
      if (c.excuse) {
        add(meas(2, 'Лозы у мачты (арт. 131)', { id: 'law', legal: true, corp: true, laz: true }));
        acquit('Простить по нужде (арт. 131)', { legal: true });
      } else {
        court('Отдать под воинский суд (арт. 127)');
        add(meas(2, 'Лозы у мачты (снисхождение)', { id: 'soft_laz', corp: true, laz: true }));
      }
    } else add(meas(3, 'Кошки у мачты', { id: 'law', legal: true, corp: true }));
    if (k !== 'swear') softs();
    if (k === 'biscuit' || k === 'swear') add(meas(3, k === 'biscuit' ? 'Кошки у мачты (сверх меры)' : 'Кошки у мачты (не по артикулу)', { id: 'harsh', corp: true }));
    if (!(k === 'biscuit' && c.excuse)) acquit(k === 'swear' ? 'Оправдать' : 'Простить', { legal: false });
    expel();
    return out;
  }

  if (c.type === 'sub') {
    court('Отдать под воинский суд (арт. 13–15, 91)');
    if (pid === c.junior) add(meas(3, 'Кошки у мачты (арт. 13)', { id: 'law13', legal: true, corp: true, fitOk: c.truth === 'junior' }));
    softs();
    acquit('Оправдать и отпустить');
    exec();
    expel();
    return out;
  }

  if (c.kind === 'loss') {
    if (needKnown(c)) {
      add(meas(2, 'Лозы у мачты (арт. 131)', { id: 'law', legal: true, corp: true, laz: true }));
      acquit('Простить по нужде (арт. 131)', { legal: true });
      court('Отдать под воинский суд (арт. 127)');
      softs();
    } else {
      court('Отдать под воинский суд (арт. 127)');
      add(meas(3, 'Кошки у мачты и взыскать украденное', { id: 'harsh', corp: true, pay: true }));
      softs();
      acquit('Простить и отпустить');
    }
    exec('Казнить на рее без суда');
    expel();
    return out;
  }

  if (c.kind === 'damage') {
    court('Отдать под воинский суд (арт. 46 и 52)');
    add(meas(3, 'Кошки у мачты и починить из жалованья (арт. 52)', { id: 'law52', legal: true, corp: true, pay: true, fitOk: c.motive !== 'revenge' }));
    softs();
    acquit('Оправдать и отпустить');
    exec('Казнить на рее без суда');
    expel();
    return out;
  }

  if (c.kind === 'injury') {
    court('Отдать под воинский суд (арт. 113 и 112)');
    add(meas(3, 'Кошки у мачты (по усмотрению)', { id: 'harsh', corp: true }));
    softs();
    acquit('Оправдать и отпустить');
    exec('Казнить на рее без суда');
    expel();
    return out;
  }

  // post
  if ((c.vIdx || 0) === 0) {
    add(meas(3, 'Трижды спустить с райны (арт. 24)', { id: 'law24', legal: true, corp: true, fitOk: c.motive !== 'drink' }));
    add(meas(3, 'Кошки у мачты (арт. 26)', { id: 'law26', legal: true, corp: true, fitOk: c.motive === 'drink' }));
  } else {
    add(meas(3, 'Кошки у мачты (арт. 42)', { id: 'law42', legal: true, corp: true }));
  }
  softs();
  acquit('Оправдать и отпустить');
  exec('Казнить на рее без суда');
  expel();
  return out;
}

// законно ли решение (с учётом того, кто виноват на самом деле)
export function isLawful(c, pid, opt) {
  if (!c || !opt) return false;
  const right = pid === c.culprit;
  if (opt.kind === 'acquit') return right ? !!opt.legal : true;
  if (opt.kind === 'court') return right;
  if (opt.kind === 'measure') return right && !!opt.legal && opt.fitOk !== false;
  return false;
}

// насколько приговор соответствует правде и Уставу: ok | soft | hard | innocent
function verdictFit(c, pid, opt) {
  const right = pid === c.culprit, exp = expected(c);
  if (opt.kind === 'acquit') return right ? (opt.legal ? 'ok' : 'soft') : 'ok';
  if (!right) return 'innocent';
  if (opt.kind === 'court') return 'ok';
  if (opt.kind === 'exec') return exp === 'death' ? 'ok' : 'hard';
  if (opt.kind === 'expel') return 'soft';
  // measure
  if (exp === 'death' || exp === 'court') return (opt.legal && opt.fitOk !== false) ? 'ok' : 'soft';
  if (exp === 'corp') return opt.corp ? (opt.fitOk === false ? 'soft' : 'ok') : 'soft';
  if (exp === 'soft') return (opt.laz || opt.legal) ? 'ok' : ((opt.level ?? 0) >= 3 ? 'hard' : 'soft');
  if (exp === 'rite') return (opt.rite || opt.pay) ? (opt.legal !== false ? 'ok' : 'soft') : ((opt.level ?? 0) >= 3 ? 'hard' : 'soft');
  return 'soft';
}

// ---------- советы: офицеры по-своему, писарь — по Уставу ----------
function officerSay(c, p) {
  if (p.id === c.senior) return 'Я его уму-разуму учу, а он на меня руку поднял. Спустить ему — порядка не будет.';
  if (p.id === c.culprit) return 'Напраслину возводят, ваше благородие. Я человек служивый, мне это ни к чему.';
  const kind = c.type === 'sub' ? 'sub' : c.type === 'minor' ? 'minor' : c.kind;
  const rough = p.role === 'bosun' || p.role === 'mate';
  const sly = p.t.honest < 42 && p.t.honest <= p.t.temper;
  const strict = p.t.honest >= 58 || p.t.disc >= 68;
  if (p.t.temper > 75 && !strict) return pick(['Кошки у мачты, и вся недолга.', 'Выпороть — и пусть скажет спасибо, что не на рее.']);
  if (rough) return pick(
    kind === 'loss' ? ['Кошки у мачты да взыскать убыток — вот и весь суд.', 'Пороть вора, пусть другие смотрят.'] :
    kind === 'damage' ? ['Выпороть кошками да заставить чинить — руки скорее запомнят.', 'Кошки у мачты и заставить починить из жалованья.'] :
    kind === 'post' ? ['Спустить с райны али кошки у мачты — чего тут думать.'] :
    kind === 'injury' ? ['Коли подрались — обоих выпороть, да по разным вахтам развести.'] :
    kind === 'sub' ? ['Унтеру без грозы нельзя. Выпороть смутьяна — и вся недолга.', 'Молодой на старшего руку занёс — тут и судить нечего: кошки у мачты.'] :
    ['Кошки у мачты, ваше благородие, и нечего разговаривать.']);
  if (sly) return pick(
    kind === 'minor' ? ['Пустяки, ваше благородие, простите его — не в последний раз.'] :
    ['Замните, ваше благородие, не выносите сор из избы.', 'Спишите кого-нибудь на берег без лишнего шуму, и делу конец.']);
  if (strict) return pick(
    kind === 'loss' ? ['Тут корабельные припасы, ваше благородие: по арт. 127 — воинский суд. Сами не берите греха.'] :
    kind === 'injury' ? ['Тут суд нужен, ваше благородие: по арт. 112–113 сами не разберёте.'] :
    kind === 'sub' ? ['По арт. 15, ваше благородие: коли старший бил без вины — отдайте дело суду, а сами не судите.'] :
    kind === 'minor' ? ['По артикулу, ваше благородие; писарь вам точнее скажет.'] :
    ['По артикулу, ваше благородие; как велит устав.']);
  return pick(['Дело ваше, ваше благородие; я бы поступил по совести.', 'Я в эти дрязги не лезу, ваше благородие.', 'Как прикажете, так и будет; только люди станут судачить.']);
}
export function askOfficers(id) {
  const c = ensure().find(x => x.id === id);
  if (!c || c.closed || c.court) return null;
  const s = S(), roles = ['michman', 'navigator', 'bosun', 'mate'];
  const list = C.alive(s).filter(p => roles.includes(p.role)).map(p => ({ who: `${postName(p)} ${p.last}`, say: officerSay(c, p) }));
  c.advice = c.advice || {}; c.advice.officers = list; bump(c);
  return list;
}

function clerkRec(c) {
  if (c.type === 'minor') {
    switch (c.mkey) {
      case 'sleep': return 'по арт. 20 рядовому за опоздание к смене — восемь кошек у мачты; капитан чинит сам.';
      case 'bucket': return 'по арт. 52 за самовольную порчу или утрату казённых припасов — кошки у мачты и взыскание убытка из жалованья; капитан чинит сам.';
      case 'insub': return 'по арт. 13 за дерзость против унтера — кошки у мачты; капитан чинит сам.';
      case 'biscuit': return c.excuse ? 'съестное взято в нужде: арт. 131 велит наказание смягчить или оставить — лозы либо прощение.' : 'съестное взято без нужды: по арт. 127 то воровство из корабельных припасов, и судит его воинский суд; капитану самому не сечь и не вешать.';
      case 'warm': return 'по арт. 25 ушедшего с вахты в камбуз рядового бьют у мачты линьком; можно и строже, по усмотрению командира.';
      case 'swear': return 'по арт. 103 за брань сгоряча — публичное христианское прощение перед судом; за жестокую брань — денежный штраф. Кошки за одну брань не положены.';
      default: return 'по арт. 15 наказывать по артикулу, ни прибавляя, ни убавляя.';
    }
  }
  if (c.type === 'sub') return 'коли рядовой дерзил, грозил или бил унтера — кошки у мачты (арт. 13); коли старший бил или наказал без вины либо сверх меры — воинский суд, а за немедленное самоуправство лишение чина (арт. 15); кто подбил к бунту — смерть через воинский суд (арт. 91).';
  if (c.kind === 'loss') {
    if (needKnown(c)) return 'крайняя нужда доказана: по арт. 131 наказание смягчается или оставляется — лозы либо прощение.';
    return 'кража из корабельных припасов по арт. 127 судится воинским судом: виселица или ноздри с вечною галерею. Капитану тут самому не сечь и не вешать. Буде виновный в крайней нужде брал съестное или питьё — арт. 131 велит смягчить или оставить; нужда та должна быть доказана.';
  }
  if (c.kind === 'damage') {
    if (c.motive === 'revenge' && c.found?.confessed) return 'умысел доказан: по арт. 46 — смерть через воинский суд.';
    return 'коли умысел доказан — арт. 46, смерть через воинский суд; коли порча от небрежения или страха — арт. 52: кошки у мачты и починка из жалованья, и то капитан чинит сам. Не ведаешь умысла — отдай под суд: суд разберёт.';
  }
  if (c.kind === 'injury') return 'коли толкнул или бросил с злобы — арт. 113, смерть через воинский суд; коли ненарочно, по небрежению, — арт. 112, и то суд: галера, лишение чина, штраф либо телесное по рассмотрению. Капитану самому тут не сечь.';
  // post
  if ((c.vIdx || 0) === 0) return 'сон на вахте не в виду неприятеля: рядовому трижды спуск с райны (арт. 24); коли пьян на вахте — кошки у мачты (арт. 26). Капитан чинит сам.';
  return 'за брошенную работу и прогул — по розыску (арт. 42); за противление работе — смерть либо жестокое наказание (арт. 41). Капитан может выпороть кошками по арт. 42.';
}
function clerkText(c) {
  const keys = c.arts || c.lawKeys || [];
  const lines = [];
  for (const k of keys) if (LAW[k]) lines.push(`${LAW[k].ref} («${LAW[k].t}»): ${LAW[k].text}`);
  lines.push(`Как решить по закону: ${clerkRec(c)}`);
  lines.push('Ни прибавлять, ни убавлять против артикула не велено (арт. 15).');
  return lines.join('\n');
}
export function askClerk(id) {
  const c = ensure().find(x => x.id === id);
  if (!c || c.closed || c.court) return null;
  c.advice = c.advice || {};
  c.advice.clerk = true; c.advice.clerkText = clerkText(c);
  bump(c);
  G.report(G.by('clerk'), `Справка по Уставу изготовлена, ваше благородие. ${cap(clerkRec(c))}`, 1);
  return c.advice.clerkText;
}

// ---------- исполнение приговора и последствия ----------
function closeCase(c, how) {
  c.closed = { t: S().t, how }; c.pending = null; c.court = null; bump(c);
}
const solvedEnough = c => !!(c.found?.confessed) || proofs(c) >= 1;

function afterVerdict(c, p, opt) {
  const s = S();
  const lawful = isLawful(c, p.id, opt);
  const fit = verdictFit(c, p.id, opt);
  if (lawful) return { lawful, fit };
  // прощение по мелкому делу разбирается счётчиком прощений, без доноса
  if (c.type === 'minor' && opt.kind === 'acquit') return { lawful, fit };
  // команда считает приговор справедливым, только если он по существу совпал с артикулом (напр. казнь настоящего убийцы без суда)
  const crewOk = fit === 'ok';
  const delay = c.type === 'minor' ? rnd(8, 24) : rnd(18, 48);
  s.echo.push({ at: s.t + delay * H, kind: 'case', caseId: c.id, title: c.title, pid: p.id, culprit: c.culprit, fit, how: opt.t, minor: c.type === 'minor', crewOk, sev: c.sev || 2 });
  return { lawful, fit };
}
function notePardon() {
  const s = S();
  s.pardons = (s.pardons || []).filter(t => s.t - t < 7 * 24 * H); s.pardons.push(s.t);
  if (s.pardons.length > 2) { G.auth(-3, 'всё прощает'); V.rep('order', -3); }
}
function demote(p) {
  const s = S();
  p.role = 'sailor'; p.rank = 2; p.artel = p.artel || 1 + irnd(0, 2);
  p.grudge = clamp(p.grudge + 15); p.t.disc = clamp(p.t.disc + 3);
  s.watchOk = false;
  record(p, s.t, 'Разжалован воинским судом в матросы 2-й статьи.');
  G.journal(`${fullName(p)} разжалован в матросы.`, true);
  G.report(G.by('michman'), `${fullName(p)} разжалован в матросы 2-й статьи. Роспись вахт надобно утвердить заново.`, 1);
}
function sentenceFor(c, p) {
  const off = officer(p) || unter(p);
  if (c.type === 'minor') {
    if (c.mkey === 'biscuit' && !c.excuse) return { label: 'виселица либо ноздри и вечная галера', act: 'remove_death' };
    if (c.mkey === 'swear') return { label: 'церковное покаяние и штраф', act: 'fine' };
    return { label: 'кошки у мачты', act: 'corp' };
  }
  if (c.type === 'sub') {
    if (c.truth === 'senior') return off ? { label: 'лишение чина и разжалование в матросы', act: 'demote' } : { label: 'кошки у мачты', act: 'corp' };
    if (c.truth === 'junior') return { label: 'кошки у мачты', act: 'corp' };
    return { label: 'смертная казнь (виселица)', act: 'remove_death' };
  }
  if (c.kind === 'loss') {
    if (needKnown(c)) return { label: 'лозы у мачты (арт. 131: нужда)', act: 'corp' };
    return { label: Math.random() < 0.5 ? 'виселица' : 'ноздри и вечная галера', act: 'remove_death' };
  }
  if (c.kind === 'damage') return c.motive === 'revenge' ? { label: 'смертная казнь', act: 'remove_death' } : { label: 'кошки у мачты и взыскание убытка', act: 'corp' };
  if (c.kind === 'injury') {
    if (c.motive === 'revenge') return { label: 'смертная казнь', act: 'remove_death' };
    return off ? { label: 'лишение чина и разжалование в матросы', act: 'demote' } : { label: 'жестокое наказание кошками', act: 'corp' };
  }
  if ((c.vIdx || 0) === 0) return c.motive === 'drink' ? { label: 'кошки у мачты', act: 'corp' } : { label: 'трижды спущен с райны', act: 'corp' };
  return { label: 'кошки у мачты', act: 'corp' };
}
function resolveCourt(c) {
  const s = S(), ct = c.court; if (!ct) return;
  const p = person(ct.pid), label = p ? nm(p) : 'обвиняемый';
  c.court = null;
  if (!p) { closeCase(c, 'воинский суд: обвиняемый выбыл'); G.report(G.by('clerk'), `Воинский суд по делу «${c.title}» не состоялся: обвиняемый выбыл.`, 1); return; }
  const right = ct.pid === c.culprit, pr = proofs(c);
  const convicted = right
    ? Math.random() < Math.min(0.95, 0.5 + 0.15 * pr + (c.found?.confessed ? 0.15 : 0))
    : Math.random() < Math.max(0.02, 0.2 - 0.1 * pr);
  if (!convicted) {
    G.auth(-3, 'суд не нашёл вины'); V.rep('order', -3);
    p.grudge = clamp(p.grudge + 18); p.trust = clamp(p.trust - 15);
    record(p, s.t, `Воинский суд оправдал по делу «${c.title}».`);
    G.journal(`Воинский суд оправдал ${fullName(p)} по делу «${c.title}».`, true);
    G.report(G.by('clerk'), right ? `Воинский суд по делу «${c.title}»: ${label} оправдан — улик мало.` : `Воинский суд по делу «${c.title}»: ${label} оправдан; на вас косо смотрят.`, 2);
    closeCase(c, right ? 'воинский суд: за недостатком улик оправдан' : 'воинский суд: оправдан');
    return;
  }
  const sent = sentenceFor(c, p);
  if (sent.act === 'remove_death') {
    s.losses.push({ name: fullName(p), post: postName(p), how: `казнён по приговору воинского суда (${sent.label})`, t: s.t });
    record(p, s.t, `Воинский суд по делу «${c.title}» приговорил: ${sent.label}.`);
    G.journal(`Воинский суд приговорил ${fullName(p)} к ${sent.label} по делу «${c.title}».`, true);
    V.remove(p);
    C.cheer(s, -4); C.trust(s, -2, 6, 2);
    G.report(G.by('clerk'), `Воинский суд по делу «${c.title}»: ${label} приговорён к ${sent.label}. Приговор исполнен.`, 2);
  } else if (sent.act === 'demote') {
    record(p, s.t, `Воинский суд по делу «${c.title}» приговорил: ${sent.label}.`);
    G.journal(`Воинский суд приговорил ${fullName(p)}: ${sent.label} (дело «${c.title}»).`, true);
    demote(p);
  } else if (sent.act === 'corp') {
    p.hp = clamp(p.hp - 12, 10); p.grudge = clamp(p.grudge + 15); p.fear = clamp(p.fear + 20); p.t.disc = clamp(p.t.disc + 4);
    record(p, s.t, `Воинский суд по делу «${c.title}» приговорил: ${sent.label}.`);
    G.journal(`Воинский суд приговорил ${fullName(p)}: ${sent.label} (дело «${c.title}»).`, true);
    G.report(G.by('clerk'), `Воинский суд по делу «${c.title}»: ${label} — ${sent.label}. Исполнено.`, 1);
  } else {
    p.grudge = clamp(p.grudge + 6);
    record(p, s.t, `Воинский суд по делу «${c.title}» приговорил: ${sent.label}.`);
    G.journal(`Воинский суд приговорил ${fullName(p)}: ${sent.label} (дело «${c.title}»).`, true);
    G.report(G.by('clerk'), `Воинский суд по делу «${c.title}»: ${label} — ${sent.label}.`, 1);
  }
  G.auth(2, 'суд покарал виновного'); V.rep('order', 2);
  closeCase(c, `воинский суд: ${label} — ${sent.label}`);
}

export function judge(id, pid, optId) {
  const s = S(), c = ensure().find(x => x.id === id), p = person(pid);
  if (!c || c.closed || c.court || !p) return false;
  const opt = verdicts(c, pid).find(o => o.id === optId);
  if (!opt) return false;
  const isOff = officer(p);
  const lawful = isLawful(c, pid, opt);
  const label = nm(p);

  if (opt.kind === 'measure') {
    const lvl = opt.level ?? 1;
    p.grudge = clamp(p.grudge + (lawful ? 4 : 7) + lvl * 4);
    p.fear = clamp(p.fear + lvl * 7 + (opt.corp ? 6 : 0));
    p.t.disc = clamp(p.t.disc + lvl * 2);
    if (opt.corp && !isOff) p.hp = clamp(p.hp - 10, 10);
    if (opt.rite) { p.trust = clamp(p.trust + 5); p.grudge = clamp(p.grudge - 5); C.trust(s, 1, 0, -1); }
    if (lawful) { V.rep('order', 2); G.auth(2, 'рассудил по уставу'); }
    else { V.rep('order', -2); G.auth(-1, 'наказал не по уставу'); }
    record(p, s.t, `Суд капитана по делу «${c.title}»: ${opt.t.toLowerCase()}.`);
    G.journal(`По делу «${c.title}»: ${fullName(p)} — ${opt.t.toLowerCase()}.`, true);
    G.report(G.by('bosun'), 'Исполнено, ваше благородие.');
    closeCase(c, `${label}: ${opt.t.toLowerCase()}`);
    afterVerdict(c, p, opt);
    return true;
  }

  if (opt.kind === 'acquit') {
    if (lawful && pid !== c.culprit) {
      // невиновного оправдали — дело идёт дальше, виновного ещё надобно сыскать
      p.trust = clamp(p.trust + 8); p.grudge = clamp(p.grudge - 4);
      V.rep('order', 1); G.auth(1, 'не осудил без вины');
      c.acquitted = [...(c.acquitted || []), pid];
      record(p, s.t, `Оправдан капитаном по делу «${c.title}».`);
      G.journal(`Дело «${c.title}»: ${fullName(p)} оправдан.`, true);
      G.report(G.by('bosun'), `${p.last} отпущен, ваше благородие. Дело продолжаем.`);
      bump(c);
      return true;
    }
    if (lawful) {
      p.trust = clamp(p.trust + 8); p.grudge = clamp(p.grudge - 4);
      V.rep('order', 1); G.auth(1, 'не осудил без вины');
      record(p, s.t, `Оправдан капитаном по делу «${c.title}».`);
      G.journal(`Дело «${c.title}»: ${fullName(p)} оправдан.`, true);
      G.report(G.by('bosun'), 'Отпущен, ваше благородие.');
    } else {
      p.trust = clamp(p.trust + 12); p.grudge = clamp(p.grudge - 2);
      V.rep('order', -2); G.auth(-1, 'отпустил виновного без суда');
      record(p, s.t, `Прощён капитаном по делу «${c.title}».`);
      G.journal(`Дело «${c.title}»: ${fullName(p)} прощён без взыскания.`, true);
      if (c.type === 'minor') notePardon();
      G.report(G.by('bosun'), 'Отпущен. Люди переглядываются.');
    }
    closeCase(c, `${label}: ${lawful ? (c.type === 'minor' ? 'прощён по нужде' : 'оправдан') : 'прощён'}`);
    afterVerdict(c, p, opt);
    return true;
  }

  if (opt.kind === 'court') {
    c.pending = null;
    c.court = { pid, sent: s.t, at: s.t + rnd(36, 60) * H };
    bump(c);
    record(p, s.t, `Отдан под воинский суд по делу «${c.title}».`);
    G.journal(`Дело «${c.title}» передано воинскому суду: ${fullName(p)}.`, true);
    G.report(G.by('clerk'), 'Бумаги в воинский суд изготовлены и отосланы, ваше благородие.', 1);
    return true;
  }

  if (opt.kind === 'exec') {
    V.rep('order', -5); G.auth(-2, 'казнил без суда');
    C.cheer(s, -6); C.trust(s, -3, 9, 4);
    s.losses.push({ name: fullName(p), post: postName(p), how: 'казнён капитаном без суда', t: s.t });
    record(p, s.t, `Казнён по приказу капитана без суда по делу «${c.title}».`);
    G.journal(`По делу «${c.title}» ${label} казнён на корабле без суда.`, true);
    V.remove(p);
    G.report(G.by('michman'), `Исполнено, ваше благородие… ${p.last} на рее. Люди молчат.`, 2);
    closeCase(c, `${label}: казнён без суда`);
    afterVerdict(c, p, opt);
    return true;
  }

  if (opt.kind === 'expel') {
    G.auth(-4, 'списал человека вместо суда'); V.rep('order', -4); C.trust(s, -2, 4, 3);
    record(p, s.t, `Списан на берег без суда по делу «${c.title}».`);
    G.journal(`По делу «${c.title}» ${fullName(p)} списан на берег без суда.`, true);
    if (s.port) { V.remove(p); G.report(G.by('michman'), `${fullName(p)} списан на берег.`, 1); }
    else { s.expel.push(p.id); G.report(G.by('bosun'), 'Есть. Ссадим в первой гавани.'); }
    closeCase(c, `${label}: списан на берег без суда`);
    afterVerdict(c, p, opt);
    return true;
  }
  return false;
}

export function drop(id) {
  const s = S(), c = ensure().find(c => c.id === id);
  if (!c || c.closed || c.court) return;
  if (c.type === 'minor') {
    const p = person(c.culprit);
    if (p) { p.trust = clamp(p.trust + 8); record(p, s.t, `Прощён капитаном: ${c.title}.`); }
    notePardon();
    closeCase(c, 'прощён');
    return;
  }
  G.auth(-3, 'оставил дело без суда'); V.rep('order', -3);
  G.journal(`Дело «${c.title}» прекращено без взыскания.`, true);
  const solved = solvedEnough(c);
  closeCase(c, 'прекращено без суда');
  // если виновный был известен, а дело замолчали — команда это припомнит
  if (solved) s.echo.push({ at: s.t + rnd(18, 48) * H, kind: 'case', caseId: c.id, title: c.title, pid: c.culprit, culprit: c.culprit, fit: 'soft', how: 'дело прекращено без суда', minor: false, crewOk: false, sev: c.sev || 2 });
}

// списать причастного вместо суда — удар по авторитету и по мнению Адмиралтейства
function expelled(p) {
  const s = S();
  const involved = openCases().filter(c => c.who.includes(p.id) || (c.court && c.court.pid === p.id));
  if (!involved.length) return;
  G.auth(-8, 'избавился от человека вместо суда'); V.rep('order', -8); C.trust(s, -4, 4, 3);
  G.report(G.by('clerk'), 'В конторе спросят: отчего человек списан, когда дело не разобрано?', 1);
  for (const c of involved) if (c.court && c.court.pid === p.id) closeCase(c, 'обвиняемый списан до суда');
}

// ---------- отложенные последствия: правдолюбец, донос, суд ----------
function resolveEcho(e) {
  const s = S(); if (s.over) return;
  if (e.kind === 'covered') {
    G.report(G.by('clerk'), `По жалобе ${e.who}: команда в один голос показала, что по делу «${e.title}» всё было по уставу. Контору жалоба не убедила, но делу хода не дали.`, 1);
    G.journal(`Жалоба ${e.who} по делу «${e.title}»: команда прикрыла капитана.`, true);
    return;
  }
  if (e.kind === 'trial') {
    s.over = {
      kind: 'trial', title: 'Воинский суд',
      lines: [
        `По доносу ${e.who || 'правдолюбца'} разобрано ваше решение по делу «${e.title}»: ${e.what}.`,
        'Арт. 15: наказывать без заслуженной вины или сверх меры, а также мимо воинского суда не велено. Команда не стала прикрывать капитана.',
        'Вас разжаловали и отстранили от команды. Кампания окончена.'
      ]
    };
    G.report('С берега', 'Воинский суд вынес приговор: вы разжалованы и отстранены от команды.', 3);
    return;
  }
  if (e.kind !== 'case') return; // старые записи прежних сохранений

  const p = person(e.pid), title = e.title;
  if (e.minor) {
    G.auth(-1, 'неправедный суд над нижним чином'); V.rep('order', -1);
    if (e.fit === 'innocent' && p) { p.grudge = clamp(p.grudge + 15); p.trust = clamp(p.trust - 12); record(p, s.t, `Выяснилось: наказан напрасно по делу «${title}».`); }
    G.report(G.by('michman'), e.fit === 'innocent' ? `Люди толкуют, что по делу «${title}» наказан невиновный.` : `Люди ворчат: по делу «${title}» взыскано не по уставу.`, 1);
    return;
  }
  if (e.fit === 'innocent' && p) { p.grudge = clamp(p.grudge + 20); p.trust = clamp(p.trust - 20); record(p, s.t, `Выяснилось: наказан напрасно по делу «${title}».`); }
  if (e.fit === 'soft') C.cheer(s, -2);

  if (e.crewOk) {
    G.auth(2, 'люди сочли приговор справедливым'); C.trust(s, 1);
    G.report(G.by('bosun'), e.fit === 'ok' ? `По делу «${title}» люди толкуют: поделом.` : `По делу «${title}» люди толкуют: поделом, хоть и без суда.`, 1);
    return;
  }

  // правдолюбец из команды
  const cands = C.alive(s).filter(q => q.id !== e.pid && q.id !== e.culprit && q.role !== 'clerk' && !q.over);
  const score = q => q.t.honest + (q.grudge > 35 ? 20 : 0) - q.trust / 4;
  const pr = cands.sort((a, b) => score(b) - score(a))[0] || G.by('michman');
  const who = pr ? nm(pr.id) : 'служивый человек';
  const what = e.fit === 'innocent' ? 'наказали невиновного' : e.fit === 'hard' ? 'наказали сверх меры и без суда' : 'виновного отпустили без законного взыскания';
  const auth = s.auth ?? G.AUTH_START;

  if (auth >= 55) {
    // твёрдый авторитет: команда прикрывает капитана и лжесвидетельствует
    G.auth(-3, 'команда прикрыла неправый суд'); V.rep('order', -1);
    if (pr) pr.grudge = clamp(pr.grudge + 8);
    G.report(pr || G.by('michman'), `${cap(who)} подал жалобу в контору: по делу «${title}» ${what}.`, 1);
    G.journal(`Жалоба ${who} на решение по делу «${title}»: ${what}.`, true);
    s.echo.push({ at: s.t + 8 * H, kind: 'covered', who, title, what });
    return;
  }

  s.legalStrikes = (s.legalStrikes || 0) + 1;
  if (auth < 45 || s.legalStrikes >= 2) {
    G.report(G.by('clerk'), `Беда, ваше благородие: ${who} подал донос в Адмиралтейскую коллегию. Пишет: по делу «${title}» ${what}.`, 3);
    G.journal(`Донос ${who} в коллегию: по делу «${title}» ${what}.`, true);
    G.auth(-4, 'на вас подан донос'); V.rep('order', -4);
    s.echo.push({ at: s.t + rnd(18, 36) * H, kind: 'trial', title, who, what });
    return;
  }
  // шаткий авторитет: пока строгий выговор от конторы, в другой раз — суд
  V.rep('order', -8); G.auth(-5, 'жалоба на неправый суд');
  G.report('С берега', `Жалобу ${who} по делу «${title}» разобрали в конторе: ${what}. Вам строгий выговор; в другой раз отдадут под суд.`, 2);
  G.journal(`По жалобе ${who} на решение по делу «${title}»: ${what}. Строгий выговор.`, true);
}

// ---------- когда случается ----------
const spark = (k, days) => { if (!G.flag('case_' + k, days * 24 * H)) return; openCase(k); };
function tick(h) {
  const s = S(), sh = s.ship; ensure();
  if (s.over) return;
  for (const c of openCases()) {
    c.who = c.who.filter(id => person(id));
    if (c.court) {
      if (!person(c.court.pid)) { closeCase(c, 'обвиняемый выбыл до суда'); G.report(G.by('clerk'), `Воинский суд по делу «${c.title}» не состоится: обвиняемый выбыл.`, 1); continue; }
      if (s.t >= c.court.at || (s.port && s.t - c.court.sent >= 12 * H)) {
        resolveCourt(c);
        G.report(G.by('michman'), `По делу «${c.title}» есть решение воинского суда.`, 1);
      }
      continue;
    }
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
  const due = s.echo.filter(e => s.t >= e.at); s.echo = s.echo.filter(e => s.t < e.at); due.forEach(resolveEcho);
  if (s.over) return;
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
