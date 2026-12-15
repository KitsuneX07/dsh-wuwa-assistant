// Extract structured cooldown/energy/concerto rows from Nanoka skill.level data.
// Values are read at an explicit skill level and never inferred from prose.

import type { CombatPlan, PlanHit, PlanStepState } from '../../shared/combat/contracts.ts';
import type {
  SkillStateMetric,
  SkillStateProfile,
  SkillStateRow,
  StepStateSuggestion,
  StepStateSuggestionReport,
} from '../../shared/combat/state.ts';
import { roundSteps } from '../../shared/combat/plan.ts';

export type {
  SkillStateMetric,
  SkillStateProfile,
  SkillStateRow,
  StepStateSuggestion,
  StepStateSuggestionReport,
} from '../../shared/combat/state.ts';

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function metricOf(name: string): { metric: SkillStateMetric; label: string; unit: 'seconds' | 'points' } | undefined {
  if (name.includes('冷却时间')) {
    return { metric: 'cooldown', label: name.replace(/冷却时间.*$/, '').trim(), unit: 'seconds' };
  }
  if (name.includes('消耗共鸣能量')) {
    return { metric: 'energyCost', label: name.replace(/消耗共鸣能量.*$/, '').trim(), unit: 'points' };
  }
  if (name.includes('回复协奏能量')) {
    return { metric: 'concertoGain', label: name.replace(/回复协奏能量.*$/, '').trim(), unit: 'points' };
  }
  return undefined;
}

function numberAtLevel(param: unknown, levelIndex: number): number | undefined {
  if (!Array.isArray(param)) return undefined;
  const levels = param[0];
  if (!Array.isArray(levels)) return undefined;
  const raw = levels[levelIndex];
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const numeric = Number(raw.replace(/%$/, '').trim());
  return Number.isFinite(numeric) ? numeric : undefined;
}

/**
 * Read named cooldown/energy/concerto rows under each skill tree node's `skill.level`.
 * `skill.level` arrays are indexed by skill level minus one (level 10 uses index 9).
 */
export function extractSkillStateProfile(data: unknown, skillLevel = 10): SkillStateProfile {
  const root = record(data);
  const characterId = typeof root?.id === 'number' ? root.id : undefined;
  const trees = record(root?.skill_trees);
  const rows: SkillStateRow[] = [];
  const levelIndex = Number.isInteger(skillLevel) && skillLevel > 0 ? skillLevel - 1 : 9;
  if (!trees) return { ...(characterId === undefined ? {} : { characterId }), skillLevel, rows };

  const keys = Object.keys(trees).sort((left, right) => {
    const leftNumber = Number(left);
    const rightNumber = Number(right);
    if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) return leftNumber - rightNumber;
    return left.localeCompare(right);
  });
  for (const skillKey of keys) {
    const node = record(trees[skillKey]);
    const skill = record(node?.skill);
    if (!skill) continue;
    const skillName = typeof skill.name === 'string' ? skill.name : '';
    const skillType = typeof skill.type === 'string' ? skill.type : '';
    const level = record(skill.level);
    if (!level) continue;
    for (const [rowKey, rawEntry] of Object.entries(level)) {
      const entry = record(rawEntry);
      const name = typeof entry?.name === 'string' ? entry.name : '';
      const metric = metricOf(name);
      if (!metric) continue;
      const value = numberAtLevel(entry?.param, levelIndex);
      if (value === undefined) continue;
      rows.push({
        skillKey,
        skillName,
        skillType,
        metric: metric.metric,
        label: metric.label === '' ? skillName : metric.label,
        value,
        unit: metric.unit,
        rowKey,
        levelIndex,
        path: `skill_trees.${skillKey}.skill.level.${rowKey}.param[0][${levelIndex}]`,
      });
    }
  }
  return { ...(characterId === undefined ? {} : { characterId }), skillLevel, rows };
}

function hitNodeKey(hit: PlanHit): string | undefined {
  const moveId = hit.move?.id;
  if (moveId === undefined) return undefined;
  const parts = moveId.split(':');
  return parts[0] === 'move' && parts.length >= 3 ? parts[2] : undefined;
}

function hitTexts(hit: PlanHit): string[] {
  return [hit.label, hit.move?.label, hit.move?.skill.name, hit.skill.name].filter(
    (text): text is string => typeof text === 'string' && text.trim() !== '',
  );
}

