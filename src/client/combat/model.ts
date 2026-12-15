import { COMBAT_PATH, type CombatDraft, type EditorRequest, type EditorState } from '../../shared/combat/editor.ts';
import type { CombatPlan, CombatRound, PlanStep, PlanHit } from '../../shared/combat/contracts.ts';
import type { Translate, TextKey } from '../locales.ts';
import { isTextKey } from '../locales.ts';
export interface View {
  t: Translate;
  draft: CombatDraft;
  state: EditorState;
  round: CombatRound;
  member: number;
  change: (edit: (next: CombatDraft) => void) => void;
}
export async function request<T>(req: EditorRequest, roleKey?: string, signal?: AbortSignal): Promise<T> {
  const host: Window & { __DSH_TRANSPORT__?: { fetch?: typeof fetch } } = window;
  const transport = host.__DSH_TRANSPORT__;
  const path = COMBAT_PATH.slice(1);
  const options = {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...req, roleKey }),
    signal,
  };
  const response = await (transport?.fetch ? transport.fetch(path, options) : fetch(path, options));
  const data = await response.json();
  if (!response.ok || !data.ok) {
    const code = data.code ?? data.error?.code;
    const key =
      code === 'stale-revision'
        ? 'cbConflict'
        : code === 'missing-rebuild'
          ? 'cbNoRebuild'
          : code === 'not-loaded'
            ? 'cbConnect'
            : code === 'no-undo'
              ? 'cbNoUndo'
              : req.action === 'download'
                ? 'cbDownloadFailed'
                : req.action === 'library'
                  ? 'cbConnect'
                  : 'cbInvalid';
    throw new Error(key, { cause: data.issues?.[0] });
  }
  return data.value;
}
export function issueText(t: Translate, error: unknown) {
  const cause = error instanceof Error ? (error.cause as { path?: string; detail?: string } | undefined) : undefined;
  return [
    t(error instanceof Error && isTextKey(error.message) ? error.message : 'transport'),
    cause?.path,
    cause?.detail,
  ]
    .filter(Boolean)
    .join(' · ');
}
export function issueDetail(t: Translate, issue: { code: string; path: string; detail: string }) {
  if (issue.code === 'missing-input' && issue.path.endsWith('.build.stats.breakBonus')) return t('cbMissingBoost');
  if (issue.code === 'missing-input' && issue.path.endsWith('.tuneCoefficient')) return t('cbMissingTune');
  if (issue.code === 'missing-input' && issue.path.endsWith('.resistance.physical')) return t('cbMissingPhysical');
  return issue.detail;
}
export function term(t: Translate, name: string) {
  const key = `cb_${name}`;
  return isTextKey(key) ? t(key) : name;
}
export const format = (value?: number | null) =>
  value == null ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
export const signed = (value?: number | null) => (value == null ? '—' : `${value > 0 ? '+' : ''}${format(value)}`);
export function fill(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}
export function hitName(hit: PlanHit) {
  return hit.label || hit.skill.name || hit.skill.type;
}
export function stepsFor(plan: CombatPlan, r: CombatRound): PlanStep[] {
  const template = plan.templates.find(item => item.id === r.templateId);
  const steps = template
    ? template.steps.flatMap(step => {
        const patch = r.overrides?.find(o => o.stepId === step.id);
        if (patch?.omit) return [];
        if (!patch) return [step];
        const { stepId: _stepId, omit: _omit, ...overlay } = patch;
        return [{ ...step, ...overlay }];
      })
    : (r.steps ?? []);
  return steps.concat(r.extraSteps ?? []);
}
export function startDraft(data: EditorState, t: Translate): CombatDraft {
  if (!data.snapshot.plan) throw new Error('cbInvalid');
  const plan = structuredClone(data.snapshot.plan);
  if (plan.mode === 'summary') {
    for (const round of plan.rounds) {
      round.steps = (plan.summary ?? [])
        .filter(line => line.roundId === round.id)
        .map(({ hit }) => ({ kind: 'combo', id: hit.id, hits: [hit] }));
      delete round.templateId;
      delete round.extraSteps;
      delete round.overrides;
    }
    plan.mode = 'steps';
    delete plan.summary;
  }
  return {
    id: data.id,
    revision: data.revision,
    name: data.name || data.snapshot.characters.map(c => c.name).join(' · ') || t('cbNew'),
    team: plan.team.map(s => s.characterId),
    personalIds: data.snapshot.characters.filter(c => !c.template).map(c => c.id),
    plan,
    edits: [],
    trials: [],
  };
}
export const pages = ['cbRotation', 'cbSetup', 'cbLoop', 'cbAnalysis'] as const satisfies readonly TextKey[];
