import data from './templates.generated.json' with { type: 'json' };
import type {
  CombatCharacter,
  ContributionStat,
  RebuildInput,
  StatContribution,
  TemplateBuild,
} from '../../shared/combat/contracts.ts';
import { buildFromRebuild, characterFromBuild } from './build.ts';

interface Recipe extends Pick<RebuildInput, 'element' | 'base' | 'weakness' | 'nodes' | 'weapon'> {
  id: number;
  name: string;
  weaponName: string;
  sets: string[];
  slots: TemplateBuild['slots'];
  tiers: RebuildInput['sonataTiers'];
  leadStats: [ContributionStat, number][];
  skills: unknown[];
}
export const templateVersion = data.version;
export const templates = new Map((data.characters as unknown as Recipe[]).map(c => [c.id, c]));

// Standard 14 rolls across five slots. Each row occupies distinct slots, using
// the fourth legal tier for eight-tier stats and the second for four-tier stats.
function loadout(c: Recipe) {
  const healer = [1103, 1106, 1110, 1209, 1307, 1503, 1505, 1512].includes(c.id);
  const hp = [1103, 1110, 1212, 1409, 1505, 1512].includes(c.id);
  const def = [1209, 1303, 1601].includes(c.id);
  const scale = hp ? 'hpPct' : def ? 'defPct' : 'atkPct';
  const regen = c.id === 1206;
  const critWeapon = c.weapon?.secondary.some(s => s.stat === 'critRate');
  const substats: TemplateBuild['substats'] = healer
    ? [
        { stat: scale, count: 5, value: def ? 10.9 : 8.6 },
        { stat: 'energyRegen', count: 5, value: 9.2 },
        { stat: hp ? 'hpFlat' : def ? 'defFlat' : 'atkFlat', count: 4, value: hp ? 430 : def ? 50 : 40 },
      ]
    : [
        { stat: 'critRate', count: 5, value: 8.1 },
        { stat: 'critDmg', count: 5, value: 16.2 },
        { stat: regen ? 'energyRegen' : scale, count: 4, value: regen ? 9.2 : def ? 10.9 : 8.6 },
      ];
  const echoes = c.slots.map(({ id, cost, setId }, slot) => {
    const contributions: StatContribution[] = [];
    function add(kind: string, stat: ContributionStat, amount: number) {
      contributions.push({
        stat,
        amount,
        origin: `echo:${slot}:${kind}`,
        confidence: 'stated',
        unit: stat.endsWith('Flat') ? 'points' : 'percent',
      });
    }
    if (cost === 4) {
      if (healer) add('main', 'healingBonus', 26.4);
      else if (critWeapon) add('main', 'critDmg', 44);
      else add('main', 'critRate', 22);
    } else if (cost === 3) {
      if (healer || regen) add('main', 'energyRegen', 32);
      else add('main', `elementDmg:${c.element}`, 30);
    } else add('main', scale, hp ? 22.8 : 18);
    add('fixed', cost === 1 ? 'hpFlat' : 'atkFlat', cost === 1 ? 2280 : cost === 3 ? 100 : 150);
    for (const { stat, count, value } of substats) if (slot < count) add('sub', stat, value);
    if (slot === 0) for (const [i, [stat, amount]] of c.leadStats.entries()) add(`lead:${i}`, stat, amount);
    return { id, slot, cost, setId, contributions };
  });
  return { echoes, substats };
}

export function templateCharacter(c: Recipe): CombatCharacter {
  const { echoes, substats } = loadout(c);
  const rebuild: RebuildInput = {
    base: c.base,
    element: c.element,
    weakness: c.weakness,
    nodes: c.nodes,
    nodeState: 'complete',
    weapon: c.weapon && { ...c.weapon, resonanceLevel: 1 },
    echoes,
    sonataTiers: c.tiers,
  };
  const member = characterFromBuild({ ...c, level: 90 }, buildFromRebuild(rebuild), rebuild);
  member.chains = 0;
  member.template = {
    version: '1',
    gameVersion: templateVersion,
    skillLevel: 10,
    weaponName: c.weaponName,
    weaponLevel: 90,
    resonanceLevel: 1,
    sets: c.sets,
    slots: c.slots,
    substats,
  };
  return member;
}
