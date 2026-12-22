import type { CharacterEcho } from '../../shared/protocol.ts';
import { pairedEcho } from '../../shared/effects/lead-bonuses.ts';
import { leadEchoEffects } from '../../shared/effects/lead-echo-effects.ts';
import type { Equipment } from '../engine/equipment.ts';
import type { Element } from '../engine/model.ts';

type Echo = NonNullable<Equipment['echo']>;

// Nanoka 3.8 zh/echo/<id>.json. For these skills the displayed rates match skill.damage.rate_lv.
function skill(id: number, level: number, element: Element) {
  const entry = leadEchoEffects.find(e => e.id === id);
  const row = entry?.params[level - 1];
  if (!entry || !row || !Number.isInteger(level)) throw new RangeError('echo_level');
  const values = row.map(v => (v.endsWith('%') ? Math.round(Number(v.slice(0, -1)) * 100) / 10000 : Number(v)));
  if (!values.every(Number.isFinite)) throw new RangeError('echo_params');
  const hit = (damageId: number, energy: number, param = 0) => ({ damageId, energy, multiplier: values[param] });
  const base = {
    id,
    source: entry.name,
    level,
    element,
    version: '1',
    dataVersion: '3.8',
    charges: 1,
    max: 1,
    recharge: values[values.length - 1],
  };
  const bonus = (stat: Echo['lead'][number]['stat'], param: number) => ({ stat, value: values[param] });
  return { base, hit, bonus, values };
}
export function 毒冠贵族(level: number): Echo {
  const { base, hit, bonus } = skill(6000076, level, 'glacio');
  return { ...base, ...hit(20006101, 372), lead: [bonus('glacioBonus', 1)] };
}
export function 琉璃刀伶(level: number): Echo {
  const { base, hit, bonus } = skill(6000080, level, 'electro');
  return { ...base, ...hit(20006301, 435), lead: [bonus('electroBonus', 1)] };
}
export function 罗蕾莱(level: number): Echo {
  const { base, hit, bonus } = skill(6000082, level, 'havoc');
  return { ...base, ...hit(28001701, 562), lead: [bonus('havocBonus', 1), bonus('basicBonus', 2)] };
}
export function 梦魇辉萤军势(level: number): Echo {
  const { base, hit, bonus, values } = skill(6000105, level, 'glacio');
  return { ...base, ...hit(28002501, 380), lead: [bonus('glacioBonus', 1)], coordinatedBonus: values[2] };
}
export function 角鳄(level: number): Echo {
  const { base, hit, bonus } = skill(6000112, level, 'aero');
  return {
    ...base,
    ...hit(20009401, 372),
    lead: [bonus('aeroBonus', 2), bonus('liberationBonus', 3)],
    recast: { state: '角鳄·冲锋', hit: hit(20009402, 372, 1) },
  };
}
export function 梦魇凯尔匹(level: number): Echo {
  const { base, hit, bonus } = skill(6000113, level, 'glacio');
  return {
    ...base,
    ...hit(28002701, 281),
    lead: [bonus('glacioBonus', 2), bonus('aeroBonus', 3)],
    outroHit: { element: 'aero', ...hit(28002702, 281, 1) },
  };
}

export function 双极(level: number, id: 6000179 | 6000180, items: readonly CharacterEcho[]): Echo {
  const paired = pairedEcho(id, items);
  const electro = id === 6000180 && !paired;
  const sword = skill(6000179, level, 'spectro');
  const gun = skill(6000180, level, electro ? 'electro' : 'spectro');
  const { base, bonus, values } = id === 6000179 ? sword : gun;
  const slash = sword.hit(20011701, 55);
  const shot = gun.hit(electro ? 20011601 : 20011602, 0);
  const blade = { ...slash, additionalHits: [slash] };
  // The text gives a five-second firing duration but no hit count. Supply observed contacts via holdHits.
  const volley = { ...shot, hold: { repeat: shot, replace: true as const } };
  const lead = [bonus(electro ? 'electroBonus' : 'spectroBonus', 6), bonus('basicBonus', 7)];
  return {
    ...base,
    lead,
    ...(id === 6000179 ? blade : volley),
    ...(paired && {
      charges: values[8],
      max: values[10],
      recharge: values[9],
      alternate: id === 6000179 ? { ...volley, source: gun.base.source } : { ...blade, source: sword.base.source },
      rhythm: {
        key: '双极律动',
        basic: values[1],
        skill: values[2],
        seconds: values[4],
        max: values[3],
        value: values[5],
      },
    }),
  };
}