function chooseStateRow(
  profile: Pick<SkillStateProfile, 'rows'>,
  hit: PlanHit,
  metric: SkillStateMetric,
): { row?: SkillStateRow; warning?: string } {
  const nodeKey = hitNodeKey(hit);
  let candidates =
    nodeKey === undefined ? [] : profile.rows.filter(row => row.metric === metric && row.skillKey === nodeKey);
  if (candidates.length === 0 && nodeKey === undefined) {
    const texts = hitTexts(hit);
    candidates = profile.rows.filter(
      row =>
        row.metric === metric &&
        (row.skillType === hit.skill.type ||
          row.skillName === hit.skill.name ||
          texts.some(text => row.skillName.includes(text) || text.includes(row.skillName))),
    );
  }
  if (candidates.length === 0) return {};
  if (candidates.length === 1) return { row: candidates[0] };
  const texts = hitTexts(hit);
  const scored = candidates
    .map(row => {
      let score = 0;
      for (const text of texts) {
        if (row.label === text) score = Math.max(score, row.label.length + 1);
        else if (row.label !== '' && (text.includes(row.label) || row.label.includes(text))) {
          score = Math.max(score, row.label.length);
        }
      }
      return { row, score };
    })
    .filter(item => item.score > 0)
    .sort((left, right) => right.score - left.score);
  if (scored.length > 0 && (scored.length === 1 || (scored[0]?.score ?? 0) > (scored[1]?.score ?? 0))) {
    return { row: scored[0]?.row };
  }
  return {
    warning: `${metric} 对应多个动作（${candidates.map(row => row.label).join('、')}），无法唯一匹配`,
  };
}

/**
 * Suggest explicit step state declarations by matching plan hits against extracted skill rows.
 * Existing declarations are preserved; ambiguous mappings are reported instead of guessed.
 */
export function suggestStepStates(
  plan: CombatPlan,
  profiles: { characterId: number; rows: SkillStateRow[] }[],
): StepStateSuggestionReport {
  const byCharacter = new Map(profiles.map(profile => [profile.characterId, profile]));
  const templates = new Map(plan.templates.map(template => [template.id, template]));
  const suggestions: StepStateSuggestion[] = [];
  const warnings: string[] = [];
  for (const round of plan.rounds) {
    const template = round.templateId === undefined ? undefined : templates.get(round.templateId);
    for (const step of roundSteps(round, template)) {
      if (step.hits.length === 0) continue;
      const owners = new Set(step.hits.map(hit => hit.ownerId));
      const characterId = step.state?.characterId ?? (owners.size === 1 ? step.hits[0]?.ownerId : undefined);
      if (characterId === undefined) {
        warnings.push(`步骤 ${round.id}.${step.id} 包含多个角色且未指定 state.characterId，未生成建议`);
        continue;
      }
      if (owners.size > 1) {
        warnings.push(`步骤 ${round.id}.${step.id} 包含多个角色，只按角色 ${characterId} 生成建议`);
      }
      const profile = byCharacter.get(characterId);
      if (!profile || profile.rows.length === 0) continue;
      const matched = new Map<string, SkillStateRow>();
      const stepWarnings = new Set<string>();
      for (const hit of step.hits) {
        if (hit.ownerId !== characterId) continue;
        for (const metric of ['cooldown', 'energyCost', 'concertoGain'] as const) {
          const chosen = chooseStateRow(profile, hit, metric);
          if (chosen.warning !== undefined) stepWarnings.add(chosen.warning);
          if (chosen.row !== undefined) matched.set(`${chosen.row.skillKey}:${chosen.row.rowKey}`, chosen.row);
        }
      }
      if (matched.size === 0) {
        for (const warning of stepWarnings) warnings.push(`${round.id}.${step.id}: ${warning}`);
        continue;
      }
      const rows = [...matched.values()];
      const spend = { ...(step.state?.spend ?? {}) };
      const gain = { ...(step.state?.gain ?? {}) };
      const energy = rows.filter(row => row.metric === 'energyCost').reduce((sum, row) => sum + row.value, 0);
      const concerto = rows.filter(row => row.metric === 'concertoGain').reduce((sum, row) => sum + row.value, 0);
      if (energy > 0 && spend.energy === undefined) spend.energy = energy;
      if (concerto > 0 && gain.concerto === undefined) gain.concerto = concerto;
      const cooldowns = [...(step.state?.cooldowns ?? [])];
      const existingKeys = new Set(cooldowns.map(item => item.key));
      for (const row of rows.filter(item => item.metric === 'cooldown')) {
        const key = row.label === '' ? row.skillName : row.label;
        if (key === '' || existingKeys.has(key)) continue;
        existingKeys.add(key);
        cooldowns.push({ key, seconds: row.value });
      }
      const state: PlanStepState = {
        ...(step.state ?? {}),
        characterId,
        ...(Object.keys(spend).length === 0 ? {} : { spend }),
        ...(Object.keys(gain).length === 0 ? {} : { gain }),
        ...(cooldowns.length === 0 ? {} : { cooldowns }),
      };
      suggestions.push({
        roundId: round.id,
        stepId: step.id,
        characterId,
        state,
        matchedRows: rows,
        warnings: [...stepWarnings],
      });
    }
  }
  return { suggestions, warnings };
}
