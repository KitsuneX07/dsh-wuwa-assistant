import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseCalcFile } from '../src/shared/scoring/conditions.ts';
import { echoStatColors, scoreEcho, selectCalcMap, totalGrade } from '../src/shared/scoring/index.ts';
import calcFeibiBase from '../vendor/wwuid/character/菲比/calc.json' with { type: 'json' };
import calcFeibiLight from '../vendor/wwuid/character/菲比/calc-新光套.json' with { type: 'json' };
import calcHeart1 from '../vendor/wwuid/character/心/calc.json' with { type: 'json' };
import calcHeart3 from '../vendor/wwuid/character/心/calc-3链.json' with { type: 'json' };
import calcHeart45 from '../vendor/wwuid/character/心/calc-4-5链.json' with { type: 'json' };
import calcHeart6 from '../vendor/wwuid/character/心/calc-6链.json' with { type: 'json' };
import calcLock1 from '../vendor/wwuid/character/锁暝/calc.json' with { type: 'json' };
import calcLock23 from '../vendor/wwuid/character/锁暝/calc-2-3链.json' with { type: 'json' };
import calcLock45 from '../vendor/wwuid/character/锁暝/calc-4-5链.json' with { type: 'json' };
import calcLock6 from '../vendor/wwuid/character/锁暝/calc-6链.json' with { type: 'json' };
import calcLily from '../vendor/wwuid/character/莉莉/calc.json' with { type: 'json' };
import calcLuosela from '../vendor/wwuid/character/洛瑟菈/calc.json' with { type: 'json' };
import defaultCalc from '../vendor/wwuid/character/default/calc.json' with { type: 'json' };

const prop = (attributeName: string, attributeValue: string) => ({ attributeName, attributeValue });
const missing = prop('未收录词条', '100');
const lily = selectCalcMap('1512');
const grades = ['c', 'b', 'a', 's', 'ss', 'sss'];

const cases = [
  {
    cost: 1,
    main: [prop('生命', '22.8%'), prop('生命', '2280')],
    points: 22.8 * calcLily.main_props[1]['生命%'] + 2280 * calcLily.main_props[1].生命,
  },
  {
    cost: 3,
    main: [prop('生命', '30%'), prop('攻击', '100')],
    points: 30 * calcLily.main_props[3]['生命%'] + 100 * calcLily.main_props[3].攻击,
  },
  {
    cost: 4,
    main: [prop('暴击', '22%'), prop('攻击', '150')],
    points: 22 * calcLily.main_props[4].暴击 + 150 * calcLily.main_props[4].攻击,
  },
] as const;

for (const [index, { cost, main, points }] of cases.entries()) {
  test(`scores cost ${cost} using its main stats, substats, and maximum`, () => {
    const result = scoreEcho({
      cost,
      props: [...main, prop('生命', '7.9%'), prop('生命', '430'), prop('暴击伤害', '12.6%')],
      calcMap: lily,
    });
    const sub = calcLily.sub_props;
    const percent = (points + 7.9 * sub['生命%'] + 430 * sub.生命 + 12.6 * sub.暴击伤害) / calcLily.score_max[index];
    const levelIndex = calcLily.props_grade[index].reduce(
      (current, threshold, thresholdIndex) => (percent >= threshold ? thresholdIndex : current),
      0,
    );
    assert.deepEqual(result, { percent, score: Math.floor(percent * 5000) / 100, level: grades[levelIndex] });
  });
}

test('uses distinct weights for flat and percentage attack', () => {
  const calcMap = selectCalcMap('unknown');
  const calcPercent = (value: string) => scoreEcho({ cost: 3, props: [prop('攻击', value)], calcMap }).percent;
  assert.equal(calcPercent('100'), (defaultCalc.main_props[3].攻击 * 100) / defaultCalc.score_max[1]);
  assert.equal(calcPercent('100%'), (defaultCalc.main_props[3]['攻击%'] * 100) / defaultCalc.score_max[1]);
  const { percent } = scoreEcho({ cost: 1, props: [missing, missing, prop('攻击%', '10%')], calcMap });
  assert.equal(percent, (10 * defaultCalc.sub_props['攻击%']) / defaultCalc.score_max[0]);
});

