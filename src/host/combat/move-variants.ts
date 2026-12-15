// Evidence-backed variants for displayed move rows whose percentage does not map to one damage
// entry. A variant is a player/Agent choice, never an automatic pick: the row's display curve and
// the exact skill.damage ids live together here, and expansion requires the chosen damageId.

import type { GameDataRef } from '../../shared/combat/contracts.ts';

export interface MoveVariantOption {
  /** Player-facing numeric choice (for example the number of consumed cores). */
  value: number;
  label: string;
  damageId: string;
}

export interface MoveVariantSpec {
  characterId: number;
  /** Move row id from the moves catalog. */
  rowId: string;
  segment: number;
  parameter: { id: string; name: string; unit: string; min: number; max: number };
  options: MoveVariantOption[];
  gameData: GameDataRef;
  quote: string;
  refs: string[];
  note: string;
}

/** 达妮娅「放逐·幻灭之形第二段」按消耗黯核数的伤害变体（Nanoka 3.8 zh）。 */
const DANIYA_BANISH_SECOND: MoveVariantSpec = {
  characterId: 1211,
  rowId: 'move:1211:2:5',
  segment: 0,
  parameter: { id: 'cores', name: '消耗黯核数', unit: 'count', min: 1, max: 5 },
  options: [
    { value: 1, label: '1 枚黯核', damageId: '12111052110' },
    { value: 2, label: '2 枚黯核', damageId: '12111052120' },
    { value: 3, label: '3 枚黯核', damageId: '12111052130' },
    { value: 4, label: '4 枚黯核', damageId: '12111052140' },
    { value: 5, label: '5 枚黯核', damageId: '12111052150' },
  ],
  gameData: { kind: 'nanoka', version: '3.8', lang: 'zh' },
  quote: '放逐·幻灭之形第2段将消耗所有【黯核】，造成热熔伤害，本次攻击每消耗1枚【黯核】，伤害倍率提升{0}。',
  refs: [
    'skill_trees.2.skill.desc',
    'skill_trees.2.skill.param[0]',
    'skill.damage/12111052110',
    'skill.damage/12111052120',
    'skill.damage/12111052130',
    'skill.damage/12111052140',
    'skill.damage/12111052150',
  ],
  note: '显示倍率 112.01% 未对应单条伤害条目；{0}=150%，每消耗 1 枚黯核倍率提升 150%，1–5 枚变体按同一曲线缩放。另有 12111051012 / 12111052112–152 等 1.4 倍条目，原文未说明来源，未列为可选变体，仍留在未解析条目中。',
};

export const MOVE_VARIANTS: readonly MoveVariantSpec[] = [DANIYA_BANISH_SECOND];

export function findMoveVariant(characterId: number, rowId: string, segment: number): MoveVariantSpec | undefined {
  return MOVE_VARIANTS.find(
    spec => spec.characterId === characterId && spec.rowId === rowId && spec.segment === segment,
  );
}
