// AFYG cda06c0, effect-data.ts. Store per-hit ratios in ten-thousandths, like Nanoka rate_lv.
import { ELEMENT_ID, type Element } from './units.ts';

export const STATUS_RATES = {
  spectro: {
    element: '衍射',
    rates: [
      3000, 5439, 7878, 10317, 12756, 15195, 17634, 20073, 22512, 24951, 33268, 41585, 49902, 58219, 66536, 74853,
      83170, 91487, 99804,
    ],
  },
  aero: {
    element: '气动',
    rates: [4500, 11250, 22500, 33750, 45000, 56250, 67500, 78750, 90000, 101250, 112500, 123750],
  },
  glacio: {
    element: '冷凝',
    rates: [
      2450, 4442, 6434, 8426, 10417, 12409, 14401, 16393, 18385, 20377, 27169, 33961, 40753, 47545, 54337, 61129, 67921,
      74713, 81505,
    ],
  },
  fusion: {
    element: '热熔',
    rates: [
      8400, 15229, 22058, 28888, 35717, 42546, 49375, 56204, 63034, 69863, 93150, 116438, 139726, 163014, 186302,
      209590, 232878, 256166, 279454,
    ],
  },
  electro: {
    element: '导电',
    rates: [
      5000, 9065, 13130, 17195, 21260, 25325, 29390, 33455, 37520, 41585, 55447, 69308, 83170, 97032, 110893, 124755,
      138617, 152478, 166340,
    ],
  },
} satisfies Record<string, { element: Element; rates: number[] }>;
export type StatusName = keyof typeof STATUS_RATES;
export interface StatusInput {
  name: StatusName;
  layers: number;
  burstLayers?: number;
}

export function statusRate({ name, layers, burstLayers = 0 }: StatusInput) {
  if (!Object.hasOwn(STATUS_RATES, name) || !Number.isInteger(layers) || !Number.isInteger(burstLayers)) return;
  const { element, rates } = STATUS_RATES[name];
  const hit = rates[layers - 1];
  const burst = burstLayers === 0 ? 0 : name === 'electro' ? rates[burstLayers - 1] : undefined;
  if (hit === undefined || burst === undefined) return;
  return { element: ELEMENT_ID[element], multiplierPercent: (hit + burst) / 100 };
}