test('multiplies each skill damage by its own skill weight', () => {
  const skills = ['普攻伤害加成', '重击伤害加成', '共鸣技能伤害加成', '共鸣解放伤害加成'];
  for (const [index, skill] of skills.entries()) {
    const props = [missing, missing, prop(skill, '10.1%')];
    const points = calcLily.sub_props.技能伤害加成 * calcLily.skill_weight[index] * 10.1;
    assert.equal(scoreEcho({ cost: 1, props, calcMap: lily }).percent, points / calcLily.score_max[0]);
    assert.equal(scoreEcho({ cost: 1, props, calcMap: { ...lily, skill_weight: undefined } }).percent, 0);
  }
});

test('only counts matching element damage when an element is provided', () => {
  const props = [prop('衍射伤害加成', '30%'), prop('攻击', '100')];
  const expected = (calcLily.main_props[3].属性伤害加成 * 30) / calcLily.score_max[1];
  for (const element of ['衍射', '', undefined]) {
    assert.equal(scoreEcho({ cost: 3, props, calcMap: lily, element }).percent, expected);
  }
  assert.deepEqual(scoreEcho({ cost: 3, props, calcMap: lily, element: '冷凝' }), { score: 0, percent: 0, level: 'c' });
});

test('treats missing weight keys as zero', () => {
  const props = [missing, missing, prop('toString', '100')];
  assert.deepEqual(scoreEcho({ cost: 3, props, calcMap: lily }), { score: 0, percent: 0, level: 'c' });
});

test('floors the displayed score to two decimals and leaves high scores uncapped', () => {
  const expectedPercent = (21.777 * calcLily.main_props[3]['生命%']) / calcLily.score_max[1];
  const result = scoreEcho({ cost: 3, props: [prop('生命', '21.777%')], calcMap: lily });
  assert.equal(result.percent, expectedPercent);
  assert.equal(result.score, Math.floor(expectedPercent * 50 * 100) / 100);
  assert.ok(result.score < Number((expectedPercent * 50).toFixed(2)));
  assert.ok(scoreEcho({ cost: 3, props: [prop('生命', '300%')], calcMap: lily }).score > 50);
});

test('grades totals against the selected scheme on a 250 point scale', () => {
  for (const [index, score] of [0, 120, 150, 175, 195, 210].entries()) {
    assert.equal(totalGrade(score, defaultCalc), grades[index]);
    if (index) assert.equal(totalGrade(score - 0.01, defaultCalc), grades[index - 1]);
  }
  assert.equal(totalGrade(210, { ...lily, total_grade: [0, 0.48, 0.6, 0.7, 0.78, 0.9] }), 'ss');
});

test('assigns the echo grade at and immediately below every threshold', () => {
  const cost = 3;
  const max = calcLily.score_max[1];
  const weight = calcLily.main_props[cost]['生命%'];
  for (const [index, threshold] of calcLily.props_grade[1].entries()) {
    const value = (threshold * max) / weight;
    const atThreshold = scoreEcho({ cost, props: [prop('生命', `${value}%`)], calcMap: lily });
    assert.ok(Math.abs(atThreshold.percent - threshold) < 1e-9);
    assert.equal(atThreshold.level, grades[index]);
    if (index > 0) {
      const below = scoreEcho({ cost, props: [prop('生命', `${value - 0.001}%`)], calcMap: lily });
      assert.equal(below.level, grades[index - 1]);
    }
  }
});

