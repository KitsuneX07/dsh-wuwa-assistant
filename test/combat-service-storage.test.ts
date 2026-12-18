import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import type { Grant } from '../src/host/grant.ts';
import { saveSnapshot } from '../src/host/snapshot.ts';
import { withRoleLock } from '../src/host/combat/record-store.ts';
import { createCombatService, roleKeyFor } from '../src/host/combat/service.ts';
import type { CombatRole } from '../src/host/combat/service.ts';
import { combatTool, guestKey } from '../src/host/tools/combat.ts';
import { templates } from '../src/host/combat/templates.ts';
import { createEditor } from '../src/host/combat/editor.ts';
import type { CombatDraft, EditorState, Library } from '../src/shared/combat/editor.ts';
import { text, character, team, teamRows, hit, harness } from './combat-service-fixtures.ts';

test('offline templates cover every catalog member with legal slots and matching max skill levels', () => {
  const service = createCombatService();
  const role = { roleKey: guestKey, roleName: '', rows: [] };
  const ids = [...templates.keys()];
  for (let i = 0; i < ids.length; i += 3) {
    const group = [ids[i], ids[(i + 1) % ids.length], ids[(i + 2) % ids.length]];
    const prepared = service.editor(role, { action: 'prepare', team: group });
    assert.ok(prepared.ok, JSON.stringify(prepared.ok ? null : prepared.issues));
    assert.equal(prepared.value.snapshot.provenance.personal, null);
    for (const c of prepared.value.snapshot.characters) {
      assert.equal(c.level, 90);
      assert.equal(c.chains, 0);
      assert.equal(c.rebuild?.nodes.length, 8);
      assert.ok(c.template && c.rebuild?.weapon?.attack, c.name);
      assert.equal(
        c.template.slots.reduce((sum, s) => sum + s.cost, 0),
        12,
      );
      assert.equal(c.rebuild.echoes[0].id, c.template.slots[0].id);
      for (const tier of c.rebuild.sonataTiers) {
        assert.ok(c.template.slots.filter(s => s.setId === tier.setId).length >= tier.pieces);
        for (const part of tier.contributions)
          if (part.stat.startsWith('elementDmg:')) assert.equal(part.stat, `elementDmg:${c.element}`);
      }
      if (c.id === 1507) assert.ok(c.rebuild.echoes[0].contributions.some(s => s.stat === 'heavyDmg' && s.amount > 0));
      assert.equal(new Set(c.rebuild.echoes.map(e => e.id)).size, 5);
      const rolls = c.rebuild.echoes.flatMap(e => e.contributions.filter(p => p.origin.endsWith(':sub')));
      assert.equal(rolls.length, 14);
      for (const sub of c.template.substats)
        assert.equal(rolls.filter(r => r.stat === sub.stat && r.amount === sub.value).length, sub.count);
      assert.ok(
        prepared.value.options?.some(
          h => h.ownerId === c.id && h.multiplier.kind === 'rate_lv' && h.multiplier.index === 9,
        ),
        c.name,
      );
      assert.ok(c.build.stats.atk > 0 && Number.isFinite(c.build.stats.hp));
      if (c.id === 1512)
        assert.ok(c.rebuild.weapon.passive.contributions.some(p => p.stat === 'hpPct' && p.amount === 12));
      if (c.id === 1409)
        assert.equal(
          c.rebuild.echoes[0].contributions.filter(p => p.stat === 'elementDmg:气动').reduce((n, p) => n + p.amount, 0),
          20,
        );
    }
  }
});

