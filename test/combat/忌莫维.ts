import {
  createTeam,
  prepareTemplate,
  settleCharacterDamage,
  type Input,
  type SwapMode,
  type TeamStep,
} from '../../src/combat/index.ts';

const J = 1404,
  M = 1204,
  V = 1503,
  ids = [J, M, V];
const cooldowns: Record<number, Record<string, number>> = {
  [J]: { resonanceSkill: 7, liberation: 16 },
  [M]: { resonanceSkill: 14, liberation: 20 },
  [V]: { resonanceSkill: 12, liberation: 25 },
};
type Timer = { id: number; kind: 'ready' | 'expire'; name: string; at: number };

// BV1NxNBzmEvW. Approximate axis timestamps, independent of the engine.
// Use the same scheduled critical triggers for Empyrean Anthem in both comparisons.
// Damage itself uses critical expectation for every hit.
export function replay({ timed = true, anthem = true, expireWeapon = true } = {}) {
  const team = createTeam(ids.map(character => ({ character })));
  const timers = new Map<string, Timer>();
  const trace: TeamStep[] = [];
  let now = 0;

  function schedule(id: number, kind: Timer['kind'], name: string, seconds?: number, offsetMs = 0) {
    if (seconds !== undefined)
      timers.set([id, kind, name].join('/'), { id, kind, name, at: now + offsetMs / 1000 + seconds });
  }
  function capture() {
    const added = team.traceSince(trace.length);
    trace.push(...added);
    for (const { character: id, events } of added)
      for (const e of events) {
        if (e.type === 'cooldown') {
          if (e.active) schedule(id, 'ready', e.group, e.seconds ?? cooldowns[id][e.group], e.offsetMs);
          else timers.delete([id, 'ready', e.group].join('/'));
        }
        if (e.type === 'state' && e.active) schedule(id, 'expire', e.state, e.seconds, e.offsetMs);
        if (e.type === 'buff' || e.type === 'equipment' || e.type === 'debuff')
          schedule(id, 'expire', e.source, e.seconds, e.offsetMs);
      }
  }
  function advance(t: number) {
    if (t < now - 1e-6) throw new Error('axis_order');
    for (const [key, x] of [...timers].sort((a, b) => a[1].at - b[1].at)) {
      if (x.at > t + 1e-7) break;
      timers.delete(key);
      now = x.at;
      // A swap or a consumed state may have ended an effect before its scheduled expiry.
      const r = x.kind === 'ready' ? team.ready(x.id, x.name) : team.expire(x.id, x.name);
      if (r.ok) capture();
    }
    now = t;
  }
  function check(r: ReturnType<typeof team.act | typeof team.swap>) {
    if (!r.ok) throw new Error(JSON.stringify({ now, active: team.active, reason: r.reason }));
    capture();
  }
  function act(t: number, input: Input, crit = false) {
    advance(t);
    check(team.act({ type: 'input', input, coordinatedCrit: crit }));
  }
  function swap(t: number, id: number, mode: SwapMode = 'normal') {
    advance(t);
    check(team.swap(id, mode));
    if (expireWeapon && mode === 'intro')
      for (const effect of team.observe(id).received)
        if (effect.source === '停驻之烟') schedule(id, 'expire', effect.source, effect.seconds);
  }
  function echo(t: number, id: number) {
    const echo = prepareTemplate(id)?.equipment.echo;
    if (!echo) throw new Error('missing_echo');
    advance(t);
    check(team.act({ type: 'execute', action: echo.source }));
    schedule(id, 'ready', echo.source, echo.recharge);
  }
  function skill(t: number) {
    act(t, 'resonanceSkill');
  }
  function optionalSkill(t: number) {
    advance(t);
    const state = team.observe(M);
    if (!state.actions[state.inputs.resonanceSkill]) skill(t);
  }
  function air(t: number) {
    act(t, 'jump');
    act(t + 0.18, 'basicAttack');
    act(t + 0.5, 'basicAttack');
    act(t + 0.64, 'land');
  }
  function basics(t: number, n: number, spacing = 0.32, crit = false) {
    for (let k = 0; k < n; k++) act(t + k * spacing, 'basicAttack', crit);
  }
  function burst(t: number) {
    swap(t, J, 'intro');
    act(t + 0.3, 'liberation', anthem);
    skill(t + 0.95);
    // 8 × 1033 ms with 22 ms between segments fits before the final skill at 9.55 s.
    for (let i = 0; i < 8; i++) {
      advance(t + 1.1 + i * 1.055);
      check(
        team.act({
          type: 'input',
          input: 'basicAttack',
          coordinatedCrit: anthem && i % 3 === 0,
          ...(timed ? { coordinatedGapMs: i === 0 ? 150 : 22 } : { hitOffsetsMs: Array(8).fill(0) }),
        }),
      );
    }
    skill(t + 9.55);
  }
  const shots: number[] = [];
  function count(start: number) {
    shots.push(
      trace
        .slice(start)
        .flatMap(s => s.events)
        .filter(e => e.type === 'hit' && e.damageId === 1204020010).length,
    );
  }
  // Opening empty A enters combat. No damage.
  swap(0.2, M);
  swap(1.15, V);
  basics(1.45, 3);
  skill(2.55);
  echo(3, V);
  act(3.5, 'liberation');
  swap(4, M);
  swap(4.8, J);
  skill(4.9);
  echo(5.2, J);
  swap(5.9, V);
  air(6.1);
  swap(7.1, M, 'intro');
  skill(7.3);
  skill(7.7);
  act(8.1, 'liberation');
  basics(8.5, 2, 0.4, anthem);
  act(9.13, 'dodge');
  basics(9.35, 2, 0.4, anthem);
  burst(12); // launch adjusted to give J 7s skill cooldown
  count(0);
  for (let round = 2; round <= 5; round++) {
    const start = trace.length,
      t = 22.5 + 24 * (round - 2);
    // One normal heavy attack after the previous liberation.
    act(t, 'heavyAttack');
    swap(t + 0.55, M, 'intro');

    skill(t + 0.65);
    optionalSkill(t + 1.05);
    swap(t + 1.6, V);
    basics(t + 1.85, 3);
    skill(t + 3.0);
    echo(t + 3.45, V);
    if (round % 2 === 1) act(t + 3.85, 'liberation');
    swap(t + 4.35, M);
    swap(t + 5.2, J);
    skill(t + 6.1);
    echo(t + 6.25, J);
    swap(t + 6.5, V);
    if (round % 2 === 0) basics(t + 6.8, 3);
    air(t + 8);
    swap(t + 9.0, M, 'intro');
    skill(t + 9.2);
    optionalSkill(t + 9.65);
    echo(t + 10, M);
    act(t + 10.45, 'liberation');
    burst(t + 13.5);
    count(start);
  }
  const totals = ids.map(id => {
    const events = trace
      .filter(s => s.character === id)
      .map(s =>
        s.events.map(e => {
          if (e.type === 'hit' && e.critical) {
            const { critical, ...hit } = e;
            return hit;
          }
          return e;
        }),
      );
    const damage = settleCharacterDamage(id, events);
    if (damage.totalExpected === null) throw new Error(JSON.stringify(damage.unresolved));
    return damage.totalExpected;
  });
  return { shots, totals, dps: totals.reduce((a, b) => a + b, 0) / 120, last: now };
}
