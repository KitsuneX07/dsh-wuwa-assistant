import type * as React from 'react';
import type { Library } from '../../shared/combat/editor.ts';
import { effectUnit } from '../../shared/combat/contracts.ts';
import { format, issueDetail, term, type View } from './model.ts';
type Runtime = typeof React;
export function createAnalysis(React: Runtime) {
  return function Analysis({
    t,
    state,
    draft,
    library,
    compare,
    setCompare,
    jump,
  }: View & { library: Library; compare: string; setCompare: (id: string) => void; jump: (index: number) => void }) {
    const { snapshot, report, comparison } = state;
    const [byType, setType] = React.useState(false);
    const window = report.rotation;
    return (
      <>
        {draft.id && (
          <label>
            {t('cbCompare')}
            <select className="wuwa-picker" value={compare} onChange={e => setCompare(e.target.value)}>
              <option value="">{t('cbBaseline')}</option>
              {library.plans
                .filter(p => p.id !== draft.id)
                .map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {comparison && (
          <section className="wc-card">
            <h3>{term(t, comparison.conclusion)}</h3>
            <small>{t(comparison.basis === 'rebuild' ? 'cbRebuild' : 'cbCompareHint')}</small>
            {comparison.reason && <p>{term(t, comparison.reason)}</p>}
            <div className="wc-row">
              <span>{t('cbExpected')}</span>
              <b>
                {format(comparison.baseline.windowExpected)} → {format(comparison.alternative.windowExpected)}
              </b>
            </div>
            <div className="wc-row">
              <span>DPS</span>
              <b>
                {format(comparison.baseline.dps)} → {format(comparison.alternative.dps)}
              </b>
            </div>
            {comparison.gain && (
              <>
                <b>
                  Δ {format(comparison.gain.windowExpected)}{' '}
                  {comparison.baseline.windowExpected && comparison.gain.windowExpected != null
                    ? `(${format((comparison.gain.windowExpected * 100) / comparison.baseline.windowExpected)}%)`
                    : ''}
                </b>
                {[...comparison.gain.characters, ...comparison.gain.rounds].map((item, i) => (
                  <small key={`${item.id}-${i + 1}`}>
                    {item.label} · Δ {format(item.expected)}
                  </small>
                ))}
              </>
            )}
            {comparison.differences.length > 0 && (
              <details>
                <summary>{t('cbChanges')}</summary>
                {comparison.differences.map(item => (
                  <p key={item.path + item.detail}>{item.detail}</p>
                ))}
              </details>
            )}
          </section>
        )}
        <h3>{t('cbRoundTotals')}</h3>
        {report.turns.map((r, i) => (
          <button type="button" className="wc-row" key={r.key} onClick={() => jump(i)}>
            <span>
              {i + 1} · {r.label}
            </span>
            <b>{format(r.summary.expected)}</b>
            <small>{format(window?.rounds[i]?.dps)} DPS</small>
          </button>
        ))}
        {window && (
          <small>
            {t('cbOutside')} {format(window.excluded.expected)} · {t('cbUnclear')} {format(window.unresolved.expected)}
          </small>
        )}
        <h3>{t('cbContribution')}</h3>
        <label>
          <input type="checkbox" checked={byType} onChange={e => setType(e.target.checked)} />
          {t('cbByType')}
        </label>
        {snapshot.characters.map(c => {
          const items = report.entries.filter(e => e.ownerId === c.id);
          const total = items.reduce((sum, e) => sum + (e.total?.expected ?? 0), 0);
          const groups = new Map<string, number>();
          for (const hit of items) {
            const name = byType ? term(t, hit.damageType ?? '?') : hit.skill.name || hit.skill.type;
            groups.set(name, (groups.get(name) ?? 0) + (hit.total?.expected ?? 0));
          }
          return (
            <details key={c.id}>
              <summary>
                {c.name} · {format(total)} ·{' '}
                {format(report.totals.expected ? (100 * total) / report.totals.expected : 0)}%
              </summary>
              {[...groups].map(([name, n]) => (
                <div className="wc-row" key={name}>
                  <b>{name}</b>
                  <span>
                    {format(n)} · {format(total ? (n * 100) / total : 0)}%
                  </span>
                </div>
              ))}
              {items.map((hit, i) => {
                const placement = window?.hits.find(h => h.entryId === hit.entryId);
                const index = draft.plan.rounds.findIndex(r => r.id === hit.turnId);
                const origin = draft.plan.rounds.findIndex(r => r.id === placement?.authorRoundId);
                return (
                  <details key={hit.entryId}>
                    <summary>
                      {i + 1} · {hit.skill.name ?? hit.skill.type} ×{hit.hits} · {format(hit.total?.expected)}
                    </summary>
                    <small>
                      {t('cbSettle')} {index + 1} · {term(t, placement?.placement ?? 'unresolved')} ·{' '}
                      {hit.source?.ref ?? hit.source?.kind}
                    </small>
                    {placement?.background && (
                      <p>
                        {t('cbBackground')} {origin + 1}
                      </p>
                    )}
                    <p>
                      {term(t, hit.baseStat)}{' '}
                      {hit.baseValue?.toLocaleString(undefined, { maximumFractionDigits: 6 }) ?? '—'} ×{' '}
                      {format(hit.multiplierPercent)}%
                      {hit.formula === 'effect' && (
                        <> → {format(hit.trace.find(step => step.step === 'base')?.value)}</>
                      )}
                    </p>
                    {Object.entries(hit.zones ?? {}).map(([zone, v]) => (
                      <div className="wc-row" key={zone}>
                        <span>{term(t, zone)}</span>
                        <b>× {Number(v.toFixed(5))}</b>
                      </div>
                    ))}
                    {hit.effects.map(effect => (
                      <p key={effect.effectId}>
                        {term(t, effect.kind)} {format(effect.value)}
                        {term(t, effectUnit(effect.kind))} · {effect.applied ? t('cbActive') : effect.reason}
                      </p>
                    ))}
                    {hit.mechanisms?.map(m => (
                      <p key={m.instanceId + m.operationId}>
                        {snapshot.mechanisms?.definitions.find(d => d.id === m.definitionId)?.name} · {m.detail}
                      </p>
                    ))}
                    {hit.issues.map(issue => (
                      <p key={issue.path + issue.code}>{issueDetail(t, issue)}</p>
                    ))}
                    <p>
                      {t('cbSingle')} · {t('cbNonCrit')} {format(hit.perHit?.nonCrit)} · {t('cbCrit')}{' '}
                      {format(hit.perHit?.crit)} · {t('cbExpected')} {format(hit.perHit?.expected)}
                    </p>
                    <button type="button" onClick={() => jump(origin >= 0 ? origin : index)}>
                      {t('cbGo')}
                    </button>
                  </details>
                );
              })}
            </details>
          );
        })}
        {window?.steps
          .filter(s => s.triggeredEntryIds.length)
          .map(s => (
            <small key={s.id}>
              {t('cbLinkedHit')} · {s.label ?? s.kind} · {format(s.triggered.expected)}
            </small>
          ))}
      </>
    );
  };
}
