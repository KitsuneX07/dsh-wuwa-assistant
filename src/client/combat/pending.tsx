import type * as React from 'react';
import type {
  MechanismCombinationConflict,
  MechanismCombinationItem,
  MechanismCombinationPreview,
  MechanismGainPreview,
  PendingMechanismGap,
  PendingMechanismView,
  PendingScopeEntry,
} from '../../shared/combat/service.ts';
import { isTextKey, type Translate } from '../locales.ts';
import { fill, format, issueDetail, signed, term } from './model.ts';

type Runtime = typeof React;
const VISIBLE_LIMIT = 2;

export interface PendingAssumptionState {
  instanceId: string;
  parameters: Record<string, number>;
  selectedEntryIds: string[];
  selectable: boolean;
}

interface Props {
  t: Translate;
  pending: PendingMechanismView[];
  baseline: number | null;
  assumptions: PendingAssumptionState[];
  preview?: MechanismGainPreview;
  combination?: MechanismCombinationPreview;
  loading: boolean;
  disabled?: boolean;
  onAssumptions: (next: PendingAssumptionState[]) => void;
  onApply: (
    items: PendingMechanismView[],
    assumptions: PendingAssumptionState[],
    mode: 'confirmed' | 'assumed' | 'unknown',
  ) => void;
}

interface RoundGroup {
  id: string;
  index: number;
  label: string;
  entries: PendingScopeEntry[];
}

interface MoveGroup {
  key: string;
  label: string;
  stepIndex?: number;
  hasMove: boolean;
  entries: PendingScopeEntry[];
}

function unitLabel(t: Translate, unit: string) {
  const key = `cb_${unit}`;
  return isTextKey(key) ? t(key) : unit;
}

function parameterStep(integer: boolean, unit: string) {
  return integer || unit === 'count' ? 1 : 'any';
}

