// События, рождённые состоянием судна и людей; консилиум, шканечный журнал, взыскания, разбирательства, смотр
import * as G from './sim.js';
import * as C from './crew.js';
import * as V from './service.js';
import { PORTS, SHOALS, LANDMARKS, depth, shore } from './world.js';
import { ROLES, fullName, postName, rnd, irnd, pick, clamp, DEEDS, record, knowRel, knowsRel, vigWord } from './people.js';

const S = () => G.S;
const person = id => S().crew.find(p => p.id === id);
const nm = p => p ? `${postName(p)} ${p.last}` : 'матрос';
// «Сидоров совсем без ног» — как о человеке скажет боцман или вестовой
const tiredWord = p => p.vig < 30 ? 'совсем ' + vigWord(p.vig).replace('совсем ', '') : vigWord(p.vig);
// пары в кубрике, о которых капитан ещё не знает: [кто, с кем, дружба или ссора]
function unknownRels() {
  const s = S(), out = [];
  for (const a of C.alive(s)) for (const [id, v] of Object.entries(a.rel || {})) {
    if (a.id >= id) continue; // каждая пара один раз
    const b = person(id);
    if (b && b.hp > 0 && !knowsRel(s, a.id, b.id)) out.push([a, b, v]);
  }
  return out;
}
const rumbTo = p => G.rumb(G.bearing(S().ship, p));
const nearestPort = () => [...PORTS].sort((a, b) => G.dist(S().ship, a) - G.dist(S().ship, b))[0];
const say = (role, text, level = 1) => G.report(G.by(role), text, level);
const good = (why, d = 3) => G.auth(d, why);
const bad = (why, d = 4) => G.auth(-d, why);

// ---------- шканечный журнал ----------
export function incident(truth, soft, witnesses) {
  const s = S();
  const inc = { n: s.incidents.length, t: s.t, truth, soft, written: null, choice: null, wit: witnesses || C.alive(s).filter(p => C.onDeck(s, p)).map(p => p.id), exposed: false };
  s.incidents.push(inc); G.navLog(truth);
  // свидетели помнят происшествие — и оно остаётся в их ленте службы
  for (const w of inc.wit) { const p = person(w); if (p) record(p, s.t, `Свидетель происшествия: ${truth}`); }
  G.card('write_' + inc.n, { n: inc.n });
}
function write(n, choice) {
  const i = S().incidents[n]; i.choice = choice;
  i.written = choice === 'true' ? i.truth : choice === 'soft' ? i.soft : null;
  if (i.written) G.journal(i.written, true);
  if (choice === 'true') { V.rep('order', 1); C.trust(S(), 1); }
}
function death(p, how, soft) {
  const s = S();
  if (!p) return;
  s.losses.push({ name: fullName(p), post: postName(p), how, t: s.t });
  V.remove(p); V.rep('order', -10); bad('потерял человека', 8); C.cheer(s, -14);
  say('michman', `${fullName(p)} погиб: ${how}. Надобно писать рапорт.`, 2);
  incident(`${fullName(p)}, ${postName(p)}, погиб: ${how}.`, soft || `${fullName(p)}, ${postName(p)}, погиб по собственной неосторожности, несмотря на принятые меры.`);
}

