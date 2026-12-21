import type { BattleEvent, BattleOptions, CharacterModel, Modifier, Transfer, UnisonRule } from './model.ts';

export function unisonRules(roster: { model: CharacterModel; options: BattleOptions }[]) {
  const responders = new Map<number, UnisonRule>();
  for (const { model, options } of roster) {
    const rule = model.unison?.({
      sequence: options.sequence ?? 0,
      resonanceMode: options.resonanceMode ?? model.resonanceModes?.[0],
      passives: new Set(options.passives),
    });
    if (rule) responders.set(model.id, rule);
  }
  const rules = [...responders.values()];
  const extra = rules.flatMap(rule => rule.extraSources ?? []);
  const perStack = 0.03 * (1 + rules.reduce((sum, rule) => sum + (rule.bonus ?? 0), 0));
  return { responders, extra, perStack };
}

/** Evaluate a grant for its current beneficiary without changing the stored base value. */
export function resolveUnisonBonus<T extends Pick<Transfer, 'recipientUnison' | 'value'>>(
  effect: T,
  stacks: number,
  includeInactive = false,
): T | undefined {
  if (!effect.recipientUnison) return effect;
  const { perStack, maxStacks } = effect.recipientUnison;
  const value = effect.value + perStack * Math.min(maxStacks, stacks);
  return value || includeInactive ? { ...effect, value } : undefined;
}

export function trackUnison(id: number, rules: ReturnType<typeof unisonRules>) {
  const eligible = rules.responders.has(id);
  const sources = new Set<string>();
  const count = () => Math.min(sources.size, 2 + rules.extra.length);
  function grant(origin: number, response: boolean, events: BattleEvent[]) {
    if (!eligible) return;
    const names = [`同奏增益·${origin}`, ...(response ? rules.extra : [])];
    for (const name of names) {
      sources.add(name);
      events.push({ type: 'state', state: name, active: true, seconds: 30 });
    }
  }
  function clear(events: BattleEvent[]) {
    for (const name of sources) events.push({ type: 'state', state: name, active: false });
    sources.clear();
  }
  function modifier(): Modifier[] {
    return sources.size
      ? [{ source: '同奏增益', stat: 'independentMultiplier', value: 1 + count() * rules.perStack }]
      : [];
  }
  return {
    eligible,
    count,
    grant,
    clear,
    modifier,
    expire: (name: string) => sources.delete(name),
    observe: () => (eligible ? { unisonStacks: count(), unisonSources: [...sources] } : {}),
  };
}