function roundGroups(entries: PendingScopeEntry[]): RoundGroup[] {
  const groups: RoundGroup[] = [];
  for (const entry of entries) {
    let group = groups.find(item => item.id === entry.roundId);
    if (!group) {
      group = {
        id: entry.roundId,
        index: entry.roundIndex,
        label: entry.roundLabel ?? entry.roundId,
        entries: [],
      };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

function moveGroups(entries: PendingScopeEntry[]): MoveGroup[] {
  const groups: MoveGroup[] = [];
  for (const entry of entries) {
    let group = groups.find(item => item.key === entry.key);
    if (!group) {
      group = {
        key: entry.key,
        label: entry.moveLabel,
        ...(entry.stepIndex === undefined ? {} : { stepIndex: entry.stepIndex }),
        hasMove: entry.move !== undefined,
        entries: [],
      };
      groups.push(group);
    }
    group.entries.push(entry);
  }
  return groups;
}

function uniqueTexts(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const text = item.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function reasonLabel(t: Translate, reason?: string) {
  if (!reason) return term(t, 'not-comparable');
  const key = `cb_${reason}`;
  return isTextKey(key) ? t(key) : reason;
}

function pendingGapText(t: Translate, gap: PendingMechanismGap, name: string) {
  if (gap.kind === 'parameter') {
    return fill(t('cbPendingMissingParam'), {
      name: gap.parameterName ?? '',
      min: gap.min ?? '',
      max: gap.max ?? '',
    });
  }
  if (gap.kind === 'range') {
    return fill(t('cbPendingInvalidParam'), {
      name: gap.parameterName ?? '',
      min: gap.min ?? '',
      max: gap.max ?? '',
    });
  }
  if (gap.kind === 'selection') return t('cbPendingMissingSelection');
  if (gap.kind === 'verification') return fill(t('cbPendingCandidateBlocked'), { name });
  if (gap.kind === 'unsupported') return `${t('cbPendingUnsupported')} · ${gap.detail}`;
  if (gap.kind === 'chain') {
    return fill(t('cbPendingMissingChain'), { chain: gap.chain ?? '', current: gap.currentChain ?? '' });
  }
  if (gap.kind === 'state') {
    return fill(t('cbPendingMissingState'), { condition: term(t, gap.conditionId ?? '') || (gap.conditionId ?? '') });
  }
  return gap.detail;
}

function conflictText(t: Translate, conflict: MechanismCombinationConflict) {
  if (conflict.kind === 'duplicate') return t('cbCombinationConflictDuplicate');
  if (conflict.kind === 'shared-key') {
    return fill(t('cbCombinationConflictSharedKey'), { detail: conflict.detail });
  }
  if (conflict.kind === 'dependency') {
    return fill(t('cbCombinationConflictDependency'), { detail: conflict.detail });
  }
  if (conflict.kind === 'range') return fill(t('cbCombinationConflictRange'), { detail: conflict.detail });
  return fill(t('cbCombinationConflictConflict'), { detail: conflict.detail });
}

function previewGapText(t: Translate, gap: MechanismGainPreview['gaps'][number], name: string) {
  if (gap.code === 'mechanism-entry-selection') return t('cbPendingMissingSelection');
  if (gap.code === 'mechanism-range') return fill(t('cbPendingParamRange'), { name });
  if (gap.code === 'mechanism-candidate') return fill(t('cbPendingCandidateBlocked'), { name });
  if (gap.code === 'mechanism-unsupported') return `${t('cbPendingUnsupported')} · ${gap.detail}`;
  if (gap.code === 'condition-unmet') return gap.detail;
  if (gap.code.startsWith('mechanism-')) return gap.detail;
  return issueDetail(t, { code: gap.code, path: gap.path ?? '', detail: gap.detail });
}

export function createPendingBuffs(React: Runtime) {
  function TriCheckbox({
    checked,
    indeterminate,
    label,
    disabled,
    onChange,
  }: {
    checked: boolean;
    indeterminate: boolean;
    label: string;
    disabled?: boolean;
    onChange: (next: boolean) => void;
  }) {
    const ref = React.useRef<HTMLInputElement>(null);
    React.useEffect(() => {
      if (ref.current) ref.current.indeterminate = indeterminate;
    }, [indeterminate]);
    return (
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        aria-label={label}
        aria-checked={indeterminate ? 'mixed' : checked}
        disabled={disabled}
        onChange={event => onChange(event.target.checked)}
      />
    );
  }

  function PendingItem({
    t,
    item,
    active,
    assumption,
    preview,
    comboItem,
    multi,
    loading,
    disabled,
    open,
    onOpen,
    onToggle,
    onUpdate,
    onApply,
  }: {
    t: Translate;
    item: PendingMechanismView;
    active: boolean;
    assumption?: PendingAssumptionState;
    preview?: MechanismGainPreview;
    comboItem?: MechanismCombinationItem;
    multi: boolean;
    loading: boolean;
    disabled?: boolean;
    open: boolean;
    onOpen: (next: boolean) => void;
    onToggle: (next: boolean) => void;
    onUpdate: (next: PendingAssumptionState, parameterId?: string) => void;
    onApply: Props['onApply'];
  }) {
    const selected =
      active && assumption && item.selectable ? new Set(assumption.selectedEntryIds) : new Set(item.coveredEntryIds);
    const selectedCount = selected.size;
    const selectedHits = item.entries
      .filter(entry => selected.has(entry.entryId))
      .reduce((sum, entry) => sum + entry.hits, 0);
    const gaps = item.gaps;
    const liveSelectionOk = (() => {
      if (!active || !assumption || !item.selectable) return true;
      const ids = assumption.selectedEntryIds;
      if (ids.length === 0 || ids.some(id => !item.scopeEntryIds.includes(id))) return false;
      if (item.entrySelection === 'single-when-ambiguous' && item.scopeEntryIds.length > 1) return ids.length === 1;
      return true;
    })();
    const paramsOk =
      !active ||
      !assumption ||
      item.parameters.every(parameter => {
        if (parameter.source !== 'player') return true;
        const value = assumption.parameters[parameter.id] ?? parameter.current;
        return (
          Number.isFinite(value) &&
          value >= parameter.min &&
          value <= parameter.max &&
          (!parameter.integer || Number.isInteger(value))
        );
      });
    const blocking = gaps.some(gap => ['verification', 'unsupported', 'chain', 'state', 'range'].includes(gap.kind));
    const previewBlocked = Boolean(
      preview?.gaps.some(gap =>
        ['mechanism-range', 'mechanism-entry-selection', 'mechanism-candidate', 'mechanism-unsupported'].includes(
          gap.code,
        ),
      ),
    );
    const canApply = !blocking && liveSelectionOk && paramsOk && !previewBlocked;
    const canStart =
      item.verification === 'verified' &&
      !gaps.some(gap => ['verification', 'unsupported', 'chain', 'state'].includes(gap.kind));

    function start() {
      if (!canStart) return;
      onToggle(true);
    }

    function updateParameter(id: string, value: number) {
      if (!assumption || !active) return;
      onUpdate(
        {
          ...assumption,
          parameters: { ...assumption.parameters, [id]: value },
        },
        id,
      );
    }

    function setSelection(ids: string[]) {
      if (!assumption || !active) return;
      const wanted = new Set(ids);
      onUpdate({
        ...assumption,
        selectedEntryIds: item.scopeEntryIds.filter(id => wanted.has(id)),
      });
    }

    function toggleEntries(entryIds: string[], next: boolean) {
      if (!assumption || !active) return;
      const wanted = new Set(assumption.selectedEntryIds);
      for (const id of entryIds) {
        if (next) wanted.add(id);
        else wanted.delete(id);
      }
      setSelection([...wanted]);
    }

    const coverageSummary = fill(t('cbPendingCoverageSummary'), {
      entries: selectedCount,
      hits: selectedHits,
      rounds: new Set(item.entries.filter(entry => selected.has(entry.entryId)).map(entry => entry.roundId)).size,
    });
    const rounds = roundGroups(item.entries);
    const conditionStatement = item.condition.statement?.trim() ?? '';
    const conditionBasis = (() => {
      if (!conditionStatement || item.condition.status === 'unknown') return t('cbPendingBasisNone');
      if (item.condition.status === 'assumed') {
        if (item.condition.basis === 'player') return t('cbPendingBasisPlayerAssumed');
        if (item.condition.basis === 'agent') return t('cbPendingBasisAgent');
        return t('cbPendingBasisNone');
      }
      if (item.condition.basis === 'player') return t('cbPendingBasisPlayer');
      if (item.condition.basis === 'agent') return t('cbPendingBasisAgent');
      return t('cbPendingBasisNone');
    })();
    const baselineGapTexts = gaps
      .filter(gap => {
        if (!active) return true;
        if (gap.kind === 'selection' && liveSelectionOk) return false;
        if ((gap.kind === 'parameter' || gap.kind === 'range') && paramsOk) return false;
        return true;
      })
      .map(gap => pendingGapText(t, gap, item.name));
    const gapTexts = uniqueTexts([
      ...baselineGapTexts,
      ...(active && preview ? preview.gaps.map(gap => previewGapText(t, gap, item.name)) : []),
      ...(active && assumption && item.selectable && assumption.selectedEntryIds.length === 0
        ? [t('cbPendingMissingSelection')]
        : []),
    ]);

    return (
      <details
        className={`wc-pending-item${active ? ' wc-pending-active' : ''}`}
        open={open}
        onToggle={event => {
          if (event.target === event.currentTarget) onOpen(event.currentTarget.open);
        }}
      >
        <summary>
          <span className="wc-pending-title">
            <input
              type="checkbox"
              checked={active}
              disabled={disabled || !canStart}
              aria-label={`${t('cbCombinationSelect')} ${item.name}`}
              onClick={event => {
                event.stopPropagation();
                event.preventDefault();
                onToggle(!active);
              }}
              onChange={() => {}}
            />
            <b>
              {item.characterName ? `${item.characterName} · ` : ''}
              {item.name}
            </b>
            <small className={`wc-pending-status wc-status-${item.status}`}>{term(t, item.status)}</small>
            {item.verification !== 'verified' && (
              <small className={`wc-pending-status wc-status-${item.verification}`}>{term(t, item.verification)}</small>
            )}
          </span>
          <small>
            {item.estimate
              ? item.estimate.comparable && item.estimate.delta !== null
                ? fill(t('cbPendingEstimateLine'), {
                    delta: signed(item.estimate.delta),
                    percent: item.estimate.percent === null ? '—' : `${format(item.estimate.percent)}%`,
                  })
                : `${term(t, 'not-comparable')}${item.estimate.reason ? ` · ${reasonLabel(t, item.estimate.reason)}` : ''}`
              : gaps.length > 0
                ? pendingGapText(t, gaps[0] as PendingMechanismGap, item.name)
                : t('cbPendingNoEstimate')}
          </small>
          <small>
            {t('cbPendingCoverage')} · {coverageSummary}
            {item.coverage.share === null ? '' : ` · ${format(item.coverage.share)}%`}
          </small>
        </summary>
        <div className="wc-pending-body">
          <small>
            {t('cbPendingTrigger')} · {conditionStatement || t('cbPendingNoStatement')}
            {' · '}
            {t('cbPendingBasis')} {conditionBasis}
          </small>
          {item.status === 'stale' && (
            <>
              {item.condition.statement && (
                <small>
                  {t('cbPreviousConfirmation')} · {item.condition.statement}
                </small>
              )}
              <small>{t('cbConditionStaleHint')}</small>
              {item.changes.map(change => (
                <small key={`${change.field}-${change.label}`}>
                  {change.label} · {change.before} → {change.after}
                </small>
              ))}
            </>
          )}
          <details>
            <summary>{t('cbPendingEvidence')}</summary>
            <p title={item.evidence.quote}>{item.evidenceReadable || item.evidence.quote}</p>
            <small>
              {item.evidence.refs.join(' · ')} · Nanoka {item.evidence.version}/{item.evidence.lang}
            </small>
            <small>
              {t('cbPendingSource')} · {item.source.kind}
              {item.source.ref ? ` · ${item.source.ref}` : ''}
            </small>
            {item.assumptions.map(assumptionText => (
              <small key={assumptionText}>{assumptionText}</small>
            ))}
          </details>
          {item.parameters.length > 0 && (
            <div className="wc-pending-block">
              <small>{t('cbPendingParameters')}</small>
              {item.parameters.map(parameter => {
                const value =
                  (active && assumption ? assumption.parameters[parameter.id] : undefined) ?? parameter.current;
                if (parameter.source === 'derived') {
                  const display = `${formatted(parameter.current)}${unitLabel(t, parameter.unit)}`;
                  return (
                    <small key={parameter.id}>
                      {parameter.name} · {display} · {t('cbPendingDerived')}
                    </small>
                  );
                }
                if (!active || !assumption) {
                  return (
                    <small key={parameter.id}>
                      {parameter.name} · {value}
                      {unitLabel(t, parameter.unit)} · {parameter.min}–{parameter.max}
                      {parameter.configured ? '' : ` · ${t('cbPendingUnconfigured')}`}
                      {item.parameters.length === 1 && item.estimate && item.estimate.comparable
                        ? ` · ${fill(t('cbPendingEstimateLine'), {
                            delta: signed(item.estimate.delta),
                            percent: item.estimate.percent === null ? '—' : `${format(item.estimate.percent)}%`,
                          })}`
                        : ''}
                    </small>
                  );
                }
                const step = parameterStep(parameter.integer, parameter.unit);
                return (
                  <div className="wc-pending-param" key={parameter.id}>
                    <label>
                      <span>
                        {parameter.name}{' '}
                        <small>
                          {parameter.min}–{parameter.max}
                          {unitLabel(t, parameter.unit)}
                          {parameter.description ? ` · ${parameter.description}` : ''}
                        </small>
                      </span>
                      <input
                        type="number"
                        min={parameter.min}
                        max={parameter.max}
                        step={step}
                        value={value}
                        disabled={disabled}
                        aria-label={parameter.name}
                        onChange={event => {
                          if (event.target.value === '') return;
                          const next = Number(event.target.value);
                          if (!Number.isFinite(next) || next < parameter.min || next > parameter.max) return;
                          if (parameter.integer && !Number.isInteger(next)) return;
                          updateParameter(parameter.id, next);
                        }}
                      />
                    </label>
                    <input
                      type="range"
                      min={parameter.min}
                      max={parameter.max}
                      step={step}
                      value={value}
                      disabled={disabled}
                      aria-label={`${parameter.name} ${t('cbPendingSlider')}`}
                      onChange={event => updateParameter(parameter.id, Number(event.target.value))}
                    />
                  </div>
                );
              })}
            </div>
          )}
          {item.selectable && item.entries.length > 0 && (
            <div className="wc-pending-block">
              <small>
                {t('cbPendingCoverage')} · {coverageSummary}
              </small>
              {active && assumption ? (
                <>
                  <div className="wc-row">
                    <button type="button" disabled={disabled} onClick={() => setSelection([...item.scopeEntryIds])}>
                      {t('cbPendingSelectAll')}
                    </button>
                    <button type="button" disabled={disabled} onClick={() => setSelection([])}>
                      {t('cbPendingSelectNone')}
                    </button>
                  </div>
                  {rounds.map(round => {
                    const roundIds = round.entries.map(entry => entry.entryId);
                    const roundSelected = roundIds.filter(id => selected.has(id)).length;
                    const moves = moveGroups(round.entries);
                    return (
                      <div className="wc-pending-round" key={round.id}>
                        <div className="wc-pending-check">
                          <TriCheckbox
                            checked={roundSelected === roundIds.length}
                            indeterminate={roundSelected > 0 && roundSelected < roundIds.length}
                            label={`${t('cbPendingRound')} ${round.index} ${round.label}`}
                            disabled={disabled}
                            onChange={next => toggleEntries(roundIds, next)}
                          />
                          <b>
                            {t('cbPendingRound')} {round.index} · {round.label}
                          </b>
                        </div>
                        {moves.map(move => {
                          const moveIds = move.entries.map(entry => entry.entryId);
                          const moveSelected = moveIds.filter(id => selected.has(id)).length;
                          const moveTitle =
                            !move.hasMove && move.stepIndex !== undefined
                              ? `${t('cbPendingStep')} ${move.stepIndex} · ${move.label}`
                              : move.label;
                          return (
                            <div className="wc-pending-move" key={move.key}>
                              <div className="wc-pending-check">
                                <TriCheckbox
                                  checked={moveSelected === moveIds.length}
                                  indeterminate={moveSelected > 0 && moveSelected < moveIds.length}
                                  label={`${t('cbPendingMove')} ${moveTitle}`}
                                  disabled={disabled}
                                  onChange={next => toggleEntries(moveIds, next)}
                                />
                                <b>{moveTitle}</b>
                              </div>
                              {move.entries.map(entry => (
                                <label key={entry.entryId} className="wc-pending-segment">
                                  <input
                                    type="checkbox"
                                    checked={selected.has(entry.entryId)}
                                    disabled={disabled}
                                    onChange={event => toggleEntries([entry.entryId], event.currentTarget.checked)}
                                  />
                                  <span>
                                    {t('cbPendingSegment')} {entry.segment}/{entry.segments}
                                    {entry.segmentLabel ? ` · ${entry.segmentLabel}` : ''}
                                    <small>
                                      ×{entry.hits}
                                      {entry.multiplierPercent === undefined
                                        ? ''
                                        : ` · ${format(entry.multiplierPercent)}%`}
                                      {entry.damageId ? ` · ${entry.damageId}` : ''}
                                      {active ? '' : entry.covered ? ` · ${t('cbActive')}` : ''}
                                    </small>
                                  </span>
                                </label>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </>
              ) : (
                <div className="wc-pending-coverage">
                  {item.coverage.rounds.map(round => (
                    <small key={round.id}>
                      {t('cbPendingRound')} {round.index} · {round.label ?? round.id} · {round.entries}{' '}
                      {t('cbPendingEntries')} · {round.hits} {t('cbHits')}
                    </small>
                  ))}
                  {item.coverage.moves.map(move => {
                    const labels = uniqueTexts(move.segments.map(segment => segment.label));
                    return (
                      <small key={move.key}>
                        {move.label}
                        {labels.length > 0 ? ` · ${labels.join(' / ')}` : ` · ${move.entries} ${t('cbPendingEntries')}`}
                      </small>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          {gapTexts.length > 0 && (
            <div className="wc-pending-gaps">
              {gapTexts.map(text => (
                <p className="wc-warning" key={text}>
                  {text}
                </p>
              ))}
            </div>
          )}
          {active && assumption && (
            <div className="wc-pending-preview">
              <div className="wc-row">
                <b>{t('cbPendingPreview')}</b>
                {!multi && (
                  <button type="button" disabled={disabled} onClick={() => onToggle(false)}>
                    {t('cbPendingCancel')}
                  </button>
                )}
              </div>
              {multi ? (
                <>
                  {loading && !comboItem && <small role="status">{t('loading')}</small>}
                  {comboItem && (
                    <>
                      <small>
                        {comboItem.solo.comparable
                          ? fill(t('cbCombinationSoloLine'), {
                              delta: signed(comboItem.solo.delta),
                              percent: comboItem.solo.percent === null ? '—' : `${format(comboItem.solo.percent)}%`,
                            })
                          : `${t('cbCombinationSolo')} · ${reasonLabel(t, comboItem.solo.reason)}`}
                      </small>
                      <small>
                        {comboItem.marginal.comparable
                          ? fill(t('cbCombinationMarginalLine'), {
                              delta: signed(comboItem.marginal.delta),
                              percent:
                                comboItem.marginal.percent === null ? '—' : `${format(comboItem.marginal.percent)}%`,
                            })
                          : `${t('cbCombinationMarginal')} · ${reasonLabel(t, comboItem.marginal.reason)}`}
                      </small>
                    </>
                  )}
                </>
              ) : (
                <>
                  {loading && !preview && <small role="status">{t('loading')}</small>}
                  {preview && (
                    <>
                      <div className="wc-row">
                        <span>{t('cbPendingBaseline')}</span>
                        <b>{format(preview.baseline.windowExpected ?? preview.baseline.expected)}</b>
                      </div>
                      <div className="wc-row">
                        <span>{t('cbPendingTrial')}</span>
                        <b>{preview.trial ? format(preview.trial.windowExpected ?? preview.trial.expected) : '—'}</b>
                      </div>
                      {preview.comparable ? (
                        <div className="wc-row">
                          <span>{t('cbPendingDelta')}</span>
                          <b>
                            {signed(preview.delta)} ({preview.percent === null ? '—' : `${format(preview.percent)}%`})
                          </b>
                        </div>
                      ) : (
                        <p className="wc-warning">
                          {t('cbPendingIncomparable')} · {reasonLabel(t, preview.reason)}
                        </p>
                      )}
                      {preview.affectedEntries.length > 0 && (
                        <small>
                          {t('cbPendingAffected')} · {preview.affectedEntries.length} {t('cbPendingEntries')}
                        </small>
                      )}
                    </>
                  )}
                  {!loading && !preview && <small>{t('cbPendingPreviewHint')}</small>}
                  {loading && preview && <small role="status">{t('loading')}</small>}
                  <div className="wc-row">
                    <button
                      type="button"
                      className="wc-primary"
                      disabled={disabled || !canApply}
                      onClick={() => onApply([item], [assumption], 'confirmed')}
                    >
                      {t('cbPendingConfirm')}
                    </button>
                    <button
                      type="button"
                      disabled={disabled || !canApply}
                      onClick={() => onApply([item], [assumption], 'assumed')}
                    >
                      {t('cbPendingKeepAssumed')}
                    </button>
                    <button type="button" disabled={disabled} onClick={() => onApply([item], [assumption], 'unknown')}>
                      {t('cbPendingKeepUnknown')}
                    </button>
                  </div>
                  {!canApply && <small>{t('cbPendingCannotConfirm')}</small>}
                </>
              )}
            </div>
          )}
          {!active && (
            <div className="wc-row">
              <button type="button" disabled={disabled || !canStart} onClick={start}>
                {t('cbPendingStartPreview')}
              </button>
              {!canStart && <small>{fill(t('cbPendingCandidateBlocked'), { name: item.name })}</small>}
            </div>
          )}
        </div>
      </details>
    );
  }

  function formatted(value: number) {
    return Number.isFinite(value) ? String(value) : '—';
  }

  function selectable(item: PendingMechanismView): boolean {
    return (
      item.verification === 'verified' &&
      !item.gaps.some(gap => ['verification', 'unsupported', 'chain', 'state'].includes(gap.kind))
    );
  }

  return function PendingBuffs({
    t,
    pending,
    baseline,
    assumptions,
    preview,
    combination,
    loading,
    disabled,
    onAssumptions,
    onApply,
  }: Props) {
    const [openIds, setOpenIds] = React.useState<Set<string>>(() => new Set());
    if (pending.length === 0) return null;
    const visible = pending.slice(0, VISIBLE_LIMIT);
    const rest = pending.slice(VISIBLE_LIMIT);
    const previewTrial = preview ? (preview.trial.windowExpected ?? preview.trial.expected) : null;
    const multi = assumptions.length > 1;
    const selectedItems = assumptions
      .map(entry => pending.find(item => item.instanceId === entry.instanceId))
      .filter((item): item is PendingMechanismView => item !== undefined);
    function toggle(id: string, next: boolean) {
      setOpenIds(current => {
        const copy = new Set(current);
        if (next) copy.add(id);
        else copy.delete(id);
        return copy;
      });
    }
    function stateFor(item: PendingMechanismView, base: PendingAssumptionState[]): PendingAssumptionState {
      const parameters: Record<string, number> = {};
      for (const parameter of item.parameters) parameters[parameter.id] = parameter.current;
      for (const parameter of item.parameters) {
        if (parameter.source !== 'player' || parameter.sharedKey === undefined) continue;
        for (const other of pending) {
          if (other.instanceId === item.instanceId) continue;
          const otherState = base.find(entry => entry.instanceId === other.instanceId);
          if (!otherState) continue;
          const shared = other.parameters.find(candidate => candidate.sharedKey === parameter.sharedKey);
          if (!shared) continue;
          const value = otherState.parameters[shared.id];
          if (typeof value === 'number') parameters[parameter.id] = value;
        }
      }
      const selectedEntryIds = item.selectable
        ? item.selectedEntryIds.length > 0
          ? [...item.selectedEntryIds]
          : item.selectionRequired
            ? []
            : [...item.scopeEntryIds]
        : [];
      return {
        instanceId: item.instanceId,
        parameters,
        selectedEntryIds,
        selectable: item.selectable,
      };
    }
    function addItem(item: PendingMechanismView) {
      if (!selectable(item)) return;
      if (assumptions.some(entry => entry.instanceId === item.instanceId)) return;
      const next = [...assumptions, stateFor(item, assumptions)];
      onAssumptions(next);
    }
    function removeItem(instanceId: string) {
      onAssumptions(assumptions.filter(entry => entry.instanceId !== instanceId));
    }
    function toggleItem(item: PendingMechanismView, next: boolean) {
      if (next) addItem(item);
      else removeItem(item.instanceId);
    }
    function selectAll() {
      const next = [...assumptions];
      for (const item of pending) {
        if (!selectable(item)) continue;
        if (next.some(entry => entry.instanceId === item.instanceId)) continue;
        next.push(stateFor(item, next));
      }
      onAssumptions(next);
    }
    function updateAssumption(next: PendingAssumptionState, parameterId?: string) {
      const item = pending.find(entry => entry.instanceId === next.instanceId);
      let list = assumptions.map(entry => (entry.instanceId === next.instanceId ? next : entry));
      if (item && parameterId !== undefined) {
        const parameter = item.parameters.find(entry => entry.id === parameterId);
        if (parameter?.sharedKey !== undefined) {
          const value = next.parameters[parameterId];
          list = list.map(entry => {
            if (entry.instanceId === next.instanceId) return entry;
            const other = pending.find(candidate => candidate.instanceId === entry.instanceId);
            const shared = other?.parameters.find(candidate => candidate.sharedKey === parameter.sharedKey);
            if (!shared) return entry;
            return { ...entry, parameters: { ...entry.parameters, [shared.id]: value } };
          });
        }
      }
      onAssumptions(list);
    }
    function renderItem(item: PendingMechanismView) {
      const active = assumptions.some(entry => entry.instanceId === item.instanceId);
      const assumption = active ? assumptions.find(entry => entry.instanceId === item.instanceId) : undefined;
      const comboItem = combination?.items.find(entry => entry.instanceId === item.instanceId);
      return (
        <PendingItem
          key={item.instanceId}
          t={t}
          item={item}
          active={active}
          assumption={assumption}
          preview={active && !multi ? preview : undefined}
          comboItem={multi ? comboItem : undefined}
          multi={multi}
          loading={loading}
          disabled={disabled}
          open={openIds.has(item.instanceId)}
          onOpen={next => toggle(item.instanceId, next)}
          onToggle={next => toggleItem(item, next)}
          onUpdate={updateAssumption}
          onApply={onApply}
        />
      );
    }
    const combo = multi ? combination : undefined;
    const comboReady =
      combo?.comparable === true &&
      !combo.conflicts.some(item => item.blocking) &&
      combo.items.length === assumptions.length;
    const conflictTexts = uniqueTexts(combo ? combo.conflicts.map(item => conflictText(t, item)) : []);
    const comboGapTexts = uniqueTexts(
      combo ? combo.gaps.map(gap => previewGapText(t, gap, selectedItems[0]?.name ?? '')) : [],
    );
    return (
      <section className="wc-card wc-pending">
        <div className="wc-pending-head">
          <h3>
            {t('cbPendingTitle')} <small>{fill(t('cbPendingCount'), { count: pending.length })}</small>
          </h3>
          <small>
            {t('cbPendingBaseline')} {format(baseline)}
          </small>
          {preview?.comparable && (
            <small>
              {t('cbPendingAssumedTotal')} {format(previewTrial)} · Δ {signed(preview.delta)} (
              {preview.percent === null ? '—' : `${format(preview.percent)}%`})
            </small>
          )}
          <div className="wc-row">
            <small>{fill(t('cbCombinationSelected'), { count: assumptions.length })}</small>
            <button type="button" disabled={disabled} onClick={selectAll}>
              {t('cbCombinationSelectAll')}
            </button>
            <button type="button" disabled={disabled || assumptions.length === 0} onClick={() => onAssumptions([])}>
              {t('cbCombinationClear')}
            </button>
          </div>
        </div>
        {multi && (
          <div className="wc-card wc-pending-combo">
            <div className="wc-row">
              <b>{t('cbCombinationTitle')}</b>
              <button type="button" disabled={disabled} onClick={() => onAssumptions([])}>
                {t('cbPendingCancel')}
              </button>
            </div>
            {!combo && loading && <small role="status">{t('loading')}</small>}
            {combo && (
              <>
                <div className="wc-row">
                  <span>{t('cbPendingBaseline')}</span>
                  <b>{format(combo.baseline.windowExpected ?? combo.baseline.expected)}</b>
                </div>
                <div className="wc-row">
                  <span>{t('cbCombinationTrial')}</span>
                  <b>{format(combo.trial.windowExpected ?? combo.trial.expected)}</b>
                </div>
                {combo.comparable ? (
                  <div className="wc-row">
                    <span>{t('cbCombinationDelta')}</span>
                    <b>
                      {signed(combo.delta)} ({combo.percent === null ? '—' : `${format(combo.percent)}%`})
                    </b>
                  </div>
                ) : (
                  <p className="wc-warning">
                    {t('cbPendingIncomparable')} · {reasonLabel(t, combo.reason)}
                  </p>
                )}
                {combo.items.map(item => (
                  <div className="wc-pending-combo-item" key={item.instanceId}>
                    <b>{item.name}</b>
                    <small>
                      {item.solo.comparable
                        ? fill(t('cbCombinationSoloLine'), {
                            delta: signed(item.solo.delta),
                            percent: item.solo.percent === null ? '—' : `${format(item.solo.percent)}%`,
                          })
                        : `${t('cbCombinationSolo')} · ${reasonLabel(t, item.solo.reason)}`}
                    </small>
                    <small>
                      {item.marginal.comparable
                        ? fill(t('cbCombinationMarginalLine'), {
                            delta: signed(item.marginal.delta),
                            percent: item.marginal.percent === null ? '—' : `${format(item.marginal.percent)}%`,
                          })
                        : `${t('cbCombinationMarginal')} · ${reasonLabel(t, item.marginal.reason)}`}
                    </small>
                  </div>
                ))}
                {conflictTexts.map(text => (
                  <p className="wc-warning" key={text}>
                    {text}
                  </p>
                ))}
                {comboGapTexts.map(text => (
                  <p className="wc-warning" key={text}>
                    {text}
                  </p>
                ))}
                {combo.comparable && combo.affectedEntries.length > 0 && (
                  <small>
                    {t('cbPendingAffected')} · {combo.affectedEntries.length} {t('cbPendingEntries')}
                  </small>
                )}
                <div className="wc-row">
                  <button
                    type="button"
                    className="wc-primary"
                    disabled={disabled || loading || !comboReady}
                    onClick={() => onApply(selectedItems, assumptions, 'confirmed')}
                  >
                    {fill(t('cbCombinationConfirm'), { count: assumptions.length })}
                  </button>
                </div>
                {!comboReady && <small>{t('cbCombinationBlocked')}</small>}
                {loading && <small role="status">{t('loading')}</small>}
              </>
            )}
          </div>
        )}
        <div className="wc-pending-list">{visible.map(renderItem)}</div>
        {rest.length > 0 && (
          <details className="wc-pending-rest">
            <summary>{fill(t('cbPendingMore'), { count: rest.length })}</summary>
            <div className="wc-pending-list">{rest.map(renderItem)}</div>
          </details>
        )}
      </section>
    );
  };
}
