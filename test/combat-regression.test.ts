// Stage 9.10: real template teams, rule upgrades and offline replay from frozen snapshots.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addMechanism,
  catalogMechanisms,
  confirmMechanismState,
  setMechanismTargets,
  settle,
} from '../src/host/combat/index.ts';
import { createSnapshot, deserializeSnapshot, serializeSnapshot } from '../src/host/combat/snapshot.ts';
import { templateCharacter, templates } from '../src/host/combat/templates.ts';
import { MECHANISM_CATALOG } from '../src/host/combat/mechanism-catalog.ts';
import type { CombatReport, CombatSnapshot, DamageEntry } from '../src/shared/combat/contracts.ts';
import { draft, entry, enemy90 } from './combat-fixtures.ts';

interface TemplateDamage {
  id: string;
  element: number;
  type: number;
  rate_lv: number[];
}
interface TemplateSkill {
  name?: string;
  type?: string;
  damage?: TemplateDamage[];
}

function isTemplateDamage(value: unknown): value is TemplateDamage {
  if (!value || typeof value !== 'object') return false;
  if (!('id' in value) || typeof value.id !== 'string') return false;
  if (!('element' in value) || typeof value.element !== 'number') return false;
  if (!('type' in value) || typeof value.type !== 'number') return false;
  if (!('rate_lv' in value) || !Array.isArray(value.rate_lv)) return false;
  return value.rate_lv.every(item => typeof item === 'number');
}

function templateSkills(id: number): TemplateSkill[] {
  const recipe = templates.get(id);
  assert.ok(recipe, `missing template ${id}`);
  const skills: TemplateSkill[] = [];
  for (const raw of recipe.skills) {
    if (!raw || typeof raw !== 'object') continue;
    const skill: TemplateSkill = {};
    if ('name' in raw && typeof raw.name === 'string') skill.name = raw.name;
    if ('type' in raw && typeof raw.type === 'string') skill.type = raw.type;
    if ('damage' in raw && Array.isArray(raw.damage)) skill.damage = raw.damage.filter(isTemplateDamage);
    skills.push(skill);
  }
  return skills;
}

function templateHit(ownerId: number, damageId: string, id: string): DamageEntry {
  for (const skill of templateSkills(ownerId)) {
    const damage = skill.damage?.find(item => item.id === damageId);
    if (!damage) continue;
    return entry({
      id,
      ownerId,
      element: damage.element,
      damageType: damage.type,
      canCrit: true,
      skill: { type: skill.type ?? '技能', ...(skill.name === undefined ? {} : { name: skill.name }) },
      multiplier: { kind: 'rate_lv', values: damage.rate_lv, index: 0, damageId },
    });
  }
  throw new Error(`template ${ownerId} has no damage ${damageId}`);
}

function templateTeam(ids: number[], chains: Record<number, number> = {}) {
  return ids.map(id => {
    const recipe = templates.get(id);
    assert.ok(recipe, `missing template ${id}`);
    const character = templateCharacter(recipe);
    if (chains[id] !== undefined) character.chains = chains[id];
    return character;
  });
}

function snapshotOf(characters: CombatSnapshot['characters'], hits: DamageEntry[], conditions: string[]) {
  const result = createSnapshot(draft({ characters, entries: hits, conditions, enemies: [enemy90] }));
  if (!result.ok) throw new Error(result.issues.map(item => item.detail).join('; '));
  return result.snapshot;
}

function applyRule(
  snapshot: CombatSnapshot,
  characterId: number,
  definitionId: string,
  parameters?: Record<string, number>,
): CombatSnapshot {
  const added = addMechanism(snapshot, {
    definitionId,
    characterId,
    ...(parameters === undefined ? {} : { parameters }),
  });
  if (!added.ok) throw new Error(added.issues.map(item => item.detail).join('; '));
  const instanceId = `${definitionId}:${characterId}`;
  const confirmed = confirmMechanismState(
    added.snapshot,
    instanceId,
    '2026-12-15T00:00:00.000Z',
    '玩家确认当前状态、次数与覆盖条件',
  );
  if (!confirmed.ok) throw new Error(confirmed.issues.map(item => item.detail).join('; '));
  return confirmed.snapshot;
}

function entryResult(report: CombatReport, id: string) {
  const result = report.entries.find(item => item.entryId === id);
  assert.ok(result, `missing result ${id}`);
  return result;
}

