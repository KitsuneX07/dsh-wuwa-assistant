import assert from 'node:assert/strict';
import { buildFromRebuild, characterFromBuild } from '../../src/host/combat/index.ts';
import { applyEchoStats } from './lib/rotation-echoes.mjs';
import { templateCharacter } from '../../src/host/combat/templates.ts';

export function build(c, gear, fusion, echoRecipe = c) {
  assert.equal(c.name, gear.character);
  assert.equal(c.weaponName, gear.weapon);
  assert.equal(echoRecipe.slots[0].name, gear.lead);
  assert.ok(gear.triggerSets.some(t => t.name === echoRecipe.sets[0] && t.pieces === 5));
  const input = templateCharacter(c).rebuild;
  if (echoRecipe !== c) {
    const { echoes, sonataTiers } = templateCharacter(echoRecipe).rebuild;
    Object.assign(input, { echoes, sonataTiers });
  }
  applyEchoStats(input, gear, fusion && c.id === 1210 && { from: '攻击%', to: '热熔伤害加成' });
  // 莫宁 skill_trees.4 蓝图. Keep the shared recipe immutable.
  if (c.id === 1209) input.nodes = [...input.nodes, { stat: 'energyRegen', amount: 10, unit: 'percent',
    origin: 'character/1209/skill_trees.4', confidence: 'stated' }];
  return { ...characterFromBuild({ ...c, level: 90 }, buildFromRebuild(input), input), chains: 0 };
}

// Each pair is a representative damage id and the count of equal components in the level-10 display row.
export const amyRows = {
  '普攻·机兵第一段伤害': [[1210200101, 3]],
  '普攻·机兵第二段伤害': [[1210200201], [1210200202]],
  '普攻·机兵第三段伤害': [[1210200301, 6], [1210200304], [1210200305]],
  '普攻·机兵第四段伤害': [[1210200401], [1210200402]],
  '合击·突刺·启明之音伤害': [[1210110401, 3], [1210110404]],
  '以旋律穿越长空伤害': [[1210100801, 2], [1210100803]],
  '普攻·爱弥斯第一段伤害': [[1210100101]], '普攻·爱弥斯第二段伤害': [[1210100201], [1210100202], [1210100203]],
  '普攻·爱弥斯第三段伤害': [[1210100301, 3], [1210100304], [1210100305]],
  '普攻·爱弥斯第四段伤害': [[1210100401, 5], [1210100403]],
  '星辉破界而来·过载伤害': [[12101201010], [12101201020, 3]],
  '光翼共奏·登台伤害': [[12101105010, 4], [12101105030, 3], [12101105040]],
  '光翼共奏·降临伤害': [[12102105010], [12102105020, 6], [12102105030, 3], [12102105040, 3]],
  '重击·机兵·二段蓄力伤害': [[1210200602]], '星辉破界而来·终结伤害': [[12101202010]],
};
