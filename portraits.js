// Портреты людей: пиксель-арт 24×32 из тех же примет, что и фигурка на палубе.
// Один человек — одно лицо: все броски rng живут в looks.js и общие с sailors.js.
// Полигонов ноль, сети не нужно; палитры можно править в дизайн-режиме (PORTRAIT_PALETTES).
import {
  looks, SKIN, SKIN_SOUTH, HAIR, GRAY_HAIR, SAILOR_COAT, SENIOR_COAT, OFFICER_COAT,
  SHIRT, HAT_SUKNO, KNIT_HAT, TIE, KERCHIEF, LINING
} from './looks.js';

const W = 24, H = 32;

// Живые ссылки на палитры: правьте элементы массивов — портреты и фигурки подхватят цвет.
export const PORTRAIT_PALETTES = {
  SKIN, SKIN_SOUTH, HAIR, GRAY_HAIR,
  COAT_SAILOR: SAILOR_COAT, COAT_SENIOR: SENIOR_COAT, COAT_OFFICER: OFFICER_COAT,
  SHIRT, HAT: HAT_SUKNO, KNIT: KNIT_HAT, TIE, KERCHIEF, LINING,
  PAPER: ['#e9e3d5'], INK: ['#1b1a17'], GOLD: ['#d8b74a'], SHADOW: ['#2a2018']
};
const shade = (hex, k) => {
  // палитры правятся руками в дизайн-режиме: чужой формат цвета не должен ломать рисунок
  if (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  const n = parseInt(hex.slice(1), 16), f = c => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`;
};

// 24×32 клеток; size — ширина в пикселях (высота 4/3 от неё), клетки крупные, «зубчатые»
export function drawPortrait(p, canvas, size = 72) {
  const width = Math.max(24, Math.round(size)), height = Math.round(width * H / W);
  canvas.width = width; canvas.height = height;
  if (canvas.style) canvas.style.imageRendering = 'pixelated';
  const x = canvas.getContext('2d'), c = width / W;
  const px = (i, j, col) => { x.fillStyle = col; x.fillRect(Math.round(i * c), Math.round(j * c), Math.max(1, Math.round((i + 1) * c) - Math.round(i * c)), Math.max(1, Math.round((j + 1) * c) - Math.round(j * c))); };
  const rect = (i, j, w, h, col) => {
    x.fillStyle = col;
    const x0 = Math.round(i * c), y0 = Math.round(j * c);
    x.fillRect(x0, y0, Math.max(1, Math.round((i + w) * c) - x0), Math.max(1, Math.round((j + h) * c) - y0));
  };
  const row = (j, x0, x1, col) => rect(x0, j, x1 - x0 + 1, 1, col);

  const L = looks(p); // тот же жребий, что у фигурки на палубе
  const P = PORTRAIT_PALETTES;
  const officer = L.officer, boy = L.boy, cadet = L.cadet, age = L.age;
  const skin = L.skin, dark = shade(skin, 0.76), light = shade(skin, 1.07);
  const hair = L.hairCol, hairD = shade(hair, 0.78), hairL = shade(hair, 1.18);
  const coat = L.coat, coatD = shade(coat, 0.8), coatL = shade(coat, 1.12);
  const shirt = L.shirt, paper = P.PAPER[0], ink = P.INK[0], gold = P.GOLD[0], shadow = P.SHADOW[0];
  x.clearRect(0, 0, width, height);

  // ---- фон — бумага с лёгкой тенью по краю ----
  rect(0, 0, W, H, paper);
  rect(0, 0, W, 1, shade(paper, 0.94)); rect(0, H - 1, W, 1, shade(paper, 0.9));
  px(0, 0, shade(paper, 0.88)); px(W - 1, 0, shade(paper, 0.88)); px(0, H - 1, shade(paper, 0.86)); px(W - 1, H - 1, shade(paper, 0.86));

  // ---- плечи и мундир ----
  const si = boy ? 1 : 0;
  const torsoRows = [[25, 7, 16], [26, 5, 18], [27, 4, 19], [28, 3, 20], [29, 2, 21], [30, 2, 21], [31, 2, 21]];
  for (const [y, a, b] of torsoRows) {
    const l = a + (y > 25 ? si : 0), r = b - (y > 25 ? si : 0);
    row(y, l, r, coat);
    row(y, l, l + 1, coatD); // тень слева
    px(r, y, coatL); // блик справа
  }
  // полосатая канифас-куртка матроса
  if (L.canifas) {
    for (let y = 27; y <= 31; y++) {
      const [a, b] = torsoRows.find(t => t[0] === y || y > 29 && t[0] === 29) || torsoRows[torsoRows.length - 1];
      for (let xx = a + 2; xx <= b - 2; xx++) if ((xx - a) % 4 === 0) px(xx, y, L.canifasLight || coatL);
    }
  }
  if (officer) {
    // офицеру — золотое шитьё на мундире: лацканы, пуговицы, эполеты
    rect(10, 26, 4, 6, '#e8e3d3'); // светлый камзол
    rect(9, 26, 1, 5, gold); rect(14, 26, 1, 5, gold);
    px(11, 28, gold); px(12, 28, gold); px(11, 30, gold); px(12, 30, gold);
    px(9, 25, gold); px(14, 25, gold);
    rect(4, 26, 4, 1, gold); rect(16, 26, 4, 1, gold);
    px(4, 27, gold); px(5, 27, gold); px(18, 27, gold); px(19, 27, gold);
    px(5, 27, shade(gold, 0.8)); px(18, 27, shade(gold, 0.8));
  }

  // ---- шея ----
  rect(10, 21, 4, 4, skin);
  rect(10, 21, 4, 1, dark); px(10, 22, dark);

  // ---- ворот, галстук или платок ----
  if (!officer) {
    const kerchiefCol = L.kerchiefCol || L.lining, tieCol = L.tieCol || L.lining;
    if (L.hasKerchief) {
      rect(9, 25, 6, 1, kerchiefCol);
      px(11, 26, kerchiefCol); px(12, 26, kerchiefCol); px(11, 27, shade(kerchiefCol, 0.8)); px(12, 27, kerchiefCol);
      px(13, 26, shade(kerchiefCol, 0.85));
    } else if (L.hasTie) {
      rect(10, 25, 4, 1, shirt); px(10, 26, shirt); px(13, 26, shirt); px(11, 26, shirt); px(12, 26, shirt);
      px(11, 27, tieCol); px(12, 27, tieCol); px(11, 28, tieCol); px(12, 28, tieCol); px(12, 29, tieCol);
      px(11, 26, shade(tieCol, 0.85)); px(12, 26, shade(tieCol, 0.85));
    } else {
      rect(10, 25, 4, 1, shirt); px(10, 26, shirt); px(13, 26, shirt); px(11, 26, shirt); px(12, 26, shirt);
      px(11, 27, shade(shirt, 0.86)); px(12, 27, shade(shirt, 0.86)); px(12, 28, shade(shirt, 0.8));
    }
  }

  // ---- голова: волосы сзади, лицо, уши ----
  const fw = boy ? 6 : cadet ? 7 : L.wide ? 9 : 8;
  const fx = boy || cadet ? 9 : 8;
  // волосы (шапка волос), если не лыс
  if (!L.bald) {
    row(4, fx + 2, fx + fw - 3, hair);
    row(5, fx + 1, fx + fw - 2, hair);
    row(6, fx - 1, fx + fw, hair);
    row(7, fx - 1, fx + fw, hairD);
    row(5, fx + 2, fx + fw - 3, hairL);
    px(fx - 1, 7, shade(hair, 0.7)); px(fx + fw, 7, shade(hair, 0.7));
  } else {
    row(9, fx - 1, fx - 1, hair); row(10, fx - 1, fx - 1, hair); row(11, fx - 1, fx - 1, hair);
    row(9, fx + fw, fx + fw, hair); row(10, fx + fw, fx + fw, hair); row(11, fx + fw, fx + fw, hair);
  }
  // форма лица по возрастам и сложению
  const faceRows = [
    [8, fx + 1, fx + fw - 2],
    [9, fx, fx + fw - 1], [10, fx, fx + fw - 1], [11, fx, fx + fw - 1], [12, fx, fx + fw - 1],
    [13, fx, fx + fw - 1], [14, fx, fx + fw - 1], [15, fx, fx + fw - 1], [16, fx, fx + fw - 1], [17, fx, fx + fw - 1],
    [18, boy || cadet ? fx + 1 : fx, boy || cadet ? fx + fw - 2 : fx + fw - 1],
    [19, (L.wide || age > 45) && !boy && !cadet ? fx : fx + 1, (L.wide || age > 45) && !boy && !cadet ? fx + fw - 1 : fx + fw - 2],
    [20, L.wide && !boy && !cadet ? fx + 1 : fx + 2, L.wide && !boy && !cadet ? fx + fw - 2 : fx + fw - 3]
  ];
  for (const [y, a, b] of faceRows) row(y, a, b, skin);
  // тень слева и под скулой
  for (const [y, a] of faceRows) if (y >= 10 && y <= 18) px(a, y, dark);
  for (const [y, a, b] of faceRows) if (y === 20) row(y, a, b, shade(skin, 0.84));
  if (!boy && !cadet) { px(fx + fw - 1, 16, light); px(fx + fw - 2, 9, light); }
  // уши
  px(fx - 1, 12, skin); px(fx - 1, 13, skin); px(fx - 1, 13, shade(skin, 0.74));
  px(fx + fw, 12, skin); px(fx + fw, 13, skin); px(fx + fw, 13, shade(skin, 0.74));

  // ---- виски, бакенбарды, борода ----
  if (!L.bald) {
    for (const y of [8, 9, 10]) { px(fx, y, y === 8 ? hairD : hair); px(fx + fw - 1, y, y === 8 ? hairD : hair); }
  }
  if (L.whisk && !boy && !cadet) {
    for (const y of [11, 12, 13, 14]) { px(fx, y, hair); px(fx + fw - 1, y, hair); }
    px(fx, 14, hairD); px(fx + fw - 1, 14, hairD);
  }
  const mouthW = L.wide && !boy && !cadet ? 3 : 2;
  const mouthX = fx + ((fw - mouthW) >> 1), mouthY = 17;
  const noseX = fx + Math.floor((fw - 1) / 2);
  if (L.hasBeard) {
    // борода: щеки, подбородок и усы
    for (const y of [15, 16, 17]) { px(fx, y, hair); px(fx + fw - 1, y, hair); }
    row(18, fx + (boy ? 1 : 0), fx + fw - 1 - (boy ? 1 : 0), hair);
    row(19, fx + 1, fx + fw - 2, hair);
    row(20, fx + 2, fx + fw - 3, hairD);
    row(21, fx + 2, fx + fw - 3, hairD);
    px(fx + 1, 19, hairL); px(fx + 2, 20, hair);
    row(16, mouthX - 1, mouthX + mouthW, hair);
    px(mouthX - 1, 16, hairD); px(mouthX + mouthW, 16, hairD);
    row(mouthY, mouthX, mouthX + mouthW - 1, '#5e342a');
  } else if (L.moustache) {
    row(16, mouthX - 1, mouthX + mouthW, hair);
    px(mouthX - 1, 16, hairD); px(mouthX + mouthW, 16, hairD);
    row(mouthY, mouthX, mouthX + mouthW - 1, '#7a4034');
  } else {
    row(mouthY, mouthX, mouthX + mouthW - 1, boy || cadet ? '#9a5a48' : '#7a4034');
    if (!boy && !cadet) px(mouthX + mouthW - 1, mouthY + 1, shade(skin, 0.82));
    if (boy) px(mouthX, mouthY + 1, '#b9796a');
  }

  // ---- глаза, брови, нос, морщины ----
  const lx = fw <= 6 ? fx + 1 : fw === 7 ? fx + 2 : fx + 2;
  const rx = fw === 6 ? fx + fw - 2 : fx + fw - 3;
  const ey = 12;
  // брови
  if (L.brow || age > 40) {
    if (fw >= 8) { rect(lx, 11, 2, 1, age > 45 ? hairD : hair); rect(rx - 1, 11, 2, 1, age > 45 ? hairD : hair); }
    else { px(lx, 11, hair); px(rx, 11, hair); }
  } else if (boy || cadet) {
    px(lx, 11, hair); px(rx, 11, hair);
  }
  // глаза (правый закрывает повязка, если она есть)
  px(lx, ey, ink);
  if (!L.patch) px(rx, ey, ink);
  // блик в глазу не по масштабу; зато мешки и морщины у старых
  if (age > 42 && !L.hasBeard) { px(lx, 13, shade(skin, 0.82)); px(rx, 13, shade(skin, 0.82)); }
  // нос
  px(noseX, 13, shade(skin, 0.74)); px(noseX, 14, shade(skin, 0.74)); px(noseX, 15, dark);
  if (fw >= 8) px(noseX + 1, 15, shade(skin, 0.84));
  if (age > 35) { px(noseX - 1, 15, shade(skin, 0.85)); }
  // морщины у глаз и на лбу
  if (age > 44) {
    px(lx - 1, ey, shade(skin, 0.8)); px(rx + 1, ey, shade(skin, 0.8));
    if (fw >= 8) { px(noseX - 1, 9, shade(skin, 0.86)); px(noseX, 9, shade(skin, 0.86)); }
  }
  if (age > 52 && !L.hasBeard) { px(fx + 1, 15, shade(skin, 0.84)); px(fx + fw - 2, 15, shade(skin, 0.84)); }

  // ---- редкие отметины ветеранов ----
  if (L.scar) {
    px(fx + fw - 2, 13, '#9c5a48'); px(fx + fw - 3, 14, '#9c5a48'); px(fx + fw - 2, 15, '#9c5a48');
    px(fx + fw - 2, 12, shade(skin, 0.86)); // шов чуть выше
  }
  if (L.patch) {
    // повязка на правый глаз: ремешок через лоб и чёрный щиток
    rect(fx, 10, fw, 1, shadow);
    rect(rx - 1, 11, 2, 3, ink);
    px(rx - 1, 11, '#3b352e'); px(rx - 1, 13, '#2a2622');
    px(fx + fw, 10, shadow);
  }

  // ---- головной убор: шапка, платок, треух; офицеру — шляпа с галуном ----
  if (L.headwear === 'knit') {
    const k = L.headCol, k2 = L.headCol2, kd = shade(k, 0.8), kl = shade(k, 1.16);
    row(3, fx + 2, fx + fw - 3, k);
    row(4, fx + 1, fx + fw - 2, k);
    row(5, fx - 1, fx + fw, k);
    row(6, fx - 1, fx + fw, k);
    row(7, fx - 1, fx + fw, k2);
    row(7, fx - 1, fx + fw, kd);
    px(fx + 1, 3, kl); px(fx + 3, 4, kl); px(fx + 4, 5, kd); px(fx + 6, 5, kd);
    px(fx - 1, 8, kd); px(fx + fw, 8, kd); px(fx - 1, 9, kd); px(fx + fw, 9, kd);
  } else if (L.headwear === 'kerchief') {
    const k = L.headCol, kd = shade(k, 0.8), kl = shade(k, 1.15);
    row(3, fx + 1, fx + fw - 2, k);
    row(4, fx - 1, fx + fw, k);
    row(5, fx - 1, fx + fw, k);
    row(6, fx - 1, fx + fw, k);
    row(7, fx - 1, fx + fw, kd);
    row(8, fx - 1, fx - 1, kd); row(9, fx - 1, fx - 1, kd);
    row(8, fx + fw, fx + fw, kd); row(9, fx + fw, fx + fw, kd);
    // узелок и кончик платка сбоку
    px(fx + fw + 1, 6, k); px(fx + fw + 1, 7, kd); px(fx + fw + 2, 8, kd); px(fx + fw + 1, 9, k);
    // редкие крапинки ткани
    px(fx + 2, 4, kl); px(fx + fw - 2, 5, kl); px(fx + 1, 6, kl);
  } else if (officer) {
    // офицерская шляпа: тёмное сукно, золотой галун, кокарда
    const hc = '#1e1d20', hcl = '#2f2d30', hcd = '#131214';
    row(3, fx + 2, fx + fw - 3, hc);
    row(4, fx, fx + fw - 1, hc);
    row(5, fx - 2, fx + fw + 1, hc);
    row(6, fx - 2, fx + fw + 1, hcl);
    row(7, fx - 2, fx + fw + 1, hcd);
    row(8, fx - 1, fx + fw, hc);
    row(6, fx - 1, fx + fw, gold); // галун по полю
    px(noseX, 4, gold); px(noseX + 1, 4, gold); px(noseX, 5, '#e8e3d3'); px(noseX + 1, 5, gold);
    px(fx - 2, 5, hcl); px(fx + fw + 1, 5, hcl);
  } else {
    // матросский треух (суконный) или войлочная шапка
    const k = L.headCol, kd = shade(k, 0.78), kl = shade(k, 1.15);
    row(4, fx + 2, fx + fw - 3, k);
    row(5, fx, fx + fw - 1, k);
    row(6, fx - 1, fx + fw, kl); // отворот
    row(7, fx - 1, fx + fw, k);
    row(8, fx - 1, fx + fw, kd);
    px(fx + 1, 5, kd); px(fx + fw - 2, 5, kd);
    px(noseX, 5, shade(k, 1.35)); // пуговка
  }
  return canvas;
}

// элемент-портрет; aria-label — чтобы читалка называла человека
export function portraitEl(p, size = 72) {
  const cv = document.createElement('canvas');
  const width = Math.max(24, Math.round(size)), height = Math.round(width * H / W);
  cv.className = 'portrait'; cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', `Портрет: ${p.last}`);
  cv.style.width = width + 'px'; cv.style.height = height + 'px';
  drawPortrait(p, cv, width);
  return cv;
}