test('9.10 baseline template team applies new efficiency, chain and entropy rules and replays offline', () => {
  const characters = templateTeam([1413, 1211, 1209], { 1413: 6, 1211: 6, 1209: 6 });
  const entries = [
    templateHit(1413, '1413070010', 'q-弦剑'),
    templateHit(1413, '1413014003', 'q-沧澜兴'),
    templateHit(1413, '1413080010', 'q-其他'),
    templateHit(1209, '120920002', 'm-临界协议'),
    templateHit(1211, '1211000001', 'd-普攻'),
  ];
  const conditions = [
    'character.1413.chain6.bonus',
    'character.1209.inherent3.efficiency',
    'character.1209.chain6.bonus',
  ];
  const baseSnapshot = snapshotOf(characters, entries, conditions);
  const base = settle(baseSnapshot);
  let active = applyRule(baseSnapshot, 1413, 'character.1413.chain6.bonus');
  active = applyRule(active, 1209, 'character.1209.inherent3.efficiency', { energyRegen: 200 });
  active = applyRule(active, 1209, 'character.1209.chain6.bonus');
  active = applyRule(active, 1211, 'daniya.entropy-form.attack');
  const report = settle(active);

  const bonusDelta = (id: string) =>
    (entryResult(report, id).zones?.damageBonus ?? 0) - (entryResult(base, id).zones?.damageBonus ?? 0);
  assert.ok(Math.abs(bonusDelta('q-弦剑') - 0.4) < 1e-9);
  assert.ok(Math.abs(bonusDelta('q-沧澜兴') - 0.4) < 1e-9);
  assert.equal(bonusDelta('q-其他'), 0);
  assert.ok(
    (entryResult(report, 'q-弦剑').perHit?.expected ?? 0) > (entryResult(base, 'q-弦剑').perHit?.expected ?? 0),
  );

  const critDamage = (settled: CombatReport) =>
    entryResult(settled, 'm-临界协议').trace.find(step => step.step === 'crit-damage')?.value ?? 0;
  const critRate = (settled: CombatReport) =>
    entryResult(settled, 'm-临界协议').trace.find(step => step.step === 'crit-rate')?.value ?? 0;
  assert.ok(Math.abs(critDamage(report) - critDamage(base) - 100) < 1e-9);
  assert.ok(critRate(report) > critRate(base));
  assert.ok(Math.abs(bonusDelta('m-临界协议') - 4) < 1e-9);

  const dBase = entryResult(base, 'd-普攻');
  const dActive = entryResult(report, 'd-普攻');
  assert.ok((dActive.baseValue ?? 0) > (dBase.baseValue ?? 0));
  assert.ok((dActive.perHit?.expected ?? 0) > (dBase.perHit?.expected ?? 0));

  const restored = deserializeSnapshot(serializeSnapshot(active));
  assert.equal(restored.ok, true, restored.ok ? '' : restored.issues.map(item => item.detail).join('; '));
  if (!restored.ok) return;
  const replay = settle(restored.snapshot);
  assert.deepEqual(replay.totals, report.totals);
  assert.deepEqual(replay.entries, report.entries);
});

test('9.10 replacement template team uses scoped status and multiplier rules without leaking nearby hits', () => {
  const characters = templateTeam([1412, 1207, 1202], { 1412: 6, 1202: 1 });
  const entries = [
    templateHit(1412, '1412202811', 'x-符语爆破'),
    templateHit(1412, '1412001001', 'x-其他'),
    templateHit(1207, '120760201', 'l-凶噬'),
    templateHit(1207, '120710101', 'l-其他'),
    templateHit(1202, '1202009002', 'c-轰轰'),
    templateHit(1202, '1202001001', 'c-其他'),
  ];
  const conditions = [
    'character.1412.chain6.amplify',
    'character.1412.chain6.ignore',
    'character.1207.inherent2.multiplier',
    'character.1202.chain1.crit',
  ];
  const baseSnapshot = snapshotOf(characters, entries, conditions);
  const base = settle(baseSnapshot);
  let active = applyRule(baseSnapshot, 1412, 'character.1412.chain6.base');
  active = applyRule(active, 1412, 'character.1412.chain6.amplify', { stacks: 2 });
  active = applyRule(active, 1412, 'character.1412.chain6.ignore', { stacks: 2 });
  active = applyRule(active, 1207, 'character.1207.inherent2.multiplier');
  active = applyRule(active, 1202, 'character.1202.chain1.crit');
  const report = settle(active);

  const xBase = entryResult(base, 'x-符语爆破');
  const xActive = entryResult(report, 'x-符语爆破');
  const xOtherBase = entryResult(base, 'x-其他');
  const xOtherActive = entryResult(report, 'x-其他');
  assert.ok(Math.abs((xActive.zones?.damageBonus ?? 0) - (xBase.zones?.damageBonus ?? 0) - 0.3) < 1e-9);
  assert.ok(Math.abs((xActive.zones?.amplify ?? 1) - 1.3) < 1e-9);
  assert.ok(Math.abs((xActive.zones?.defense ?? 0) - (xBase.zones?.defense ?? 0)) > 1e-4);
  assert.ok(Math.abs((xOtherActive.zones?.damageBonus ?? 0) - (xOtherBase.zones?.damageBonus ?? 0) - 0.3) < 1e-9);
  assert.ok(Math.abs((xOtherActive.zones?.amplify ?? 1) - (xOtherBase.zones?.amplify ?? 1)) < 1e-9);
  assert.ok(Math.abs((xOtherActive.zones?.defense ?? 0) - (xOtherBase.zones?.defense ?? 0)) < 1e-12);

  const lBase = entryResult(base, 'l-凶噬');
  const lActive = entryResult(report, 'l-凶噬');
  assert.ok(Math.abs((lActive.perHit?.raw ?? 0) / (lBase.perHit?.raw ?? 1) - 1.5) < 1e-9);
  assert.equal(entryResult(report, 'l-其他').multiplierPercent, entryResult(base, 'l-其他').multiplierPercent);

  const cBase = entryResult(base, 'c-轰轰');
  const cActive = entryResult(report, 'c-轰轰');
  assert.ok((cActive.perHit?.expected ?? 0) > (cBase.perHit?.expected ?? 0));
  assert.ok(Math.abs((cActive.perHit?.expected ?? 0) - (cActive.perHit?.crit ?? 0)) < 1e-9);
  assert.deepEqual(entryResult(report, 'c-其他').perHit, entryResult(base, 'c-其他').perHit);
});

