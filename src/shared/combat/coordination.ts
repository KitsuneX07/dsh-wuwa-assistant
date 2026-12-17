import type { CombatIssue, CombatPlan, CompactActionTrace, OutroAssumption, PlanHit } from './contracts.ts';

// Nanoka 3.8 zh, skill_trees.3. Only these damage rows belong to the coordinated attacks.
export const coordinationRows = new Map([
  [1204, '1204020010'],
  [1105, '110504002'],
  [1312, '1312071002'],
]);
const eps = 1e-9;
interface Trigger {
  actionId: string;
  actorId: number;
  enemyId: string;
  triggerEntryId?: string;
  triggerRoundId: string;
}
export interface CoordinatedAttack extends Trigger {
  roundId: string;
  stepId: string;
  beforeStep: boolean;
  characterId: number;
  entryId: string;
  seconds: number;
  rule: string;
  hits: number;
  multiplierPercent: number;
  damageId?: string;
  outro?: OutroAssumption;
}
interface Summon {
  owner: number;
  delay: number;
  end: number;
  remaining: number;
  count: number;
  ready: number;
  next: number;
  until: number;
  trigger?: Trigger;
  pending?: Trigger;
}

export function coordinatedHit(source: PlanHit | undefined, attack: CoordinatedAttack): PlanHit | undefined {
  const shared = {
    id: attack.entryId.slice(attack.roundId.length + 2),
    enemyId: attack.enemyId,
    hits: attack.hits,
    formula: 'triggered' as const,
    triggeredBy: { event: attack.rule, ...(attack.triggerEntryId ? { hitId: attack.triggerEntryId } : {}) },
    multiplier: { kind: 'manual' as const, percent: attack.multiplierPercent },
  };
  if (!attack.outro) return source && { ...source, ...shared };
  const encore = attack.characterId === 1203;
  const boosted = !encore && attack.multiplierPercent > 237.63;
  return {
    ...shared,
    ownerId: attack.characterId,
    skill: { type: '延奏技能', name: encore ? '热场' : '链式' },
    element: encore ? 2 : 3,
    baseStat: 'atk',
    canCrit: attack.outro.canCrit,
    damageType: attack.outro.damageType,
    source: {
      kind: 'nanoka',
      version: '3.8',
      lang: 'zh',
      ref: `character/${attack.characterId}/skill_trees.8`,
      note: encore
        ? 'skill.param[2] = 176.76%'
        : `skill.param[1] = 237.63%${boosted ? ' + chains.5.param[0] = 222%' : ''}`,
    },
  };
}

