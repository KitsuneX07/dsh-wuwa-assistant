// Replace the template build with the project's own equipment, reusing the frozen set's legal echo
// slots. AFYG identifies only the lead, so the other four are taken from the template slot layout.
import assert from 'node:assert/strict';
import { buildFromRebuild } from '../../src/host/combat/build.ts';
import { contributionKey } from '../../src/shared/combat/units.ts';

export function equip(frozen, project) {
  const trial = structuredClone(frozen);
  const [enemy] = trial.enemies;
  assert.equal(enemy.level, project.enemy.level);
  assert.equal(project.enemy.defense, 792 + 8 * enemy.level);
  assert.equal(project.enemy.dmgReduction, 0);
  assert.deepEqual(
    project.timeline.timings.map(timing => timing.seconds),
    [28, 53, 78, 103, 120],
  );
  for (const [index, member] of trial.characters.entries()) {
    const input = project.current.team[index];
    assert.equal(input.character, member.name);
    assert.equal(input.weapon, member.template.weaponName);
    assert.equal(input.chain, member.chains);
    assert.equal(input.weaponRefinement, member.template.resonanceLevel);
    const set = frozen.characters.find(character =>
      input.sets.every(one => character.template.sets.includes(one.name)),
    );
    assert.ok(set, input.character);
    assert.ok(input.lead, `Missing AFYG lead for ${input.character}`);
    assert.deepEqual(input.sets.map(one => one.pieces).sort(), [2, 5]);
    assert.equal(input.echoes.flatMap(echo => echo.substats).length, 14);
    const slots = member.template.slots.toSorted(
      (left, right) => Number(right.name === input.lead.name) - Number(left.name === input.lead.name),
    );
    assert.equal(slots[0].name, input.lead.name);
    assert.equal(slots[0].cost, input.lead.cost);
    const rows = [...input.echoes];
    member.rebuild.echoes = slots.map(({ id, cost }, slot) => {
      const position = rows.findIndex(echo => echo.cost === cost);
      assert.ok(position >= 0, `${input.character} cost ${cost}`);
      const [row] = rows.splice(position, 1);
      const contributions = [row.mainStat, row.secondMainStat, ...row.substats].map(({ type, unit, value }) => {
        const stat = contributionKey(type.replace(/%$/, ''), unit === '%');
        assert.ok(stat, type);
        return {
          stat,
          amount: value,
          unit: unit === '%' ? 'percent' : 'points',
          origin: `echo:${slot}`,
          confidence: 'stated',
        };
      });
      // 绝息魄 has an outro condition, so it contributes no static lead bonus.
      if (slot === 0 && id === member.rebuild.echoes[0].id) {
        contributions.push(...member.rebuild.echoes[0].contributions.filter(entry => entry.origin.includes(':lead:')));
      }
      return { id, slot, contributions };
    });
    member.rebuild.sonataTiers = set.rebuild.sonataTiers;
    member.build = buildFromRebuild(member.rebuild);
    delete member.template;
  }
  return trial;
}
