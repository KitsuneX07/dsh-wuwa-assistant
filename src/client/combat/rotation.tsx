import type * as React from 'react';
import type { CombatRound, PlanHit, PlanStep } from '../../shared/combat/contracts.ts';
import { damageTypeOf, DAMAGE_TYPE_BY_ID, ELEMENT_ID, ELEMENTS } from '../../shared/combat/units.ts';
import { isCoefficientFormula } from '../../shared/combat/contracts.ts';
import { STATUS_RATES, statusRate, type StatusName } from '../../shared/combat/status.ts';
import { format, hitName, stepsFor, term, type View } from './model.ts';
type Runtime = typeof React;
export function createRotation(React: Runtime) {
  return function Rotation({ t, draft, state, round, change, setRound }: View & { setRound: (i: number) => void }) {
    const { plan } = draft;
    const { rounds } = plan;
    const index = rounds.indexOf(round);
    const [shared, setShared] = React.useState(false),
      [quick, setQuick] = React.useState(true);
    const [owner, setOwner] = React.useState(draft.team[0]),
      [type, setType] = React.useState(4),
      [count, setCount] = React.useState(1),
      [percent, setPercent] = React.useState(100),
      [label, setLabel] = React.useState(''),
      [option, setOption] = React.useState(-1),
      [target, setTarget] = React.useState('');
    const [base, setBase] = React.useState<PlanHit['baseStat']>('atk');
    const [formula, setFormula] = React.useState<'direct' | 'effect' | 'tune'>('direct');
    const [status, setStatus] = React.useState<StatusName | ''>('spectro');
    const [layers, setLayers] = React.useState(1),
      [burst, setBurst] = React.useState(0);
    const [element, setElement] = React.useState(0);
    const rate =
      formula === 'effect' && status
        ? statusRate({ name: status, layers, burstLayers: status === 'electro' ? burst : 0 })
        : undefined;
    const coefficient = isCoefficientFormula(formula);
    const template = plan.templates.find(a => a.id === round.templateId);
    const steps = shared && template ? template.steps : stepsFor(plan, round);
    const choices = state.options?.filter(h => h.ownerId === owner) ?? [];
    const actor = state.snapshot.characters.find(c => c.id === owner) ?? state.snapshot.characters[0];
    const totals = state.report.turns.find(a => a.key === round.id)?.summary;
    function patch(update: (r: CombatRound) => void) {
      change(d => update(d.plan.rounds[index]));
    }
    function edit(update: (list: PlanStep[]) => void) {
      change(d => {
        const r = d.plan.rounds[index];
        const group = d.plan.templates.find(a => a.id === r.templateId);
        if (shared && group) {
          update(group.steps);
          return;
        }
        if (group || r.extraSteps) {
          r.steps = structuredClone(stepsFor(d.plan, r));
          delete r.templateId;
          delete r.overrides;
          delete r.extraSteps;
          if (group?.effects) {
            const effects = structuredClone(group.effects);
            for (const effect of effects) if ('templateId' in effect.scope) delete effect.scope.templateId;
            r.effects = [...effects, ...(r.effects ?? [])];
          }
        }
        r.steps ??= [];
        update(r.steps);
      });
    }
    function add() {
      const id = crypto.randomUUID();
      const picked = choices[option];
      const skillType = term(t, coefficient ? formula : (DAMAGE_TYPE_BY_ID[type] ?? ''));
      const name = rate
        ? `${term(t, status)} · ${layers}${status === 'electro' && burst ? ` + ${burst}` : ''}${term(t, 'layers')}`
        : skillType;
      const hit: PlanHit = picked
        ? { ...picked, id, hits: count }
        : {
            id,
            ownerId: actor.id,
            skill: { name: label.trim() || name, type: skillType },
            formula,
            element: rate?.element ?? (coefficient ? element : ELEMENT_ID[actor.element]),
            damageType: coefficient ? 0 : type,
            baseStat: base,
            multiplier: { kind: 'manual', percent: rate?.multiplierPercent ?? percent },
            hits: count,
            canCrit: !coefficient,
            source: { kind: 'manual' },
          };
      edit(list => {
        const parent = list.find(a => a.id === target);
        if (parent && !quick) parent.hits.push(hit);
        else list.push({ id: crypto.randomUUID(), kind: 'combo', hits: [hit] });
      });
      setLabel('');
    }
    return (
      <>
        <div className="wc-rounds">
          {rounds.map((r, i) => (
            <button
              type="button"
              key={r.id}
              aria-pressed={i === index}
              onClick={() => {
                setRound(i);
                setShared(false);
                setTarget('');
              }}
            >
              {i + 1} · {r.label ?? term(t, r.role)}
            </button>
          ))}
        </div>
        <div className="wc-row">
          <b>{format(totals?.expected)}</b>
          <small>{format(state.report.rotation?.rounds[index]?.dps)} DPS</small>
          <label>
            {t('cbSeconds')}
            <input
              type="number"
              min="0.1"
              step="0.1"
              value={round.durationSeconds ?? ''}
              onChange={e =>
                patch(r => {
                  r.durationSeconds = Number(e.target.value) || undefined;
                  r.durationSource = r.durationSeconds ? 'stated' : undefined;
                })
              }
            />
          </label>
        </div>
        <details>
          <summary>{template ? `${t('cbLinked')} · ${template.label ?? template.id}` : t('cbIndependent')}</summary>
          <input
            aria-label={t('cbRoundName')}
            value={round.label ?? ''}
            placeholder={t('cbRoundName')}
            onChange={e =>
              patch(r => {
                r.label = e.target.value;
              })
            }
          />
          <div className="wc-row">
            <button
              type="button"
              onClick={() => {
                change(d =>
                  d.plan.rounds.splice(index + 1, 0, {
                    id: crypto.randomUUID(),
                    role: 'cycle',
                    templateId: d.plan.templates[0]?.id,
                    durationSeconds: 30,
                    durationSource: 'stated',
                  }),
                );
                setShared(false);
                setRound(index + 1);
              }}
            >
              {t('cbAddRound')}
            </button>
            <button
              type="button"
              disabled={rounds.length < 2}
              onClick={() => {
                if (window.confirm(t('cbRemoveRound'))) {
                  change(d => d.plan.rounds.splice(index, 1));
                  setShared(false);
                  setRound(Math.max(0, index - 1));
                }
              }}
            >
              {t('cbDelete')}
            </button>
          </div>
          {plan.templates.map(group => (
            <button
              key={group.id}
              type="button"
              onClick={() => {
                if (window.confirm(t('cbReplace')))
                  patch(r => {
                    r.templateId = group.id;
                    delete r.steps;
                    delete r.overrides;
                    delete r.extraSteps;
                  });
              }}
            >
              {t('cbReuse')} · {group.label ?? group.id}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              const name = window.prompt(t('cbTemplateName'));
              if (!name?.trim()) return;
              change(d =>
                d.plan.templates.push({ id: crypto.randomUUID(), label: name, steps: structuredClone(steps) }),
              );
            }}
          >
            {t('cbAsTemplate')}
          </button>
        </details>
        {template && (
          <label>
            <input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} />
            {t('cbTemplate')} · {rounds.flatMap((r, i) => (r.templateId === template.id ? [i + 1] : [])).join(' / ')}
          </label>
        )}
        {shared && template && <p className="wc-warning">{t('cbSharedHint')}</p>}
        <div className="wc-row">
          <button type="button" aria-pressed={quick} onClick={() => setQuick(true)}>
            {t('cbQuick')}
          </button>
          <button type="button" aria-pressed={!quick} onClick={() => setQuick(false)}>
            {t('cbSteps')}
          </button>
        </div>
        {steps.map((step, i) => (
          <section key={step.id} className="wc-card" hidden={quick && !step.hits.length}>
            {!quick && (
              <>
                <div className="wc-row">
                  <b>{i + 1}</b>
                  <input
                    aria-label={t('cbStep')}
                    value={step.label ?? ''}
                    placeholder={t('cbStep')}
                    onChange={e =>
                      edit(a => {
                        a[i].label = e.target.value;
                      })
                    }
                  />
                  <button
                    type="button"
                    disabled={!i}
                    aria-label={t('cbUp')}
                    onClick={() =>
                      edit(a => {
                        a.splice(i - 1, 0, ...a.splice(i, 1));
                      })
                    }
                  >
                    ↑
                  </button>
                  <button type="button" aria-label={t('cbDelete')} onClick={() => edit(a => a.splice(i, 1))}>
                    ×
                  </button>
                </div>
                <input
                  aria-label={t('cbNote')}
                  value={step.note ?? ''}
                  placeholder={t('cbNote')}
                  onChange={e =>
                    edit(a => {
                      a[i].note = e.target.value;
                    })
                  }
                />
              </>
            )}
            {step.hits.map((hit, j) => {
              const update = (mutate: (h: PlanHit) => void) => edit(a => mutate(a[i].hits[j]));
              const result = state.report.entries.find(item => item.entryId === `${round.id}::${hit.id}`);
              return (
                <div key={hit.id} className="wc-hit">
                  <div className="wc-row">
                    <div>
                      <small>
                        {state.snapshot.characters.find(c => c.id === hit.ownerId)?.name} ·{' '}
                        {format(result?.total?.expected)}
                      </small>
                      <b>{hitName(hit)}</b>
                    </div>
                    <label>
                      ×
                      <input
                        type="number"
                        min="1"
                        step="1"
                        aria-label={t('cbHits')}
                        value={hit.hits}
                        onChange={e =>
                          update(h => {
                            h.hits = Number(e.target.value);
                          })
                        }
                      />
                    </label>
                    <button
                      type="button"
                      aria-label={t('cbDelete')}
                      onClick={() =>
                        edit(a => {
                          a[i].hits.splice(j, 1);
                          if (!a[i].hits.length && !a[i].note && !a[i].label) a.splice(i, 1);
                        })
                      }
                    >
                      ×
                    </button>
                  </div>
                  <details>
                    <summary>
                      {t('cbRate')} {format(result?.multiplierPercent)}% · {term(t, damageTypeOf(hit) ?? '?')}
                    </summary>
                    {hit.multiplier.kind === 'manual' && (
                      <label>
                        {t('cbRate')} %
                        <input
                          type="number"
                          min="0"
                          value={hit.multiplier.percent}
                          onChange={e =>
                            update(h => {
                              h.multiplier = { kind: 'manual', percent: Number(e.target.value) };
                            })
                          }
                        />
                      </label>
                    )}
                    <label>
                      <input
                        type="checkbox"
                        checked={hit.canCrit}
                        onChange={e =>
                          update(h => {
                            h.canCrit = e.target.checked;
                          })
                        }
                      />
                      {t('cbCanCrit')}
                    </label>
                    <label>
                      {t('cbWindow')}
                      <select
                        className="wuwa-picker"
                        value={hit.inWindow === undefined ? '' : String(hit.inWindow)}
                        onChange={e =>
                          update(h => {
                            h.inWindow = e.target.value === '' ? undefined : e.target.value === 'true';
                          })
                        }
                      >
                        <option value="">{t('cbAuto')}</option>
                        <option value="true">{t('cbInside')}</option>
                        <option value="false">{t('cbOutside')}</option>
                      </select>
                    </label>
                    <label>
                      {t('cbTrigger')}
                      <select
                        className="wuwa-picker"
                        value={hit.triggeredBy?.hitId ?? ''}
                        onChange={e =>
                          update(h => {
                            const id = e.target.value;
                            if (!isCoefficientFormula(h.formula)) h.formula = id ? 'triggered' : 'direct';
                            h.triggeredBy = id ? { hitId: id } : undefined;
                            if (!id) delete h.settleRoundId;
                          })
                        }
                      >
                        <option value="">{t('cbDirect')}</option>
                        {steps
                          .flatMap(s => s.hits)
                          .filter(h => h.id !== hit.id)
                          .map(h => (
                            <option key={h.id} value={h.id}>
                              {hitName(h)}
                            </option>
                          ))}
                      </select>
                    </label>
                    {hit.triggeredBy && (
                      <label>
                        {t('cbSettle')}
                        <select
                          className="wuwa-picker"
                          value={hit.settleRoundId ?? round.id}
                          onChange={e =>
                            update(h => {
                              h.settleRoundId = e.target.value === round.id ? undefined : e.target.value;
                            })
                          }
                        >
                          {rounds.map((r, k) => (
                            <option key={r.id} value={r.id}>
                              {k + 1} · {r.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={hit.hits < 2}
                      onClick={() =>
                        edit(a => {
                          const h = a[i].hits[j];
                          h.hits--;
                          a[i].hits.splice(j + 1, 0, { ...h, id: crypto.randomUUID(), hits: 1 });
                        })
                      }
                    >
                      {t('cbSplit')}
                    </button>
                  </details>
                </div>
              );
            })}
          </section>
        ))}
        <section className="wc-card">
          <h3>{t('cbAddHit')}</h3>
          {!quick && (
            <select
              aria-label={t('cbStep')}
              className="wuwa-picker"
              value={target}
              onChange={e => setTarget(e.target.value)}
            >
              <option value="">{t('cbNewStep')}</option>
              {steps.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {i + 1} · {s.label || s.note || s.hits.map(hitName).join(' / ')}
                </option>
              ))}
            </select>
          )}
          <div className="wc-row">
            <select
              className="wuwa-picker"
              aria-label={t('cbOwner')}
              value={owner}
              onChange={e => {
                setOwner(Number(e.target.value));
                setOption(-1);
              }}
            >
              {state.snapshot.characters.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <label>
              {t('cbHits')}
              <input type="number" min="1" value={count} onChange={e => setCount(Number(e.target.value))} />
            </label>
          </div>
          <select
            aria-label={t('cbSkill')}
            className="wuwa-picker"
            value={option}
            onChange={e => setOption(Number(e.target.value))}
          >
            <option value={-1}>{t('cbManual')}</option>
            {choices.map((h, i) => (
              <option key={h.id} value={i}>
                {hitName(h)} · {term(t, DAMAGE_TYPE_BY_ID[h.damageType] ?? '?')}{' '}
                {h.multiplier.kind === 'rate_lv' ? `${h.multiplier.values[h.multiplier.index] / 100}%` : ''}
              </option>
            ))}
          </select>
          {!choices[option] && (
            <>
              <input
                placeholder={t('cbSkill')}
                aria-label={t('cbSkill')}
                value={label}
                onChange={e => setLabel(e.target.value)}
              />
              <label>
                {t('cbFormula')}
                <select
                  className="wuwa-picker"
                  value={formula}
                  onChange={e => {
                    const f = e.target.value as typeof formula;
                    setFormula(f);
                    setPercent(f === 'tune' ? 1600 : 100);
                    setElement(f === 'tune' ? 0 : ELEMENT_ID[actor.element]);
                  }}
                >
                  <option value="direct">{t('cbDirect')}</option>
                  <option value="effect">{term(t, 'effect')}</option>
                  <option value="tune">{term(t, 'tune')}</option>
                </select>
              </label>
              {formula === 'effect' && (
                <>
                  <label>
                    {t('cbStatus')}
                    <select
                      className="wuwa-picker"
                      value={status}
                      onChange={e => {
                        setStatus(e.target.value as StatusName | '');
                        setLayers(1);
                        setBurst(0);
                      }}
                    >
                      {Object.keys(STATUS_RATES).map(key => (
                        <option key={key} value={key}>
                          {term(t, key)}
                        </option>
                      ))}
                      <option value="">{t('cbManual')}</option>
                    </select>
                  </label>
                  {status && (
                    <div className="wc-row">
                      <label>
                        {term(t, 'layers')}
                        <input
                          type="number"
                          min={1}
                          max={STATUS_RATES[status].rates.length}
                          value={layers}
                          onChange={e => setLayers(Number(e.target.value))}
                        />
                      </label>
                      {status === 'electro' && (
                        <label>
                          {t('cbBurstLayers')}
                          <input
                            type="number"
                            min={0}
                            max={STATUS_RATES.electro.rates.length}
                            value={burst}
                            onChange={e => setBurst(Number(e.target.value))}
                          />
                        </label>
                      )}
                    </div>
                  )}
                </>
              )}
              <div className="wc-row">
                {coefficient ? (
                  (formula === 'tune' || !status) && (
                    <label>
                      {t('cbElement')}
                      <select
                        className="wuwa-picker"
                        value={element}
                        onChange={e => setElement(Number(e.target.value))}
                      >
                        {formula === 'tune' && <option value={0}>{term(t, 'physical')}</option>}
                        {ELEMENTS.map(key => (
                          <option key={key} value={ELEMENT_ID[key]}>
                            {term(t, key)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )
                ) : (
                  <>
                    <select
                      className="wuwa-picker"
                      aria-label={t('cbType')}
                      value={type}
                      onChange={e => setType(Number(e.target.value))}
                    >
                      {Object.entries(DAMAGE_TYPE_BY_ID).map(([n, key]) => (
                        <option key={n} value={n}>
                          {term(t, key ?? '')}
                        </option>
                      ))}
                    </select>
                    <select
                      className="wuwa-picker"
                      aria-label={t('cbBase')}
                      value={base}
                      onChange={e => setBase(e.target.value as PlanHit['baseStat'])}
                    >
                      {['atk', 'hp', 'def'].map(k => (
                        <option key={k} value={k}>
                          {term(t, k)}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <label>
                  {t('cbRate')} %
                  <input
                    type="number"
                    min="0"
                    disabled={formula === 'effect' && !!status}
                    value={formula === 'effect' && status ? (rate?.multiplierPercent ?? '') : percent}
                    onChange={e => setPercent(Number(e.target.value))}
                  />
                </label>
              </div>
            </>
          )}
          <button
            type="button"
            disabled={
              !Number.isInteger(count) ||
              count < 1 ||
              (!choices[option] && (formula === 'effect' && status ? !rate : percent <= 0))
            }
            onClick={add}
          >
            {t('cbAddHit')}
          </button>
          {!quick && (
            <button
              type="button"
              onClick={() => edit(a => a.push({ id: crypto.randomUUID(), kind: 'note', hits: [] }))}
            >
              {t('cbNewNote')}
            </button>
          )}
          {index === 0 && steps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm(t('cbRepeatConfirm')))
                  change(d => {
                    const group = d.plan.templates[0];
                    if (group) group.steps = structuredClone(steps);
                    for (const r of d.plan.rounds.slice(1)) {
                      if (r.role === 'cycle' && group) {
                        r.templateId = group.id;
                        delete r.steps;
                      } else {
                        delete r.templateId;
                        r.steps = structuredClone(steps);
                      }
                      delete r.overrides;
                      delete r.extraSteps;
                    }
                  });
              }}
            >
              {t('cbRepeat')}
            </button>
          )}
        </section>
      </>
    );
  };
}
