import type { Character } from '../../shared/protocol.ts';
import { leadEffect } from '../../shared/effects/index.ts';
import { 千古洑流, 梦魇无冠者, 沉日劫明, type HavocRoverDamageSetup } from '../../combat/index.ts';
import { preparePanel } from './panel.ts';

const nodes = new Map([
  ['常态攻击', 1],
  ['共鸣技能', 2],
  ['共鸣解放', 3],
  ['变奏技能', 6],
  ['共鸣回路', 7],
]);

export function prepareHavocRover(
  c: Character,
  enemy: { enemyLevel: number; havocResistance: number; echoSkillLevel?: number },
  updatedAt?: number,
  issue?: string,
) {
  const panel = preparePanel(c);
  const lead = leadEffect(c.echoes.items);
  const equipment = {
    weapon:
      c.weapon?.id === 21020015 &&
      c.weapon.resonanceLevel !== undefined &&
      !panel.gaps.includes('weapon_rank') &&
      !panel.gaps.includes('weapon_base')
        ? 千古洑流(c.weapon.resonanceLevel)
        : undefined,
    sonata: 沉日劫明(panel.sets[6] ?? 0),
    echo: lead?.id === 6000090 ? 梦魇无冠者(enemy.echoSkillLevel ?? 5) : undefined,
  };
  const covered = new Set([
    equipment.weapon && 'weapon_conditional',
    equipment.sonata && 'sonata:6:5',
    equipment.echo && 'echo_active',
  ]);
  panel.excluded = panel.excluded.filter(effect => !covered.has(effect));
  // Modeled lead effects are applied on individual hits.
  const stats = { ...panel.stats };
  if (!equipment.echo) for (const { stat, value } of panel.leadBonuses) stats[stat] = (stats[stat] ?? 0) + value;
  const skillLevels: Record<number, number> = {};
  for (const skill of c.skills) {
    const node = nodes.get(skill.type);
    if (node !== undefined) skillLevels[node] = skill.level;
  }
  const percent = (stat: string) => (stats[stat] ?? 0) / 100;
  const setup: HavocRoverDamageSetup = {
    level: c.level,
    attack: stats.攻击,
    baseAttack: panel.baseAttack,
    critRate: percent('暴击'),
    critDamage: percent('暴击伤害'),
    havocBonus: percent('湮灭伤害加成'),
    skillLevels,
    typeBonus: {
      basic: percent('普攻伤害加成'),
      heavy: percent('重击伤害加成'),
      resonanceSkill: percent('共鸣技能伤害加成'),
      liberation: percent('共鸣解放伤害加成'),
    },
    enemy: { id: 'enemy', level: enemy.enemyLevel, havocResistance: enemy.havocResistance },
  };
  const passives: ('变格' | '拢音')[] = panel.full ? ['变格', '拢音'] : [];
  const weapon = c.weapon && {
    id: c.weapon.id,
    level: c.weapon.level,
    breach: c.weapon.breach,
    rank: c.weapon.resonanceLevel,
  };
  return {
    character: c.id,
    breach: c.breach,
    weapon,
    equipment,
    sequence: c.chainUnlocked,
    passives,
    panel,
    setup,
    updatedAt,
    issue,
  };
}