// ---------- карточки ----------
// каждая: заголовок, текст, варианты; safe/bold — для советов консилиума, good — что посоветует знающий
export const CARDS = {
  wife: {
    title: 'Письмо из дому: жена бранится', safe: 0, bold: 0, good: () => 0,
    text: c => `«Сказывают люди, муженёк, что ты ${c.total} руб. матросам роздал. А дома крыша течёт и в лавке долг. Ты командир или богадельня? Приедешь — поговорим».`,
    options: () => [{ t: 'Спрятать письмо подальше', run: () => say('michman', 'Дурные вести, ваше благородие? Молчу, молчу.', 0) }]
  },
  wind: {
    title: 'Срок горит, ветер противный', danger: true, safe: 1, bold: 0, good: () => S().wind.spd < 11 ? 0 : 1,
    text: () => `Ветер ${G.windText()} — прямо с той стороны, куда идти. До срока ${Math.max(0, Math.round((S().task.due - S().t) / 3600))} часов.`,
    options: () => [
      { t: 'Сняться и лавировать', run: () => { V.rep('srok', 1); C.alive(S()).forEach(p => p.vig = clamp(p.vig - 8)); G.weighAnchor(); G.followRoute(S().task.to, true); } },
      { t: 'Ждать на якоре перемены ветра', run: () => { S().flags.waiting = S().t; say('michman', 'Есть ждать. Люди хоть выспятся.'); C.cheer(S(), 3); } }
    ]
  },
  dusk: {
    title: 'Вечереет, впереди мели', danger: true, safe: 1, bold: 0, good: () => S().fog > 0.4 || S().wind.spd > 11 ? 2 : 0,
    text: () => `Темнеет. По счислению мы близ мелей, а место известно с ошибкой до ${(S().err / G.MILE).toFixed(1)} мили.`,
    options: () => [
      { t: 'Идти по лоту', run: () => { S().leadWatch = S().t + 9 * 3600; G.heaveLead(); C.alive(S()).filter(p => C.onDeck(S(), p)).forEach(p => p.vig = clamp(p.vig - 6)); say('michman', 'Лотового на руслень! Идём с опаской.'); } },
      { t: 'Стать на якорь до рассвета', run: () => { S().night = { helm: S().helm.mode === 'route' ? S().helm.dest : null }; G.dropAnchor(); say('michman', 'Есть становиться! С рассветом доложу.'); } },
      { t: 'Отойти мористее', run: () => { const sh = S().ship; let best = 0, bd = -1; for (let a = 0; a < 360; a += 22.5) { const d = shore(sh.x + Math.sin(a * G.D2R) * 3000, sh.z - Math.cos(a * G.D2R) * 3000); if (d > bd) { bd = d; best = a; } } S().resume = S().helm.mode === 'route' ? { t: S().t + 2 * 3600, dest: S().helm.dest } : null; G.setCourse(best); S().leadWatch = S().t + 3600; } }
    ]
  },
  squall: {
    title: 'Небо темнеет на западе', danger: true, safe: 0, bold: 1, good: () => 0,
    text: () => `Заходит туча. Ветер сейчас ${G.BEAUFORT(S().wind.spd)}, старики говорят — будет крепче.`,
    options: () => [
      { t: 'Заранее взять рифы', run: () => { if (S().ship.sails.top) G.setSail('top', false); if (S().ship.sails.square) G.setSail('square', false); G.reef(1); S().flags.squall = { safe: true, t: S().t }; } },
      { t: 'Держать ход', run: () => { S().flags.squall = { safe: false, t: S().t, sails: S().gear.sails.v }; say('bosun', 'Воля ваша… Марсовым быть наготове.'); } }
    ]
  },
  reckon: {
    title: 'Штурман и лот расходятся', danger: true, safe: 2, bold: 0, good: () => V.daysLeft() > 0 && G.visibility() > 3000 ? 2 : 1,
    text: c => `${G.by('navigator').last} по счислению сулит ${c.dr} сажен, а лот даёт ${c.lead}.`,
    options: c => [
      { t: 'Верить счислению', run: () => { S().flags.trustDR = S().t; say('navigator', 'Благодарю за доверие.'); if (Math.abs(c.dr - c.lead) > 4) bad('не поверил лоту', 2); } },
      { t: 'Верить лоту', run: () => { const sk = (G.byRole('boy')[0] || G.by('sailor')).sk.lead / 100, s = S(); s.pos.x += (s.ship.x - s.pos.x) * (0.4 + sk * 0.5); s.pos.z += (s.ship.z - s.pos.z) * (0.4 + sk * 0.5); s.err *= 0.5; s.leadWatch = s.t + 3 * 3600; good('рассудил по лоту', 1); say('navigator', 'Поправляю место по глубинам.'); } },
      { t: 'Искать приметный берег', run: () => { const m = [...LANDMARKS].sort((a, b) => G.dist(S().ship, a) - G.dist(S().ship, b))[0]; S().resume = S().helm.mode === 'route' ? { t: S().t + 3600, dest: S().helm.dest } : null; G.setCourse(G.bearing(S().ship, m)); S().leadWatch = S().t + 3600; say('navigator', `Правим на ${m.name}, там и уточним место.`); } }
    ]
  },
  overboard: {
    title: 'Человек за бортом в волну', danger: true, safe: 1, bold: 0, good: () => G.waveHeight() > 1.4 || S().gear.boat.v < 40 ? 1 : 0,
    text: c => `${nm(person(c.id))} в воде! Волна ${G.waveHeight().toFixed(1)} м. Вода студёная — счёт на минуты.`,
    options: c => [
      { t: 'Спустить шлюпку (четверо гребцов)', run: () => {
        const s = S(), m = person(c.id); G.heaveTo();
        const a = C.attempt(s, 'boat', 4, 22 + G.waveHeight() * 18 + (100 - s.gear.boat.v) * 0.2); s.t += 900;
        if (a.margin >= -5) { m.over = false; m.hp = clamp(m.hp - 30, 10); m.dry = 0; m.trust = 100; good('не бросил человека', 8); C.trust(s, 6, 0, -5); say('helm', `${m.last} в шлюпке, живой!`, 2); incident(`Упавший за борт ${nm(m)} поднят шлюпкой.`, `${nm(m)} поднят из воды, происшествий не было.`); }
        else if (a.margin >= -25) { s.gear.boat.v = clamp(s.gear.boat.v - 25); death(m, 'унесён волной, шлюпка не догребла'); }
        else { s.gear.boat.v = 5; death(m, 'утонул'); const q = a.team.filter(p => s.crew.includes(p)).pop(); if (q) death(q, 'опрокинуло шлюпку'); }
      } },
      { t: 'Бросить конец и маневрировать', run: () => {
        const s = S(), m = person(c.id);
        const a = C.attempt(s, 'helm', 3, 30 + s.wind.spd * 1.8); s.t += 420;
        if (a.margin >= 0) { m.over = false; m.hp = clamp(m.hp - 25, 10); m.dry = 0; good('спас человека, не рискуя гребцами', 6); say('michman', `Подцепили! ${m.last} на борту.`, 2); incident(`Упавший за борт ${nm(m)} вытянут на конце.`, `${nm(m)} поднят из воды, происшествий не было.`); }
        else death(m, 'не удержал брошенный конец');
      } }
    ]
  },
  rot: {
    title: 'Сухари с плесенью', good: () => 1, safe: 1, bold: 0,
    text: () => 'Комиссар отпускает сухари с плесенью и клянётся, что других нет до завтра.',
    options: () => [
      { t: 'Принять и выйти в срок', run: () => { S().rot = 8; V.rep('srok', 1); say('michman', 'Принял. Люди нюхают и крестятся.'); C.cheer(S(), -5); } },
      { t: 'Отказаться и писать рапорт', run: () => { const s = S(); s.stores.suh *= 0.15; s.book.suh = s.stores.suh; s.resupply = s.t + 86400; V.rep('imush', 4); s.flags.kontora = (s.flags.kontora || 0) + 1; good('не дал кормить людей гнильём', 3); C.trust(s, 4); G.journal('Отказался принять гнилые сухари, подал рапорт на комиссара.', true); } }
    ]
  },
  beer: {
    title: 'Пива дают меньше нормы', good: () => 0, safe: 0, bold: 1,
    text: () => 'Комиссар отпустил лишь треть положенного пива. Чем заменить?',
    options: () => [
      { t: 'Заменить квасом', run: () => { const s = S(); s.stores.beer *= 0.33; s.book.beer = s.stores.beer; const c = Math.min(s.purse, 2); s.purse -= c; s.stores.beer *= 2.2; C.cheer(s, -3); say('michman', `Купил квасу на ваши ${c} руб. Ворчат, но пьют.`); } },
      { t: 'Обойтись водой', run: () => { const s = S(); s.stores.beer *= 0.33; s.book.beer = s.stores.beer; C.cheer(s, -8); say('bosun', 'Люди ропщут: по уставу, мол, положено пиво.'); } }
    ]
  },
  unlisted: {
    title: 'Неучтённые пассажиры', good: () => 1, safe: 1, bold: 0,
    text: () => 'На пристани двое купцов просятся на борт мимо конторы и сулят шесть рублей.',
    options: () => [
      { t: 'Взять, в бумаги не писать', run: () => { const t = S().task; if (t) t.unlisted = 6; say('michman', 'Спрятали в кубрике. Матросы переглядываются.'); C.cheer(S(), -2); } },
      { t: 'Отказать', run: () => { V.rep('order', 2); say('michman', 'Есть отказать.'); } }
    ]
  },
  detour: {
    title: 'Пассажир сулит деньги за крюк', good: () => 1, safe: 1, bold: 0,
    text: () => `Пассажир просит зайти к деревне Систе и даёт двенадцать рублей. До срока ${Math.max(0, Math.round((S().task.due - S().t) / 3600))} часов.`,
    options: () => [
      { t: 'Взять деньги и зайти', run: () => { S().task.detour = { port: 'sist', fee: 12 }; say('navigator', 'Есть. Сперва в Систу: прикажите вести туда.'); } },
      { t: 'Отказать: казённый срок дороже', run: () => { V.rep('srok', 2); say('michman', 'Пассажир обижен, но молчит.'); } }
    ]
  },
  beating: {
    title: 'Боцман избил матроса', good: () => 2, safe: 2, bold: 1,
    text: c => `${nm(person(c.boss))} при всех избил: ${nm(person(c.id))}. Кубрик смотрит на вас.`,
    options: c => {
      const s = S(), b = person(c.boss), v = person(c.id);
      return [
        { t: 'Поддержать боцмана', run: () => {
          if (b) { b.trust = clamp(b.trust + 10); record(b, s.t, `Избил при всех ${v ? postName(v) + ' ' + v.last : 'матроса'}; капитан поддержал.`); }
          if (v) { v.grudge = clamp(v.grudge + 30); record(v, s.t, `Избит боцманом${b ? ' ' + b.last : ''}; капитан не взыскал.`); }
          C.trust(s, -5, 8, 6); say('bosun', 'Рад стараться. Порядок будет.');
        } },
        { t: 'Осадить боцмана при всех', run: () => {
          if (b) { b.grudge = clamp(b.grudge + 25); b.trust = clamp(b.trust - 15); record(b, s.t, `Осажен капитаном при всех за избиение${v ? ' ' + postName(v) + ' ' + v.last : ''}.`); }
          if (v) { v.trust = clamp(v.trust + 20); record(v, s.t, `За него вступился капитан: боцман осажен при всех.`); }
          C.trust(s, 4, -6, -3); bad('уронил власть унтера', 3); say('bosun', '…Есть.');
        } },
        { t: 'Выговорить наедине', run: () => {
          if (b) b.grudge = clamp(b.grudge + 6); if (v) v.grudge = clamp(v.grudge + 8); C.trust(s, 1);
          if (b && b.t.temper < 70) {
            good('рассудил без шума', 3);
            if (b) record(b, s.t, `Получил выговор наедине за избиение${v ? ' ' + v.last : ''}.`);
            if (v) record(v, s.t, `Боцман получил выговор наедине за избиение.`);
            say('bosun', 'Виноват, погорячился. Более не повторится.');
          } else {
            if (b) record(b, s.t, `Выслушал выговор наедине за избиение${v ? ' ' + v.last : ''}; не унялся.`);
            say('bosun', 'Слушаю-с.');
          }
        } }
      ];
    }
  },
  tobacco: {
    title: 'Табак в кубрике', good: () => C.mood(S()) < 45 ? 1 : 0, safe: 0, bold: 1,
    text: () => 'В кубрике нашёлся беспошлинный табак. Об этом знают писарь и боцман.',
    options: () => [
      { t: 'Изъять по уставу', run: () => { V.rep('order', 3); C.cheer(S(), -7); C.trust(S(), -3, 5, 4); say('clerk', 'Изъято и записано.'); G.journal('Изъят беспошлинный табак.', true); } },
      { t: 'Не заметить', run: () => { C.cheer(S(), 5); C.trust(S(), 3, -4); S().flags.tobacco = S().t; say('bosun', 'Какой табак, ваше благородие? Никакого табаку.'); } }
    ]
  },
  merchant: {
    title: 'Купец на мели просит помощи', danger: true, good: () => G.waveHeight() < 1.2 ? 0 : 1, safe: 1, bold: 0,
    text: c => `Галиот на камнях на ${c.r} от нас машет флагом.`,
    options: () => [
      { t: 'Помочь: завести ему верп', run: () => { const s = S(), a = C.attempt(s, 'boat', 6, 28 + G.waveHeight() * 14); s.t += 3 * 3600; if (a.margin >= -5) { const fee = irnd(5, 12); s.purse += fee; V.rep('order', 6); good('выручил людей в беде', 6); say('helm', `Стащили! Купец кланяется и суёт ${fee} руб.`, 2); G.journal('Снял с мели купеческий галиот.', true); } else { s.gear.boat.v = clamp(s.gear.boat.v - 20); C.injure(s, C.weakest(a.team, 'boat')); say('helm', 'Не вышло: шлюпку помяло о камни.', 2); V.rep('order', 2); } } },
      { t: 'Передать весть на берег', run: () => { say('michman', 'Подняли сигнал, дадим знать на берегу.'); G.journal('Видел купца на мели, дал знать на берег.', true); C.cheer(S(), -3); } },
      { t: 'Пройти мимо', run: () => { bad('бросил людей в беде', 5); C.cheer(S(), -8); V.rep('order', -2); } }
    ]
  },
  wet: {
    title: 'Пакет подмочен', good: () => 0, safe: 0, bold: 1,
    text: () => 'Вода добралась до казённого пакета. Печати целы, но бумага разбухла.',
    options: () => [
      { t: 'Доложить как есть', run: () => { V.rep('imush', -5); C.trust(S(), 2); G.journal('Казённый пакет подмочен водой из трюма.', true); const s = S(); s.incidents.push({ n: s.incidents.length, t: s.t, truth: 'Пакет подмочен.', written: 'Пакет подмочен.', choice: 'true', wit: [], exposed: false }); } },
      { t: 'Высушить у камелька и промолчать', run: () => { const s = S(); s.incidents.push({ n: s.incidents.length, t: s.t, truth: 'Казённый пакет подмочен и высушен тайно.', written: null, choice: 'omit', wit: C.alive(s).map(p => p.id), exposed: false }); if (s.task) s.task.wet = 0; G.navLog('Пакет подмочен, сушили у камелька.'); } }
    ]
  },
  fever: {
    title: 'Матрос в горячке', danger: true, good: () => 0, safe: 0, bold: 1,
    text: c => `${nm(person(c.id))} бредит. Лекаря на боте нет. До берега (${nearestPort().name}) ${(G.dist(S().ship, nearestPort()) / G.MILE).toFixed(0)} миль.`,
    options: c => [
      { t: 'Зайти на берег и сдать больного', run: () => { const p = nearestPort(); S().flags.landSick = { id: c.id, port: p.id }; G.followRoute(p.id, true); C.trust(S(), 5); good('не бросил больного', 2); } },
      { t: 'Везти до порта назначения', run: () => { const m = person(c.id); if (m) { m.treated = true; if (Math.random() < 0.4) { const q = pick(C.alive(S()).filter(x => x !== m && !x.sick && x.watch === m.watch)); if (q) { q.sick = { kind: 'горячка', sev: 1, since: S().t, news: true }; record(q, S().t, 'Слёг: горячка (пристала к вахте больного).'); } } } say('cook', 'Укрою, напою горячим. Бог даст, отлежится.'); } }
    ]
  },
  ground: {
    title: 'Снялись с мели без урона', good: () => 0, safe: 0, bold: 1,
    text: () => 'Корпус цел, течи нет. Видели все на палубе. Записывать ли?',
    options: () => [
      { t: 'Записать в журнал', run: () => { V.rep('imush', -4); C.trust(S(), 2); good('честно записал свою ошибку', 1); G.journal('Коснулись мели; снялись завозом верпа без повреждений.', true); } },
      { t: 'Умолчать', run: () => { const s = S(); s.incidents.push({ n: s.incidents.length, t: s.t, truth: 'Садились на мель; в шканечном журнале умолчано.', written: null, choice: 'omit', wit: C.alive(s).filter(p => C.onDeck(s, p)).map(p => p.id), exposed: false }); } }
    ]
  },
  offense: {
    title: 'Проступок', good: () => 1, safe: 1, bold: 0,
    text: c => {
      const p = person(c.id), o = OFF[c.kind];
      if (c.kind === 'fight') {
        const foe = person(c.foe) || C.alive(S()).find(q => q !== p && p && p.rel[q.id] < 0);
        return `${nm(p)}${foe ? ' и ' + nm(foe) : ''} подрались в артели. ${o.law}`;
      }
      return `${nm(p)}: ${o.t}. ${o.law}`;
    },
    options: c => {
      const s = S(), p = person(c.id), o = OFF[c.kind];
      const witnesses = () => C.sailors(s).filter(q => q !== p && C.onDeck(s, q));
      const offHarsh = { sleep: 'Месяц служить рядовым (арт. 24)', drunk: 'Вычесть месячное жалованье (арт. 26)', fight: 'Жестокий караул (арт. 95)', theft: 'Отдать под воинский суд (арт. 127)' };
      const harshT = p && ROLES[p.role].officer ? (offHarsh[c.kind] || 'Вычесть жалованье по уставу') : o.harsh;
      const harsh = { t: harshT, run: () => {
        if (!p) return;
        p.grudge = clamp(p.grudge + 28); p.fear = clamp(p.fear + 30); p.t.disc = clamp(p.t.disc + 8);
        if (!ROLES[p.role].officer) p.hp = clamp(p.hp - 10, 10);
        C.trust(s, c.kind === 'sleep' && p.vig < 25 ? -6 : -1, 8, 1, witnesses()); V.rep('order', 2);
        record(p, s.t, `Наказан ${c.kind === 'theft' ? 'капитаном без суда' : 'по уставу'}: ${o.t} (${harshT.toLowerCase()}).`);
        G.journal(`${fullName(p)}: ${o.t}. Наказан: ${harshT.toLowerCase()}.`, true); say('bosun', 'Исполнено.');
      } };
      const soft = { t: 'Мягко: лишить чарки, две вахты вне очереди', run: () => {
        if (!p) return; p.grudge = clamp(p.grudge + 8); p.fear = clamp(p.fear + 10); p.t.disc = clamp(p.t.disc + 3);
        record(p, s.t, `Наказан мягко: ${o.t}; лишён чарки и двух вахт.`);
        G.journal(`${fullName(p)}: ${o.t}. Наказан лишением чарки.`, true); say('bosun', 'Есть.');
      } };
      const pardon = { t: 'Простить', run: () => {
        if (!p) return; p.trust = clamp(p.trust + 15); p.fear = clamp(p.fear - 10); p.t.disc = clamp(p.t.disc - 5);
        record(p, s.t, `Прощён капитаном: ${o.t}.`);
        s.flags.lax = (s.flags.lax || 0) + 1; if (s.flags.lax > 2) { bad('всё прощает', 4); V.rep('order', -4); }
        say('michman', `${p.last} кланяется и божится, что более не будет.`);
      } };
      if (c.kind !== 'fight') return [harsh, soft, pardon];
      // драка: капитан либо разводит ссорящихся по вахтам, либо разбирает дело в каюте (приём)
      const foe = person(c.foe) || C.alive(s).find(q => q !== p && p && p.rel[q.id] < 0) || null;
      return [
        { t: 'Развести по вахтам', run: () => {
          if (!p) return;
          if (V.separate(p.id, foe && foe.id)) {
            if (foe) record(foe, s.t, `Разведён по вахтам после драки: ${nm(p)}.`);
            p.fear = clamp(p.fear + 4); p.grudge = clamp(p.grudge + 6);
            C.trust(s, 1, 2); V.rep('order', 1);
            G.journal(`${fullName(p)}${foe ? ' и ' + fullName(foe) : ''} разведены по разным вахтам.`, true);
          }
        } },
        { t: 'Разобрать в каюте (приём)', run: () => {
          if (!p) return;
          G.card('audience', { p: p.id, fight: foe ? foe.id : null });
          const b = G.by('bosun');
          G.report(b, `${fullName(p)}${foe ? ' и ' + fullName(foe) : ''} позваны к вам в каюту на разбор.`, 1);
        } },
        harsh, soft, pardon
      ];
    }
  },
  complaint: {
    title: 'Ропот: артельщик просит выслушать', good: () => 0, safe: 0, bold: 1,
    text: c => `${nm(person(c.id))} от имени артели: «${c.what}»`,
    options: c => [
      { t: 'Выслушать и обещать чарку на рейде', run: () => { V.promise(); C.trust(S(), 4, 0, -6); } },
      { t: 'Оборвать: не его дело', run: () => { const p = person(c.id); if (p) p.grudge = clamp(p.grudge + 30); C.trust(S(), -7, 9, 10); say('bosun', 'Разошлись молча.'); } },
      { t: 'Дать людям роздых и горячее', run: () => { C.cheer(S(), 8); G.allHands(false); V.dinner(); C.trust(S(), 3); } }
    ]
  },
  inquiry: {
    title: 'Разбирательство в порту', good: c => c.true ? 2 : 0, safe: 0, bold: 1,
    text: c => `Подана жалоба: ${c.who} пишет, что ${c.what}. ${c.against === 'captain' ? 'Ответчик — вы.' : `Ответчик — ${c.against}.`}`,
    options: c => [
      { t: 'Объясниться по журналу', run: () => { const s = S(), recorded = s.log.some(l => l.own); if (!c.true && recorded && Math.random() < 0.85) { say('clerk', 'Жалоба признана наветом.'); good('оправдался по журналу', 4); V.rep('order', 3); } else if (c.true) { V.rep('order', -8); bad('по разбору оказался неправ', 5); say('clerk', 'Комиссия сочла жалобу справедливой. Выговор.'); } else { V.rep('order', -3); say('clerk', 'Дело оставлено в подозрении.'); } } },
      { t: 'Отпираться и выгораживать своих', run: () => { if (Math.random() < 0.5) say('clerk', 'Дело замяли.'); else { V.rep('order', -14); bad('уличён в неправде', 8); say('clerk', 'Свидетели показали иное. Строгий выговор.', 2); } } },
      { t: 'Признать вину', run: () => { V.rep('order', c.true ? -4 : -7); C.trust(S(), 6, -4, -15); if (c.true) good('признал неправоту', 1); else bad('взял на себя навет', 3); say('clerk', 'Записано. Взыскание умеренное.'); } }
    ]
  },
  lineship: {
    title: 'Берут на линейный корабль', good: () => 0, safe: 0, bold: 1,
    text: c => `На линейный корабль требуют: ${nm(person(c.id))}. Хороший человек.`,
    options: c => [
      { t: 'Отпустить', run: () => { const p = person(c.id); if (p) { V.remove(p); V.rep('order', 5); say('michman', `${p.last} простился с командой.`); G.journal(`${fullName(p)} переведён на линейный корабль.`, true); C.cheer(S(), -4); } } },
      { t: 'Хлопотать, чтобы оставить', run: () => { if (Math.random() * 100 < V.repSum()) { say('clerk', 'Отстояли.'); C.trust(S(), 3); } else { const p = person(c.id); if (p) V.remove(p); V.rep('order', -3); say('clerk', 'Не уважили: всё равно забрали.'); } } }
    ]
  }
};
const OFF = {
  sleep: { t: 'уснул на вахте', harsh: 'Трижды спустить с райны', law: 'Устав, кн. V, гл. II, арт. 24: уснувшего на вахте вне неприятеля офицера на месяц в рядовые, рядового трижды спустить с райны; в виду неприятеля — смерть.' },
  drunk: { t: 'пришёл на вахту пьян', harsh: 'Кошки у мачты', law: 'Устав, кн. V, гл. II, арт. 26: офицеру вычет месячного, затем двухмесячного жалованья, в третий раз лишение чина; рядовому кошки у мачты.' },
  theft: { t: 'пойман у бочки с припасом', harsh: 'Кошки у мачты и взыскать убыток', law: 'Устав, кн. V, гл. XVII, арт. 127: кража из корабельных припасов — виселица либо ноздри и вечная галера, судит воинский суд. Арт. 131: в крайней нужде за съестное или питьё — лозы либо прощение.' },
  fight: { t: 'затеял драку в артели', harsh: 'Шпицрутены', law: 'Устав, кн. V, гл. XIII, арт. 95: за драку без вызова рядовому шпицрутены, офицеру жестокий караул; зачинщику строже.' }
};

