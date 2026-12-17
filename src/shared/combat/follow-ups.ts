import type { CombatIssue, CombatPlanState, CompactActionTrace, PlanHit } from './contracts.ts';

const rule = 'lingyang.inherent.follow-up@1.0.0';
const name = '勤修苦练，锯牙磨砺';
const mountain = '1104033001';
// Nanoka 3.8 zh, character/1104 skill_trees.7 level rows 3, 4 and 7.
const basics = new Set([
  '1104021001',
  '1104021002',
  '1104021003',
  '1104022001',
  '1104022002',
  '1104023001',
  '1104023002',
  '1104023003',
]);

export interface FollowUp {
  roundId: string;
  stepId: string;
  actionId: string;
  characterId: number;
  enemyId: string;
  entryId: string;
  triggerEntryId: string;
  armedBy: string;
  elapsedSeconds: number;
  multiplierPercent: number;
}

/** One declared cast arms one window, independent of its segments and displayed hit counts. */
export function lingyangLedger(basis: NonNullable<CombatPlanState['lingyangFollowUp']>, issues: CombatIssue[]) {
  const followUps: FollowUp[] = [];
  let active = false;
  let armed: { id: string; time: number } | undefined;
  let previous = 0;
  const report = (path: string, detail: string, assumption = false) => {
    issues.push({
      code: assumption ? 'state-assumption' : 'state-resource',
      severity: assumption ? 'assumption' : 'error',
      path,
      detail: `凌阳 1104 ${name}：${detail}`,
    });
  };
  const whole = basis === 'full-move-v1';
  report(
    'plan.state.lingyangFollowUp',
    `按声明已解锁，行狮起止由 mode 声明，追加按${whole ? '整招显示两击' : '单击'}倍率的 150% 试算，实际口径待核`,
    true,
  );

  function apply(
    action: CompactActionTrace,
    hits: Map<string, PlanHit>,
    roundId: string,
    stepId: string,
    path: string,
    time: number | undefined,
    enemyId: string | undefined,
  ) {
    if (action.characterId !== 1104) {
      if (action.action === 'switch' || action.action === 'intro') {
        active = false;
        armed = undefined;
      }
      return;
    }
    if (action.mode !== undefined) active = action.mode === '行狮';
    if (action.action === 'outro') active = false;
    if (!active) armed = undefined;
    const ids = action.hitIds ?? [];
    let basicCount = 0;
    let base: PlanHit | undefined;
    for (const id of ids) {
      const hit = hits.get(id);
      if (!hit) return;
      const damageId = hit.multiplier.kind === 'rate_lv' ? hit.multiplier.damageId : undefined;
      if (
        damageId === '1104044021' ||
        hit.skill.id === rule ||
        hit.source.ref === rule ||
        hit.triggeredBy?.event === rule ||
        hit.skill.name === name ||
        (hit.formula === 'triggered' && hit.damageType === 4 && hit.element === 1)
      ) {
        report(path, '自动追加与手选冷凝技能追加冲突，请只保留一种来源');
        return;
      }
      if (damageId && basics.has(damageId) && hit.formula === 'direct') basicCount++;
      if (damageId === mountain) base = hit;
    }
    if (!active || (!basicCount && !base)) return;
    if (time === undefined || time < previous) {
      report(path, '行狮普攻与翻山越涧需要按顺序声明轮内 atSeconds 和前置轮次时长');
      return;
    }
    previous = time;
    if (basicCount) {
      if (basicCount !== ids.length) return report(path, '普攻不能与其他招式合并为一次施放');
      if (armed && time - armed.time < 3) report(path, '连续普攻按最近一次刷新窗口，不叠加次数', true);
      armed = { id: `${roundId}::${ids[0]}`, time };
      return;
    }
    if (!base || !armed) return;
    const window = armed;
    armed = undefined;
    const elapsedSeconds = time - window.time;
    if (Math.abs(elapsedSeconds - 3) < 1e-9) return report(path, '恰好 3 秒的到期顺序未确认，未计追加', true);
    if (elapsedSeconds > 3) return;
    const m = base.multiplier;
    if (
      ids.length !== 1 ||
      !enemyId ||
      base.formula !== 'direct' ||
      base.element !== 1 ||
      base.damageType !== 4 ||
      base.baseStat !== 'atk' ||
      m.kind !== 'rate_lv' ||
      !Array.isArray(m.values) ||
      !Number.isFinite(m.values[m.index]) ||
      (base.settleRoundId !== undefined && base.settleRoundId !== roundId)
    ) {
      return report(path, '需要同轮、单一目标的翻山越涧原始冷凝技能倍率');
    }
    const triggerEntryId = `${roundId}::${base.id}`;
    followUps.push({
      roundId,
      stepId,
      actionId: action.id,
      characterId: 1104,
      enemyId,
      triggerEntryId,
      entryId: `${triggerEntryId}::${rule}`,
      armedBy: window.id,
      elapsedSeconds,
      multiplierPercent: (m.values[m.index] * (whole ? 3 : 1.5)) / 100,
    });
  }
  return { apply, followUps };
}

export function followUpHit(base: PlanHit, event: FollowUp): PlanHit {
  return {
    id: `${base.id}::${rule}`,
    ownerId: event.characterId,
    enemyId: event.enemyId,
    skill: { type: '固有技能', name },
    formula: 'triggered',
    triggeredBy: { hitId: base.id, event: rule },
    element: 1,
    damageType: 4,
    baseStat: 'atk',
    hits: 1,
    canCrit: base.canCrit,
    multiplier: { kind: 'manual', percent: event.multiplierPercent },
    source: {
      kind: 'nanoka',
      version: '3.8',
      lang: 'zh',
      ref: 'character/1104/skill_trees.5',
      note: 'skill.param[0,1] = 3s, 150% × skill.damage/1104033001',
    },
    ...(base.requires ? { requires: base.requires } : {}),
    ...(base.inWindow === undefined ? {} : { inWindow: base.inWindow }),
  };
}

export function isFollowUp(event: string | undefined): boolean {
  return event === rule;
}