export function coordinationLedger(
  plan: CombatPlan,
  chains: (id: number) => number,
  issues: CombatIssue[],
  onAttack: (attack: CoordinatedAttack) => void,
) {
  if (!plan.state?.coordination) return;
  const config = plan.state.coordination;
  const path = 'plan.state.coordination';
  const error = (detail: string, at = path) =>
    issues.push({ code: 'state-resource', severity: 'error', path: at, detail });
  const assume = (detail: string) => issues.push({ code: 'state-assumption', severity: 'assumption', path, detail });
  const sources = new Map<number, number>();
  for (const [owner, option] of [
    [1204, config.mortefi],
    [1105, config.zhezhi],
    [1312, config.suoming],
  ] as const) {
    if (option === undefined) continue;
    const row = plan.coordinationSources?.find(h => h.ownerId === owner);
    const m = row?.multiplier;
    if (
      !row ||
      !plan.team.some(s => s.characterId === owner) ||
      m?.kind !== 'rate_lv' ||
      m.damageId !== coordinationRows.get(owner) ||
      !Array.isArray(m.values) ||
      !Number.isFinite(m.values[m.index]) ||
      row.baseStat !== 'atk' ||
      row.element !== (owner === 1204 ? 2 : owner === 1105 ? 1 : 3) ||
      row.damageType !== (owner === 1105 ? 0 : 2)
    ) {
      error(`${owner} 缺少队内角色或对应的共鸣解放倍率`);
      continue;
    }
    sources.set(owner, m.values[m.index] / 100);
  }
  if (!sources.size && !config.encore && !config.xiangliYao) error('请声明队伍中要计算的协同攻击或延奏');
  // Nanoka 3.8 zh skill_trees.8 has text parameters but no damage record for either outro.
  if (config.encore) {
    sources.set(1203, 176.76);
    assume(`1203 热场无伤害行，按延奏伤害、${config.encore.canCrit ? '可' : '不可'}暴击和逐跳声明的 3 米范围试算`);
  }
  if (config.xiangliYao) {
    sources.set(1305, 237.63 + (chains(1305) >= 5 ? 222 : 0));
    assume(
      `1305 链式无伤害行，按延奏伤害、${config.xiangliYao.canCrit ? '可' : '不可'}暴击试算，从延奏起算 8 秒，不含结束时点；五链倍率加 222 个百分点`,
    );
  }
  if (config.mortefi && chains(1204) >= 1)
    assume(
      `1204 加强音按声明${config.mortefi === 'shared' ? '共用 0.35 秒间隔，五链优先' : '基础、一链、五链各自间隔 0.35 秒'}，五链仅本批按倍率减半`,
    );
  if (config.zhezhi !== undefined || config.suoming !== undefined)
    assume(
      `召唤按声明延迟首跳（折枝 ${config.zhezhi ?? '未启用'}，锁暝 ${config.suoming ?? '未启用'}），每次有效触发覆盖三跳，重叠共用每秒上限，按最近有效触发目标，折枝五链额外墨鹤不占基础上限`,
    );
  const attacks: CoordinatedAttack[] = [];
  const summons = new Map<number, Summon>();
  const cooldown = new Map<string, number>();
  let front = config.frontId;
  let mortefiEnd = 0;
  let duetEnd = 0;
  let field: { trigger: Trigger; next: number; index: number; targets: string[][] } | undefined;
  let chain: { end: number; ready: number; remaining: number; recipient?: number } | undefined;
  const defeated = config.encore ? new Set<string>() : undefined;
  let previous = 0;
  let roundId = '';
  let stepId = '';
  let beforeStep = false;
  function emit(owner: number, trigger: Trigger, time: number, rule: string, hits = 1, factor = 1) {
    const rate = sources.get(owner);
    const damageId = coordinationRows.get(owner);
    const outro = owner === 1203 ? config.encore : owner === 1305 ? config.xiangliYao : undefined;
    if (rate === undefined || (!damageId && !outro)) return;
    const attack = {
      ...trigger,
      roundId,
      stepId,
      beforeStep,
      characterId: owner,
      seconds: time,
      rule: `${outro ? 'periodic' : 'coordination'}.${rule}@1.0.0`,
      hits,
      ...(outro ? { outro } : { damageId }),
      entryId: `${roundId}::coord-${rule}-${trigger.triggerRoundId}-${trigger.actionId}-${time}${outro ? `-${trigger.enemyId}` : ''}`,
      multiplierPercent: rate * factor,
    };
    attacks.push(attack);
    onAttack(attack);
  }
  function start(owner: number, time: number, delay: number) {
    const crane = owner === 1105;
    summons.set(owner, {
      owner,
      delay,
      end: time + (crane ? 30 : 8),
      remaining: crane ? (chains(owner) >= 2 ? 27 : 21) : 6,
      count: 0,
      ready: time,
      next: time,
      until: time,
    });
  }
  // Flush all queues in time order. Generated entries never re-enter apply().
  function flush(limit: number, inclusive = false) {
    for (;;) {
      let due: Summon | undefined;
      for (const s of summons.values()) {
        if (
          !s.trigger ||
          !s.remaining ||
          s.next >= s.end - eps ||
          s.next >= s.until - eps ||
          (inclusive ? s.next > limit + eps : s.next >= limit - eps)
        )
          continue;
        if (!due || s.next < due.next) due = s;
      }
      if (
        field &&
        (!due || field.next <= due.next) &&
        (inclusive ? field.next <= limit + eps : field.next < limit - eps)
      ) {
        for (const enemyId of field.targets[field.index]) {
          if (!defeated?.has(enemyId)) emit(1203, { ...field.trigger, enemyId }, field.next, 'encore.field');
        }
        field.index++;
        field.next += 1.5;
        if (field.index === field.targets.length) field = undefined;
        continue;
      }
      if (!due?.trigger) break;
      const crane = due.owner === 1105;
      emit(due.owner, due.trigger, due.next, crane ? 'zhezhi.crane' : 'suoming.thunder');
      due.remaining--;
      due.count++;
      if (crane && chains(1105) >= 5 && due.count % 3 === 0) emit(1105, due.trigger, due.next, 'zhezhi.chain5', 1, 1.4);
      due.next += 1;
      if (due.pending) {
        due.trigger = due.pending;
        delete due.pending;
      }
    }
  }
  function advance(round: string, step: string, time: number | undefined, at: string) {
    if (time === undefined || time + eps < previous) {
      error('协同动作需要按顺序声明 atSeconds 和轮次时长', at);
      return;
    }
    if (roundId !== round) {
      roundId = round;
      stepId = step;
      beforeStep = true;
    }
    flush(time);
    stepId = step;
    beforeStep = false;
    previous = time;
  }
  function apply(action: CompactActionTrace, hits: Map<string, PlanHit>, at: string) {
    const time = previous;
    const owner = action.characterId;
    if (action.action === 'switch' || action.action === 'intro') {
      front = owner;
      if (chain && chain.recipient === undefined && owner !== 1305) chain.recipient = owner;
    }
    const outro = owner === 1203 ? config.encore : owner === 1305 ? config.xiangliYao : undefined;
    if (outro && action.action === 'outro' && owner !== front) {
      error('延奏施放者须为当前登场角色', at);
      return;
    }
    let hit: PlanHit | undefined;
    let damagingHit: PlanHit | undefined;
    let special = false;
    for (const id of action.hitIds ?? []) {
      const row = hits.get(id);
      if (!row) continue;
      const damageId = row.multiplier.kind === 'rate_lv' ? row.multiplier.damageId : row.skill.id;
      if (
        sources.has(owner) &&
        ((damageId !== undefined && damageId === coordinationRows.get(owner)) ||
          (outro &&
            (action.action === 'outro' ||
              row.damageType === 7 ||
              row.skill.name === (owner === 1203 ? '热场' : '链式'))) ||
          (owner === 1105 && damageId === '110504102') ||
          (typeof row.triggeredBy?.event === 'string' && row.triggeredBy.event.startsWith('coordination.')))
      ) {
        error('自动协同与手选伤害行重复', at);
        return;
      }
      if (row.formula !== 'direct' || (row.settleRoundId && row.settleRoundId !== roundId)) continue;
      hit ??= row;
      const rate = row.multiplier;
      if (rate.kind === 'manual' ? rate.percent > 0 : rate.kind === 'rate_lv' && rate.values[rate.index] > 0)
        damagingHit ??= row;
      if (
        owner === 1204 &&
        row.multiplier.kind === 'rate_lv' &&
        (damageId === '1204006010' || damageId === '1204006020')
      )
        special = true;
    }
    const enemyId = action.enemyId ?? hit?.enemyId ?? (plan.enemyIds?.length === 1 ? plan.enemyIds[0] : undefined);
    if (action.defeat)
      for (const s of summons.values()) {
        if (s.pending?.enemyId === enemyId) delete s.pending;
        if (s.trigger?.enemyId !== enemyId) continue;
        if (s.pending) {
          s.trigger = s.pending;
          s.next += 1;
          delete s.pending;
        } else delete s.trigger;
      }
    if (action.defeat && enemyId) defeated?.add(enemyId);
    if (owner !== front) return;
    const trigger: Trigger = {
      actionId: action.id,
      actorId: owner,
      enemyId: enemyId ?? '',
      triggerRoundId: roundId,
      ...(hit ? { triggerEntryId: `${roundId}::${hit.id}` } : {}),
    };
    const cast =
      action.cast ??
      (action.action !== 'skill'
        ? 'other'
        : special || action.skill?.type === '共鸣技能'
          ? 'skill'
          : action.skill?.type === '共鸣解放'
            ? 'liberation'
            : hit?.damageType === 0
              ? 'basic'
              : hit?.damageType === 1
                ? 'heavy'
                : 'other');
    if (cast === 'liberation') {
      if (owner === 1204 && config.mortefi) {
        mortefiEnd = time + (chains(owner) >= 4 ? 17 : 10);
      }
      if (owner === 1105 && config.zhezhi !== undefined) start(owner, time, config.zhezhi);
      if (owner === 1312) duetEnd = time + 5;
    }
    if (action.action === 'outro') {
      if (owner === 1203 && config.encore) {
        if (!enemyId || !plan.enemyIds?.includes(enemyId) || defeated?.has(enemyId) || !action.areaTargets) {
          error('1203 地炎需有效中心目标和逐跳 areaTargets，缺失时不推测命中', at);
          return;
        }
        if (field) {
          error('地炎重复施放的叠加顺序未确认', at);
          return;
        }
        field = { trigger, next: time + 1.5, index: 0, targets: action.areaTargets };
        assume(
          `1203 地炎 ${roundId}/${action.id}：第 6 秒${action.areaTargets.length === 4 ? '按声明结算' : '到期顺序未确认，未计入'}`,
        );
      }
      if (owner === 1305 && config.xiangliYao) chain = { end: time + 8, ready: time, remaining: 3 };
      if (owner === 1312 && config.suoming !== undefined && time < duetEnd - eps) {
        start(owner, time, config.suoming);
        duetEnd = 0;
      }
      front = 0;
    }
    if (action.defeat) return;
    function fire(rule: string, count: number, factor = 1) {
      const key = config.mortefi === 'shared' ? 'all' : rule;
      if (time + eps < (cooldown.get(key) ?? 0)) return;
      if (!enemyId) {
        error('加强音需要唯一目标 enemyId', at);
        return;
      }
      cooldown.set(key, time + 0.35);
      emit(1204, trigger, time, `mortefi.${rule}`, count, factor);
    }
    if (config.mortefi) {
      if (special && chains(1204) >= 5) fire('chain5', 4, 0.5);
      if (time < mortefiEnd - eps) {
        if (cast === 'skill' && chains(1204) >= 1) fire('chain1', 2);
        if (hit && (cast === 'basic' || cast === 'heavy')) fire('base', cast === 'basic' ? 1 : 2);
      }
    }
    if (!hit || !enemyId) return;
    if (
      chain &&
      owner === chain.recipient &&
      cast === 'basic' &&
      time < chain.end - eps &&
      time + eps >= chain.ready &&
      chain.remaining > 0
    ) {
      emit(1305, trigger, time, 'xiangli-yao.chain');
      chain.ready = time + 2;
      chain.remaining--;
    }
    // Cranes and thunder marks require damage. A zero-rate hit can still trigger on-hit rules above.
    if (!damagingHit) return;
    if (damagingHit !== hit) trigger.triggerEntryId = `${roundId}::${damagingHit.id}`;
    for (const s of summons.values()) {
      if (!s.remaining || time >= s.end - eps || time + eps < s.ready) continue;
      s.ready = time + 1;
      const first = time + s.delay;
      if (!s.trigger || s.next >= s.until - eps) s.next = Math.max(s.next, first);
      // A delayed refresh cannot redirect an already scheduled earlier tick.
      if (s.next < first - eps) s.pending = trigger;
      else s.trigger = trigger;
      s.until = first + 3;
    }
    flush(time, true);
  }
  return { attacks, advance, apply, flush };
}