// запись в журнал оформлена отдельной карточкой на каждое происшествие
export function cardDef(c) {
  if (c.id === 'home') {
    const p = person(c.ctx.p), k = c.ctx.k;
    if (!p) return { title: 'Письмо из дому', safe: 0, bold: 0, good: () => 0, text: () => 'Человек этот уже не служит.', options: () => [{ t: 'Закрыть', run: () => {} }] };
    const kinds = {
      birth: { title: 'Письмецо из дому', text: `${nm(p)} просит дозволения доложить: из дому писали — жена сына родила. Стоит, сияет, а у самого глаза мокрые.`,
        ok: () => { const s = S(); p.mood = clamp(p.mood + 18); p.trust = clamp(p.trust + 6); record(p, s.t, 'Из дому весть: родился сын.'); C.cheer(s, 2, C.sailors(s).filter(q => q.artel === p.artel)); G.report(p, 'Сынишка, ваше благородие! Сын!'); G.auth(1, 'поздравил человека с сыном'); } },
      money: { title: 'Просьба о деньгах', text: `${nm(p)} просит в долг из жалованья: мать хворает, а на лекарство нет. Просит ${c.ctx.sum} рубля, обещает из жалованья вернуть.`,
        ok: () => { const s = S(); if (s.purse < c.ctx.sum) return G.report(p, 'Коли нет — так нет, ваше благородие. Простите, что обеспокоил.'); s.purse -= c.ctx.sum; p.trust = clamp(p.trust + 14); p.grudge = clamp(p.grudge - 8); record(p, s.t, `Дано взаймы ${c.ctx.sum} рубля на лекарство матери.`); G.auth(2, 'дал человеку в долг без волокиты'); G.report(p, 'Благодарствую! Матушке — жизнь.'); },
        no: () => { p.grudge = clamp(p.grudge + 10); p.trust = clamp(p.trust - 4); record(p, S().t, 'Отказано в деньгах на лекарство матери.'); G.report(p, 'Слушаю, ваше благородие. Как прикажете.'); } },
      leave: { title: 'Просьба об отпуске', text: `${nm(p)} просится на берег: в ${nearestPort().name} живёт сестра, которую лет десять не видал. Просит отпустить на два дня — к вечеру второго воротится.`,
        ok: () => { const s = S(); (s.flags.leaves ||= {})[p.id] = s.t + 48 * 3600; p.mood = clamp(p.mood + 14); p.trust = clamp(p.trust + 10); record(p, s.t, 'Отпущен на два дня на берег к сестре.'); C.cheer(s, 2, C.sailors(s).filter(q => q.artel === p.artel)); G.auth(1, 'отпустил человека на берег к родным'); G.report(p, 'Покорнейше! Через два дни буду в полной исправности.'); },
        no: () => { p.grudge = clamp(p.grudge + 4); record(p, S().t, 'Отказано в отпуске к сестре.'); G.report(p, 'Слушаю. Сестре напишу, что служба.'); } }
    };
    const d = kinds[k] || kinds.money;
    return { title: d.title, safe: 0, bold: 1, good: () => S().port ? 1 : 0,
      text: () => d.text, options: () => [
        { t: k === 'money' ? `Дать ${c.ctx.sum} рубля` : k === 'leave' ? 'Отпустить на два дня' : 'Поздравить от души', run: () => d.ok() },
        ...(k === 'birth' ? [] : [{ t: 'Отказать: служба прежде всего', run: () => d.no() }])
      ] };
  }
  if (c.id === 'audience') {
    const p = person(c.ctx.p);
    if (!p) return { title: 'Приём', safe: 0, bold: 0, good: () => 0, text: () => 'В каюте пусто: человек этот уже не служит.', options: () => [{ t: 'Отпустить', run: () => {} }] };
    const title = `${nm(p)} у вас в каюте`;
    const praise = () => {
      const s = S(), sub = C.alive(s).filter(q => !ROLES[q.role].officer && (q.artel === p.artel || q.role === p.role));
      const soon = s.flags.praise && s.t - s.flags.praise < 12 * 3600;
      s.flags.praise = s.t; s.t += 600;
      C.cheer(s, soon ? 1 : 3, sub.length ? sub : [p]);
      G.auth(soon ? -2 : 1, soon ? 'частые милости обесценились' : 'ласковое слово команде');
      C.trust(s, 2, 0, 0, [p]);
      record(p, s.t, soon ? 'Получил от капитана ласковое слово (не впервые за день).' : 'Капитан похвалил при приёме.');
      G.report(p, soon ? 'Спасибо, ваше благородие…' : 'Честь имею, ваше благородие! Порадовали.');
    };
    const talk = s => { if (G.flag('talk_' + p.id, 12 * 3600)) C.trust(s, 1, 0, 0, [p]); };
    const ask = () => {
      const s = S(); s.t += 600; talk(s);
      const art = C.alive(s).filter(q => !ROLES[q.role].officer && (q.artel === p.artel || q.role === p.role));
      const am = art.length ? art.reduce((x, q) => x + q.mood, 0) / art.length : p.mood;
      const tired = art.filter(q => q.id !== p.id && !C.onLeave(s, q) && !q.sick && q.vig < 45).sort((a, b) => a.vig - b.vig).slice(0, 4).map(q => `${q.last} ${tiredWord(q)}`);
      const tail = tired.length ? ` Только ${tired.join(', ')} — побыть бы.` : '';
      G.report(p, (am < 40 ? `Служим, ваше благородие, а ропот в артели есть: ${grievance()}.` : am < 55 ? `Тянем потихоньку. Правда скажу: ${grievance()}.` : `Служим как надлежит, нареканий нет.`) + tail);
    };
    const rumor = () => {
      const s = S(); s.t += 600; talk(s);
      // сперва о связях в кубрике: о них при людях не говорят
      const rels = unknownRels();
      if (rels.length && Math.random() < 0.6) {
        const [a, b, v] = pick(rels);
        knowRel(s, a.id, b.id);
        const line = v > 0 ? `${a.last} и ${nm(b)} — в дружбе, водой не разольёшь.` : v < 0 ? `${a.last} и ${nm(b)} — в ссоре: вместе за дело их не ставь, толку не будет.` : `${a.last} и ${nm(b)} — в приятельстве: держатся вместе, друг друга не выдают.`;
        const rw = v > 0 ? 'водит дружбу' : v < 0 ? 'в ссоре' : 'общается';
        record(a, s.t, `Слух из приёма: ${rw} — ${nm(b)}.`);
        record(b, s.t, `Слух из приёма: ${rw} — ${nm(a)}.`);
        G.report(p, `А ещё скажу, ваше благородие: ${line}`);
        return;
      }
      const m = pick(C.alive(s).filter(q => !ROLES[q.role].officer && q.id !== p.id));
      if (!m) return G.report(p, 'Кубрик молчит, ваше благородие.');
      const cands = [['disc', 1, 70, 'diligent'], ['disc', 0, 30, 'slack'], ['brave', 1, 70, 'brave'], ['brave', 0, 25, 'timid'], ['thirst', 1, 70, 'thirsty'], ['honest', 1, 70, 'honest'], ['honest', 0, 30, 'liar'], ['temper', 1, 70, 'hot']];
      const hidden = cands.filter(([k, hi, th, dk]) => (hi ? m.t[k] >= th : m.t[k] < th) && !m.known.includes(dk)).map(x => x[3]);
      if (!hidden.length || Math.random() < 0.3) return G.report(p, 'Кубрик молчит, ваше благородие. А я слушать не мастер.');
      const k = pick(hidden);
      C.reveal(m, k);
      record(m, s.t, `Слух из приёма: ${DEEDS[k]}.`);
      G.report(p, `Меж матросами говорят: ${nm(m)} — ${DEEDS[k]}. Так то словá, а примечать стоит.`);
    };
    // разбор драки в каюте: позвали обоих, капитану решать
    if (c.ctx.fight !== undefined) {
      const foe = c.ctx.fight ? person(c.ctx.fight) : null;
      return {
        title: 'Разбор драки в каюте', danger: false, safe: 1, bold: 2, good: () => 1,
        text: () => `${nm(p)}${foe ? ` и ${nm(foe)}` : ''} стоят у двери, шапки в руках. С обоих спрос: за что взялись за кулаки.`,
        options: () => [
          { t: `Осадить зачинщика (${p.last})`, run: () => {
            const s = S(); s.t += 900;
            p.fear = clamp(p.fear + 15); p.grudge = clamp(p.grudge + 8); p.t.disc = clamp(p.t.disc + 4);
            if (foe) { foe.trust = clamp(foe.trust + 10); foe.mood = clamp(foe.mood + 6); record(foe, s.t, `Разбор в каюте: зачинщик ${nm(p)} осаждён.`); }
            C.trust(s, 1, 3, 0, C.sailors(s).filter(q => q !== p));
            record(p, s.t, `Разобран в каюте: признан зачинщиком драки${foe ? ' (' + nm(foe) + ')' : ''}.`);
            G.journal(`${fullName(p)} осаждён в каюте за драку${foe ? ' с ' + fullName(foe) : ''}.`, true);
            G.report(p, 'Виноват, ваше благородие. Более не стану.');
            if (foe) G.report(foe, 'Спасибо за правду, ваше благородие!');
          } },
          { t: 'Помирить обоих', run: () => {
            const s = S(); s.t += 1200;
            const soft = p.t.temper <= 72 && (!foe || (foe.t.temper <= 72 && p.grudge < 40 && foe.grudge < 40));
            if (soft) {
              C.cheer(s, 4, foe ? [p, foe] : [p]); C.trust(s, 2, 0, -4, foe ? [p, foe] : [p]);
              p.grudge = clamp(p.grudge - 10);
              if (foe) { foe.grudge = clamp(foe.grudge - 10); p.rel[foe.id] = foe.rel[p.id] = 1; record(foe, s.t, `Разобран в каюте: помирились (${nm(p)}).`); }
              record(p, s.t, `Разобран в каюте: помирились${foe ? ' (' + nm(foe) + ')' : ''}.`);
              G.journal(`${fullName(p)}${foe ? ' и ' + fullName(foe) : ''} помирились в каюте.`, true);
              G.auth(1, 'помирил людей словом');
              G.report(p, 'Ей-богу, ваше благородие, рука не подымется боле.');
            } else {
              p.grudge = clamp(p.grudge + 6);
              record(p, s.t, `Разобран в каюте: ссора не унялась${foe ? ' (' + nm(foe) + ')' : ''}.`);
              if (foe) { foe.grudge = clamp(foe.grudge + 6); record(foe, s.t, `Разобран в каюте: ссора не унялась (${nm(p)}).`); }
              G.auth(-1, 'разбор не унял ссоры');
              G.report(p, 'Как прикажете, ваше благородие… а только он первый начал.');
            }
          } },
          { t: 'Записать в журнал и отпустить', run: () => {
            const s = S(); s.t += 600; V.rep('order', 1);
            record(p, s.t, `Разобран в каюте за драку${foe ? ' (' + nm(foe) + ')' : ''}; отпущен с предупреждением.`);
            if (foe) record(foe, s.t, `Выслушан в каюте по драке (${nm(p)}).`);
            G.journal(`Разобрана драка${foe ? `: ${fullName(p)} и ${fullName(foe)}` : ': ' + fullName(p)}.`, true);
            G.report(p, 'Слушаю, ваше благородие.');
          } }
        ]
      };
    }
    return {
      title, danger: false, safe: 3, bold: 2, good: () => 2,
      text: () => `${nm(p)} вошёл, шапку снял. ${C.stage(C.mood(S())) >= 2 ? 'Лицо хмуро.' : 'Стоит спокойно.'}`,
      options: () => [
        { t: '«Как служба?»', run: ask },
        { t: '«Что в кубрике говорят?»', run: rumor },
        { t: 'Поощрить словом', run: praise },
        { t: 'Отпустить', run: () => { S().t += 120; } }
      ]
    };
  }
  if (c.id.startsWith('write_')) {
    const i = S().incidents[c.ctx.n];
    return { title: 'Как записать в шканечный журнал?', text: () => `${i.truth} Штурман пишет свой журнал, свидетели помнят.`, options: () => [
      { t: 'Как было', run: () => write(i.n, 'true') },
      { t: `Смягчить: «${i.soft}»`, run: () => write(i.n, 'soft') },
      { t: 'Умолчать', run: () => write(i.n, 'omit') }
    ] };
  }
  return CARDS[c.id];
}
export function choose(k) {
  const c = S().cards[0]; if (!c) return;
  const d = cardDef(c), o = d.options(c.ctx)[k]; if (!o) return;
  S().cards.shift();
  o.run(c.ctx);
}
// созвать старших: советы по нраву и опыту, мнения в журнал; дорого по времени
export function council() {
  const s = S(), c = s.cards[0]; if (!c || c.council) return null;
  const d = cardDef(c), opts = d.options(c.ctx);
  const elders = ['michman', 'navigator', 'bosun', 'helm'].map(r => G.byRole(r)[0]).filter(Boolean);
  const views = elders.map(p => {
    const exp = Math.max(p.sk.nav, p.sk.sails, p.sk.boat) / 100;
    const k = Math.random() < exp ? d.good(c.ctx) : p.t.brave > 55 ? d.bold : d.safe;
    return { who: `${ROLES[p.role].post} ${p.last}`, say: opts[Math.min(k, opts.length - 1)].t };
  });
  c.council = views;
  const often = s.flags.council && s.t - s.flags.council < 12 * 3600;
  G.auth(often ? -6 : -1, often ? 'слишком часто созывает консилиум' : null);
  s.flags.council = s.t; s.t += 1200;
  G.navLog(`Консилиум (${d.title}): ${views.map(v => `${v.who} — «${v.say}»`).join('; ')}.`);
  return views;
}