test('selects the chain template from the resonance chain count', () => {
  assert.deepEqual(selectCalcMap('1311', { chain: 6 }), calcHeart6);
  assert.deepEqual(selectCalcMap('1311', { chain: 5 }), calcHeart45);
  assert.deepEqual(selectCalcMap('1311', { chain: 4 }), calcHeart45);
  assert.deepEqual(selectCalcMap('1311', { chain: 3 }), calcHeart3);
  assert.deepEqual(selectCalcMap('1311', { chain: 2 }), calcHeart1);
  assert.deepEqual(selectCalcMap('1311', { chain: 1 }), calcHeart1);
  assert.deepEqual(selectCalcMap('1311'), calcHeart1);

  assert.deepEqual(selectCalcMap('1312', { chain: 6 }), calcLock6);
  assert.deepEqual(selectCalcMap('1312', { chain: 4 }), calcLock45);
  assert.deepEqual(selectCalcMap('1312', { chain: 2 }), calcLock23);
  assert.deepEqual(selectCalcMap('1312', { chain: 1 }), calcLock1);
  assert.deepEqual(selectCalcMap('1312'), calcLock1);
});

test('selects the sonata template for the five-piece set name', () => {
  assert.deepEqual(selectCalcMap('1506', { ph: '此间永驻之光' }), calcFeibiLight);
  assert.deepEqual(selectCalcMap('1506', { ph: '轻云出月' }), calcFeibiBase);
  assert.deepEqual(selectCalcMap('1506', { ph: '其他套装' }), calcFeibiBase);
  assert.deepEqual(selectCalcMap('1506'), calcFeibiBase);
});

test('keeps the single 1109 template from the WWUID data', () => {
  assert.deepEqual(selectCalcMap('1109'), calcLuosela);
  assert.deepEqual(selectCalcMap('1109', { chain: 6, ph: '羽落空尘之歌' }), calcLuosela);
});

test('skips unsupported conditions and normalizes comparisons and list membership', () => {
  const selected = chooseCalcFile(
    [
      { choose: 'invalid', key: 'threshold', op: '===', value: 6 },
      {
        choose: 'valid',
        op: '&&',
        sub: [
          { key: 'threshold', op: '=', value: 6 },
          { key: 'threshold', op: '!=', value: 7 },
          { key: 'threshold', op: '>=', value: '6' },
          { key: 'threshold', op: '<=', value: '6.0%' },
          { key: 'threshold', op: '<', value: 7 },
          { key: 'threshold', op: '>', value: 5 },
          { key: 'options', op: '=', value: [3, 8] },
          { key: 'options', op: '!in', value: [6] },
          {
            op: '||',
            sub: [
              { key: 'missing', op: '=', value: 6 },
              { op: '!', sub: [{ key: 'options', op: '!in', value: [8] }] },
            ],
          },
        ],
      },
    ],
    { threshold: '6%', options: ['3%', '8'] },
  );
  assert.equal(selected, 'valid');
});

test('colors effective substats and flags max rolls', () => {
  const lily = selectCalcMap('1512');
  assert.deepEqual(echoStatColors('生命', '580', lily), { name: 's', value: 'max' });
  assert.deepEqual(echoStatColors('生命', '470', lily), { name: 's', value: 's' });
  assert.deepEqual(echoStatColors('生命百分比', '11.6%', lily), { name: 's', value: 'max' });
  assert.deepEqual(echoStatColors('共鸣效率', '12.4%', lily), { name: 's', value: 'max' });
  assert.deepEqual(echoStatColors('暴击', '10.5%', lily), { name: 'a', value: 'max' });
  assert.deepEqual(echoStatColors('暴击', '9.3%', lily), { name: 'a', value: 'a' });
  assert.deepEqual(echoStatColors('攻击', '60', lily), {});

  const moning = selectCalcMap('1209');
  assert.deepEqual(echoStatColors('暴击', '6%', moning), { name: 'b', value: 'b' });
  assert.deepEqual(echoStatColors('热熔伤害加成', '10%', moning), { name: 'a', value: 'a' });
});

test('falls back to the default map for an unknown or unreleased role', () => {
  assert.deepEqual(selectCalcMap('unknown'), defaultCalc);
  assert.deepEqual(selectCalcMap('constructor'), defaultCalc);
  assert.deepEqual(selectCalcMap('1213'), defaultCalc);
  assert.deepEqual(selectCalcMap('1513'), defaultCalc);
});
