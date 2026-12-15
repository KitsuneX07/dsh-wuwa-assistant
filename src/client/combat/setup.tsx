import type * as React from 'react';
import { effectUnit, SUPPORTED_EFFECT_KINDS, type PlanEffect } from '../../shared/combat/contracts.ts';
import type { TrialSpec } from '../../shared/combat/service.ts';
import { mechanismAppliesToCharacter, mechanismConditionOf } from '../../shared/combat/mechanics.ts';
import { DAMAGE_TYPES, type DamageType } from '../../shared/combat/units.ts';
import { format, hitName, stepsFor, term, type View } from './model.ts';
type Runtime = typeof React;
const stats = [
  'atkPct',
  'atkFlat',
  'hpPct',
  'hpFlat',
  'defPct',
  'defFlat',
  'critRate',
  'critDmg',
  'allDmg',
  'skillDmg',
  'basicDmg',
  'heavyDmg',
  'liberationDmg',
];
export function createSetup(React: Runtime) {
  function Equipment({ t, member, state, change }: View) {
    const person = state.snapshot.characters.find(c => c.id === member);
    const build = person?.rebuild;
    const [attack, setAttack] = React.useState(build?.weapon?.attack ?? 0);
    const [secondary, setSecondary] = React.useState('critRate'),
      [amount, setAmount] = React.useState(0),
      [passive, setPassive] = React.useState('atkPct'),
      [bonus, setBonus] = React.useState(0);
    const [confirmed, setConfirmed] = React.useState(false);
    const [echoes, setEchoes] = React.useState(() => structuredClone(build?.echoes ?? []));
    if (!build) return <p>{t('cbNoRebuild')}</p>;
    function equip(spec: TrialSpec) {
      change(d => {
        d.trials.push(spec);
      });
    }
    const line = (stat: string, value: number) => ({
      stat,
      amount: value,
      unit: stat.endsWith('Flat') ? ('points' as const) : ('percent' as const),
    });
    return (
      <>
        <details>
          <summary>
            {t('cbWeapon')} · {format(build.weapon?.attack)} {t('cb_atk')}
          </summary>
          <label>
            {t('cbWhite')}
            <input type="number" min="0" value={attack} onChange={e => setAttack(Number(e.target.value))} />
          </label>
          {[false, true].map(isPassive => (
            <label key={String(isPassive)}>
              {t(isPassive ? 'cbPassive' : 'cbSecondary')}
              <select
                className="wuwa-picker"
                value={isPassive ? passive : secondary}
                onChange={e => (isPassive ? setPassive : setSecondary)(e.target.value)}
              >
                {stats.map(s => (
                  <option key={s} value={s}>
                    {term(t, s)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                value={isPassive ? bonus : amount}
                onChange={e => (isPassive ? setBonus : setAmount)(Number(e.target.value))}
              />
            </label>
          ))}
          <label>
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            {t('cbWeaponConfirm')}
          </label>
          <button
            type="button"
            disabled={!confirmed || attack <= 0}
            onClick={() =>
              equip({
                character: member,
                weapon: {
                  id: 0,
                  attack,
                  secondary: amount ? [line(secondary, amount)] : [],
                  passive: {
                    status: bonus ? 'applied' : 'no-effect',
                    contributions: bonus ? [line(passive, bonus)] : [],
                  },
                },
              })
            }
          >
            {t('cbTryWeapon')}
          </button>
        </details>
        <details>
          <summary>
            {t('cbEchoes')} · {echoes.length}
          </summary>
          <p>{t('cbEchoHint')}</p>
          {echoes.map((echo, i) => (
            <details key={`${echo.slot}-${echo.id}`}>
              <summary>
                {t('cbEcho')} {i + 1}
              </summary>
              {echo.contributions.map((part, j) => (
                <label key={`${part.stat}-${part.origin}`}>
                  {term(t, part.stat)} {part.unit === 'percent' ? '%' : ''}
                  <input
                    type="number"
                    value={part.amount}
                    onChange={e => {
                      const next = structuredClone(echoes);
                      next[i].contributions[j].amount = Number(e.target.value);
                      setEchoes(next);
                    }}
                  />
                </label>
              ))}
            </details>
          ))}
          <button
            type="button"
            disabled={!echoes.length}
            onClick={() => equip({ character: member, echoes, sonataTiers: build.sonataTiers })}
          >
            {t('cbTryEcho')}
          </button>
        </details>
      </>
    );
  }
  return function Setup(props: View) {
    const { t, state, draft, change, member, round } = props;
    const { snapshot } = state;
    const c = snapshot.characters.find(item => item.id === member) ?? snapshot.characters[0];
    const m = snapshot.mechanisms;
    const [scope, setScope] = React.useState('global'),
      [kind, setKind] = React.useState<string>('damageBonus'),
      [value, setValue] = React.useState(10),
      [who, setWho] = React.useState(0),
      [filter, setFilter] = React.useState<DamageType | ''>(''),
      [from, setFrom] = React.useState(0),
      [to, setTo] = React.useState(0);
    const { plan } = draft;
    const steps = stepsFor(plan, round);
    const hits = steps.flatMap(s => s.hits);
    const index = plan.rounds.indexOf(round);
    const choices =
      scope === 'range'
        ? plan.rounds.map((a, i) => `${i + 1} · ${a.label ?? ''}`)
        : scope === 'hit'
          ? hits.map(hitName)
          : steps.map(s => s.label || s.hits.map(hitName).join(' / ') || s.note);
    const seen = new Set<string>();
    const seenConditions = new Set<string>();
    const rules = [
      ...new Map(
        [...(state.rules ?? []), ...(m?.definitions ?? [])]
          .filter(d => mechanismAppliesToCharacter(c, d))
          .map(d => [d.id, d]),
      ).values(),
    ];
    function addEffect() {
      const effect: PlanEffect = {
        id: crypto.randomUUID(),
        kind,
        unit: effectUnit(kind),
        value,
        source: { kind: 'manual' },
        characterIds: who ? [who] : undefined,
        damageTypes: filter ? [filter] : undefined,
        scope:
          scope === 'range'
            ? { kind: 'round-interval', fromRoundId: plan.rounds[from].id, toRoundId: plan.rounds[to].id }
            : scope === 'hit'
              ? { kind: 'hits', hitIds: [hits[from].id] }
              : scope === 'step'
                ? { kind: 'step', stepId: steps[from].id }
                : scope === 'interval'
                  ? { kind: 'step-interval', fromStepId: steps[from].id, toStepId: steps[to].id }
                  : { kind: 'global' },
      };
      change(d => {
        if (scope === 'global' || scope === 'range') d.plan.effects.push(effect);
        else {
          const r = d.plan.rounds[index];
          r.effects ??= [];
          r.effects.push(effect);
        }
      });
    }
    return (
      <>
        <h3>
          {c.name} · {t('cbSetup')}
        </h3>
        {c.template && (
          <details>
            <summary>
              {t('cbTemplateBuild')} · {c.template.weaponName} · {c.template.sets.join(' + ')}
            </summary>
            <small>
              Nanoka {c.template.gameVersion} · v{c.template.version} · {t('cbMaxSkills')} · {c.template.weaponName} Lv.
              {c.template.weaponLevel} R{c.template.resonanceLevel}
            </small>
            {c.template.slots.map((slot, i) => (
              <p key={slot.id}>
                {i === 0 ? t('cbLeadEcho') : i + 1} · {slot.name} · C{slot.cost}
              </p>
            ))}
            <b>{t('cbTemplateSubs')}</b>
            {c.template.substats.map(s => (
              <p key={s.stat}>
                {term(t, s.stat)} · {s.count} × {format(s.value)} = {format(s.count * s.value)}
              </p>
            ))}
          </details>
        )}
        <div className="wc-stats">
          {['atk', 'hp', 'def', 'critRate', 'critDmg'].map(k => (
            <span key={k}>
              {term(t, k)} <b>{format(c.build.stats[k])}</b>
            </span>
          ))}
        </div>
        <label>
          {t('cbChain')}
          <select
            className="wuwa-picker"
            value={c.chains ?? 0}
            onChange={e =>
              change(d => {
                d.trials.push({ character: member, chains: Number(e.target.value) });
              })
            }
          >
            {[0, 1, 2, 3, 4, 5, 6].map(n => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <small>{t('cbChainHint')}</small>
        <h3>{t('cbRules')}</h3>
        {!rules.length && <p>{t('cbNoRules')}</p>}
        {rules.map(rule => {
          const instance = m?.instances.find(i => i.definitionId === rule.id && i.characterId === member);
          const mechanism = instance ? state.mechanisms?.find(view => view.id === instance.id) : undefined;
          const condition = instance ? (mechanism?.condition ?? mechanismConditionOf(instance)) : undefined;
          const stale = mechanism?.needsReconfirmation ?? false;
          const confirmed = condition?.status === 'confirmed';
          return (
            <section className="wc-card" key={rule.id}>
              <label>
                <input
                  type="checkbox"
                  disabled={!instance && (rule.verification !== 'verified' || !!rule.unsupported)}
                  checked={!!instance}
                  onChange={() =>
                    change(d => {
                      d.edits.push(
                        instance
                          ? { op: 'remove-mechanism', instanceId: instance.id }
                          : { op: 'add-mechanism', definitionId: rule.id, characterId: member },
                      );
                    })
                  }
                />
                {rule.name} {rule.requiresChain ? ` · ${rule.requiresChain} ${t('cbChain')}` : ''}
              </label>
              {rule.verification !== 'verified' && <small>{term(t, rule.verification)}</small>}
              {instance && condition && (
                <>
                  <div className="wc-row">
                    <small>
                      {t('cbCondition')} · {stale ? t('cbConditionStale') : term(t, condition.status)}
                      {!stale && condition.statement ? ` · ${condition.statement}` : ''}
                    </small>
                    {(!confirmed || stale) && (
                      <button
                        type="button"
                        onClick={() =>
                          change(d => {
                            d.edits.push({
                              op: 'set-condition',
                              instanceId: instance.id,
                              status: 'confirmed',
                              basis: 'player',
                              statement: t(stale ? 'cbPlayerReconfirmedCondition' : 'cbPlayerConfirmedCondition'),
                            });
                          })
                        }
                      >
                        {t(stale ? 'cbReconfirmCondition' : 'cbConfirmCondition')}
                      </button>
                    )}
                  </div>
                  {stale && condition.statement && (
                    <small>
                      {t('cbPreviousConfirmation')} · {condition.statement}
                    </small>
                  )}
                  {(!confirmed || stale) && <small>{stale ? t('cbConditionStaleHint') : t('cbConditionHint')}</small>}
                  {rule.scope.selectedTargets && (
                    <div className="wc-row">
                      <small>{t('cbTargets')}</small>
                      {snapshot.characters.map(c => {
                        const selected = instance.targetCharacterIds ?? [];
                        const checked = selected.includes(c.id);
                        return (
                          <label key={c.id}>
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={checked && selected.length === 1}
                              onChange={e => {
                                const next = e.target.checked
                                  ? [...selected, c.id]
                                  : selected.filter(id => id !== c.id);
                                change(d => {
                                  d.edits.push({
                                    op: 'set-targets',
                                    instanceId: instance.id,
                                    targetCharacterIds: next,
                                  });
                                });
                              }}
                            />
                            {c.name ?? c.id}
                          </label>
                        );
                      })}
                    </div>
                  )}
                  {rule.requiresConditions?.map(key => {
                    if (seenConditions.has(key)) return null;
                    seenConditions.add(key);
                    return (
                      <label key={key}>
                        <input
                          type="checkbox"
                          checked={snapshot.conditions.includes(key)}
                          onChange={e =>
                            change(d =>
                              d.edits.push({
                                op: 'set-conditions',
                                conditions: e.target.checked
                                  ? [...snapshot.conditions, key]
                                  : snapshot.conditions.filter(x => x !== key),
                              }),
                            )
                          }
                        />
                        {term(t, key)}
                      </label>
                    );
                  })}
                  {rule.parameters.map(p => {
                    if (p.source === 'derived' || (p.sharedKey && seen.has(p.sharedKey))) return null;
                    if (p.sharedKey) seen.add(p.sharedKey);
                    const override = round.mechanismOverrides?.find(o => o.instanceId === instance.id)?.parameters?.[
                      p.id
                    ];
                    return (
                      <div key={p.id}>
                        <label>
                          {p.name} ({p.min}–{p.max})
                          <input
                            type="number"
                            min={p.min}
                            max={p.max}
                            step={p.integer ? 1 : 'any'}
                            value={instance.parameters[p.id] ?? p.default}
                            onChange={e => {
                              const n = Number(e.target.value);
                              if (n >= p.min && n <= p.max)
                                change(d =>
                                  d.edits.push({
                                    op: 'set-parameter',
                                    mechanism: rule.name,
                                    character: member,
                                    parameter: p.name,
                                    value: n,
                                  }),
                                );
                            }}
                          />
                        </label>
                        <label>
                          {t('cbOverride')} · {index + 1}
                          <input
                            type="number"
                            min={p.min}
                            max={p.max}
                            value={override ?? ''}
                            placeholder={t('cbInherit')}
                            onChange={e =>
                              change(d => {
                                const r = d.plan.rounds[index];
                                r.mechanismOverrides ??= [];
                                for (const other of m?.instances ?? []) {
                                  const def = m?.definitions.find(a => a.id === other.definitionId);
                                  const param = def?.parameters.find(v =>
                                    p.sharedKey
                                      ? v.sharedKey === p.sharedKey
                                      : other.id === instance.id && v.id === p.id,
                                  );
                                  if (!param || other.characterId !== member) continue;
                                  let o = r.mechanismOverrides.find(v => v.instanceId === other.id);
                                  if (!o) {
                                    o = { instanceId: other.id };
                                    r.mechanismOverrides.push(o);
                                  }
                                  o.parameters ??= {};
                                  if (e.target.value === '') delete o.parameters[param.id];
                                  else o.parameters[param.id] = Number(e.target.value);
                                }
                              })
                            }
                          />
                        </label>
                      </div>
                    );
                  })}
                  {rule.operations.some(op => op.kind === 'damageEffect') && (
                    <details>
                      <summary>
                        {t('cbCoverage')} · {instance.selectedEntryIds?.length ?? t('cbAuto')}
                      </summary>
                      {snapshot.entries.map((entry, i) => (
                        <label key={entry.id}>
                          <input
                            type="checkbox"
                            checked={instance.selectedEntryIds?.includes(entry.id) ?? false}
                            onChange={e =>
                              change(d => {
                                const ids = instance.selectedEntryIds ?? [];
                                d.edits.push({
                                  op: 'select-entries',
                                  instanceId: instance.id,
                                  entryIds: e.target.checked ? [...ids, entry.id] : ids.filter(a => a !== entry.id),
                                });
                              })
                            }
                          />
                          {i + 1} · {entry.skill.name ?? entry.skill.type}
                        </label>
                      ))}
                    </details>
                  )}
                </>
              )}
            </section>
          );
        })}
        <Equipment key={member} {...props} />
        <h3>
          {t('cbEffects')} · {index + 1}
        </h3>
        {[...plan.effects, ...(round.effects ?? [])].map(effect => (
          <div className="wc-row" key={effect.id}>
            <span>
              {effect.label || term(t, effect.kind)} · {term(t, effect.scope.kind)} · {effect.value}
              {term(t, effect.unit)}
            </span>
            <button
              type="button"
              aria-label={t('cbDelete')}
              onClick={() =>
                change(d => {
                  d.plan.effects = d.plan.effects.filter(a => a.id !== effect.id);
                  const r = d.plan.rounds[index];
                  r.effects = r.effects?.filter(a => a.id !== effect.id);
                })
              }
            >
              ×
            </button>
          </div>
        ))}
        <div className="wc-row">
          <select
            className="wuwa-picker"
            aria-label={t('cbEffects')}
            value={kind}
            onChange={e => {
              setKind(e.target.value);
              setValue(effectUnit(e.target.value) === 'percent' ? 10 : 1);
            }}
          >
            {SUPPORTED_EFFECT_KINDS.map(k => (
              <option value={k} key={k}>
                {term(t, k)}
              </option>
            ))}
          </select>
          <label>
            {term(t, effectUnit(kind))}
            <input
              type="number"
              step={effectUnit(kind) === 'layers' ? 1 : 'any'}
              value={value}
              onChange={e => setValue(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="wc-row">
          <select
            className="wuwa-picker"
            aria-label={t('cbOwner')}
            value={who}
            onChange={e => setWho(Number(e.target.value))}
          >
            <option value={0}>{t('cbAll')}</option>
            {snapshot.characters.map(actor => (
              <option key={actor.id} value={actor.id}>
                {actor.name}
              </option>
            ))}
          </select>
          <select
            aria-label={t('cbType')}
            className="wuwa-picker"
            value={filter}
            onChange={e => setFilter(e.target.value as DamageType | '')}
          >
            <option value="">{t('cbTypes')}</option>
            {DAMAGE_TYPES.map(key => (
              <option key={key} value={key}>
                {term(t, key)}
              </option>
            ))}
          </select>
        </div>
        <select
          aria-label={t('cbCoverage')}
          className="wuwa-picker"
          value={scope}
          onChange={e => {
            setScope(e.target.value);
            setFrom(0);
            setTo(0);
          }}
        >
          {['global', 'round', 'range', 'step', 'interval', 'hit'].map(k => (
            <option value={k} key={k}>
              {term(t, k)}
            </option>
          ))}
        </select>
        {scope !== 'global' && scope !== 'round' && (
          <div className="wc-row">
            {(scope === 'range' || scope === 'interval' ? [false, true] : [false]).map(end => (
              <select
                key={String(end)}
                className="wuwa-picker"
                aria-label={t(end ? 'cbEnd' : 'cbStartAt')}
                value={end ? to : from}
                onChange={e => (end ? setTo : setFrom)(Number(e.target.value))}
              >
                {choices.map((a, i) => (
                  <option key={`${i + 1}-${a}`} value={i}>
                    {i + 1} · {a}
                  </option>
                ))}
              </select>
            ))}
          </div>
        )}
        <button
          type="button"
          disabled={
            !value ||
            (effectUnit(kind) === 'layers' && (!Number.isInteger(value) || value < 1)) ||
            (!['global', 'round'].includes(scope) && from >= choices.length) ||
            (['range', 'interval'].includes(scope) && to >= choices.length) ||
            (['range', 'interval'].includes(scope) && from > to)
          }
          onClick={addEffect}
        >
          {t('cbAddEffect')}
        </button>
      </>
    );
  };
}