// ---------- когда случается ----------
const once = (k, hours) => G.flag('ev_' + k, hours * 3600);
function watchNavigation() {
  const s = S(), sh = s.ship;
  if (sh.anchored) return;
  const vis = G.visibility();
  const mark = LANDMARKS.find(m => G.dist(sh, m) < Math.min(vis, 9000)) || (s.fog < 0.5 ? LANDMARKS.find(m => m.light && G.dist(sh, m) < 20000) : null);
  const nav = G.byRole('navigator')[0];
  const pull = k => { s.pos.x += (sh.x - s.pos.x) * k; s.pos.z += (sh.z - s.pos.z) * k; };
  if (mark) { const acc = 150 + (100 - (nav?.sk.nav ?? 20)) * 4; if (s.err > acc) { pull(0.9); s.err = acc; } }
  else if (shore(sh.x, sh.z) < Math.min(vis, 5000)) { pull(0.3); s.err *= 0.85; }
}
function tickEvents(h) {
  const s = S(), sh = s.ship;
  for (const p of s.crew.filter(p => p.hp <= 0)) death(p, `не перенёс болезни (${p.sick?.kind || 'раны'})`, `${fullName(p)}, ${postName(p)}, скончался от болезни, несмотря на принятые меры.`);
  watchNavigation();
  if (s.resume && s.t >= s.resume.t) { const d = s.resume.dest; s.resume = null; G.followRoute(d, true); }
  if (s.night && sh.anchored && !G.busy('anchor') && G.darkness() < 0.25 && G.dateOf().getUTCHours() < 12) { const d = s.night.helm; s.night = null; say('michman', 'Светает, ваше благородие. Прикажете сниматься?', 2); if (d) s.helm = { mode: 'route', course: sh.hdg, dest: d, next: 0, man: null }; }
  if (s.resupply && s.t >= s.resupply && s.port === 'kron') { s.resupply = null; const n = C.alive(s).length; s.stores.suh = s.book.suh = V.NORM.suh.v * n; say('michman', 'Комиссар прислал добрые сухари.'); }
  // воротившиеся с берега — свежие, с новыми силами
  if (s.flags.leaves) for (const [id, till] of Object.entries(s.flags.leaves)) if (s.t >= till) {
    delete s.flags.leaves[id]; const p = person(id);
    if (p) {
      p.vig = clamp(p.vig + 40); p.mood = clamp(p.mood + 8); p.dry = clamp(p.dry + 15);
      record(p, s.t, 'Воротился с берега, отдохнувши.');
      G.report(G.by('michman'), `${postName(p)} ${p.last} воротился на судно, свеж и весел.`, 1);
    }
  }
  // промотанная ночь на сильном ускорении: огни проморгали, курс увело
  if (!sh.anchored && s.scale > 20 && G.darkness() > 0.4 && sh.u > 1.5 && !s.cards.length) {
    if (Math.random() < h * 0.22) {
      s.err = Math.min(6000, s.err + rnd(400, 900));
      G.report(G.byRole('sailor')[0], pick(['В темноте проморгали огни, ваше благородие…', 'Ночью знака не разглядели: счисление гуляет.']), 1);
    }
    if (Math.random() < h * 0.12) {
      sh.hdg = G.wrap(sh.hdg + (Math.random() < 0.5 ? -1 : 1) * rnd(8, 22));
      G.report(G.byRole('helm')[0], 'Ночью ветер обернулся, а мы и не углядели: курс увело. Поправляю.', 1);
    }
  }
  if (s.cards.length) return;
  const t = s.task, hour = G.dateOf().getUTCHours(), onSea = !sh.anchored;

  if (t && t.loaded && sh.anchored && s.port && s.port !== t.to && !t.windAsked) {
    const p = PORTS.find(p => p.id === t.to), off = Math.abs(G.wrap(s.wind.dir - G.bearing(sh, p)));
    if (off < 55 && (t.due - s.t) / 3600 < G.dist(sh, p) / 1.6 / 3600 * 2.6) { t.windAsked = true; return G.card('wind'); }
  }
  if (t && t.loaded && t.passengers && t.to === 'narva' && s.port === 'kron' && !t.detourAsked) { t.detourAsked = true; if (Math.random() < 0.6) return G.card('detour'); }
  if (onSea && (hour >= 19 || G.darkness() > 0.3) && SHOALS.some(m => G.dist(sh, m) < m.r + 3500) && once('dusk', 20)) return G.card('dusk');
  if (onSea && s.err > 900 && shore(sh.x, sh.z) < 3500 && once('reckon', 18)) {
    const dr = Math.round(depth(s.pos.x, s.pos.z) / G.SAZHEN), lead = Math.round(depth(sh.x, sh.z) / G.SAZHEN);
    if (Math.abs(dr - lead) >= 2) return G.card('reckon', { dr, lead });
  }
  // человек в горячке
  const ill = C.alive(s).find(p => p.sick && p.sick.sev > 1 && p.sick.kind === 'горячка' && !p.asked);
  if (ill && onSea) { ill.asked = true; return G.card('fever', { id: ill.id }); }
  if (onSea && G.waveHeight() > 1.2 && Math.random() < h * 0.004 * (s.allHandsOn ? 1.5 : 1)) {
    const m = pick(C.alive(s).filter(p => C.onDeck(s, p) && !ROLES[p.role].officer));
    if (m) return overboard(m);
  }
  if (onSea && t && t.kind === 'mail' && t.wet > 20 && !t.wetAsked) { t.wetAsked = true; return G.card('wet'); }
  // личные обстоятельства: письмо из дому, просьба о деньгах (в гавани — просьба сойти на берег)
  if (Math.random() < h * 0.02 && G.flag('ev_home', 6 * 3600)) {
    const folk = C.alive(s).filter(p => !ROLES[p.role].officer && p.role !== 'boy' && !p.sick && !C.onLeave(s, p));
    const p = pick(folk);
    if (p) return G.card('home', { p: p.id, k: s.port ? pick(['leave', 'money']) : pick(['birth', 'money']), sum: pick([2, 3, 5]) });
  }
  if (onSea && SHOALS.some(m => G.dist(sh, m) < 6000) && G.darkness() < 0.4 && once('merchant', 24 * 6) && Math.random() < 0.6) { const m = SHOALS.find(m => G.dist(sh, m) < 6000); return G.card('merchant', { r: rumbTo(m) }); }
  const boss = G.byRole('bosun')[0];
  if (boss && boss.t.temper > 45 && Math.random() < h * 0.006 * boss.t.temper / 60 && once('beat', 72)) {
    const v = pick(C.sailors(s).filter(p => p.role === 'sailor' || p.role === 'cadet' || p.role === 'boy'));
    if (v) { C.reveal(boss, 'hot'); return G.card('beating', { boss: boss.id, id: v.id }); }
  }
  if (onSea && Math.random() < h * 0.006 && once('tobacco', 24 * 5)) return G.card('tobacco');
  offenses(h);
  // поимённый доклад о бодрости: боцман или вестовой называют тех, кто выбился из сил
  const tiredList = C.sailors(s).filter(p => p.role !== 'bosun' && !p.sick && !C.onLeave(s, p) && p.vig < 45).sort((a, b) => a.vig - b.vig);
  if (tiredList.length && Math.random() < h * 0.6 && G.flag('ev_tired', 6 * 3600)) {
    const list = tiredList.slice(0, 4).map(p => `${p.last} ${tiredWord(p)}`).join(', ');
    const tail = ' Не худо бы дать роздых либо перевести в другую вахту.';
    if (Math.random() < 0.5) say('bosun', `Ваше благородие, о людях доложу: ${list}.${tail}`);
    else G.report('Вестовой', `Ваше благородие, на палубе толкуют: ${list}.${tail}`, 0);
  }
  // ступени недовольства
  const m = C.mood(s), st = C.stage(m);
  if (st === 1 && once('grumble', 10)) G.report(G.by('boy'), `Ваше благородие, в кубрике ворчат: ${grievance()}`, 1);
  if (st === 2 && once('slow', 10)) say('bosun', `Люди работают спустя рукава: ${grievance()}`);
  if (st >= 3 && once('complain', 30)) { const art = 1 + irnd(0, 2), e = C.elder(s, art); if (e) { C.reveal(e, 'leader'); return G.card('complaint', { id: e.id, what: grievance() }); } }
  if (st === 4 && s.port && Math.random() < h * 0.03) { const p = [...C.sailors(s)].sort((a, b) => b.grudge - a.grudge)[0]; if (p && p.grudge > 50) { V.remove(p); V.rep('order', -8); say('michman', `${fullName(p)} бежал на берегу!`, 2); G.journal(`${fullName(p)} дезертировал.`, true); } }
}
function grievance() {
  const a = C.sailors(S()), av = k => a.reduce((x, p) => x + p[k], 0) / a.length;
  const worst = [['food', 'голодно, котёл не топлен'], ['vig', 'спать не дают'], ['dry', 'всё мокрое, греться негде'], ['trust', 'капитану веры нет']].sort((x, y) => av(x[0]) - av(y[0]))[0];
  return worst[1];
}
function offenses(h) {
  const s = S(), up = C.alive(s).filter(p => C.onDeck(s, p) && p.role !== 'boy');
  if (!up.length || !once('offcheck', 1)) return;
  const night = G.darkness() > 0.4;
  for (const p of up) {
    let kind = null, k = 0;
    if (night && p.vig < 35 && p.t.disc < 45) { kind = 'sleep'; k = 0.05; }
    else if (p.t.thirst > 70 && s.stores.vodka > 2) { kind = p.hmel > 0.25 ? 'drunk' : 'theft'; k = 0.006; }
    else if (p.t.honest < 22 && !ROLES[p.role].officer) { kind = 'theft'; k = 0.003; }
    else if (p.t.temper > 75 && Object.values(p.rel).includes(-1)) { kind = 'fight'; k = 0.004; }
    if (kind && Math.random() < k && once('off', 30)) {
      C.reveal(p, { sleep: 'slack', drunk: 'thirsty', theft: kind === 'theft' && p.t.thirst > 70 ? 'thirsty' : 'thief', fight: 'hot' }[kind]);
      if (kind === 'theft') s.stores.vodka = Math.max(0, s.stores.vodka - 1.2);
      if (kind === 'fight') {
        const foe = C.alive(s).find(q => q !== p && p.rel[q.id] < 0);
        record(p, s.t, `Затеял драку${foe ? ' (' + nm(foe) + ')' : ' в артели'}.`);
        if (foe) { p.rel[foe.id] = foe.rel[p.id] = -1; knowRel(s, p.id, foe.id); } // после драки — в ссоре, и это видят все
        G.report(G.by('bosun'), `${fullName(p)}${foe ? ` и ${fullName(foe)}` : ''} подрались в артели! Люди ждут вашего слова, ваше благородие.`, 1);
        return G.card('offense', { id: p.id, kind, foe: foe ? foe.id : null });
      }
      return G.card('offense', { id: p.id, kind });
    }
  }
}
export function overboard(m) {
  m.over = true;
  G.report(G.by('sailor'), `Человек за бортом! ${m.last} в воде!`, 2);
  G.card('overboard', { id: m.id });
}
G.hooks.tick.push(tickEvents);

