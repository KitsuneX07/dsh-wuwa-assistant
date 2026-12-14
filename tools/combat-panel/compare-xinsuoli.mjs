// Optional live comparison. The v11 project export omits the character and weapon catalog.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { templates } from '../../src/host/combat/templates.ts';

async function loadPanel(root, profile) {
  const src = resolve(root, 'src');
  const path = join(src, 'lib/components/page/home/config/character-detail-utils.ts');
  // Supply the exported profile instead of loading the Svelte application's current selection.
  const source = readFileSync(path, 'utf8').replace(
    "import { getConditionProfile } from '$lib/project/calculation.store.svelte'",
    `const getConditionProfile = () => (${JSON.stringify(profile)})`,
  );
  const bundle = await build({
    stdin: { contents: source, loader: 'ts', resolveDir: src },
    tsconfigRaw: {},
    alias: {
      $lib: join(src, 'lib'),
      '$coconut-core': join(src, 'coconut-core'),
      '$coconut-config': join(src, 'coconut-config'),
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
  });
  return (await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`))
    .computeCharStats;
}

async function info(kind, name) {
  const url = `https://wuwa-afyg-share.200503.xyz/api/game/info/${kind}/${encodeURIComponent(name)}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `${url} ${response.status}`);
  return (await response.json()).info;
}

function checkSkills(member, character, echo, hits) {
  let count = 0;
  for (const skill of templates.get(member.id).skills) {
    const upstream = character.skills.find(s => s.name === skill.name && s.type === skill.type);
    for (const row of skill.damage) {
      const other = upstream.damage[row.id];
      for (const field of ['element', 'type', 'related_property']) assert.equal(other[field], row[field], row.id);
      assert.deepEqual(other.rate_lv.slice(0, row.rate_lv.length), row.rate_lv, row.id);
      count++;
    }
  }
  const distinct = new Set();
  for (const hit of hits) {
    const skills = hit.skillType === '声骸技能' ? [echo.skill] : character.skills.filter(s => s.type === hit.skillType);
    assert.ok(
      skills.some(s =>
        s.values.some(([name, rate, element]) => name === hit.hitName && rate === hit.ratio && element === hit.element),
      ),
      hit.hitName,
    );
    distinct.add(`${hit.skillType}/${hit.hitName}/${hit.ratio}`);
  }
  return { damageIds: count, skills: distinct.size };
}

export async function comparePanels(root, project, snapshot) {
  const compute = await loadPanel(root, project.current.conditionProfile);
  const { team } = project.current;
  const hits = project.timeline.damageBlocks.flatMap(block => block.skillHits);
  for (const [i, slot] of team.entries()) {
    const member = snapshot.characters[i];
    const [character, weapon, echo] = await Promise.all([
      info('character', slot.character),
      info('weapon', slot.weapon),
      info('echo', slot.lead.name),
    ]);
    for (const key of ['atk', 'hp', 'def']) assert.equal(character.lv90BaseStats[key], member.rebuild.base[key]);
    assert.equal(weapon.lv90BaseAtk, member.rebuild.weapon.attack);
    assert.equal(parseFloat(weapon.substat.value), member.rebuild.weapon.secondary[0].amount);
    assert.equal(echo.cost, slot.lead.cost);
    assert.ok(slot.sets.every(set => echo.groups.includes(set.name)));
    const coverage = checkSkills(
      member,
      character,
      echo,
      hits.filter(h => h.character === slot.character),
    );
    const panel = compute(
      slot,
      i,
      { [slot.character]: character },
      { [slot.weapon]: weapon },
      { characters: team },
      { buffSets: project.buffDeclarations },
    );
    const stats = member.build.stats;
    const deltas = {};
    function compare(key, value) {
      const delta = value - (stats[key] ?? 0);
      assert.ok(Number.isFinite(delta), key);
      if (Math.abs(delta) > 1e-9) deltas[key] = Number(delta.toFixed(6));
    }
    for (const key of ['atk', 'hp', 'def']) compare(key, panel[`${key}Total`]);
    for (const key of ['critRate', 'critDmg']) compare(key, panel[key]);
    compare('energyRegen', panel.recharge);
    compare('allDmg', panel.bonusDmg);
    compare(`elementDmg:${member.element}`, (panel.elementDmg[member.element] ?? 0) + panel.bonusDmg);
    for (const [key, label] of Object.entries({
      basicDmg: '普攻',
      heavyDmg: '重击',
      skillDmg: '共鸣技能',
      liberationDmg: '共鸣解放',
    }))
      compare(key, panel.typeDmg[label] ?? 0);
    console.log(member.name, coverage, 'AFYG', panel, 'AFYG minus plugin', deltas);
    const differences = ['atk', 'hp', 'def'].filter(key => deltas[key]);
    for (const key of differences) {
      const { white, flat, percent } = member.build.bases[key];
      const base = Math.round(white);
      assert.equal(panel[`${key}Total`], base + Math.round(flat + (base * percent) / 100));
      assert.equal(stats[key], Math.floor(white * (1 + percent / 100) + flat));
    }
    if (slot.lead.name === '解形煞') {
      assert.match(echo.skill.desc, /共鸣效率提升10\.00%/);
      assert.equal(deltas.energyRegen, -10);
      for (const buff of project.buffDeclarations) {
        for (const { ref } of buff.zones) {
          if (ref?.zoneId !== 'recharge' || ref.characterIdx !== i) continue;
          // Both readings already reach the declared cap. Coverage is checked separately.
          assert.ok(
            ref.discrete &&
              Math.floor((Math.min(panel.recharge, stats.energyRegen) - ref.threshold) / ref.divisor) *
                ref.multiplier >=
                ref.upper,
            buff.id,
          );
        }
      }
      delete deltas.energyRegen;
    }
    assert.deepEqual(Object.keys(deltas), differences);
  }
}