test('guest and underlevelled accounts default to identical builds; switch, refresh and undo affect only selected members', async t => {
  const { home, role } = harness();
  const priorHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  t.after(() => {
    if (priorHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = priorHome;
    rmSync(home, { recursive: true, force: true });
  });
  const guest = { roleKey: guestKey, roleName: '', rows: [] };
  const service = createCombatService({ home });
  role.rows = teamRows({ ...character(), level: 30 }, 1).slice(0, 1);
  const input = {
    id: 'mix',
    characters: team,
    hits: [{ id: 'skill', ownerId: 1205, damageId: '1205005001', hits: 1 }],
  };
  const signedOut = combatTool(
    {
      async readRecord() {
        return undefined;
      },
      async modifyRecord() {
        throw Error('write');
      },
      async deleteRecord() {
        throw Error('delete');
      },
    },
    text,
    { home },
  );
  const exec = { signal: new AbortController().signal };
  const { id, ...args } = input;
  assert.ok((await signedOut.execute({ action: 'create', ...args, planId: id }, exec)).ok);
  assert.equal(service.read(role, 'mix').ok, false);
  assert.ok(service.create(role, input).ok);
  const open = (r: CombatRole) => {
    const v = createCombatService({ home }).editor(r, { action: 'open', id: 'mix' });
    assert.ok(v.ok);
    return v.value;
  };
  const initial = open(guest);
  assert.ok(initial.report.totals.expected > 0);
  const inspected = await signedOut.execute({ action: 'inspect', planId: id, query: { character: '长离' } }, exec);
  assert.ok(inspected.ok);
  const detail = inspected.detail as { members: { stats: Record<string, number> }[] };
  assert.deepEqual(
    detail.members.map(member => member.stats),
    [initial.snapshot.characters[0].build.stats],
  );
  assert.deepEqual(open(role).snapshot.characters, initial.snapshot.characters);
  assert.equal(open(role).report.totals.expected, initial.report.totals.expected);
  assert.equal(service.sources(role, 'mix', 1, [1102]).ok, false);
  assert.ok(service.sources(role, 'mix', 1, [1205]).ok);
  const mixed = open(role);
  assert.equal(mixed.snapshot.characters[0].level, 30);
  assert.ok(mixed.report.totals.expected < initial.report.totals.expected);
  assert.deepEqual(mixed.snapshot.characters.slice(1), initial.snapshot.characters.slice(1));
  role.rows = teamRows(character('3500'), 2);
  assert.ok(service.refresh(role, 'mix', 2, true).ok);
  assert.equal(open(role).snapshot.characters[0].build.stats.atk, 3500);
  assert.deepEqual(open(role).snapshot.characters.slice(1), initial.snapshot.characters.slice(1));
  assert.ok(service.undo(role, 'mix', 3).ok);
  assert.equal(open(role).report.totals.expected, mixed.report.totals.expected);
  assert.ok(service.sources(role, 'mix', 4, []).ok);
  assert.equal(open(role).report.totals.expected, initial.report.totals.expected);
  assert.ok(service.undo(role, 'mix', 5).ok);
  assert.equal(open(role).snapshot.characters[0].level, 30);
  assert.ok(service.sources(role, 'mix', 6, [1205, 1102]).ok);
  const kept = open(role);
  assert.equal(kept.snapshot.characters[0].level, 30);
  assert.equal(kept.stale, true);
  assert.ok(service.refresh(role, 'mix', 7, true).ok);
  assert.equal(open(role).stale, false);
  assert.equal(open(guest).revision, 1);
  const updated = await signedOut.execute(
    { action: 'round', planId: id, revision: 1, round: { roundId: 'round-1', hitCounts: { 'open-skill': 2 } } },
    exec,
  );
  assert.ok(updated.ok);
  assert.equal(open(guest).report.totals.hits, 5);
});

test('Web and Agent share three-member plans, trial offers and revision protection', async t => {
  const home = mkdtempSync(join(tmpdir(), 'wuwa-editor-'));
  const original = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  const controller = new AbortController();
  const { signal } = controller;
  t.after(() => {
    controller.abort();
    if (original === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = original;
    rmSync(home, { recursive: true, force: true });
  });
  const role = { id: 'a/1', serverId: 'a', roleId: '1', roleName: 'test' };
  const grant: Grant = { token: 'test', deviceId: 'test', roles: [role], selected: role.id, account: { id: 'test' } };
  const rows = teamRows(character(), 1000);
  saveSnapshot(
    grant,
    role,
    {
      roster: rows.map(({ id, name }) => ({ id, name, error: { code: 'not-loaded' as const } })),
      order: team,
      characters: rows.map(row => row.character),
      failures: [],
    },
    1000,
  );
  const credentials = {
    async readRecord() {
      return { kind: 'grant' as const, payload: grant };
    },
    async modifyRecord() {
      throw Error('mutation');
    },
    async deleteRecord() {
      throw Error('mutation');
    },
  };
  const editor = createEditor(credentials, signal);
  const tool = combatTool(credentials, text, { home });
  async function library() {
    const result = await editor({ action: 'library' }, signal);
    assert.ok(result.ok);
    return result.value as Library;
  }
  const { roleKey } = await library();
  const call = async (payload: Record<string, unknown>) => {
    const v = await editor({ roleKey, ...payload }, signal);
    assert.ok(v.ok, JSON.stringify(v.ok ? [] : v.issues));
    return v.value as EditorState;
  };
  for (const members of [[1205], [1205, 1102], [1205, 1102, 1205], [...team, 1102]])
    assert.equal((await editor({ roleKey, action: 'prepare', team: members }, signal)).ok, false);
  await assert.rejects(tool.execute({ action: 'create', characters: [1205, 1102] }, { signal }));
  const coefficientPlan = await tool.execute(
    {
      action: 'create',
      planId: 'coefficients',
      characters: team,
      personalIds: team,
      hits: [
        { id: 'break', formula: 'tune' },
        { id: 'status', status: { name: 'electro', layers: 2, burstLayers: 1 } },
        { id: 'extra', formula: 'tune', tuneKind: 'additional', element: 2, multiplierPercent: 109.35 },
      ],
      effects: [
        {
          id: 'unison',
          kind: 'unisonBoonLayer',
          unit: 'layers',
          value: 2,
          scope: { kind: 'global' },
          source: { kind: 'manual' },
          damageTypes: ['tune'],
        },
      ],
    },
    { signal },
  );
  assert.ok(coefficientPlan.ok);
  const coefficients = await call({ action: 'open', id: 'coefficients' });
  const [execution, status, extra] = coefficients.report.entries;
  assert.equal(execution.tuneKind, 'execution');
  assert.equal(extra.tuneKind, 'additional');
  assert.equal(extra.zones?.unison, 1.06);
  assert.equal(execution.element, 'physical');
  assert.equal(execution.baseValue, 10027.001);
  assert.equal(execution.multiplierPercent, 1600);
  assert.equal(execution.zones?.unison, 1.06);
  assert.equal(status.element, '导电');
  assert.equal(status.multiplierPercent, 140.65);
  assert.equal(status.zones?.unison, 1);
  assert.equal(status.perHit?.crit, null);
  const invalid = await tool.execute(
    {
      action: 'create',
      planId: 'out-of-range',
      characters: team,
      personalIds: team,
      hits: [{ id: 'status', status: { name: 'aero', layers: 13 } }],
    },
    { signal },
  );
  assert.equal(invalid.ok, false);
  const blank = await call({ action: 'prepare', team });
  const plan = blank.snapshot.plan;
  assert.ok(plan);
  assert.equal(plan.team.length, 3);
  assert.equal(plan.timing.windowSeconds, 120);
  const [enemy] = blank.snapshot.enemies;
  assert.equal(enemy.level, 100);
  assert.deepEqual(enemy.resistance, { 冷凝: 20, 热熔: 20, 导电: 20, 气动: 20, 衍射: 20, 湮灭: 20, physical: 20 });
  plan.templates[0].steps = [{ kind: 'combo', id: 'cast', hits: [hit(100)] }];
  const draft: CombatDraft = { team, plan, name: 'sample', edits: [], trials: [] };
  const saved = await call({ action: 'save', draft });
  const planId = saved.id;
  assert.ok(planId);
  const base = saved.report.totals.expected;
  assert.ok(base > 0);
  const agent = await tool.execute({ action: 'calculate', planId }, { signal });
  assert.ok(agent.summary && typeof agent.summary === 'object' && 'expected' in agent.summary);
  assert.equal(agent.summary.expected, base);
  const trial = await tool.execute({ action: 'trial', planId, trial: { character: 1205, chains: 3 } }, { signal });
  assert.ok(trial.ok);
  const offer = (await library()).trial;
  assert.equal(offer?.id, planId);
  const local = { ...draft, id: planId, revision: 1, trials: [{ character: 1205, chains: 3 }] };
  const preview = await call({ action: 'preview', draft: local });
  assert.equal(preview.snapshot.characters[0].chains, 3);
  assert.equal((await call({ action: 'open', id: planId })).snapshot.characters[0].chains, 0);
  const webDraft = structuredClone({ ...draft, id: planId, revision: 1 });
  const third = webDraft.plan.rounds[2];
  delete third.templateId;
  third.steps = [{ kind: 'combo', id: 'cast', hits: [hit(200)] }];
  const web = await call({ action: 'preview', draft: webDraft });
  const edited = await tool.execute(
    {
      action: 'round',
      planId,
      revision: 1,
      round: { roundId: 'round-3', steps: third.steps },
    },
    { signal },
  );
  assert.ok(edited.ok);
  const conflict = await editor({ roleKey, action: 'save', draft: local }, signal);
  assert.equal(!conflict.ok && conflict.code, 'stale-revision');
  const latest = await call({ action: 'open', id: planId });
  assert.equal(latest.report.totals.expected, web.report.totals.expected);
  assert.equal(latest.report.turns[1].summary.expected, base / 2);
  assert.ok(latest.report.turns[2].summary.expected > base / 2);
  const restored = await call({ action: 'undo', id: planId, revision: 2 });
  assert.equal(restored.report.totals.expected, base);
  const copy = await call({ action: 'copy', draft: { ...local, revision: 3 } });
  assert.notEqual(copy.id, planId);
  assert.equal(copy.snapshot.characters[0].chains, 3);
  assert.equal((await call({ action: 'open', id: planId })).revision, 3);
});

test('a role lock keeps two writers from committing the same revision', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'wuwa-lock-'));
  const key = roleKeyFor(['lock']);
  const worker = new Worker(
    `import { withRoleLock } from ${JSON.stringify(new URL('../src/host/combat/record-store.ts', import.meta.url).href)};
     import { parentPort, workerData } from 'node:worker_threads';
     withRoleLock(workerData.dir, workerData.key, () => {
       parentPort.postMessage('held');
       const start = Date.now();
       while (Date.now() - start < 250) {}
     });
     parentPort.postMessage('done');`,
    { eval: true, execArgv: ['--experimental-strip-types'], workerData: { dir, key } },
  );
  const held = new Promise((resolve, reject) => {
    worker.once('message', resolve);
    worker.once('error', reject);
  });
  assert.equal(await held, 'held');
  const started = Date.now();
  withRoleLock(dir, key, () => undefined);
  assert.ok(Date.now() - started >= 150);
  await new Promise((resolve, reject) => {
    worker.on('exit', resolve);
    worker.on('error', reject);
  });
  rmSync(dir, { recursive: true, force: true });
});