test('9.9 promoted echo rules require the lead echo and bind echo-only damage ids', () => {
  const characters = templateTeam([1604, 1209, 1413]);
  const rover = characters[0];
  assert.ok(rover.rebuild);
  const echoes = rover.rebuild.echoes;
  assert.ok(echoes[0]);
  echoes[0].id = 6000053;
  echoes[0].slot = 0;
  const hits = [
    entry({
      id: 'echo-hit',
      ownerId: 1604,
      element: 6,
      damageType: 5,
      multiplier: { kind: 'rate_lv', values: [1000], index: 0, damageId: '28001101' },
    }),
    entry({
      id: 'other-hit',
      ownerId: 1604,
      element: 6,
      damageType: 0,
      multiplier: { kind: 'manual', percent: 1000 },
    }),
  ];
  const conditions = ['echo.6000053.bonus'];
  const baseSnapshot = snapshotOf(characters, hits, conditions);
  const base = settle(baseSnapshot);
  const active = applyRule(baseSnapshot, 1604, 'echo.6000053.bonus');
  const report = settle(active);
  assert.ok(
    Math.abs(
      (entryResult(report, 'echo-hit').zones?.damageBonus ?? 0) -
        (entryResult(base, 'echo-hit').zones?.damageBonus ?? 0) -
        0.5,
    ) < 1e-9,
  );
  assert.equal(entryResult(report, 'other-hit').zones?.damageBonus, entryResult(base, 'other-hit').zones?.damageBonus);

  const wrong = structuredClone(rover);
  assert.ok(wrong.rebuild);
  const wrongEcho = wrong.rebuild.echoes[0];
  assert.ok(wrongEcho);
  wrongEcho.slot = 1;
  const wrongSnapshot = snapshotOf([wrong, characters[1], characters[2]], hits, conditions);
  assert.equal(addMechanism(wrongSnapshot, { definitionId: 'echo.6000053.bonus', characterId: 1604 }).ok, false);
});

test('9.9 promoted next-character echo rule requires one other beneficiary and only boosts that target', () => {
  const characters = templateTeam([1209, 1413]);
  const owner = characters[0];
  assert.ok(owner.rebuild);
  const echo = owner.rebuild.echoes[0];
  assert.ok(echo);
  echo.id = 6000052;
  echo.slot = 0;
  const hits = [templateHit(1209, '120900101', 'owner-hit'), templateHit(1413, '1413080010', 'next-hit')];
  const conditions = ['echo.6000052.next'];
  const baseSnapshot = snapshotOf(characters, hits, conditions);
  const base = settle(baseSnapshot);
  const added = addMechanism(baseSnapshot, { definitionId: 'echo.6000052.next', characterId: 1209 });
  if (!added.ok) throw new Error(added.issues.map(item => item.detail).join('; '));
  const instanceId = 'echo.6000052.next:1209';
  assert.equal(setMechanismTargets(added.snapshot, { instanceId, targetCharacterIds: [1209] }).ok, false);
  assert.equal(setMechanismTargets(added.snapshot, { instanceId, targetCharacterIds: [1209, 1413] }).ok, false);
  const targeted = setMechanismTargets(added.snapshot, { instanceId, targetCharacterIds: [1413] });
  assert.equal(targeted.ok, true, targeted.ok ? '' : targeted.issues.map(item => item.detail).join('; '));
  if (!targeted.ok) return;
  const confirmed = confirmMechanismState(targeted.snapshot, instanceId, '2026-12-15T00:00:00.000Z');
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const report = settle(confirmed.snapshot);
  const ownerBase = entryResult(base, 'owner-hit');
  const ownerActive = entryResult(report, 'owner-hit');
  assert.deepEqual(ownerActive.zones, ownerBase.zones);
  const nextBase = entryResult(base, 'next-hit');
  const nextActive = entryResult(report, 'next-hit');
  assert.ok((nextActive.zones?.damageBonus ?? 0) > (nextBase.zones?.damageBonus ?? 0));
});

