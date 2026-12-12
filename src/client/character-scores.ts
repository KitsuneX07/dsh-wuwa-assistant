import type { Character } from '../shared/protocol.ts';
import { scoreEcho, selectCalcMap, totalGrade } from '../shared/scoring/index.ts';
import type { CalcMap, Grade } from '../shared/scoring/index.ts';

export interface CharacterScores {
  calcMap: CalcMap;
  scores: ({ score: number; level: Grade } | undefined)[];
  count: number;
  total: number;
  grade?: Grade;
}

// The roster replaces updated characters and retains the objects for unchanged rows.
const cache = new WeakMap<Character, CharacterScores>();

export function characterScores(character: Character): CharacterScores {
  const cached = cache.get(character);
  if (cached) return cached;
  const { items } = character.echoes;
  const calcMap = selectCalcMap(String(character.id), {
    chain: character.chainUnlocked,
    ph: items.find(({ sonata }) => sonata && sonata.pieces >= 5)?.sonata?.name,
  });
  let cents = 0;
  let count = 0;
  const scores = items.map(({ cost, mainStats, subStats }) => {
    if ((cost !== 1 && cost !== 3 && cost !== 4) || mainStats.length + subStats.length < 2) return undefined;
    const result = scoreEcho({
      cost,
      props: [...mainStats, ...subStats].map(stat => ({ attributeName: stat.name, attributeValue: stat.value })),
      calcMap,
      element: character.element.name,
    });
    if (!Number.isFinite(result.score)) return undefined;
    cents += Math.round(result.score * 100);
    count++;
    return result;
  });
  const total = cents / 100;
  const grade = count && count === items.length ? totalGrade(total, calcMap) : undefined;
  const summary = { calcMap, scores, count, total, grade };
  cache.set(character, summary);
  return summary;
}