// анонимные записки из кубрика: то, что при людях не скажут
function tickNotes(h) {
  const s = S();
  if (s.over || s.cards.length) return;
  if (s.flags.noteAt && s.t < s.flags.noteAt) return;
  if (Math.random() > 0.14 * h * (s.ship.anchored ? 0.5 : 1)) return;
  const st = C.stage(C.mood(s));
  const talkers = C.sailors(s).filter(p => C.fit(p));
  const name = () => pick(talkers)?.last || 'матросы';
  const pool = [];
  if (st >= 2) pool.push(
    () => `Без подписи: «${name()} с артелью головой качают: ${grievance()}.»`,
    () => `Записка без подписи: «${name()} на котёл и на погоду ропщут. Дело к жалобе».`,
    () => `Из кубрика: «${name()} тайно бают о поблажке и о сроке».`
  );
  if (s.flags.drank && s.t - s.flags.drank < 6 * 3600) pool.push(() => 'Записка без подписи: «Капитану вино, а нам устав. Так и служим?»');
  if (V.daysLeft() < 6) pool.push(() => `Без подписи: «В мешках, сказывают, недосчитываются. ${name()} ворчат: до поры не хватит».`);
  if (s.incidents.some(i => i.choice === 'omit')) pool.push(() => 'Записка без подписи: «В журнале не так записано, как на деле было. Свидетели молчат, да помнят».');
  if (st <= 1) pool.push(() => `Из кубрика добром: «${name()} хвалят: чарка в срок, порядок, сна не чураются».`);
  // записка может открыть капитану, кто с кем в дружбе или в ссоре
  const unk = unknownRels();
  if (unk.length) pool.push(() => {
    const [a, b, v] = pick(unk);
    knowRel(s, a.id, b.id);
    const rw = v > 0 ? 'водит дружбу' : v < 0 ? 'в ссоре' : 'общается';
    record(a, s.t, `Записка из кубрика: ${rw} — ${nm(b)}.`);
    record(b, s.t, `Записка из кубрика: ${rw} — ${nm(a)}.`);
    return v > 0
      ? `Записка без подписи: «${a.last} и ${b.last} — друзья, водой не разольёшь. В одну партию ставь смело».`
      : v < 0
      ? `Записка без подписи: «${a.last} и ${b.last} в ссоре. Вместе за дело не бери — толку не будет, а до греха недалеко».`
      : `Записка без подписи: «${a.last} и ${b.last} — приятели: держатся вместе, друг друга не выдают».`;
  });
  if (!pool.length) return;
  G.report('Анонимная записка', pick(pool)(), 1);
  s.flags.noteAt = s.t + rnd(6, 14) * 3600;
}
G.hooks.tick.push(tickNotes);
G.hooks.over.push(m => { if (!S().cards.some(c => c.id === 'overboard') && S().crew.includes(m)) overboard(m); });
G.hooks.squall = v => { const s = S(); if (v > 10.5 && !s.ship.anchored && s.ship.sails.main && s.ship.reefs < 2 && once('squall', 8)) G.card('squall'); };
G.hooks.freed.push(() => { const s = S(); if ((s.groundDmg || 0) < 7) G.card('ground'); else { V.rep('imush', -6); bad('посадил судно на мель', 5); incident('Сели на мель и повредили корпус; снялись завозом верпа.', 'Коснулись грунта в непогоду; снялись своими средствами.'); } });
G.hooks.aground.push(() => { if (!S().flags.trustDR || S().t - S().flags.trustDR > 6 * 3600) bad('судно на мели', 3); else bad('поверил счислению против лота и сел', 8); });
G.hooks.tick.push(() => { // чем кончилось решение «держать ход» перед шквалом
  const s = S(), q = s.flags.squall;
  if (!q || s.t - q.t < 3 * 3600) return;
  s.flags.squall = null;
  if (q.safe) good('вовремя убавил парусов', 3);
  else if (s.gear.sails.v < q.sails - 6) bad('держал паруса и порвал их', 5);
  else good('выдержал паруса и выиграл время', 2);
});
G.hooks.arrive.push((p, fresh) => {
  const s = S(), t = s.task;
  const sick = s.flags.landSick;
  if (sick && sick.port === p.id) { s.flags.landSick = null; const m = person(sick.id); if (m) { V.remove(m); say('michman', `${fullName(m)} сдан на берег на лечение.`); G.journal(`${fullName(m)} оставлен на берегу больным.`, true); } }
  if (t?.detour && t.detour.port === p.id) { s.purse += t.detour.fee; G.report('Вестовой', `Пассажир расплатился: ${t.detour.fee} руб.`); G.navLog('Заходили в деревню по просьбе пассажира.'); t.detour = null; if (Math.random() < 0.25) { V.rep('srok', -6); G.report('С берега', 'О крюке узнали в конторе.', 1); } }
  if (!fresh) return;
  // припрятанное всплывает
  for (const i of s.incidents) {
    if (i.exposed || i.choice === 'true' || !i.choice) continue;
    const wit = i.wit.map(person).filter(Boolean);
    const nav = G.byRole('navigator')[0];
    const risk = (i.choice === 'soft' ? 0.04 : 0.08) + wit.reduce((a, q) => a + q.grudge, 0) / 900 + (nav && nav.t.honest > 60 ? 0.12 : 0);
    if (Math.random() < risk) {
      i.exposed = true; V.rep('order', -10); V.rep('imush', -6); bad('ложь в журнале всплыла', 10);
      G.report('С берега', `На разборе сличили журналы: ${i.truth} В вашем записано иначе. Взыскание.`, 2);
      G.journal(`По разбору вскрылось: ${i.truth}`, true);
    }
  }
  // жалобы и наветы
  const angry = C.alive(s).filter(q => q.grudge > 42).sort((a, b) => b.grudge - a.grudge)[0];
  if (angry && Math.random() < 0.6 && once('inq', 48)) {
    const slander = angry.t.honest < 35 && Math.random() < 0.6;
    const boss = G.byRole('bosun')[0];
    const onBoss = boss && boss !== angry && Math.random() < 0.4;
    G.card('inquiry', { who: nm(angry), against: onBoss ? nm(boss) : 'captain', true: !slander, what: slander ? pick(['командир торгует казённой провизией', 'командир был пьян на шканцах', 'офицеры бьют людей без вины']) : pick(['людей наказывают не по уставу', 'людей держат без сна и горячей пищи', 'с нижними чинами обходятся жестоко']) });
  }
  const gifted = C.sailors(s).find(q => (q.sk.sails + q.sk.helm + q.sk.boat) / 3 > 55);
  if (gifted && once('line', 24 * 14) && Math.random() < 0.4) G.card('lineship', { id: gifted.id });
});

