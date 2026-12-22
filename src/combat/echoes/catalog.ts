import data from './catalog.generated.json' with { type: 'json' };
import type { EchoHit, Equipment } from '../engine/equipment.ts';
import type { Healing, Shield } from '../engine/support.ts';
import type { Element } from '../engine/model.ts';

type Echo = NonNullable<Equipment['echo']>;
const elements: readonly (Element | undefined)[] = [
  undefined,
  'glacio',
  'fusion',
  'electro',
  'aero',
  'spectro',
  'havoc',
];
const catalog = new Map(data.map(row => [row.id, row]));
const byName = new Map(data.map(row => [row.name, row.id]));
// Number of contacts per damage row, in numeric ID order. Zero skips variants and non-damage rows.
const counts: Record<number, number[]> = {
  390070053: [4, 1],
  390070068: [1, 6],
  390070070: [1, 10, 1],
  390070071: [4],
  390070076: [5],
  390077013: [3],
  390077016: [8],
  390077017: [5],
  390077028: [10],
  390077029: [3],
  390077038: [4, 1],
  6000047: [3],
  6000058: [1, 0, 0, 6],
  6000062: [3],
  6000069: [3],
  6000072: [3],
  6000078: [3],
  6000079: [6, 1],
  6000081: [4, 1],
  6000100: [2],
  6000102: [3],
  6000103: [5],
  6000107: [5],
  6000108: [3],
  6000110: [3],
  6000118: [1, 10, 1],
  6000163: [4, 1],
  6000164: [4],
  6000165: [5],
  6000166: [3],
  6000168: [10],
  6000173: [3],
  6000176: [2],
  6000178: [5],
  6000183: [1, 3, 1],
  6000194: [8, 2, 1],
  6000202: [7, 1],
  6000203: [2, 7],
  6000209: [2],
  6000215: [7],
  6000219: [5, 1],
  6000220: [6],
};
export function catalogEcho(rawId: number, level: number, name?: string): Echo | undefined {
  const row = catalog.get(rawId) ?? (name ? catalog.get(byName.get(name) ?? -1) : undefined);
  if (!row) return;
  const { id, hits, params } = row;
  const p = params[level - 1];
  if (!p || !Number.isInteger(level)) throw new RangeError('echo_level');
  const hit = (index: number): EchoHit => {
    const h = hits[index];
    const multiplier = h.rates[level - 1] / 10000;
    if (!(multiplier > 0)) throw new RangeError('echo_rate');
    return { damageId: h.id, energy: h.energy, multiplier, ...(h.flat.length && { flat: h.flat[level - 1] }) };
  };
  const base = {
    id,
    source: row.name,
    level,
    version: '1',
    dataVersion: '3.8',
    charges: 1,
    max: 1,
    recharge: p[row.cooldown],
    lead: [],
  };
  const combo = (...sequence: EchoHit[]): Echo => {
    const [first, ...additionalHits] = sequence;
    const element = elements[hits[0]?.element];
    return { ...base, ...first, additionalHits, ...(element ? { element } : { physical: true }) };
  };
  const repeat = (index: number, n: number) => Array<EchoHit>(n).fill(hit(index));

  // Non-damaging casts must still consume a charge and trigger cast equipment.
  const castOnly: Echo = { ...base, castOnly: true, damageId: 0, multiplier: 0, energy: 0 };
  const heal = (target: Healing['target'], ratio?: number, flat?: number): Healing => ({
    source: row.name,
    target,
    attribute: 'maxHp',
    ratio,
    flat,
    damageType: 'echo',
  });
  const shield = (ratio: number, seconds?: number): Shield => ({
    source: row.name,
    attribute: 'maxHp',
    ratio,
    seconds,
  });
  const heals = (count: number, healing: Healing) => ({ heals: Array<Healing>(count).fill(healing) });
  switch (id) {
    case 390070077:
    case 6000050:
      return castOnly;
    case 390070078:
    case 6000169:
    case 390070105:
      return { ...castOnly, onCastSupport: heals(1, heal('active')) };
    case 390070052:
      return { ...castOnly, onCastSupport: heals(1, heal('team', p[0])) };
    case 390070074:
      return { ...castOnly, onCastSupport: heals(4, heal('team', p[0], p[1])) };
    case 6000061:
      return { ...castOnly, onCastSupport: heals(3, heal('team', p[0])) };
    case 6000068:
      return { ...castOnly, onCastSupport: heals(4, heal('active', p[0])) };
    case 6000094:
      return { ...castOnly, onCastSupport: heals(5, heal('team', p[0])) };
    case 6000175:
      return { ...combo(hit(0)), onHitSupport: heals(1, heal('active', p[1], p[2])) };
    case 6000205:
      return { ...combo(hit(0)), onCastSupport: heals(13, heal('active', p[1], p[2])) };
    case 6000184:
      return { ...castOnly, onCastSupport: { shields: [shield(p[0], p[1])] } };
    case 390077021:
      return { ...combo(hit(0), hit(1)), onHitSupport: { shields: [shield(p[2], p[3])] } };
    case 390077025:
      return {
        ...combo(hit(0)),
        onHitSupport: { hpChange: { currentHpLossRatio: p[1] } },
        delayedHeal: { state: '冥渊守卫·回复', seconds: p[2], ratio: p[3] },
      };
    case 390077022:
      return { ...combo(...repeat(0, 10)), hold: { repeat: hit(0), replace: true, max: 10 }, concertoPerHit: p[1] };
    case 390077004:
    case 6000161:
      return { ...combo(hit(0)), counter: { hits: [hit(0)], concerto: p[1] } };
    case 390070064:
      return { ...castOnly, element: 'fusion', counter: { hits: [hit(0)], cooldownReduction: base.recharge * p[0] } };
    case 390077024:
      return {
        ...castOnly,
        element: 'spectro',
        attribute: 'maxHp',
        counter: { hits: [hit(2), hit(3)] },
        specialCounter: { hits: [hit(2), ...repeat(0, 2), ...repeat(1, 3)], support: { shields: [shield(0.3)] } },
      };
    case 6000057:
      return { ...combo(hit(1)), counter: { hits: [hit(1)] }, specialCounter: { hits: [hit(1), hit(0)] } };
    case 6000099:
      return { ...combo(hit(0)), counter: { hits: [hit(1), ...repeat(2, 5)] } };
    case 390077023:
    case 6000119:
      return {
        ...castOnly,
        element: 'havoc',
        pickup: '湮灭回响',
        activeDamageHit: { ...hit(0), state: `${row.name}·强化`, count: 10, seconds: 10, interval: 0 },
      };
    case 6000056:
      return {
        ...combo(hit(0), hit(0)),
        hold: { repeat: hit(0), replace: true, max: 2 },
        airborne: true,
        endsAirborne: false,
        airborneAttack: { bonus: p[1], landing: repeat(1, 6) },
      };
    case 6000222:
      return combo(hit(2), hit(0), hit(0), hit(1));
    case 6000077:
      return { ...combo(hit(0)), heldSequence: { opening: hit(0), repeat: hit(1), max: 1 } };
    case 6000096:
      return { ...combo(hit(0)), hold: { repeat: hit(1), replace: true, max: 1 } };
    case 6000098:
      return { ...combo(hit(0)), heldSequence: { opening: hit(1), repeat: hit(2), max: p[2] } };
    case 6000054:
    case 6000095:
      return { ...combo(hit(0)), hold: { repeat: hit(0), replace: true } };
  }
  const sequence = hits.flatMap((_, i) => {
    const n = counts[id]?.[i] ?? 1;
    return n ? repeat(i, n) : [];
  });
  const attack = combo(...sequence);
  if (sequence.length > 1 && hits.length === 1) attack.hold = { repeat: hit(0), replace: true, max: sequence.length };
  return attack;
}
