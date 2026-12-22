import type { Equipment, EchoHit } from '../engine/equipment.ts';
import type { Element, Modifier } from '../engine/model.ts';

type Echo = NonNullable<Equipment['echo']>;
type Stat = Modifier['stat'];
// Nanoka 3.8 zh/echo/<id>.json, skill.damage. Retain the unrounded rates and hundredths of energy.
function skill(id: number, source: string, element: Element, level: number, recharge = 20) {
  if (!Number.isInteger(level) || level < 1 || level > 5) throw new RangeError('echo_level');
  function hit(damageId: number, energy: number, rates: number[]): EchoHit {
    return { damageId, energy, multiplier: rates[level - 1] / 10000 };
  }
  function combo(...hits: EchoHit[]): Echo {
    const [first, ...additionalHits] = hits;
    return {
      id,
      source,
      level,
      element,
      version: '1',
      dataVersion: '3.8',
      charges: 1,
      max: 1,
      lead: [],
      recharge,
      ...first,
      additionalHits,
    };
  }
  const buffs = (...stats: Stat[]) =>
    stats.map(stat => ({ source, stat, scope: 'self' as const, value: 0.12, seconds: 15 }));
  const transfer = (stat: Stat) => ({ seconds: 15, transfer: { source, stat, value: 0.12, seconds: 15 } });
  return { hit, combo, buffs, transfer };
}

export function 绝息魄(level: number): Echo {
  const { hit, combo, transfer } = skill(6000224, '绝息魄', 'electro', level);
  const pulse = hit(20015401, 126, [5066, 6079, 7092, 8105, 9118]);
  return { ...combo(pulse, pulse, pulse), ...transfer('electroBonus') };
}
export function 格洛犸图(level: number): Echo {
  const { hit, combo, transfer } = skill(6000195, '格洛犸图', 'glacio', level);
  return { ...combo(hit(20013101, 380, [15200, 18240, 21280, 24320, 27360])), ...transfer('glacioBonus') };
}
export function 迷胧幻蛾(level: number): Echo {
  const { hit, combo, transfer } = skill(6000198, '迷胧幻蛾', 'spectro', level, 25);
  return {
    ...combo(hit(20013401, 562, [22500, 27000, 31500, 36000, 40500])),
    ...transfer('attackPercent'),
    hold: { repeat: hit(20013402, 68, [2741, 3289, 3837, 4385, 4933]), replace: true, max: 12 },
  };
}
export function 飞廉之猩(level: number): Echo {
  const { hit, combo, buffs } = skill(6000043, '飞廉之猩', 'aero', level);
  return {
    ...combo(
      hit(28000601, 362, [14490, 16663, 18837, 21010, 23184]),
      hit(28000602, 442, [17710, 20366, 23023, 25679, 28336]),
    ),
    buffsAfterCombo: buffs('aeroBonus', 'heavyBonus'),
  };
}
export function 哀声鸷(level: number): Echo {
  const { hit, combo, buffs } = skill(6000045, '哀声鸷', 'spectro', level);
  return {
    ...combo(
      hit(28000800, 246, [9840, 11316, 12792, 14268, 15744]),
      hit(28000801, 369, [14760, 16974, 19188, 21402, 23616]),
    ),
    buffsOnCast: buffs('spectroBonus', 'liberationBonus'),
  };
}
export function 无冠者(level: number): Echo {
  const { hit, combo, buffs } = skill(6000042, '无冠者', 'havoc', level);
  const a = hit(28000501, 209, [8380, 9637, 10894, 12151, 13408]);
  const b = hit(28000502, 157, [6285, 7227, 8170, 9113, 10056]);
  const c = hit(28000503, 104, [4190, 4818, 5447, 6075, 6704]);
  return { ...combo(a, a, b, b, c, c, c), buffsOnCast: buffs('havocBonus', 'resonanceSkillBonus') };
}
export function 辉萤军势(level: number): Echo {
  const { hit, combo } = skill(6000044, '辉萤军势', 'glacio', level);
  const rates = [12510, 14386, 16263, 18139, 20016];
  return {
    ...combo(
      hit(28000701, 312, rates),
      hit(28000702, 312, rates),
      hit(28000703, 417, [16680, 19182, 21684, 24186, 26688]),
    ),
    effects: [
      {
        hitTypes: ['echo'],
        max: 3,
        seconds: 15,
        stats: [
          { stat: 'glacioBonus', value: 0.04 },
          { stat: 'resonanceSkillBonus', value: 0.04 },
        ],
      },
    ],
  };
}
export function 幻昼骑士(level: number): Echo {
  const { hit, combo } = skill(6000074, '幻昼骑士', 'spectro', level, 15);
  return {
    ...combo(hit(20005701, 372, [14900, 17880, 20860, 23840, 26820])),
    targetMultiplier: { state: '光噪效应', multiplier: 2 },
  };
}
export function 无妄者(level: number, character: number): Echo {
  const { hit, combo } = skill(6000053, '无妄者', 'havoc', level);
  const cut = hit(28001104, 84, [3380, 3887, 4394, 4901, 5408]);
  return {
    ...combo(cut, cut, cut, cut, cut, hit(28001102, 422, [16900, 19435, 21970, 24505, 27040])),
    ...(character === 1604 && { effects: [{ trigger: ['liberation'], stat: 'echoBonus', value: 0.5, seconds: 5 }] }),
  };
}
export function 云闪之鳞(level: number): Echo {
  const { hit, combo, buffs } = skill(390080003, '云闪之鳞', 'electro', level);
  const dash = hit(28000101, 207, [8288, 9531, 10774, 12017, 13260]);
  const finish = hit(28000102, 296, [11840, 13616, 15392, 17168, 18944]);
  const bolt = hit(28000103, 49, [1973, 2268, 2564, 2860, 3156]);
  return {
    ...combo(dash, dash, dash, dash, dash, finish, bolt),
    buffsAfterHit: { index: 5, buffs: buffs('electroBonus', 'liberationBonus') },
  };
}
export function 朔雷之鳞(level: number): Echo {
  const { hit, combo, buffs } = skill(6000039, '朔雷之鳞', 'electro', level);
  const bolt = hit(28000401, 160, [6405, 7365, 8326, 9287, 10248]);
  const claw = hit(28000402, 274, [10980, 12627, 14274, 15921, 17568]);
  return {
    ...combo(bolt, claw),
    hold: { repeat: bolt, finish: claw },
    buffsAfterCombo: buffs('electroBonus', 'heavyBonus'),
  };
}
export function 聚械机偶(level: number): Echo {
  const { hit, combo, buffs } = skill(6000048, '聚械机偶', 'electro', level);
  return {
    ...combo(hit(28000901, 76, [3040, 3496, 3952, 4408, 4864])),
    buffsOnCast: buffs('attackPercent'),
    outroDamage: [
      hit(28000902, 152, [20000, 23000, 26000, 29000, 32000]),
      hit(28000903, 0, [10000, 11500, 13000, 14500, 16000]),
    ],
  };
}
