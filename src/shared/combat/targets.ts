import type { CombatIssue, CombatPlan, CompactActionTrace, PlanHit, TargetLayers } from './contracts.ts';

export interface TargetAction {
  roundId: string;
  stepId: string;
  actionId: string;
  characterId: number;
  enemyId: string;
  before: TargetLayers;
  hits: { entryId: string; layers: TargetLayers }[];
  after: TargetLayers;
  focusBefore?: number;
  focusAfter?: number;
  defeat?: boolean;
}

// Nanoka 3.8/zh 1407 and 1409 skill_trees.1, .2, .6, .7. One application per cast.
const erosion: Record<string, number> = {
  'move:1407:1:4': 1,
  'move:1407:2:1': 1,
  'move:1407:6:1': 1,
  'move:1407:7:1': 1,
  'move:1409:1:4': 1,
  'move:1409:2:6': 2,
  'move:1409:6:9': 2,
};

export function targetLedger(
  plan: CombatPlan,
  chains: (id: number) => number,
  resources: Map<number, Map<string, number>>,
  issues: CombatIssue[],
) {
  const actions: TargetAction[] = [];
  const targets = new Map<string, TargetLayers>();
  const defeated = new Set<string>();
  const qingxiao = resources.get(1413);
  const max = chains(1413) >= 2 ? 25 : 15;
  let clearMind = false;
  const error = (path: string, detail: string) =>
    issues.push({ code: 'state-resource', severity: 'error', path, detail });
  const assume = (path: string, detail: string) =>
    issues.push({ code: 'state-assumption', severity: 'assumption', path, detail });
  for (const [i, target] of (plan.state?.initialTargets ?? []).entries()) {
    const path = `plan.state.initialTargets[${i}]`;
    if (!plan.enemyIds?.includes(target.enemyId) || targets.has(target.enemyId))
      error(`${path}.enemyId`, '敌人不存在或重复声明');
    if ((target.aero === undefined) !== (target.aeroMax === undefined) || (target.aero ?? 0) > (target.aeroMax ?? 0))
      error(`${path}.aero`, '需同时声明风蚀初值和实际层数上限，初值不能超过上限');
    if ((target.heartLock ?? 0) > max) error(`${path}.heartLock`, `心识锁定不能超过 ${max} 层`);
    targets.set(target.enemyId, { ...target });
  }
  if (qingxiao?.has('心识锁定')) error('plan.state.initialResources', 'v2 的心识锁定必须按敌人声明');
  if (qingxiao?.has('凝识'))
    assume('plan.state.initialResources', '按声明的凝识覆盖期间结算，未推测 30 秒到期或清宵失去意识');
  function apply(
    action: CompactActionTrace,
    hits: Map<string, PlanHit>,
    roundId: string,
    stepId: string,
    path: string,
  ) {
    const owner = action.characterId;
    const move = action.moveId;
    const ids = action.hitIds ?? [];
    if (owner === 1413 && action.mode !== undefined) clearMind = action.mode === '天心空明';
    if (owner === 1413 && move === 'move:1413:3:18') clearMind = true;
    if (!ids.length && action.action !== 'apply' && !action.defeat) return;
    const enemyId =
      action.enemyId ?? hits.get(ids[0])?.enemyId ?? (plan.enemyIds?.length === 1 ? plan.enemyIds[0] : undefined);
    if (
      !enemyId ||
      !plan.enemyIds?.includes(enemyId) ||
      ids.some(id => {
        const enemy = hits.get(id)?.enemyId;
        return enemy !== undefined && enemy !== enemyId;
      })
    ) {
      error(`${path}.enemyId`, '动作需要唯一且与命中一致的敌人 ID');
      return;
    }
    if (defeated.has(enemyId)) {
      error(`${path}.enemyId`, `${enemyId} 已被击败`);
      return;
    }
    if (action.defeat && !ids.length) {
      error(`${path}.defeat`, '击败必须关联造成伤害的动作');
      return;
    }
    const target = targets.get(enemyId) ?? { enemyId };
    targets.set(enemyId, target);
    const focus = qingxiao?.get('凝识');
    const trace: TargetAction = {
      roundId,
      stepId,
      actionId: action.id,
      characterId: owner,
      enemyId,
      before: { ...target },
      hits: [],
      after: target,
      ...(focus === undefined ? {} : { focusBefore: focus }),
    };
    const blade =
      owner === 1409 &&
      ids.some(id => {
        const m = hits.get(id)?.multiplier;
        return m?.kind === 'rate_lv' && m.damageId === '140900002';
      });
    const six = blade && chains(1409) >= 6;
    const gain = move?.startsWith(`move:${owner}:`) ? (erosion[move] ?? 0) : 0;
    const explicit = action.action === 'apply' && action.effect === '风蚀效应';
    if (explicit && gain) error(path, '招式已自动附加风蚀，不能重复声明');
    if (blade || gain || explicit) {
      if (target.aero === undefined || target.aeroMax === undefined) {
        error(path, `${enemyId} 缺少风蚀初值或上限`);
        return;
      }
      if (blade) {
        const resolve = resources.get(1409);
        if (resolve?.get('决意') !== 120) {
          error(path, '看潮怒风哮之刃需要 120 点决意');
          return;
        }
        resolve.set('决意', 0);
        if (six) {
          const before = plan.state?.bladeFill !== 'after';
          assume(path, before ? '假定六链先补满风蚀再计算本次伤害，命中后保留' : '假定六链在本次伤害后补满并保留风蚀');
          if (before) target.aero = target.aeroMax;
        }
      }
    }
    const heavy = owner === 1413 && move === 'move:1413:1:5' && clearMind;
    const interference = !!qingxiao && action.action === 'apply' && action.effect === '集谐·干涉';
    if (
      qingxiao &&
      ((owner === 1413 && ids.length) || interference || focus !== undefined || action.defeat) &&
      target.heartLock === undefined
    ) {
      error(path, `${enemyId} 缺少心识锁定初值`);
      return;
    }
    if (heavy && target.heartLock !== undefined) {
      assume(path, '假定重击·弦剑施放附层先于本次命中');
      target.heartLock = Math.min(max, target.heartLock + (max === 25 ? 6 : 3));
    }
    // A counted damage line shares one layer sample. Only later lines see post-hit transfers.
    for (const id of ids) {
      trace.hits.push({ entryId: `${roundId}::${id}`, layers: { ...target } });
      if (focus && !target.transferred && target.heartLock !== undefined) {
        target.heartLock = Math.min(max, target.heartLock + focus);
        target.transferred = true;
      }
    }
    if (target.aero !== undefined && target.aeroMax !== undefined) {
      if (blade) target.aero = six ? target.aeroMax : 0;
      else if (gain || explicit) target.aero = Math.min(target.aeroMax, target.aero + (gain || 1));
    }
    if (interference && target.heartLock !== undefined) target.heartLock = Math.min(max, target.heartLock + 1);
    if (owner === 1413 && move === 'move:1413:7:29') clearMind = false;
    if (action.defeat) {
      trace.defeat = true;
      defeated.add(enemyId);
      if (qingxiao && hits.get(ids[ids.length - 1])?.formula === 'direct') {
        const locked = trace.hits.at(-1)?.layers.heartLock;
        if (locked !== target.heartLock) assume(path, '击败时按致命命中前的心识锁定传递，排除该次伤害后新增的层数');
        if (locked) qingxiao.set('凝识', Math.max(focus ?? 0, locked));
      }
    }
    trace.after = { ...target };
    const focusAfter = qingxiao?.get('凝识');
    if (focusAfter !== undefined) trace.focusAfter = focusAfter;
    actions.push(trace);
  }
  return { actions, apply };
}
