import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EFFECT_DATA_VERSION,
  leadEchoEffects,
  SONATA_EFFECT_SOURCE,
  sonataEffects,
} from '../src/client/effects/index.ts';

/** Counts pinned to the Nanoka version above; a regenerated catalog must update them. */
const expectedSetCount = 37;
const expectedLeadEchoCount = 38;

test('stores every sonata set with its piece thresholds', () => {
  assert.equal(EFFECT_DATA_VERSION, '3.8');
  assert.match(SONATA_EFFECT_SOURCE, /\/3\.8\/zh\/sonata\.json$/);
  assert.equal(sonataEffects.length, expectedSetCount);

  const ids = sonataEffects.map(set => set.id);
  assert.deepEqual(
    ids,
    [...ids].sort((left, right) => left - right),
    'sets are ordered by id',
  );
  assert.equal(new Set(ids).size, ids.length, 'set ids are unique');

  for (const set of sonataEffects) {
    assert.ok(Number.isInteger(set.id) && set.id > 0, `${set.name} has a game id`);
    assert.ok(set.name.trim(), `set ${set.id} has a name`);
    assert.ok(set.tiers.length > 0, `${set.name} defines at least one threshold`);
    const pieces = set.tiers.map(tier => tier.pieces);
    assert.deepEqual(
      pieces,
      [...pieces].sort((left, right) => left - right),
      `${set.name} thresholds are ordered`,
    );
    assert.equal(new Set(pieces).size, pieces.length, `${set.name} thresholds are unique`);
    for (const tier of set.tiers) {
      assert.ok([1, 2, 3, 5].includes(tier.pieces), `${set.name} uses a known threshold`);
      assert.ok(tier.desc.trim(), `${set.name} ${tier.pieces}-piece text is kept`);
      assert.ok(Array.isArray(tier.params), `${set.name} ${tier.pieces}-piece parameters are kept`);
      assert.ok(
        tier.params.every(value => typeof value === 'string'),
        `${set.name} parameters are strings`,
      );
    }
  }
});

test('keeps a three-piece set and its effects as written', () => {
  const ordered = sonataEffects.find(set => set.id === 19);
  assert.equal(ordered?.name, '失序彼岸之梦');
  assert.deepEqual(ordered?.tiers, [
    {
      pieces: 3,
      desc: '角色共鸣能量为{0}时，自身暴击率提升{1}，声骸技能伤害加成提升{2}。',
      params: ['0', '20%', '35%'],
    },
  ]);

  const havoc = sonataEffects.find(set => set.id === 6);
  assert.equal(havoc?.name, '沉日劫明');
  assert.deepEqual(
    havoc?.tiers.find(tier => tier.pieces === 2),
    { pieces: 2, desc: '湮灭伤害提升10%', params: ['10%'] },
  );
});

test('stores every echo whose skill grants a first-slot effect', () => {
  assert.equal(leadEchoEffects.length, expectedLeadEchoCount);
  const setIds = new Set(sonataEffects.map(set => set.id));
  const ids = leadEchoEffects.map(echo => echo.id);
  assert.deepEqual(
    ids,
    [...ids].sort((left, right) => left - right),
    'lead echoes are ordered by id',
  );
  assert.equal(new Set(ids).size, ids.length, 'echo ids are unique');

  for (const echo of leadEchoEffects) {
    assert.ok(Number.isInteger(echo.id) && echo.id > 0, `${echo.name} has a game id`);
    assert.ok(echo.name.trim(), `echo ${echo.id} has a name`);
    assert.match(`${echo.desc} ${echo.simpleDesc ?? ''}`, /首位/, `${echo.name} keeps its first-slot text`);
    assert.ok(echo.groups.length > 0, `${echo.name} names its possible sonata sets`);
    for (const group of echo.groups) assert.ok(setIds.has(group), `${echo.name} references set ${group}`);
    assert.ok(echo.params.length > 0, `${echo.name} keeps its skill parameters`);
    for (const row of echo.params) {
      assert.ok(Array.isArray(row) && row.length > 0, `${echo.name} has parameter rows`);
      assert.ok(
        row.every(value => typeof value === 'string'),
        `${echo.name} parameters are strings`,
      );
    }
  }
});

test('keeps the first-slot effects the panel must account for', () => {
  const hecate = leadEchoEffects.find(echo => echo.id === 6000115);
  assert.equal(hecate?.name, '梦魇·赫卡忒');
  assert.deepEqual(hecate?.groups, [19]);
  assert.match(hecate?.desc ?? '', /首位装配该声骸技能时，自身湮灭伤害加成提升\{1\}/);
  assert.deepEqual(hecate?.params[0], ['84.66%', '12.00%', '20.00%', '25']);

  const lorelei = leadEchoEffects.find(echo => echo.id === 6000082);
  assert.equal(lorelei?.name, '罗蕾莱');
  assert.deepEqual(lorelei?.groups, [12]);
  assert.deepEqual(lorelei?.params[0], ['225.00%', '12.00%', '12.00%', '25']);

  // A first-slot effect that only applies to named resonators stays whole.
  const jingleheim = leadEchoEffects.find(echo => echo.id === 6000191);
  assert.equal(jingleheim?.name, '辛吉勒姆');
  assert.match(jingleheim?.desc ?? '', /若装配角色为爱弥斯/);
  assert.equal(jingleheim?.params[0]?.[2], '25.00%');
});

test('keeps the character-specific and stateful effects unflattened', () => {
  const requiresRover = leadEchoEffects.find(echo => echo.id === 6000106);
  assert.equal(requiresRover?.name, '共鸣回响·芙露德莉斯');
  assert.match(requiresRover?.desc ?? '', /当装配角色为漂泊者·气动或卡提希娅时/);

  const stackedSet = sonataEffects.find(set => set.id === 3);
  assert.match(
    stackedSet?.tiers.find(tier => tier.pieces === 5)?.desc ?? '',
    /该效果可叠加两层/,
    'conditional set text stays as written for a later rule',
  );
});

test('keeps one row per echo name', () => {
  const names = leadEchoEffects.map(echo => echo.name);
  assert.equal(new Set(names).size, names.length);
});