// ---------- смотр и конец ----------
export function evaluate() {
  const s = S(), sum = V.repSum(), exposed = s.incidents.filter(i => i.exposed).length;
  let outcome, kind;
  if (s.done >= 3 && sum >= 64 && !exposed) { kind = 'up'; outcome = 'Повышение: представлены к чину капитан-лейтенанта.'; s.rank = 'капитан-лейтенант'; }
  else if (sum >= 40) { kind = 'ok'; outcome = 'Спокойная служба: замечаний, требующих взыскания, нет.'; }
  else { kind = 'out'; outcome = 'Перевод с выговором: кутер передают другому командиру.'; }
  s.over = { kind, title: 'Смотр', lines: report(outcome) };
}
function report(outcome) {
  const s = S();
  return [outcome, `Сроки: ${V.repWord(s.rep.srok)}. Сбережение казённого имущества: ${V.repWord(s.rep.imush)}. Порядок в команде: ${V.repWord(s.rep.order)}.`,
    `Исполнено предписаний: ${s.done}. В шкатулке ${s.purse.toFixed(0)} руб. Авторитет в команде: ${V.authWord(s.auth)}.`,
    s.losses.length ? 'Погибли: ' + s.losses.map(l => `${l.name} (${l.how})`).join('; ') + '.' : 'Людей не потеряно.'];
}
export const resumeService = () => { if (S().over && (S().over.kind === 'up' || S().over.kind === 'ok')) S().over = null; };
G.hooks.wreck.push(() => {
  const s = S(); if (s.over) return;
  if (s.task?.kind === 'mail') V.rep('imush', -30);
  s.over = { kind: 'ruin', title: 'Судно погибло', lines: report(`Разжалование: кутер «Ластка» потерян${s.task?.kind === 'mail' ? ', а с ним и казённая почта' : ''}. Команду подобрали рыбаки.`) };
  G.report('С берега', 'Кутер «Ластка» погиб.', 3);
});
