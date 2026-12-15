import type * as React from 'react';
import { planAssumptions } from '../../shared/combat/plan.ts';
import type { CombatDraft, EditorRequest, EditorState, Library } from '../../shared/combat/editor.ts';
import type { MechanismAssumptionInput, PendingMechanismView } from '../../shared/combat/service.ts';
import type { ConnectionStore } from '../connection.ts';
import { portraitUrl, type PortraitIndexStore } from '../portrait-index.ts';
import { cachedImage } from '../image-cache.ts';
import type { PaneProps } from '../pane.tsx';
import { CHARACTERS_TAB_KIND } from '../characters.ts';
import { fill, format, issueDetail, issueText, pages, request, startDraft, term } from './model.ts';
import { createRotation } from './rotation.tsx';
import { createSetup } from './setup.tsx';
import { createAnalysis } from './analysis.tsx';
import { createLoopState } from './state.tsx';
import { createPendingBuffs, type PendingAssumptionState } from './pending.tsx';
import { createCandidateReview } from './candidates.tsx';
import controls from '../controls.css';
import style from './panel.css';

type Runtime = typeof React;
export function createCombatPanel(React: Runtime, portraits: PortraitIndexStore, connection: ConnectionStore) {
  const { useState, useEffect, useSyncExternalStore, useRef } = React;
  const Rotation = createRotation(React),
    Setup = createSetup(React),
    LoopState = createLoopState(React),
    Analysis = createAnalysis(React),
    Pending = createPendingBuffs(React),
    Candidates = createCandidateReview(React);
  function Portrait({ id, name }: { id: number; name: string }) {
    const { catalog, version } = useSyncExternalStore(portraits.subscribe, portraits.getSnapshot);
    const [url, setUrl] = useState<string>();
    useEffect(() => {
      let active = true;
      const src = catalog && portraitUrl(catalog, id, name);
      if (src)
        void cachedImage(src, version).then(
          u => {
            if (active) setUrl(u);
          },
          () => {},
        );
      return () => {
        active = false;
      };
    }, [id, name, version, catalog]);
    return url ? <img src={url} alt="" /> : <strong>{name.slice(0, 1)}</strong>;
  }
  function Panel({ t, useTabInfo }: PaneProps) {
    const { tab } = useTabInfo();
    const [library, setLibrary] = useState<Library>();
    const [state, setState] = useState<EditorState>();
    const [draft, setDraft] = useState<CombatDraft>();
    const [team, setTeam] = useState<number[]>([0, 0, 0]);
    const [personalIds, setPersonalIds] = useState<number[]>([]);
    const [editingTeam, setEditingTeam] = useState(false);
    const [busy, setBusy] = useState(false),
      [dirty, setDirty] = useState(false),
      [error, setError] = useState(''),
      [pending, setPending] = useState(false);
    const [page, setPage] = useState<(typeof pages)[number]>('cbRotation'),
      [roundIndex, setRound] = useState(0),
      [memberIndex, setMember] = useState(0);
    const [compare, setCompare] = useState('');
    const [trial, setTrial] = useState<CombatDraft>();
    const [assumptions, setAssumptionsState] = useState<PendingAssumptionState[]>([]);
    const current = useRef(0);
    const assumptionKey = JSON.stringify(assumptions);
    function setAssumptions(next: PendingAssumptionState[]) {
      setAssumptionsState(next);
      setState(old =>
        old?.gainPreview || old?.combinationPreview
          ? { ...old, gainPreview: undefined, combinationPreview: undefined }
          : old,
      );
    }
    const previous = useRef<CombatDraft | undefined>(undefined);
    const roleKey = library?.roleKey;
    const refresh = React.useCallback(async () => {
      try {
        const next = await request<Library>({ action: 'library' });
        setLibrary(next);
        if (!roleKey) setError('');
        if (roleKey && next.roleKey !== roleKey) {
          current.current++;
          setDraft(undefined);
          setState(undefined);
          setTeam([0, 0, 0]);
          setPersonalIds([]);
          setTrial(undefined);
          setAssumptionsState([]);
          setDirty(false);
          setEditingTeam(false);
          setBusy(false);
          setError('');
        }
      } catch (e) {
        setError(issueText(t, e));
        if (!(e instanceof Error) || e.message !== 'cbConnect') return;
        current.current++;
        setLibrary(undefined);
        setDraft(undefined);
        setState(undefined);
        setTrial(undefined);
        setAssumptionsState([]);
        setDirty(false);
        setTeam([0, 0, 0]);
        setPersonalIds([]);
      }
    }, [roleKey, t]);
    useEffect(() => {
      portraits.ensure();
      void refresh();
      const unsubscribe = connection.subscribe(() => {
        if (!connection.getSnapshot().busy) void refresh();
      });
      const onFocus = () => void refresh();
      window.addEventListener('focus', onFocus);
      return () => {
        unsubscribe();
        window.removeEventListener('focus', onFocus);
      };
    }, [refresh]);
    const saved = library?.plans.find(p => p.id === draft?.id);
    const stale = saved && saved.revision !== draft?.revision;
    async function load(input: EditorRequest) {
      const token = ++current.current;
      setBusy(true);
      setError('');
      setPending(false);
      setAssumptionsState([]);
      setState(old =>
        old?.gainPreview || old?.combinationPreview
          ? { ...old, gainPreview: undefined, combinationPreview: undefined }
          : old,
      );
      try {
        const result = await request<EditorState>(input, roleKey);
        if (token !== current.current) return;
        const next = startDraft(result, t);
        if (
          (input.action === 'prepare' || input.action === 'download') &&
          draft &&
          !draft.id &&
          draft.team.join() === next.team.join()
        ) {
          next.name = draft.name;
          next.plan = draft.plan;
          next.edits = draft.edits;
          next.trials = draft.trials.filter(trial => {
            const target = state?.snapshot.characters.find(c => c.id === trial.character || c.name === trial.character);
            return target && !!target.template === !next.personalIds?.includes(target.id);
          });
        }
        previous.current = undefined;
        setState(result);
        setDraft(next);
        setTeam(next.team);
        setPersonalIds(next.personalIds ?? []);
        setCompare('');
        setTrial(undefined);
        setEditingTeam(false);
        setDirty(input.action === 'prepare' || input.action === 'download');
        if (input.action === 'open' || input.action === 'prepare' || input.action === 'download') {
          setRound(0);
          setMember(0);
          setPage('cbRotation');
        }
        if (input.action !== 'open') await refresh();
      } catch (e) {
        if (token === current.current) {
          setError(issueText(t, e));
          if (e instanceof Error && e.message === 'cbConflict') void refresh();
        }
      } finally {
        if (token === current.current) setBusy(false);
      }
    }
    useEffect(() => {
      if (!draft || busy || editingTeam) return;
      if (!dirty && !compare && assumptions.length === 0) {
        setState(old =>
          old?.comparison || old?.gainPreview || old?.combinationPreview
            ? { ...old, comparison: undefined, gainPreview: undefined, combinationPreview: undefined }
            : old,
        );
        setPending(false);
        return;
      }
      const token = ++current.current;
      const controller = new AbortController();
      setPending(true);
      const timer = window.setTimeout(async () => {
        try {
          function assumptionInput(active: PendingAssumptionState): MechanismAssumptionInput | undefined {
            const item = state?.pending?.find(entry => entry.instanceId === active.instanceId);
            const optionalEmpty =
              active.selectable && active.selectedEntryIds.length === 0 && item?.entrySelection === undefined;
            if (optionalEmpty) return undefined;
            return {
              mechanism: active.instanceId,
              ...(item ? { character: item.characterId } : {}),
              statement: fill(t('cbPendingPreviewStatement'), {
                name: item?.name ?? active.instanceId,
              }),
              parameters: { ...active.parameters },
              ...(active.selectable ? { selectedEntryIds: [...active.selectedEntryIds] } : {}),
            };
          }
          let assume: MechanismAssumptionInput[] | undefined;
          let combination: MechanismAssumptionInput[] | undefined;
          if (assumptions.length === 1) {
            const input = assumptionInput(assumptions[0] as PendingAssumptionState);
            if (input) assume = [input];
          } else if (assumptions.length > 1) {
            combination = assumptions
              .map(assumptionInput)
              .filter((input): input is MechanismAssumptionInput => input !== undefined);
            if (combination.length === 0) combination = undefined;
          }
          const next = await request<EditorState>(
            {
              action: 'preview',
              draft,
              compare: compare || undefined,
              ...(assume ? { assume } : {}),
              ...(combination ? { combination } : {}),
            },
            roleKey,
            controller.signal,
          );
          if (token !== current.current) return;
          setState(prev => {
            const merged = { ...prev, ...next };
            if (!assume) delete merged.gainPreview;
            if (!combination) delete merged.combinationPreview;
            return merged;
          });
          setError('');
        } catch (e) {
          if (token === current.current && !controller.signal.aborted) {
            setError(issueText(t, e));
            if (e instanceof Error && e.message === 'cbConflict') void refresh();
          }
        } finally {
          if (token === current.current) setPending(false);
        }
      }, 180);
      return () => {
        window.clearTimeout(timer);
        controller.abort();
      };
    }, [draft, dirty, compare, busy, editingTeam, roleKey, t, refresh, assumptionKey]);
    function change(edit: (next: CombatDraft) => void) {
      if (!draft) return;
      setAssumptionsState([]);
      setState(old =>
        old?.gainPreview || old?.combinationPreview
          ? { ...old, gainPreview: undefined, combinationPreview: undefined }
          : old,
      );
      previous.current = draft;
      const next = structuredClone(draft);
      edit(next);
      if (next.trials.length > draft.trials.length) {
        const latest = next.trials.at(-1);
        const prior = next.trials.find(item => item.character === latest?.character);
        if (prior && prior !== latest) {
          Object.assign(prior, latest);
          next.trials.pop();
        }
      }
      setError('');
      setDirty(true);
      setPending(true);
      setDraft(next);
    }
    function leave() {
      return !dirty || window.confirm(t('cbDiscardPrompt'));
    }
    function applyPending(
      items: PendingMechanismView[],
      actives: PendingAssumptionState[],
      mode: 'confirmed' | 'assumed' | 'unknown',
    ) {
      if (!draft) return;
      change(d => {
        for (const [index, item] of items.entries()) {
          const active = actives.find(entry => entry.instanceId === item.instanceId) ?? actives[index];
          if (!active) continue;
          if (mode !== 'unknown') {
            for (const parameter of item.parameters) {
              if (parameter.source !== 'player') continue;
              const value = active.parameters[parameter.id] ?? parameter.current;
              d.edits.push({
                op: 'set-parameter',
                mechanism: item.definitionId,
                character: item.characterId,
                parameter: parameter.id,
                value,
              });
            }
            const covered = item.selectable
              ? item.entries.filter(entry => active.selectedEntryIds.includes(entry.entryId))
              : item.entries.filter(entry => entry.covered);
            const current = item.selectedEntryIds;
            const next = active.selectedEntryIds;
            const allScope =
              next.length === item.scopeEntryIds.length &&
              next.every((id, position) => id === item.scopeEntryIds[position]);
            const changedSelection =
              item.entrySelection === undefined && current.length === 0 && allScope
                ? false
                : current.length !== next.length || current.some((id, position) => id !== next[position]);
            if (item.selectable && changedSelection) {
              d.edits.push({ op: 'select-entries', instanceId: item.instanceId, entryIds: [...next] });
            } else if (!item.selectable && current.length > 0) {
              d.edits.push({ op: 'select-entries', instanceId: item.instanceId, entryIds: [] });
            }
            const paramsText = item.parameters
              .filter(parameter => parameter.source === 'player')
              .map(parameter => {
                const value = active.parameters[parameter.id] ?? parameter.current;
                const suffix = parameter.unit === 'percent' ? '%' : '';
                return `${parameter.name}=${value}${suffix}`;
              })
              .join(', ');
            const rounds = new Set(covered.map(entry => entry.roundId)).size;
            const statement =
              mode === 'confirmed'
                ? fill(t('cbPendingConfirmedStatement'), {
                    name: item.name,
                    params: paramsText || '—',
                    entries: covered.length,
                    rounds,
                  })
                : fill(t('cbPendingAssumedStatement'), {
                    name: item.name,
                    params: paramsText || '—',
                    entries: covered.length,
                    rounds,
                  });
            d.edits.push({
              op: 'set-condition',
              instanceId: item.instanceId,
              status: mode === 'confirmed' ? 'confirmed' : 'assumed',
              basis: 'player',
              statement,
            });
          } else {
            d.edits.push({
              op: 'set-condition',
              instanceId: item.instanceId,
              status: 'unknown',
            });
          }
        }
      });
    }
    const round = draft?.plan.rounds[Math.min(roundIndex, draft.plan.rounds.length - 1)];
    const member = draft?.team[memberIndex] ?? draft?.team[0];
    const report = state?.report;
    const rotation = report?.rotation;
    const enemy = state?.snapshot.enemies[0];
    const full = team.every(Boolean) && team.length === 3 && new Set(team).size === 3;
    const creating = !draft || editingTeam;
    const offer = library?.trial;
    const canSave = !!draft?.name.trim() && !pending && !error && !stale && full && !report?.blocked;
    return (
      <div className="wuwa-combat">
        <style>{controls}</style>
        <style>{style}</style>
        <div className="wc-row">
          <select
            aria-label={t('combatTitle')}
            className="wuwa-picker"
            value={draft?.id ?? ''}
            disabled={busy}
            onChange={e => {
              if (e.target.value && leave()) void load({ action: 'open', id: e.target.value });
            }}
          >
            <option value="" disabled>
              {t('cbPlans')}
            </option>
            {library?.plans.map(p => (
              <option key={p.id} value={p.id}>
                {p.name} · v{p.revision}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (leave()) {
                setDraft(undefined);
                setState(undefined);
                setEditingTeam(false);
                setTrial(undefined);
                setAssumptionsState([]);
                setCompare('');
                setTeam([0, 0, 0]);
                setPersonalIds([]);
                setDirty(false);
                setError('');
              }
            }}
          >
            {t('cbNew')}
          </button>
          <button
            type="button"
            title={t('cbReload')}
            aria-label={t('cbReload')}
            disabled={busy}
            onClick={() => {
              if (draft?.id && !dirty) void load({ action: 'open', id: draft.id });
              void refresh();
            }}
          >
            ↻
          </button>
        </div>
        {error && (
          <p className="wc-warning" role="alert">
            {error}
            {previous.current && !stale && (
              <button
                type="button"
                onClick={() => {
                  setDraft(previous.current);
                  previous.current = undefined;
                  setError('');
                }}
              >
                {t('cbRevert')}
              </button>
            )}
          </p>
        )}
        {busy && <p role="status">{t('loading')}</p>}
        {library && creating && (
          <fieldset disabled={busy}>
            <h3>{t('cbTeam')}</h3>
            <p>{t('cbThree')}</p>
            {library.guest && <small>{t('cbGuest')}</small>}
            {team.map((id, i) => {
              const row = library.roster.find(r => r.id === id);
              const personal = personalIds.includes(id);
              const others = personalIds.filter(n => n !== id);
              return (
                <div className="wc-row" key={`slot-${i + 1}`}>
                  <b>{i + 1}</b>
                  <select
                    className="wuwa-picker"
                    aria-label={`${t('cbChoose')} ${i + 1}`}
                    value={id}
                    onChange={e => {
                      const chosen = Number(e.target.value);
                      setTeam(team.map((n, j) => (i === j ? chosen : n)));
                      setPersonalIds(
                        library.roster.find(r => r.id === chosen)?.template === false ? [...others, chosen] : others,
                      );
                    }}
                  >
                    <option value={0}>{t('cbChoose')}</option>
                    {library.roster.map(r => (
                      <option
                        value={r.id}
                        key={r.id}
                        disabled={(!r.template && !r.ready) || (r.id !== id && team.includes(r.id))}
                      >
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="wuwa-picker"
                    aria-label={`${t('cbBuildSource')} ${i + 1}`}
                    disabled={!id || library.guest}
                    value={personal ? 'personal' : 'template'}
                    onChange={e => setPersonalIds(e.target.value === 'personal' ? [...others, id] : others)}
                  >
                    <option value="template" disabled={row?.template === false}>
                      {t('cbTemplateBuild')}
                    </option>
                    <option value="personal" disabled={!row?.ready}>
                      {t('cbPersonal')} · {row?.ready ? `Lv.${row.level}` : t('cbMissing')}
                    </option>
                  </select>
                </div>
              );
            })}
            {!library.guest && (
              <button type="button" onClick={() => tab.actions.openTab(CHARACTERS_TAB_KIND)}>
                {t('viewResonators')}
              </button>
            )}
            <p>{t('cbDefault')}</p>
            <div className="wc-row">
              {draft && (
                <button
                  type="button"
                  onClick={() => {
                    setTeam(draft.team);
                    setPersonalIds(draft.personalIds ?? []);
                    setEditingTeam(false);
                    setError('');
                  }}
                >
                  {t('cbCancel')}
                </button>
              )}
              <button
                type="button"
                disabled={!full}
                className="wc-primary"
                onClick={() => void load({ action: 'prepare', team, personalIds, id: draft?.id })}
              >
                {t('cbStart')}
              </button>
            </div>
            {full && personalIds.length > 0 && (
              <button type="button" onClick={() => void load({ action: 'download', team, personalIds, id: draft?.id })}>
                {t('cbFetch')}
              </button>
            )}
          </fieldset>
        )}
        {library && !creating && state && draft && round && member && report && (
          <>
            <div className="wc-team">
              {state.snapshot.characters.map((c, i) => (
                <button
                  type="button"
                  key={c.id}
                  aria-pressed={page === 'cbSetup' && member === c.id}
                  onClick={() => {
                    setMember(i);
                    setPage('cbSetup');
                  }}
                >
                  <Portrait id={c.id} name={c.name ?? String(c.id)} />
                  <b>{c.name}</b>
                  <small>{t(c.template ? 'cbTemplateBuild' : 'cbPersonal')}</small>
                  <small>
                    Lv.{c.level} · {c.chains ?? 0} {t('cbChain')}
                  </small>
                </button>
              ))}
            </div>
            <header>
              <div className="wc-pair" aria-live="polite">
                <div>
                  {rotation?.windowSeconds ?? '—'}s · {t('cbExpected')}
                  <strong>
                    {!report.entries.length || pending || error || rotation?.dpsReason === 'window-boundary'
                      ? '—'
                      : format(rotation?.included?.expected ?? report.totals.expected)}
                  </strong>
                </div>
                <div>
                  DPS<strong>{pending || error || !report.entries.length ? '—' : format(rotation?.dps)}</strong>
                </div>
              </div>
              <small>
                Lv.{enemy?.level} · {t('cbRes')}{' '}
                {Array.from(new Set(Object.values(enemy?.resistance ?? {}))).join(' / ')}% ·{' '}
                {pending ? t('loading') : !report.entries.length ? t('cbEmpty') : term(t, report.completeness)}
              </small>
            </header>
            {state.pending && state.pending.length > 0 && (
              <Pending
                t={t}
                pending={state.pending}
                baseline={rotation?.included?.expected ?? report.totals.expected}
                assumptions={assumptions}
                preview={assumptions.length === 1 ? state.gainPreview : undefined}
                combination={assumptions.length > 1 ? state.combinationPreview : undefined}
                loading={busy || pending}
                disabled={busy}
                onAssumptions={next => setAssumptions(next)}
                onApply={applyPending}
              />
            )}
            {state.candidates && state.candidates.length > 0 && (
              <Candidates
                t={t}
                candidates={state.candidates}
                disabled={busy}
                onReview={(instanceId, accept, notes) =>
                  change(d => {
                    d.edits.push({
                      op: 'review',
                      instanceId,
                      reviewer: t('cbCandidateReviewerPlayer'),
                      accept,
                      ...(notes.trim() ? { notes: notes.trim() } : {}),
                    });
                  })
                }
              />
            )}
            {stale && (
              <p className="wc-warning">
                {t('cbConflict')}{' '}
                <button
                  type="button"
                  onClick={() => {
                    if (leave()) void load({ action: 'open', id: draft.id });
                  }}
                >
                  {t('cbReload')}
                </button>
              </p>
            )}
            {report.issues.length > 0 && (
              <details>
                <summary>
                  {t('cbChecks')} · {report.issues.length}
                </summary>
                {[...new Set(report.issues.map(i => `${i.path} · ${issueDetail(t, i)}`))].map(s => (
                  <p key={s}>{s}</p>
                ))}
              </details>
            )}
            <details open={!full || undefined}>
              <summary>
                {draft.name} · {dirty ? t('cbDraft') : `v${draft.revision}`}
              </summary>
              <label>
                {t('cbName')}
                <input
                  value={draft.name}
                  onChange={e =>
                    change(d => {
                      d.name = e.target.value;
                    })
                  }
                />
              </label>
              <div className="wc-row">
                <button
                  type="button"
                  disabled={dirty && !!draft.id}
                  onClick={() => {
                    setTeam([...draft.team, 0, 0].slice(0, 3));
                    setPersonalIds(draft.personalIds ?? []);
                    setEditingTeam(true);
                  }}
                >
                  {t('cbTeam')}
                </button>
                {draft.id && (
                  <button
                    type="button"
                    disabled={!state.canUndo || dirty || busy}
                    onClick={() => void load({ action: 'undo', id: draft.id ?? '', revision: draft.revision ?? 0 })}
                  >
                    {t('cbUndo')}
                  </button>
                )}
              </div>
              <small>
                {t('cbSource')} · {state.snapshot.provenance.personal?.fetchedAt ?? '—'} · Nanoka{' '}
                {state.snapshot.provenance.gameData.version}
              </small>
              {planAssumptions(draft.plan, t('cbDeclaredTiming')).map(a => (
                <p key={a.id}>{a.text}</p>
              ))}
              {state.history.map(h => (
                <small key={h.revision}>
                  v{h.revision} · {new Date(h.at).toLocaleString()}
                </small>
              ))}
            </details>
            {(state.stale || saved?.personalStale) && draft.id && (
              <button
                disabled={dirty || busy}
                type="button"
                onClick={() => {
                  if (window.confirm(t('cbConfirmRefresh')))
                    void load({ action: 'refresh', id: draft.id ?? '', revision: draft.revision ?? 0 });
                }}
              >
                {t('cbStale')}
              </button>
            )}
            {offer && offer.id === draft.id && offer.revision === draft.revision && !dirty && (
              <button
                type="button"
                onClick={() => {
                  setTrial(draft);
                  change(d => {
                    const { plan, round, ...gear } = offer.spec;
                    if (plan) d.plan = structuredClone(plan);
                    if (round) {
                      const { roundId, ...patch } = round;
                      const target = d.plan.rounds.find(r => r.id === roundId);
                      if (target) {
                        if (patch.steps) {
                          delete target.templateId;
                          delete target.overrides;
                        }
                        Object.assign(target, patch);
                      }
                    }
                    d.trials.push(gear);
                  });
                  setPage('cbAnalysis');
                }}
              >
                {t('cbAgentTrial')}
              </button>
            )}
            {full ? (
              <>
                <nav>
                  {pages.map(item => (
                    <button key={item} type="button" aria-pressed={page === item} onClick={() => setPage(item)}>
                      {t(item)}
                    </button>
                  ))}
                </nav>
                <fieldset disabled={busy}>
                  {page === 'cbRotation' ? (
                    <Rotation {...{ t, draft, state, round, member, change, setRound }} />
                  ) : page === 'cbSetup' ? (
                    <Setup {...{ t, draft, state, round, member, change }} />
                  ) : page === 'cbLoop' ? (
                    <LoopState {...{ t, draft, state, round, member, change }} />
                  ) : (
                    <Analysis
                      {...{ t, draft, state, round, member, change, library, compare, setCompare }}
                      jump={i => {
                        setRound(i);
                        setPage('cbRotation');
                      }}
                    />
                  )}
                </fieldset>
                {dirty && state.comparison && !compare && !error && !pending && (
                  <p>
                    {term(t, state.comparison.conclusion)} · Δ {format(state.comparison.gain?.windowExpected)} · Δ DPS{' '}
                    {format(state.comparison.gain?.dps)}
                  </p>
                )}
                <footer>
                  {trial && <b>{t('cbTrialActive')}</b>}
                  {!dirty && draft.id && !trial && (
                    <button
                      type="button"
                      onClick={() => {
                        setTrial(draft);
                        setCompare('');
                        setPage('cbSetup');
                      }}
                    >
                      {t('cbTrial')}
                    </button>
                  )}
                  {(dirty || trial) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (draft.id) void load({ action: 'open', id: draft.id });
                        else {
                          setDraft(undefined);
                          setState(undefined);
                          setDirty(false);
                          setError('');
                        }
                      }}
                    >
                      {t('cbDiscard')}
                    </button>
                  )}
                  {draft.id && (
                    <button
                      type="button"
                      disabled={busy || !canSave}
                      onClick={() => {
                        const name = window.prompt(t('cbName'), `${draft.name} · ${t('cbCopy')}`);
                        if (name?.trim()) void load({ action: 'copy', draft: { ...draft, name } });
                      }}
                    >
                      {t('cbCopy')}
                    </button>
                  )}
                  {dirty && (
                    <button
                      type="button"
                      className="wc-primary"
                      disabled={busy || !canSave}
                      onClick={() => void load({ action: 'save', draft })}
                    >
                      {t(trial ? 'cbApply' : 'cbSave')}
                    </button>
                  )}
                </footer>
              </>
            ) : (
              <p>{t('cbThree')}</p>
            )}
          </>
        )}
      </div>
    );
  }
  return Panel;
}
