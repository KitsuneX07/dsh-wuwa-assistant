import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { test } from 'node:test';
import { combatTool } from '../src/host/tools/combat.ts';
import { text, team, harness } from './combat-service-fixtures.ts';

test('state ledger is exposed by service state and editor views', () => {
  const { home, role, service } = harness();
  const created = service.create(role, {
    id: 'state-check',
    characters: team,
    personalIds: team,
    hits: [{ id: 'skill', multiplierPercent: 100, element: 2, damageType: 4, hits: 1, canCrit: true }],
    edits: [
      {
        op: 'set-state-model',
        state: {
          initialResources: [{ characterId: 1205, resources: { energy: 100 } }],
          limits: [{ resource: 'energy', max: 160 }],
        },
      },
    ],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const state = service.state(role, 'state-check');
  assert.equal(state.ok, true, state.ok ? '' : state.issues.map(item => item.detail).join('; '));
  if (!state.ok) return;
  assert.equal(state.value.report.ok, true);
  assert.equal(state.value.timeline.ok, true);
  assert.ok(Array.isArray(state.value.profiles));
  assert.ok(Array.isArray(state.value.stepStateSuggestions.suggestions));
  assert.ok(Array.isArray(state.value.stepStateSuggestions.warnings));
  assert.equal(typeof state.value.suggestedState.ok, 'boolean');
  const owner = state.value.report.characters.find(item => item.characterId === 1205);
  assert.equal(owner?.resources.find(item => item.resource === 'energy')?.value, 100);
  const opened = service.editor(role, { action: 'open', id: 'state-check' });
  assert.equal(opened.ok, true);
  if (opened.ok) {
    assert.equal(opened.value.state?.ok, true);
    assert.equal(opened.value.timeline?.ok, true);
    assert.equal(typeof opened.value.suggestedState?.ok, 'boolean');
    assert.ok(Array.isArray(opened.value.stepStateSuggestions?.suggestions));
  }
  rmSync(home, { recursive: true, force: true });
});

test('state suggestions evaluate loop gaps and persist through set-step-state edits', () => {
  const { home, role, service } = harness();
  const created = service.create(role, {
    id: 'loop-check',
    characters: team,
    personalIds: team,
    hits: [
      {
        id: 'skill',
        skillType: '共鸣技能',
        skillName: '斩',
        multiplierPercent: 100,
        element: 2,
        damageType: 4,
        hits: 1,
        canCrit: false,
      },
    ],
    edits: [
      {
        op: 'set-state-model',
        state: {
          initialResources: [{ characterId: 1205, resources: { energy: 100, concerto: 0 } }],
          limits: [
            { resource: 'energy', max: 160 },
            { resource: 'concerto', max: 100 },
          ],
        },
      },
    ],
  });
  assert.equal(created.ok, true, created.ok ? '' : created.issues.map(item => item.detail).join('; '));
  const state = service.state(role, 'loop-check');
  assert.equal(state.ok, true, state.ok ? '' : state.issues.map(item => item.detail).join('; '));
  if (!state.ok) return;
  assert.ok(state.value.profiles.some(profile => profile.characterId === 1205 && profile.rows.length >= 2));
  assert.ok(state.value.stepStateSuggestions.suggestions.length > 0);
  assert.equal(state.value.report.ok, true);
  assert.equal(state.value.suggestedState.ok, true);
  const first = state.value.stepStateSuggestions.suggestions[0];
  assert.ok(first);
  const batch = service.batch(role, 'loop-check', 1, [
    { op: 'set-step-state', roundId: first.roundId, stepId: first.stepId, state: first.state },
  ]);
  assert.equal(batch.ok, true, batch.ok ? '' : batch.issues.map(item => item.detail).join('; '));
  const after = service.state(role, 'loop-check');
  assert.equal(after.ok, true);
  if (!after.ok) return;
  assert.equal(after.value.revision, 2);
  const resources = after.value.report.characters.find(item => item.characterId === 1205)?.resources;
  assert.equal(resources?.find(item => item.resource === 'concerto')?.value, 10);
  assert.ok(
    after.value.report.characters.find(item => item.characterId === 1205)?.cooldowns.some(item => item.key === '斩'),
  );
  assert.ok(after.value.stepStateSuggestions.suggestions.length <= state.value.stepStateSuggestions.suggestions.length);
  rmSync(home, { recursive: true, force: true });
});

test('state tool compacts diagnostics and filters suggestions by query', async () => {
  const { home, lookup } = harness();
  const tool = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw new Error('unexpected write');
      },
      async deleteRecord() {
        throw new Error('unexpected delete');
      },
    },
    text,
    { home, nanoka: lookup },
  );
  const exec = { signal: new AbortController().signal };
  const created = await tool.execute(
    {
      action: 'create',
      planId: 'compact-state',
      characters: team,
      hits: [
        {
          id: 'skill',
          skillType: '共鸣技能',
          skillName: '斩',
          multiplierPercent: 100,
          element: 2,
          damageType: 4,
          hits: 1,
          canCrit: false,
        },
      ],
      edits: [
        {
          op: 'set-state-model',
          state: {
            initialResources: [{ characterId: 1205, resources: { energy: 100, concerto: 0 } }],
            limits: [
              { resource: 'energy', max: 160 },
              { resource: 'concerto', max: 100 },
            ],
          },
        },
      ],
    },
    exec,
  );
  assert.equal(created.ok, true, JSON.stringify(created).slice(0, 400));
  const state = await tool.execute({ action: 'state', planId: 'compact-state' }, exec);
  assert.equal(state.ok, true, JSON.stringify(state).slice(0, 400));
  const detail = state.detail as {
    report: { issueCount: number; issues: unknown[] };
    profiles: { rows: unknown[] }[];
    stepStateSuggestions: { suggestions: { roundId: string; matchedRows: unknown[] }[] };
  };
  assert.ok(detail.stepStateSuggestions.suggestions.length > 0);
  assert.equal(typeof detail.stepStateSuggestions.suggestions[0]?.matchedRows[0], 'string');
  assert.ok(detail.report.issueCount >= detail.report.issues.length);
  assert.ok(detail.report.issues.length <= 16);
  const filtered = await tool.execute(
    { action: 'state', planId: 'compact-state', query: { roundId: 'round-1' } },
    exec,
  );
  assert.equal(filtered.ok, true);
  const filteredDetail = filtered.detail as typeof detail;
  assert.ok(filteredDetail.stepStateSuggestions.suggestions.every(suggestion => suggestion.roundId === 'round-1'));
  rmSync(home, { recursive: true, force: true });
});
