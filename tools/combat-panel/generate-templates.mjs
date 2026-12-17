// Run with the Nanoka zh character and sonata details in wuwa_db. Optional argument:
// a directory of downloaded echo.json and <weapon id>.json files for an offline rebuild.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultDatabasePath, openNanoka } from './lib/nanoka.mjs';
import { permanentLeadBonuses } from '../../src/shared/effects/lead-bonuses.ts';
import { nanokaBaseStats, nanokaWeakness, nanokaAttributeNodes, weaponInputFromNanoka, sonataTierInputs } from '../../src/host/combat/adapters.ts';
import { ELEMENT_BY_ID } from '../../src/shared/combat/units.ts';
import { detailUrl, indexUrl } from '../../src/host/db/upstream.ts';

const version = '3.8';
const db = openNanoka(defaultDatabasePath(), { version, lang: 'zh' });
async function source(file, url) {
  if (process.argv[2]) return JSON.parse(await readFile(join(process.argv[2], file), 'utf8'));
  const result = await fetch(url, { signal: AbortSignal.timeout(20000) });
  assert(result.ok, url);
  return result.json();
}
// Character IDs, primary set, lead Echo, optional two-piece sets (5, 3+2 or 1+2+2).
const recipes = [
  [[1102,1204,1402,1403,1501,1502,1601],8,6000052],
  [[1103,1106,1307,1405,1503],7,390080005], [[1505],7,6000060],
  [[1104],1,6000044], [[1105],13,6000105], [[1107],10,6000083],
  [[1108,1109,1110],30,6000199], [[1202,1203],2,390080007], [[1205],2,6000091],
  [[1206],14,6000084], [[1207],18,6000114], [[1208],22,6000120,2],
  [[1209],25,6000190], [[1210],27,6000191], [[1211],28,6000200], [[1212],35,6000217],
  [[1301,1305],3,6000088], [[1302,1303],13,6000089], [[1304],5,6000059],
  [[1306],20,6000121,3], [[1308],32,6000201,3,9], [[1309,1310,1312],37,6000225], [[1311],36,6000225],
  [[1404],4,6000086], [[1406,1407,1408],16,6000106], [[1409],17,6000106],
  [[1410],20,6000160,4], [[1411],21,6000116,4], [[1412],29,6000192], [[1413],34,6000221],
  [[1504],3,390080003], [[1506],11,6000092], [[1507],11,6000104], [[1508],23,6000167,6],
  [[1509],24,6000189], [[1510],26,6000189], [[1511],32,6000201,5,9], [[1512],38,6000223],
  [[1602,1603,1604,1605],6,6000090], [[1606],12,6000087], [[1607],12,6000082],
  [[1608],19,6000115,6], [[1610],33,6000218],
];
const index = await source('echo.json', indexUrl(version, 'echo'));
const weapons = new Map();
const templates = [];
for (const [ids,set,lead,second,third] of recipes) {
  const sets = [set,second,third].filter(Boolean);
  const groups = third ? [set,second,third,second,third] : second ? [set,set,second,set,second] : Array(5).fill(set);
  const slots = [];
  const costs = index[lead].intensity===1 ? [3,4,3,1,1] : [4,3,3,1,1];
  for (const [slot,cost] of costs.entries()) {
    const matches = id => index[id].group.includes(groups[slot]) && [1,3,4,4][index[id].intensity] === cost && !slots.some(s=>s.id===id);
    const id = slot===0 ? lead : Object.keys(index).map(Number).find(matches);
    assert(id && matches(id), `${set}/${lead} slot ${slot}`);
    slots.push({id,slot,cost,name:index[id].zh,setId:groups[slot]});
  }
  const sonatas = sets.map(id => db.sonataSet(id));
  const tiers = sonataTierInputs(Object.fromEntries(sonatas.map(s=>[s.id,s.set])),new Map(sets.map(id=>[id,groups.filter(n=>n===id).length]))).value;
  for (const id of ids) {
    const c = db.character(id);
    const wid = c.recommend.weapon[0];
    if (!weapons.has(wid)) weapons.set(wid,await source(`${wid}.json`,detailUrl(version,'zh','weapon',wid)));
    const w = weapons.get(wid);
    assert.equal(w.type,c.weapon);
    const weapon = weaponInputFromNanoka(w,{level:90,breach:6,resonanceLevel:1});
    const nodes = nanokaAttributeNodes(c);
    assert.equal(nodes.value?.length,8,JSON.stringify(nodes.issues));
    assert(weapon.value?.attack,JSON.stringify(weapon.issues));
    assert.notEqual(weapon.value.passive.status,'unparseable',w.name);
    const element = ELEMENT_BY_ID[c.element];
    for (const stat of tiers.flatMap(t=>t.contributions)) {
      if (stat.stat.startsWith('elementDmg:')) assert.equal(stat.stat,`elementDmg:${element}`,c.name);
    }
    const leadStats = permanentLeadBonuses(slots,element,c).map(({key,amount})=>[({elementDmg:`elementDmg:${element}`,resonanceSkillDmg:'skillDmg',resonanceLiberationDmg:'liberationDmg'})[key]??key,amount]);
    const skills = Object.values(c.skill_trees).flatMap(({skill})=>{
      if (!skill?.damage) return [];
      const damage = Object.entries(skill.damage).map(([id,{element,type,related_property,rate_lv}])=>({id,element,type,related_property,rate_lv:rate_lv?.slice(0,10)}));
      return damage.length ? [{name:skill.name,type:skill.type,damage}] : [];
    });
    const base = nanokaBaseStats(c,6,90);
    assert([base.atk,base.def,base.hp].every(Number.isFinite) && skills.length && tiers.length>=2, c.name);
    templates.push({id,name:c.name,element,base,weakness:nanokaWeakness(c),nodes:nodes.value,weapon:weapon.value,weaponName:w.name,sets:sonatas.map(s=>s.name),tiers,slots,leadStats,skills});
  }
}
db.close();
templates.sort((a,b)=>a.id-b.id);
assert.equal(new Set(templates.map(t=>t.id)).size,templates.length);
await writeFile(new URL('../../src/host/combat/templates.generated.json',import.meta.url),`{"version":"${version}","characters":[\n${templates.map(t=>JSON.stringify(t)).join(',\n')}\n]}\n`);
