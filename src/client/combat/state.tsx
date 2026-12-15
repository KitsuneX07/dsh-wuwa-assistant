import type * as React from 'react';
import type { CombatCharacter, PlanStepState } from '../../shared/combat/contracts.ts';
import {
  setPlanStepState,
  type PlanStateReport,
  type SkillStateRow,
  type StepStateSuggestion,
} from '../../shared/combat/state.ts';
import { fill, format, issueDetail, term, type View } from './model.ts';
type Runtime = typeof React;

function resourceLabel(t: View['t'], resource: string) {
  if (resource === 'energy') return t('cbStateEnergy');
  if (resource === 'concerto') return t('cbStateConcerto');
  return resource;
}

function resourceText(t: View['t'], resources?: Record<string, number>) {
  if (!resources || Object.keys(resources).length === 0) return '';
  return Object.entries(resources)
    .map(([name, value]) => `${resourceLabel(t, name)} ${format(value)}`)
    .join(' · ');
}

function stateText(t: View['t'], state: PlanStepState) {
  const parts: string[] = [];
  if (state.atSeconds !== undefined) parts.push(`${t('cbStateAt')} ${format(state.atSeconds)}s`);
  if (state.spend) parts.push(`${t('cbStateSpend')}: ${resourceText(t, state.spend)}`);
  if (state.gain) parts.push(`${t('cbStateGain')}: ${resourceText(t, state.gain)}`);
  if (state.teamGain) parts.push(`${t('cbStateTeamGain')}: ${resourceText(t, state.teamGain)}`);
  if (state.cooldowns?.length) {
    parts.push(
      `${t('cbStateCooldown')}: ${state.cooldowns.map(item => `${item.key} ${format(item.seconds)}s`).join(' · ')}`,
    );
  }
  if (state.triggers?.length) parts.push(`${t('cbStateTriggers')}: ${state.triggers.join(', ')}`);
  return parts.join(' · ');
}

function rowSummary(row: SkillStateRow) {
  const suffix = row.unit === 'seconds' ? 's' : '';
  return `${row.skillName}${row.label && row.label !== row.skillName ? ` · ${row.label}` : ''} ${format(row.value)}${suffix}`;
}

