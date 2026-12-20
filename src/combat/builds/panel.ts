import type { Character } from '../../shared/protocol.ts';
import {
  activeSonataTiers,
  permanentLeadBonuses,
  permanentSonataBonuses,
  sonataEffects,
} from '../../shared/effects/index.ts';
import data from './stats.generated.json' with { type: 'json' };

type Contribution = { source: string; stat: string; value: number; unit: 'base' | 'flat' | 'percent' };
const baseAttributes = new Set(['攻击', '生命', '防御']);

// Keep a sum just below an integer due to floating-point error from losing a whole display unit.
function floorPanel(value: number) {
  return Math.floor(value + 8 * Number.EPSILON * Math.abs(value));
}

// Ascension boundaries have two values at the same character level.
function row({ breach, level }: { breach?: number; level: number }) {
  if (
    breach === undefined ||
    !Number.isInteger(level) ||
    !Number.isInteger(breach) ||
    data.starts[breach] === undefined ||
    level < data.starts[breach] ||
    level > (data.starts[breach + 1] ?? 90)
  )
    return;
  return level - 1 + breach;
}

export function preparePanel(c: Character) {
  const gaps: string[] = [];
  const excluded: string[] = [];
  const contributions: Contribution[] = [];
  function add(source: string, stat: string, value: number, unit: Contribution['unit'] = 'percent') {
    if (stat === '全属性伤害加成') {
      for (const element of ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭']) add(source, `${element}伤害加成`, value);
      return;
    }
    if (stat === '普攻和重击伤害加成') {
      add(source, '普攻伤害加成', value);
      add(source, '重击伤害加成', value);
      return;
    }
    contributions.push({ source, stat, value, unit });
  }
  const character = data.characters[String(c.id) as keyof typeof data.characters];
  const level = row(c);
  if (!character || level === undefined) gaps.push('character_base');
  else {
    add('character', '攻击', data.curves[character.attack][level], 'base');
    add('character', '生命', data.curves[character.hp][level], 'base');
    add('character', '防御', data.curves[character.defense][level], 'base');
    add('character', '偏谐值累积效率', character.efficiency);
    add('character', '谐度破坏增幅', character.mastery, 'flat');
  }
  const nodes = c.skillBreakList;
  const full = nodes?.length === 10 && new Set(nodes).size === 10 && nodes.every(code => /^[23]-[1-5]$/.test(code));
  if (full && character) for (const { id, stat, value } of character.nodes) add(`node:${id}`, stat, value);
  else if (nodes?.length !== 0) gaps.push('unknown_nodes');
  add('character', '暴击', 5);
  add('character', '暴击伤害', 150);
  add('character', '共鸣效率', 100);
  if ((c.id === 1501 || c.id === 1502) && c.chainUnlocked >= 3) add('chain:3', '共鸣效率', 20);
  const weapon = c.weapon;
  const info = weapon && data.weapons[String(weapon.id) as keyof typeof data.weapons];
  const weaponLevel = weapon && row(weapon);
  if (!info || weaponLevel === undefined) gaps.push('weapon_base');
  else {
    add('weapon', '攻击', data.curves[info.attack][weaponLevel], 'base');
    add('weapon', info.stat, data.curves[info.secondary][weaponLevel]);
    if (info.passive) {
      const value = info.passive.values[(weapon?.resonanceLevel ?? 0) - 1];
      if (value === undefined) gaps.push('weapon_rank');
      else add('weapon_passive', info.passive.stat, value);
    }
    if (info.conditional) excluded.push('weapon_conditional');
  }
  const sets = new Map<number, number>();
  for (const [index, echo] of c.echoes.items.entries()) {
    if (!echo.sonata) gaps.push('missing_sonata');
    else if (!sonataEffects.some(set => set.id === echo.sonata?.id)) gaps.push('unknown_sonata');
    else sets.set(echo.sonata.id, (sets.get(echo.sonata.id) ?? 0) + 1);
    if (!echo.mainStats.length) gaps.push('missing_main_stat');
    for (const { name, value } of [...echo.mainStats, ...echo.subStats]) {
      if (!/^\d+(?:\.\d+)?%?$/.test(value) || (!baseAttributes.has(name) && !value.endsWith('%'))) {
        gaps.push('invalid_echo_stat');
        continue;
      }
      add(
        `echo:${(echo.slot ?? index) + 1}`,
        name,
        Number(value.replace(/%$/, '')),
        value.endsWith('%') ? 'percent' : 'flat',
      );
    }
  }
  const bonusNames = {
    hpPercent: '生命',
    atkPercent: '攻击',
    defPercent: '防御',
    energyRegen: '共鸣效率',
    critRate: '暴击',
    critDmg: '暴击伤害',
    elementDmg: `${c.element.name}伤害加成`,
    healingBonus: '治疗效果加成',
    basicDmg: '普攻伤害加成',
    heavyDmg: '重击伤害加成',
    resonanceSkillDmg: '共鸣技能伤害加成',
    resonanceLiberationDmg: '共鸣解放伤害加成',
  };
  for (const [id] of sets) {
    const items = c.echoes.items.filter(e => e.sonata?.id === id);
    // The saved sheet excludes combat conditions, even for a character with a zero energy cap.
    // Midnight Veil can deal Havoc damage even when its wearer has another element.
    const element = id === 12 ? '湮灭' : c.element.name;
    for (const bonus of permanentSonataBonuses(items, element))
      add(`sonata:${id}`, bonus.key === 'elementDmg' ? `${element}伤害加成` : bonusNames[bonus.key], bonus.amount);
  }
  for (const { set, tier } of activeSonataTiers(c.echoes.items))
    if (tier.pieces > 2) excluded.push(`sonata:${set.id}:${tier.pieces}`);
  const leadBonuses = permanentLeadBonuses(c.echoes.items, c.element.name, {
    id: c.id,
    name: c.name === '漂泊者' ? `${c.name}·${c.element.name}` : c.name,
  }).map(({ key, amount }) => ({ stat: bonusNames[key], value: amount }));
  if (c.echoes.items.length) excluded.push('echo_active');
  const stats: Record<string, number> = Object.create(null);
  const pct: Record<string, number> = Object.create(null);
  const flat: Record<string, number> = Object.create(null);
  for (const { stat, value, unit } of contributions) {
    const target = unit === 'percent' ? pct : unit === 'flat' && baseAttributes.has(stat) ? flat : stats;
    // Keep the raw curve in contributions, but truncate each base before combining them.
    target[stat] = (target[stat] ?? 0) + (unit === 'base' ? Math.floor(value) : value);
  }
  const baseAttack = stats.攻击;
  const breakdown: Record<string, { base: number; percent: number; flat: number }> = Object.create(null);
  for (const stat of baseAttributes) {
    const base = stats[stat];
    if (base === undefined) continue;
    const percent = pct[stat] ?? 0;
    const fixed = flat[stat] ?? 0;
    breakdown[stat] = { base, percent, flat: fixed };
    stats[stat] = floorPanel(base * (1 + percent / 100) + fixed);
  }
  for (const [stat, value] of Object.entries(pct)) {
    if (!baseAttributes.has(stat)) stats[stat] = floorPanel(value * 10) / 10;
  }
  const comparison = c.attributes.map(({ name: stat, value }) => {
    const displayed = Number(value.replace(/%$/, ''));
    const rebuilt = stats[stat] ?? 0;
    return { stat, rebuilt, displayed, difference: rebuilt - displayed };
  });
  return {
    version: data.version,
    baseAttack,
    breakdown,
    leadBonuses,
    stats,
    comparison,
    contributions,
    gaps: [...new Set(gaps)],
    excluded,
    sets: Object.fromEntries(sets),
    full,
  };
}
