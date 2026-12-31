// Единственная граница между симуляцией и отрисовкой.
// Всё, что видит рендер, перечислено здесь; менять игровое состояние он не может.
import { waveHeight, sunEl, dateOf } from '../sim.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// origin — «плавающее начало координат»: карта тянется на десятки километров, а видеокарта считает
// в одинарной точности, поэтому всё рисуется относительно точки рядом с судном (ax, az — мировые).
export function snapshot(S, origin) {
  const s = S.ship;
  const sunElevation = sunEl(S.t);
  const day = dateOf(S.t);
  return {
    t: S.t,
    scale: S.scale,
    sunElevation,
    dayOfYear: (day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 864e5,
    night: clamp((-0.01 - sunElevation) / 0.2, 0, 1),
    weather: {
      windDir: S.wind.dir, windSpd: S.wind.spd,
      overcast: S.overcast, fog: S.fog, rain: S.rain,
      waveHeight: waveHeight(S.wind.spd),
      storm: clamp((S.wind.spd - 10) / 9, 0, 1) // только для картинки: пена, брызги, тучи
    },
    ship: Object.freeze({ ...s, x: s.x - origin.x, z: s.z - origin.z, ax: s.x, az: s.z, sails: Object.freeze({ ...s.sails }) }),
    origin,
    jobs: S.jobs || [],
    // то, что нужно фигуркам: живые персонажи игры, без копий и выдуманных матросов
    crew: {
      t: S.t, crew: S.crew, jobs: S.jobs || [], ship: s, flags: S.flags, nurses: S.nurses,
      allHandsOn: S.allHandsOn, watchOk: S.watchOk, pumping: S.pumping
    }
  };
}