export function createLoopState(React: Runtime) {
  function StateIssues({ t, report }: { t: View['t']; report: PlanStateReport }) {
    if (report.issues.length === 0) return <small>{t('cbStateOk')}</small>;
    return (
      <details open={!report.ok}>
        <summary>
          {report.ok ? t('cbStateAssumptions') : fill(t('cbStateGap'), { count: report.issues.length })} ·{' '}
          {report.issues.length}
        </summary>
        {[...new Set(report.issues.map(item => `${item.path} · ${issueDetail(t, item)}`))].map(text => (
          <p key={text} className={report.ok ? undefined : 'wc-warning'}>
            {text}
          </p>
        ))}
      </details>
    );
  }

  function StateSummary({
    t,
    report,
    characters,
  }: {
    t: View['t'];
    report: PlanStateReport;
    characters: CombatCharacter[];
  }) {
    const nameOf = (id: number) => characters.find(character => character.id === id)?.name ?? String(id);
    return (
      <div className="wc-state-list">
        <StateIssues t={t} report={report} />
        <small>
          {t('cbStateRoundTimes')} ·{' '}
          {report.rounds
            .map(round => `${round.roundId} ${format(round.startSeconds)}–${format(round.endSeconds)}s`)
            .join(' · ') || '—'}
        </small>
        {report.characters.map(character => (
          <div key={character.characterId} className="wc-state-char">
            <b>{nameOf(character.characterId)}</b>
            <small>
              {t('cbStateResources')} ·{' '}
              {character.resources.length > 0
                ? character.resources
                    .map(
                      resource =>
                        `${resourceLabel(t, resource.resource)} ${format(resource.value)}${
                          resource.max === undefined ? '' : `/${format(resource.max)}`
                        }`,
                    )
                    .join(' · ')
                : t('cbStateNoResources')}
            </small>
            {character.cooldowns.length > 0 && (
              <small>
                {t('cbStateCooldowns')} ·{' '}
                {character.cooldowns
                  .map(cooldown => {
                    if (cooldown.remainingSeconds !== undefined)
                      return `${cooldown.key} ${fill(t('cbStateRemaining'), { seconds: format(cooldown.remainingSeconds) })}`;
                    if (cooldown.readyAt !== undefined)
                      return `${cooldown.key} ${fill(t('cbStateReadyAt'), { seconds: format(cooldown.readyAt) })}`;
                    return `${cooldown.key} ${t('cbStateTimingUnknown')}`;
                  })
                  .join(' · ')}
              </small>
            )}
          </div>
        ))}
      </div>
    );
  }

  return function LoopState({ t, draft, state, change }: View) {
    const [skipped, setSkipped] = React.useState<Record<string, boolean>>({});
    const suggestions = state.stepStateSuggestions?.suggestions ?? [];
    const warnings = state.stepStateSuggestions?.warnings ?? [];
    const current = state.state;
    const suggested = state.suggestedState;
    const timeline = state.timeline;
    const characters = state.snapshot.characters;
    const selected = suggestions.filter(suggestion => skipped[`${suggestion.roundId}::${suggestion.stepId}`] !== true);
    const roundLabel = (roundId: string) => {
      const index = draft.plan.rounds.findIndex(round => round.id === roundId);
      const round = draft.plan.rounds[index];
      return `${index + 1} · ${round?.label ?? (round?.role ? term(t, round.role) : roundId)}`;
    };
    const stepLabel = (roundId: string, stepId: string) => {
      const round = draft.plan.rounds.find(item => item.id === roundId);
      if (!round) return stepId;
      const template = draft.plan.templates.find(item => item.id === round.templateId);
      const steps = template?.steps ?? round.steps ?? [];
      const step = steps.find(item => item.id === stepId) ?? round.extraSteps?.find(item => item.id === stepId);
      return step?.label ?? step?.hits[0]?.label ?? step?.hits[0]?.skill.name ?? stepId;
    };
    const characterName = (id: number) => characters.find(character => character.id === id)?.name ?? String(id);
    const initialFor = (characterId: number) =>
      draft.plan.state?.initialResources?.find(entry => entry.characterId === characterId)?.resources ?? {};
    const limitFor = (resource: string) => draft.plan.state?.limits?.find(entry => entry.resource === resource)?.max;
    const updateStateModel = (edit: (model: NonNullable<typeof draft.plan.state>) => void) => {
      change(d => {
        const model = structuredClone(d.plan.state ?? {});
        edit(model);
        removeEmptyState(model);
        if (Object.keys(model).length > 0) d.plan.state = model;
        else delete d.plan.state;
      });
    };
    const setInitial = (characterId: number, resource: string, raw: string) => {
      const value = raw.trim() === '' ? undefined : Number(raw);
      if (value !== undefined && (!Number.isFinite(value) || value < 0)) return;
      updateStateModel(model => {
        const list = [...(model.initialResources ?? [])];
        let entry = list.find(item => item.characterId === characterId);
        if (!entry) {
          entry = { characterId, resources: {} };
          list.push(entry);
        }
        if (value === undefined) delete entry.resources[resource];
        else entry.resources[resource] = value;
        model.initialResources = list.filter(item => Object.keys(item.resources).length > 0);
        if (model.initialResources.length === 0) delete model.initialResources;
      });
    };
    const setLimit = (resource: string, raw: string) => {
      const value = raw.trim() === '' ? undefined : Number(raw);
      if (value !== undefined && (!Number.isFinite(value) || value < 0)) return;
      updateStateModel(model => {
        const list = [...(model.limits ?? [])].filter(item => item.resource !== resource);
        if (value !== undefined) list.push({ resource, max: value });
        if (list.length > 0) model.limits = list;
        else delete model.limits;
      });
    };
    const applySelected = () => {
      if (selected.length === 0) return;
      change(d => {
        for (const suggestion of selected) {
          const changed = setPlanStepState(d.plan, suggestion.roundId, suggestion.stepId, suggestion.state);
          if (changed.ok) d.plan = changed.plan;
        }
      });
      setSkipped({});
    };
    return (
      <>
        <details open>
          <summary>{t('cbStateInitial')}</summary>
          {characters.map(character => (
            <div key={character.id} className="wc-row">
              <b>{character.name ?? character.id}</b>
              <label>
                {t('cbStateEnergy')}
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label={`${character.name ?? character.id} ${t('cbStateEnergy')}`}
                  value={initialFor(character.id).energy ?? ''}
                  onChange={event => setInitial(character.id, 'energy', event.target.value)}
                />
              </label>
              <label>
                {t('cbStateConcerto')}
                <input
                  type="number"
                  min="0"
                  step="1"
                  aria-label={`${character.name ?? character.id} ${t('cbStateConcerto')}`}
                  value={initialFor(character.id).concerto ?? ''}
                  onChange={event => setInitial(character.id, 'concerto', event.target.value)}
                />
              </label>
            </div>
          ))}
          <div className="wc-row">
            <label>
              {t('cbStateEnergy')} {t('cbStateMax')}
              <input
                type="number"
                min="0"
                step="1"
                aria-label={`${t('cbStateEnergy')} ${t('cbStateMax')}`}
                value={limitFor('energy') ?? ''}
                onChange={event => setLimit('energy', event.target.value)}
              />
            </label>
            <label>
              {t('cbStateConcerto')} {t('cbStateMax')}
              <input
                type="number"
                min="0"
                step="1"
                aria-label={`${t('cbStateConcerto')} ${t('cbStateMax')}`}
                value={limitFor('concerto') ?? ''}
                onChange={event => setLimit('concerto', event.target.value)}
              />
            </label>
          </div>
        </details>
        {current && (
          <section className="wc-card">
            <h3>{t('cbStateCurrent')}</h3>
            <StateSummary t={t} report={current} characters={characters} />
          </section>
        )}
        {suggestions.length === 0 && (
          <section className="wc-card">
            <h3>{t('cbStateSuggestions')}</h3>
            <small>{t('cbStateNoSuggestions')}</small>
            {warnings.length > 0 && (
              <details>
                <summary>
                  {t('cbStateWarnings')} · {warnings.length}
                </summary>
                {warnings.map(warning => (
                  <p key={warning}>{warning}</p>
                ))}
              </details>
            )}
          </section>
        )}
        {suggestions.length > 0 && suggested && (
          <>
            <section className="wc-card">
              <h3>{t('cbStateSuggested')}</h3>
              <small>{t('cbStateSuggestedHint')}</small>
              <StateSummary t={t} report={suggested} characters={characters} />
            </section>
            <section className="wc-card">
              <h3>{t('cbStateSuggestions')}</h3>
              {warnings.length > 0 && (
                <details>
                  <summary>
                    {t('cbStateWarnings')} · {warnings.length}
                  </summary>
                  {warnings.map(warning => (
                    <p key={warning}>{warning}</p>
                  ))}
                </details>
              )}
              <div className="wc-state-list">
                {suggestions.map((suggestion: StepStateSuggestion) => {
                  const key = `${suggestion.roundId}::${suggestion.stepId}`;
                  const checked = skipped[key] !== true;
                  return (
                    <label key={key} className="wc-state-suggestion">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={event => setSkipped(old => ({ ...old, [key]: !event.target.checked }))}
                      />
                      <span>
                        <b>
                          {roundLabel(suggestion.roundId)} · {stepLabel(suggestion.roundId, suggestion.stepId)} ·{' '}
                          {characterName(suggestion.characterId)}
                        </b>
                        <small>{stateText(t, suggestion.state)}</small>
                        <small>{suggestion.matchedRows.map(rowSummary).join(' · ')}</small>
                        {suggestion.warnings.map(warning => (
                          <small key={warning} className="wc-warning">
                            {warning}
                          </small>
                        ))}
                      </span>
                    </label>
                  );
                })}
              </div>
              <button type="button" className="wc-primary" disabled={selected.length === 0} onClick={applySelected}>
                {t('cbStateApply')} ({selected.length})
              </button>
            </section>
          </>
        )}
        <section className="wc-card">
          <h3>{t('cbStateTimeline')}</h3>
          {!timeline || timeline.entries.length === 0 ? (
            <small>{t('cbStateNoTimeline')}</small>
          ) : (
            <div className="wc-state-list">
              {timeline.entries.map(entry => (
                <details key={entry.instanceId}>
                  <summary>
                    {entry.name} · {entry.trigger ?? '—'} · {format(entry.durationSeconds)}s
                  </summary>
                  <small>
                    {t('cbStateCoveredSteps')} ·{' '}
                    {entry.coveredSteps.map(step => step.hitIds.join(', ') || step.stepId).join(' · ') || '—'}
                  </small>
                  {entry.coveredEntryIds && (
                    <small>
                      {t('cbStateCoveredEntries')} {entry.coveredEntryIds.length} · {t('cbStateUncoveredEntries')}{' '}
                      {entry.uncoveredEntryIds?.length ?? 0}
                    </small>
                  )}
                </details>
              ))}
              {timeline.issues.length > 0 && (
                <details>
                  <summary>
                    {t('cbStateIssues')} · {timeline.issues.length}
                  </summary>
                  {timeline.issues.map((issue, index) => (
                    <p key={`${issue.path}-${index}`}>{issueDetail(t, issue)}</p>
                  ))}
                </details>
              )}
            </div>
          )}
        </section>
      </>
    );
  };
}

function removeEmptyState(model: NonNullable<View['draft']['plan']['state']>) {
  if (model.assumptions?.length === 0) delete model.assumptions;
}
