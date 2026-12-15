import type * as React from 'react';
import type { MechanismCandidateBlocker, MechanismCandidateView } from '../../shared/combat/service.ts';
import type { Translate } from '../locales.ts';
import { fill, term } from './model.ts';

type Runtime = typeof React;

interface Props {
  t: Translate;
  candidates: MechanismCandidateView[];
  disabled?: boolean;
  onReview: (instanceId: string, accept: boolean, notes: string) => void;
}

function blockerText(t: Translate, blocker: MechanismCandidateBlocker) {
  if (blocker.code === 'unreviewed') return t('cbCandidateBlockerUnreviewed');
  if (blocker.code === 'rejected') return t('cbCandidateBlockerRejected');
  if (blocker.code === 'unsupported') {
    return `${t('cbPendingUnsupported')}${blocker.detail ? ` · ${blocker.detail}` : ''}`;
  }
  if (blocker.code === 'missing-evidence') return t('cbCandidateBlockerEvidence');
  return t('cbCandidateBlockerParameters');
}

export function createCandidateReview(React: Runtime) {
  function CandidateCard({
    t,
    item,
    disabled,
    onReview,
  }: {
    t: Translate;
    item: MechanismCandidateView;
    disabled?: boolean;
    onReview: Props['onReview'];
  }) {
    const [notes, setNotes] = React.useState('');
    const canReview = item.verification === 'candidate';
    return (
      <details className="wc-pending-item wc-candidate-item">
        <summary>
          <span className="wc-pending-title">
            <b>
              {item.characterName ? `${item.characterName} · ` : ''}
              {item.name}
            </b>
            <small className={`wc-pending-status wc-status-${item.verification}`}>{term(t, item.verification)}</small>
          </span>
          <small>
            {item.definitionId}@{item.definitionVersion} · Nanoka {item.evidence.version}/{item.evidence.lang}
          </small>
        </summary>
        <div className="wc-pending-body">
          <div>
            <small>{t('cbCandidateQuote')}</small>
            <p>{item.evidenceReadable || item.evidence.quote}</p>
          </div>
          <small>
            {t('cbCandidateRefs')} · {item.evidence.refs.join(' · ')}
          </small>
          <small>
            {t('cbPendingSource')} · {item.source.kind}
            {item.source.ref ? ` · ${item.source.ref}` : ''}
          </small>
          {item.assumptions.map(text => (
            <small key={text}>{text}</small>
          ))}
          {item.blockers.length > 0 && (
            <div className="wc-pending-gaps">
              {item.blockers.map(blocker => (
                <p className="wc-warning" key={`${blocker.code}-${blocker.detail ?? ''}`}>
                  {blockerText(t, blocker)}
                </p>
              ))}
            </div>
          )}
          {item.review && (
            <small>
              {t('cbCandidateReview')} · {item.review.reviewer} · {item.review.reviewedAt}
              {item.review.notes ? ` · ${item.review.notes}` : ''}
            </small>
          )}
          <small>{t('cbCandidateAcceptHint')}</small>
          <label>
            {t('cbCandidateNotes')}
            <input value={notes} disabled={disabled || !canReview} onChange={event => setNotes(event.target.value)} />
          </label>
          <div className="wc-row">
            <button
              type="button"
              className="wc-primary"
              disabled={disabled || !canReview}
              onClick={() => onReview(item.instanceId, true, notes)}
            >
              {t('cbCandidateAccept')}
            </button>
            <button
              type="button"
              disabled={disabled || !canReview}
              onClick={() => onReview(item.instanceId, false, notes)}
            >
              {t('cbCandidateReject')}
            </button>
          </div>
        </div>
      </details>
    );
  }

  return function CandidateReview({ t, candidates, disabled, onReview }: Props) {
    if (candidates.length === 0) return null;
    return (
      <section className="wc-card wc-candidates">
        <h3>
          {t('cbCandidateTitle')} <small>{fill(t('cbCandidateCount'), { count: candidates.length })}</small>
        </h3>
        <div className="wc-pending-list">
          {candidates.map(item => (
            <CandidateCard key={item.instanceId} t={t} item={item} disabled={disabled} onReview={onReview} />
          ))}
        </div>
      </section>
    );
  };
}