test('9.9 promoted team fire resistance penetration applies only to fire damage', () => {
  const characters = templateTeam([1207, 1413]);
  const hits = [
    entry({
      id: 'fire-hit',
      ownerId: 1413,
      element: 2,
      damageType: 0,
      multiplier: { kind: 'manual', percent: 1000 },
    }),
    entry({
      id: 'aero-hit',
      ownerId: 1413,
      element: 4,
      damageType: 0,
      multiplier: { kind: 'manual', percent: 1000 },
    }),
  ];
  const baseSnapshot = snapshotOf(characters, hits, ['character.1207.inherent5.rongguang-base']);
  const base = settle(baseSnapshot);
  const active = applyRule(baseSnapshot, 1207, 'character.1207.inherent5.rongguang-base');
  const report = settle(active);
  assert.ok(
    Math.abs(
      (entryResult(report, 'fire-hit').zones?.resistance ?? 0) -
        (entryResult(base, 'fire-hit').zones?.resistance ?? 0) -
        0.03,
    ) < 1e-9,
  );
  assert.equal(entryResult(report, 'aero-hit').zones?.resistance, entryResult(base, 'aero-hit').zones?.resistance);
});

test('9.10 a saved snapshot with an older embedded definition replays without consulting the upgraded catalog', () => {
  const definitionId = 'character.1202.chain1.crit';
  const current = MECHANISM_CATALOG.find(item => item.id === definitionId);
  assert.ok(current);
  const characters = templateTeam([1202], { 1202: 1 });
  const entries = [templateHit(1202, '1202009002', 'c-轰轰')];
  const conditions = [definitionId];
  const baseSnapshot = snapshotOf(characters, entries, conditions);
  const base = settle(baseSnapshot);
  const active = applyRule(baseSnapshot, 1202, definitionId);
  const report = settle(active);
  assert.ok((report.entries[0].perHit?.expected ?? 0) > (base.entries[0].perHit?.expected ?? 0));

  const legacy = structuredClone(active);
  const plan = legacy.mechanisms;
  assert.ok(plan);
  const definition = plan.definitions.find(item => item.id === definitionId);
  const instance = plan.instances.find(item => item.definitionId === definitionId);
  assert.ok(definition);
  assert.ok(instance);
  definition.version = '0.9.0';
  definition.operations = [
    {
      id: 'legacy-damage-bonus',
      kind: 'damageEffect',
      effectKind: 'damageBonus',
      amount: { formula: 'constant', value: 50 },
    },
  ];
  instance.definitionVersion = '0.9.0';
  delete instance.confirmedDependency;
  const confirmed = confirmMechanismState(legacy, instance.id, '2026-12-15T00:00:00.000Z', '旧方案恢复确认');
  assert.equal(confirmed.ok, true, confirmed.ok ? '' : confirmed.issues.map(item => item.detail).join('; '));
  if (!confirmed.ok) return;
  const restored = deserializeSnapshot(serializeSnapshot(confirmed.snapshot));
  assert.equal(restored.ok, true, restored.ok ? '' : restored.issues.map(item => item.detail).join('; '));
  if (!restored.ok) return;
  const legacyReport = settle(restored.snapshot);
  const legacyEntry = legacyReport.entries[0];
  const legacyBase = base.entries[0];
  assert.ok(Math.abs((legacyEntry.zones?.damageBonus ?? 0) - (legacyBase.zones?.damageBonus ?? 0) - 0.5) < 1e-9);
  assert.ok(!legacyEntry.trace.some(step => step.step === 'crit-rate' && step.value === 100));
  const currentNow = catalogMechanisms({ mechanism: definitionId }).find(item => item.definition.id === definitionId);
  assert.equal(currentNow?.definition.version, '1.0.0');
});
