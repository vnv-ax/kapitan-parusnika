// Люди: четыре слоя — умения, тело, состояние, нрав (нрав капитану не виден, открывается по поступкам)
export const rnd = (a, b) => a + Math.random() * (b - a);
export const irnd = (a, b) => Math.floor(rnd(a, b + 1));
export const pick = a => a[Math.floor(Math.random() * a.length)];
export const clamp = (v, a = 0, b = 100) => Math.max(a, Math.min(b, v));

const NAMES = {
  ru: [['Алексей','Иван','Пётр','Фёдор','Михаил','Николай','Дмитрий','Василий','Григорий','Павел','Семён','Андрей','Степан','Яков','Лука','Ефим','Тимофей','Прохор','Никита','Гаврила','Матвей','Осип','Кузьма','Антон'],
       ['Смирнов','Кузнецов','Лаптев','Чириков','Овцын','Головнин','Бутаков','Сенявин','Чичагов','Шишмарёв','Лазарев','Баскаков','Зубов','Мартынов','Карпов','Ершов','Глазунов','Быков','Шубин','Поморцев','Волков','Нечаев','Клюев','Трофимов','Рябов','Жуков','Сухарев','Дуров']],
  nl: [['Корнелиус','Ян','Питер','Хендрик','Виллем','Даниэль','Адриан'],['ван Бреда','де Врис','ван Дейк','Янсен','Баккер','ван дер Хейден','Мейер','де Ройтер']],
  en: [['Джон','Уильям','Томас','Джеймс','Роберт','Эдвард','Самуэль'],['Грейг','Эллиот','Кроун','Смит','Браун','Хэмилтон','Макензи','Элфинстон']],
  de: [['Карл','Отто','Фридрих','Густав','Людвиг'],['фон Дезин','Берг','Миллер','фон Моллер','Шварц','Краузе']],
  fr: [['Жан','Франсуа','Луи','Анри'],['Лефевр','Дюваль','де Гальяр','Моро']],
  it: [['Марко','Джузеппе','Антонио','Лоренцо'],['Войнович','Росси','Галлени','Бертолли','Конти']],
  pt: [['Жуан','Мануэл','Педру'],['да Силва','Перейра','Коста']],
  es: [['Хосе','Мигель','Диего'],['де Рибас','Гарсиа','Ортега']]
};
export const NATION = { ru:'русский', nl:'голландец', en:'англичанин', de:'немец', fr:'француз', it:'итальянец', pt:'португалец', es:'испанец' };
const OFFICER_QUOTA = { nl:15, en:15, de:3, fr:2, it:4, pt:3, es:3, ru:55 };
export const OFFICER_SHARE = OFFICER_QUOTA;
let deck = [];
function officerNation() {
  if (!deck.length) {
    for (const [k, n] of Object.entries(OFFICER_QUOTA)) for (let i = 0; i < n; i++) deck.push(k);
    for (let i = deck.length - 1; i > 0; i--) { const j = irnd(0, i); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  }
  return deck.pop();
}

// salary — жалованье в рублях за месяц (для вычетов; игровые величины)
export const ROLES = {
  michman:  { post:'Шхипер', title:'мичман, пишется шхипером', officer:true, main:['rig','boat','letters'], max:1 },
  navigator:{ post:'Штурман', title:'штурман', officer:true, main:['nav','lead','letters'], max:1 },
  bosun:    { post:'Боцман', title:'боцман', main:['sails','rig'], max:1 },
  mate:     { post:'Боцманмат', title:'боцманмат', main:['sails','rig'], max:2 },
  helm:     { post:'Квартирмейстер', title:'квартирмейстер', main:['helm','boat'], max:3 },
  clerk:    { post:'Писарь', title:'писарь', main:['letters'], max:1 },
  cadet:    { post:'Гардемарин', title:'гардемарин и навигаторский ученик', main:['nav','sails'], max:6 },
  carpenter:{ post:'Плотник', title:'плотник', main:['wood'], max:1 },
  sailmaker:{ post:'Парусник', title:'парусник', main:['sails','rig'], max:1 },
  sailor:   { post:'Матрос', title:'матрос', main:['sails','helm','lead'], max:17 },
  cook:     { post:'Кашевар', title:'кашевар', main:['cook'], max:1 },
  boy:      { post:'Юнга', title:'юнга', main:['lead'], max:2 }
};
export const SKILLS = { sails:'парусное дело', rig:'такелаж', helm:'руль', lead:'лот и впередсмотрящий', nav:'навигация', wood:'плотницкое дело', boat:'шлюпка', cook:'камбуз и врачевание', letters:'грамота' };
export const word = v => v < 20 ? 'неумел' : v < 40 ? 'неопытен' : v < 60 ? 'знает дело' : v < 80 ? 'искусен' : 'мастер';
export const bodyWord = v => v < 30 ? 'слаб' : v < 55 ? 'средне' : v < 75 ? 'крепко' : 'отменно';
// что открывается капитану по поступкам
export const DEEDS = { diligent:'исполнителен без присмотра', slack:'без присмотра отлынивает', brave:'идёт на рею в шквал', timid:'робеет наверху', thirsty:'тянется к чарке', thief:'нечист на руку', honest:'докладывает как есть', liar:'приукрашивает доклады', hot:'вспыльчив и дерзок', leader:'за ним идёт кубрик' };

const GUB = ['Архангелогородской','Новгородской','Санкт-Петербургской','Казанской','Нижегородской','Смоленской','Московской','Воронежской'];
let uid = 1;
export function makePerson(role, bonus = 0) {
  const R = ROLES[role], nat = R.officer ? officerNation() : 'ru';
  const age = role === 'boy' ? irnd(12, 15) : role === 'cadet' ? irnd(15, 20) : role === 'bosun' ? irnd(34, 52) : irnd(19, 42);
  const exp = clamp((age - 15) * 2, 0, 45);
  const sk = {};
  for (const k in SKILLS) sk[k] = irnd(8, 30) + (k === 'sails' || k === 'rig' ? exp / 4 : 0) | 0;
  for (const k of R.main) sk[k] = clamp(irnd(30, 55) + exp * 0.6 + bonus * 8, 10, 95) | 0;
  sk.letters = R.officer || role === 'clerk' || role === 'cadet' ? irnd(55, 95) : Math.random() < 0.12 ? irnd(30, 55) : irnd(0, 15);
  return {
    id: Date.now().toString(36) + (uid++), role, rank: role === 'sailor' ? (age > 27 && Math.random() < 0.6 ? 1 : 2) : 0,
    nat, first: pick(NAMES[nat][0]), last: pick(NAMES[nat][1]), age, service: Math.max(1, irnd(1, age - 12)),
    origin: nat === 'ru' ? `из ${pick(GUB)} губернии` : `${NATION[nat]} на русской службе`,
    sk, str: clamp(irnd(35, 90) - (age < 17 ? 30 : 0)), agi: clamp(irnd(35, 90) - (age > 40 ? 15 : 0)), eye: clamp(irnd(45, 95) - (age > 38 ? 15 : 0)),
    vig: irnd(75, 95), food: irnd(70, 90), dry: 90, hp: 100, hmel: 0, sick: null,
    t: { disc: irnd(20, 95), brave: irnd(20, 95), thirst: irnd(5, 90), honest: irnd(15, 95), temper: irnd(5, 90), weight: irnd(10, 70) + (role === 'bosun' ? 20 : 0) },
    known: [], record: [], merits: 0, trust: irnd(45, 60), fear: irnd(15, 35), grudge: irnd(0, 12), mood: irnd(60, 75), watch: 0, artel: 0, rel: {}
  };
}
export const fullName = p => `${p.first} ${p.last}`;
export const vigWord = v => v >= 70 ? 'в силе' : v >= 45 ? 'в свежести' : v >= 30 ? 'утомлён' : v >= 15 ? 'без ног' : 'совсем изнемог';
export const dryWord = v => v >= 60 ? 'в сухом' : v >= 40 ? 'отсырел' : 'промок до нитки';
export const foodWord = v => v >= 60 ? 'сыт' : v >= 40 ? 'полуголоден' : 'голден';
export const trustWord = v => v >= 70 ? 'предан' : v >= 55 ? 'доверяет' : v >= 40 ? 'держит настороже' : 'веры нет';
export const artelWord = m => m >= 70 ? 'дух бодрый' : m >= 55 ? 'дух ровный' : m >= 40 ? 'ворчат' : m >= 28 ? 'работают спустя рукава' : m >= 15 ? 'готовы жаловаться' : 'на грани отказа';
export const relWord = v => v > 0 ? 'водит дружбу' : v < 0 ? 'в ссоре' : 'общается';

// личное дело: лента службы человека, самое новое в конце; держим последние 50 записей
export const RECORD_MAX = 50;
export function record(p, t, text) {
  if (!p) return;
  const list = p.record || (p.record = p.rec || []); // старые сохранения писали в p.rec
  list.push({ t, text });
  if (list.length > RECORD_MAX) list.splice(0, list.length - RECORD_MAX);
}
export const postName = p => p.role === 'sailor' ? `матрос ${p.rank}-й статьи` : ROLES[p.role].post.toLowerCase();
// жалованье по должности и статье — растёт с производством (игровые рубли в месяц)
export const wage = p => p.role === 'sailor' ? (p.rank === 1 ? 3 : 2) : ROLES[p.role].officer ? 12 : ['bosun', 'mate', 'helm', 'carpenter', 'sailmaker', 'cook', 'clerk'].includes(p.role) ? 4 : 2;

// что капитан знает о связях людей: ключ пары id (отношение взаимное)
export const relKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
export function knowRel(S, a, b) { if (a && b && a !== b) (S.flags.relKnown ||= {})[relKey(a, b)] = true; }
export function knowsRel(S, a, b) { return !!(S.flags.relKnown && S.flags.relKnown[relKey(a, b)]); }
export function knownRels(S, p, sign) {
  return Object.entries(p.rel || {}).filter(([id, v]) => (sign == null || Math.sign(v) === sign) && knowsRel(S, p.id, id));
}

// состав: базовые 24 человека; капитан набирает до 37, каждый прибавленный — по порядку штатного роста
const COMPLEMENT = [
  'sailor', 'sailor', 'sailor',        // 25–27: руки на вахты
  'cadet',                             // 28: пятый гардемарин
  'helm',                              // 29: третий квартирмейстер — рулевой на каждую вахту
  'mate',                              // 30: второй боцманмат — унтер на каждую вахту
  'sailor',                            // 31
  'boy',                               // 32: второй юнга — вестовой на вахту
  'cadet',                             // 33: шестой гардемарин
  'sailor', 'sailor', 'sailor', 'sailor' // 34–37
];
export const CREW_MIN = 24, CREW_MAX = 24 + COMPLEMENT.length;
export function makeCrew(size = CREW_MIN) {
  const list = ['michman','navigator','bosun','mate','helm','helm','clerk','carpenter','sailmaker','cook','boy'];
  for (let i = 0; i < 4; i++) list.push('cadet');
  for (let i = 0; i < 9; i++) list.push('sailor');
  for (let i = 0; i < size - CREW_MIN && i < COMPLEMENT.length; i++) list.push(COMPLEMENT[i]);
  const crew = list.map(r => makePerson(r));
  knit(crew);
  return crew;
}
// артели, симпатии и вражда, роспись на три вахты
export function knit(crew) {
  let a = 0;
  for (const p of crew) if (!ROLES[p.role].officer) p.artel = (a++ % 3) + 1;
  for (const p of crew) for (const q of crew) if (p.id < q.id && Math.random() < 0.09) { const v = Math.random() < 0.55 ? 1 : -1; p.rel[q.id] = v; q.rel[p.id] = v; }
  // приятельство: люди держатся вместе, но без близкой дружбы
  for (const p of crew) for (const q of crew) if (p.id < q.id && p.rel[q.id] === undefined && Math.random() < 0.13) { p.rel[q.id] = 0; q.rel[p.id] = 0; }
  suggestWatches(crew);
}
// один новичок в кубрике: тотчас сходится с двумя-четырьмя, с кем-то дружит, с кем-то в ссоре
export function knitOne(p, crew) {
  const others = crew.filter(q => q.id !== p.id && q.hp > 0).sort(() => Math.random() - 0.5).slice(0, irnd(2, 4));
  for (const q of others) { const r = Math.random(), v = r < 0.5 ? 1 : r < 0.68 ? -1 : 0; p.rel[q.id] = q.rel[p.id] = v; }
}
export function suggestWatches(crew) {
  const order = ['michman','navigator','bosun','mate','helm','sailor','cadet','carpenter','sailmaker','clerk','cook','boy'];
  const sorted = [...crew].sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  const heads = { michman: 0, navigator: 1, bosun: 2 };
  const n = [0, 0, 0];
  for (const p of sorted) { p.watch = heads[p.role] ?? n.indexOf(Math.min(...n)); n[p.watch]++; }
}
