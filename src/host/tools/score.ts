import { asRecord } from '../../shared/protocol.ts';
import type { CharacterEcho, CharacterStat } from '../../shared/protocol.ts';
import { isGenericScheme, scoringConditions, scoringId } from '../../shared/scoring/calc-maps.ts';
import { scoreEcho, selectCalcMap } from '../../shared/scoring/index.ts';
import { fields, isTarget, output, target } from './common.ts';
import type { Text } from './common.ts';

type Echo = Pick<CharacterEcho, 'cost' | 'mainStats' | 'subStats' | 'slot'>;
const elements = ['冷凝', '热熔', '导电', '气动', '衍射', '湮灭'];
const elemental = elements.map(name => `${name}伤害加成`);
const flat = ['生命', '攻击', '防御'];
const percentages = [
  '暴击',
  '暴击伤害',
  '共鸣效率',
  '治疗效果加成',
  '属性伤害加成',
  '普攻伤害加成',
  '重击伤害加成',
  '共鸣技能伤害加成',
  '共鸣解放伤害加成',
  ...elemental,
];

function stats(raw: unknown, main: boolean, element: string | undefined, text: Text): CharacterStat[] {
  const record = asRecord(raw);
  if (!record) throw new Error(text.stats);
  const entries = Object.entries(record);
  if (main ? entries.length !== 2 : entries.length > 5) throw new Error(text.stats);
  const seen = new Set<string>();
  return entries.map(([key, value]) => {
    if (
      typeof value !== 'string' ||
      !/^\d+(?:\.\d+)?%?$/.test(value) ||
      !Number.isFinite(Number(value.replace('%', '')))
    )
      throw new Error(text.stats);
    const name = key.replace(/%$/, '').replace(/^暴击率$/, '暴击');
    const percent = value.endsWith('%');
    const identity = percent ? `${name}%` : name;
    if (
      seen.has(identity) ||
      (!flat.includes(name) && !percentages.includes(name)) ||
      (!percent && (!flat.includes(name) || key.endsWith('%')))
    )
      throw new Error(text.stats);
    if (elemental.includes(name) && !element) throw new Error(text.element);
    seen.add(identity);
    return { name, value };
  });
}

export function scoreBatch(
  id: string,
  element: string | undefined,
  chain: number | undefined,
  sonata: string | undefined,
  echoes: Echo[],
  text: Text,
  summary = false,
) {
  const calcMap = selectCalcMap(id, { chain, ph: sonata });
  const notices = new Set<string>();
  if (isGenericScheme(calcMap)) notices.add(text.fallback);
  for (const rule of scoringConditions(id) ?? []) {
    if (!('key' in rule)) continue;
    if (rule.key === 'chain' && chain === undefined) notices.add(text.missingChain);
    if (rule.key === 'ph' && sonata === undefined) notices.add(text.missingSonata);
  }
  let cents = 0;
  const results = [];
  for (const [index, echo] of echoes.entries()) {
    const { cost, mainStats, subStats } = echo;
    const slot = (echo.slot ?? index) + 1;
    // The Web model splits off one primary stat. The scorer treats the first two as main stats.
    const props = [...mainStats, ...subStats].map(stat => ({ attributeName: stat.name, attributeValue: stat.value }));
    if ((cost !== 1 && cost !== 3 && cost !== 4) || props.length < 2) {
      notices.add(text.unscored);
      results.push({ slot, score: null });
      continue;
    }
    const breakdown: { name: string; value: string; score: number }[] = [];
    const result = scoreEcho({
      cost,
      props,
      calcMap,
      element,
      onContribution: summary
        ? undefined
        : (prop, score) => {
            breakdown.push({ name: prop.attributeName, value: prop.attributeValue, score: Number(score.toFixed(4)) });
          },
    });
    if (!Number.isFinite(result.score)) {
      notices.add(text.unscored);
      results.push({ slot, score: null });
      continue;
    }
    cents += Math.round(result.score * 100);
    if (summary) continue;
    const partial = props.length < 7;
    if (partial) notices.add(text.partial);
    results.push({
      slot,
      score: result.score,
      grade: result.level.toUpperCase(),
      percent: Number((result.percent * 100).toFixed(2)),
      partial,
      breakdown,
    });
  }
  return { scheme: calcMap.name, totalScore: cents / 100, echoes: results, notices: [...notices] };
}

export function scoreTool(text: Text) {
  const values = { type: 'object', additionalProperties: { type: 'string' } };
  const echoFields = {
    cost: { type: 'integer', enum: [1, 3, 4] },
    mainStats: { ...values, minProperties: 2, maxProperties: 2, description: text.mainStats },
    subStats: { ...values, maxProperties: 5, description: text.subStats },
  };
  const properties = {
    character: { ...target, description: text.character },
    chain: { type: 'integer', minimum: 0, maximum: 6, description: text.chain },
    sonata: { type: 'string', description: text.sonata },
    element: { type: 'string', enum: elements, description: text.element },
    echoes: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      description: text.echoes,
      items: { type: 'object', properties: echoFields, required: Object.keys(echoFields), additionalProperties: false },
    },
  };
  return {
    name: 'wuwa_score',
    description: text.score,
    parameters: { type: 'object', properties, required: ['character', 'echoes'], additionalProperties: false },
    output: output(
      {
        scheme: { type: 'string' },
        totalScore: { type: 'number' },
        echoes: { type: 'array', items: { type: 'object' } },
      },
      ['scheme', 'totalScore', 'echoes'],
    ),
    async execute(raw: unknown) {
      const { character, chain, sonata, element, echoes } = fields(raw, properties, text.invalid);
      if (
        !isTarget(character) ||
        !Array.isArray(echoes) ||
        !echoes.length ||
        echoes.length > 20 ||
        (chain !== undefined && (typeof chain !== 'number' || !Number.isInteger(chain) || chain < 0 || chain > 6)) ||
        (sonata !== undefined && typeof sonata !== 'string') ||
        (element !== undefined && (typeof element !== 'string' || !elements.includes(element)))
      )
        throw new Error(text.invalid);
      const id = scoringId(String(character).trim());
      if (!id) throw new Error(text.unknown);
      const batch = echoes.map(item => {
        const { cost, mainStats, subStats } = fields(item, echoFields, text.stats);
        if (cost !== 1 && cost !== 3 && cost !== 4) throw new Error(text.stats);
        return {
          cost,
          mainStats: stats(mainStats, true, element, text),
          subStats: stats(subStats, false, element, text),
        };
      });
      return scoreBatch(id, element, chain, sonata, batch, text);
    },
  };
}
