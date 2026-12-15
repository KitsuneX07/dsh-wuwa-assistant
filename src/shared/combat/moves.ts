// Named combat moves parsed from a Nanoka character detail's `skill_trees[*].skill`.
//
// A *move row* is one `skill.level[L]` entry whose name is a damage line: exactly the visible row on
// the skill screen. A *segment* is one `+`-joined percentage term inside that row, such as
// `15.18%*2` or `8.76%*3+26.28%`. The segment's level columns are compared with the
// `skill.damage[id].rate_lv` curves of the same skill-tree node, so a row is tied to a Nanoka damage
// id only when the whole comparable curve matches.
//
// `parseMoveTree` and `matchMoveTree` are pure: no cache, network, locale or clock access. The host
// resolver in `src/host/combat/moves.ts` adds the versioned cache read and the plan-hit expansion.
//
// Three things this file deliberately does not do:
//   - `*N` is a display count, not a proven in-combat hit count; it is reported, never applied.
//   - Candidates with equal curves but different `(element, type, related_property)` are not picked.
//   - A curve that fits only after a constant scale or offset is not a match (that is a mechanism).

/** `rate_lv` and the displayed percent are ten-thousandths; one display step is 1 unit. */
export const MOVE_DISPLAY_HALF_STEP = 0.55;
/** Fewer overlapping level columns than this make an equal curve possible but not trustworthy. */
export const MOVE_MIN_COMPARABLE_LEVELS = 10;

const NON_DAMAGE_NAME = /(伤害减免|伤害加成|伤害提升|抗性)/;
const NON_DAMAGE_ROW = /(冷却|消耗|回复|持续时间|耐力|层数|次数|上限|间隔|时长)/;

/** Damage types a skill node normally settles as; a secondary hint, never a decision. */
export const EXPECTED_DAMAGE_TYPES: Record<string, number[]> = {
  常态攻击: [0, 1],
  重击: [1],
  共鸣技能: [4],
  共鸣解放: [2],
  变奏技能: [3],
  延奏技能: [7],
  共鸣回路: [0, 1, 2, 4, 5],
  固有技能: [],
  谐度破坏: [],
};

export function isMoveDamageRow(name: unknown): boolean {
  const text = String(name ?? '');
  if (!text.includes('伤害')) return false;
  if (NON_DAMAGE_NAME.test(text)) return false;
  return !NON_DAMAGE_ROW.test(text);
}

export interface MoveTerm {
  /** Percent as displayed, 15.18 for `15.18%`. */
  pct: number;
  /** Display count from `*N`; 1 when absent. */
  count: number;
}

/** `"8.76%*3+26.28%"` -> `[{pct:8.76,count:3},{pct:26.28,count:1}]`; undefined when not percentages. */
export function parseMovePercentTerms(expression: unknown): MoveTerm[] | undefined {
  if (typeof expression !== 'string') return undefined;
  const terms: MoveTerm[] = [];
  for (const part of expression.split('+')) {
    const match = /^(\d+(?:\.\d+)?)%(?:\*(\d+))?$/.exec(part.trim());
    if (!match) return undefined;
    const pct = Number(match[1]);
    if (!Number.isFinite(pct)) return undefined;
    terms.push({ pct, count: match[2] === undefined ? 1 : Number(match[2]) });
  }
  return terms.length > 0 ? terms : undefined;
}

export interface MoveSegment {
  /** Zero-based position inside the row. */
  index: number;
  /** The displayed term, e.g. `15.18%*2`. */
  display: string;
  /** One column per comparable level, in ten-thousandths of a percent. */
  curve: number[];
  /** Display count of this term. Never used as a hit count. */
  displayCount: number;
  /** Display count per level column. */
  countsPerLevel: number[];
}

export type MoveRowKind = 'damage' | 'unparseable' | 'meta';

export interface MoveRow {
  /** Stable id: `move:<characterId>:<nodeKey>:<rowKey>`. */
  id: string;
  characterId: number;
  characterName?: string;
  /** `skill_trees` object key. It is a node key, not a stable skill id. */
  nodeKey: string;
  /** `skill.level` object key: a row index inside the node, not a skill level. */
  rowKey: string;
  skillType: string;
  skillName?: string;
  skillId?: string;
  /** The displayed row name. */
  label: string;
  kind: MoveRowKind;
  /** Raw first display column, kept for unparseable rows. */
  display?: string;
  /** Number of level columns in the row. */
  columns?: number;
  segments: MoveSegment[];
}

export interface MoveDamageEntry {
  id: string;
  /** `skill_trees` node that declared this entry. */
  nodeKey: string;
  element: number;
  damageType: number;
  relatedProperty: string;
  curve: number[];
}

export interface MoveNode {
  key: string;
  description?: string;
  skillType: string;
  skillName?: string;
  skillId?: string;
}

export type MoveLinkKind = 'follow-up' | 'enhancement' | 'replacement' | 'conditional-boost';

export interface MoveLinkRowRef {
  id: string;
  label: string;
  nodeKey: string;
  skillType: string;
  skillName?: string;
}

/** A textual linkage hint resolved against this character's displayed damage rows. */
export interface MoveLink {
  id: string;
  kind: MoveLinkKind;
  nodeKey: string;
  skillName?: string;
  /** Section heading that carried the sentence, when the description has one. */
  context?: string;
  from: MoveLinkRowRef[];
  to: MoveLinkRowRef[];
  fromText?: string;
  toText?: string;
  /** Trigger/timing excerpt from the sentence, e.g. landing then pressing Basic attack. */
  when: string;
  effect?: string;
  /** Placeholder values referenced by this sentence, kept with their zero-based index. */
  params?: { index: number; value: string }[];
  /** Original sentence with Nanoka markup removed but placeholders intact. */
  quote: string;
  note?: string;
}

/** A trigger/enhancement sentence that could not be tied to rows with confidence. */
export interface MoveLinkHint {
  id: string;
  nodeKey: string;
  skillName?: string;
  context?: string;
  quote: string;
  reason: string;
  candidates?: { id: string; label: string }[];
}

/** Generic checklist returned with parsed links/hints so an unresolved sentence is not guessed. */
export const MOVE_LINK_CHECKLIST = [
  'Treat links as textual hints from this Nanoka version only; the quoted sentence and parameter values are authoritative.',
  'A follow-up points to a different displayed move row; choose it only when the rotation actually performs that cast/input. A deliberate dummy combo or another branch may keep the unlinked row.',
  'Same-node candidates (duplicate or ambiguous segments) are alternative damage entries for the same displayed row, not a different move; use damageId only to settle that segment.',
  'An enhancement changes the multiplier of the named target; use its displayed base row plus a reviewed, player-confirmed rule, and do not also pick an already-scaled variant entry for the same bonus.',
  'If a hint is unresolved, check the skill text and parameters manually, then record an explicit assumption or candidate instead of guessing a row.',
];

interface MoveLinkSeed {
  nodeKey: string;
  skillName?: string;
  section?: string;
  kind: MoveLinkKind;
  quote: string;
  when: string;
  effect?: string;
  params?: { index: number; value: string }[];
  fromText?: string;
  fromSearch?: boolean;
  fromUseHeading?: boolean;
  toTexts: string[];
  toUseHeading?: boolean;
  allowGroupTarget?: boolean;
  note?: string;
}

export interface ParsedMoveTree {
  characterId: number;
  characterName?: string;
  nodes: MoveNode[];
  rows: MoveRow[];
  entries: MoveDamageEntry[];
  /** Rows that are not damage lines (cooldowns, costs, descriptions). */
  metaRows: number;
  linkSeeds: MoveLinkSeed[];
}

/** One row's `param[0]` -> one curve per segment index, in ten-thousandth display units. */
export function rowSegmentCurves(
  param: unknown,
): { curves: number[][]; displays: string[]; counts: number[][] } | undefined {
  if (!Array.isArray(param)) return undefined;
  const columns = param.map(parseMovePercentTerms);
  if (columns.length === 0) return undefined;
  const first = columns[0];
  if (!first || first.length === 0) return undefined;
  const width = first.length;
  if (columns.some(terms => terms === undefined || terms.length !== width)) return undefined;
  const curves = Array.from({ length: width }, (_, index) =>
    columns.map(terms => Math.round((terms as MoveTerm[])[index].pct * 100)),
  );
  const counts = Array.from({ length: width }, (_, index) => columns.map(terms => (terms as MoveTerm[])[index].count));
  return {
    curves,
    counts,
    displays: first.map(term => (term.count > 1 ? `${term.pct}%*${term.count}` : `${term.pct}%`)),
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function finite(value: unknown): number | undefined {
  const amount = typeof value === 'string' ? Number(value) : value;
  return typeof amount === 'number' && Number.isFinite(amount) ? amount : undefined;
}

function plainNanokaText(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

interface DescriptionSection {
  heading?: string;
  lines: string[];
}

function descriptionSections(raw: string | undefined): DescriptionSection[] {
  if (!raw) return [];
  const sections: DescriptionSection[] = [];
  let current: DescriptionSection = { lines: [] };
  const push = () => {
    if (current.heading !== undefined || current.lines.length > 0) sections.push(current);
    current = { lines: [] };
  };
  const append = (value: string) => {
    for (const line of plainNanokaText(value).split(/\r?\n/)) {
      const text = line.trim();
      if (text) current.lines.push(text);
    }
  };
  const pattern = /<size=(\d+)>([\s\S]*?)<\/size>/g;
  let last = 0;
  for (const match of raw.matchAll(pattern)) {
    const index = match.index ?? 0;
    append(raw.slice(last, index));
    last = index + match[0].length;
    const size = Number(match[1]);
    const inner = plainNanokaText(match[2]).trim();
    if (size >= 20 && inner !== '') {
      push();
      current.heading = inner;
    } else if (inner !== '') {
      append(inner);
    }
  }
  append(raw.slice(last));
  push();
  return sections;
}

function descriptionSentences(lines: string[]): string[] {
  const sentences: string[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/^[·•\-\s]+/, '').trim();
    if (!cleaned) continue;
    for (const part of cleaned.split(/(?<=[。！？；])/)) {
      const sentence = part.trim();
      if (sentence) sentences.push(sentence);
    }
  }
  return sentences;
}

function parseChineseNumber(value: string): number | undefined {
  if (/^\d+$/.test(value)) return Number(value);
  const digits: Record<string, number> = {
    零: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  let total = 0;
  let current = 0;
  for (const char of value) {
    if (char in digits) current = digits[char];
    else if (char === '十') {
      total += (current || 1) * 10;
      current = 0;
    } else if (char === '百') {
      total += (current || 1) * 100;
      current = 0;
    } else return undefined;
  }
  return total + current;
}

const SKILL_MENTION_PREFIX =
  /^(?:普攻|重击|空中攻击|空中重击|闪避反击|共鸣技能|共鸣解放|变奏技能|延奏技能|谐度破坏)[·・.]?/;

function normalizeMoveReference(value: string): string {
  let text = plainNanokaText(value)
    .replace(/[\s\u3000]+/g, '')
    .replace(/「|」|『|』|【|】|\[|\]|（|）|\(|\)/g, '')
    .replace(/[，,。；;：:]/g, '');
  text = text.replace(/第([一二三四五六七八九十百零两\d]+)段/g, (_match, raw: string) => {
    const parsed = parseChineseNumber(raw);
    return parsed === undefined ? `第${raw}段` : `第${parsed}段`;
  });
  text = text.replace(/([一二三四五六七八九十])(段|蓄力)/g, (_match, raw: string, unit: string) => {
    const parsed = parseChineseNumber(raw);
    return parsed === undefined ? `${raw}${unit}` : `${parsed}${unit}`;
  });
  return text.replace(/伤害$/, '');
}

/** Base name and numeric segment of a displayed move row, for comparing earlier and linked segments. */
export function moveRowFamily(label: string): { base: string; segment?: number } {
  const normalized = normalizeMoveReference(label);
  const match = /第(\d+)段$/.exec(normalized);
  if (!match) return { base: normalized };
  return { base: normalized.slice(0, match.index), segment: Number(match[1]) };
}

function resolveMoveReference<T extends MoveRow>(text: string, rows: readonly T[]): T[] {
  const normalized = normalizeMoveReference(text);
  if (normalized === '') return [];
  const damageRows = rows.filter(row => row.kind === 'damage');
  const exact = damageRows.filter(row => normalizeMoveReference(row.label) === normalized);
  if (exact.length > 0) return exact;
  const stripped = normalized.replace(SKILL_MENTION_PREFIX, '');
  if (stripped !== normalized) {
    const strippedExact = damageRows.filter(row => normalizeMoveReference(row.label) === stripped);
    if (strippedExact.length > 0) return strippedExact;
  }
  for (const candidate of stripped === normalized ? [normalized] : [normalized, stripped]) {
    if (candidate === '') continue;
    const prefixed = damageRows.filter(row => {
      const label = normalizeMoveReference(row.label);
      return label.length > candidate.length && label.startsWith(candidate);
    });
    if (prefixed.length > 0) return prefixed;
  }
  return [];
}

function findMentionedMoveRows<T extends MoveRow>(text: string, rows: readonly T[]): T[] {
  const normalized = normalizeMoveReference(text);
  if (normalized === '') return [];
  const damageRows = rows.filter(row => row.kind === 'damage');
  const fullMatches = damageRows.filter(row => {
    const label = normalizeMoveReference(row.label);
    return label.length >= 3 && normalized.includes(label);
  });
  if (fullMatches.length > 0) return fullMatches;
  const strippedMatches = damageRows.filter(row => {
    const label = normalizeMoveReference(row.label).replace(SKILL_MENTION_PREFIX, '');
    return label.length >= 3 && normalized.includes(label);
  });
  return strippedMatches;
}

function placeholderValues(params: readonly unknown[] | undefined, text: string): { index: number; value: string }[] {
  const out: { index: number; value: string }[] = [];
  const seen = new Set<number>();
  for (const match of text.matchAll(/\{(\d+)\}/g)) {
    const index = Number(match[1]);
    if (seen.has(index)) continue;
    const value = params?.[index];
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    seen.add(index);
    out.push({ index, value: String(value) });
  }
  return out;
}

function renderPlaceholders(params: readonly unknown[] | undefined, text: string): string {
  return text.replace(/\{(\d+)\}/g, (token, index: string) => {
    const value = params?.[Number(index)];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : token;
  });
}

function cleanMovePhrase(raw: string): string {
  return raw
    .replace(/[「」『』【】]/g, '')
    .replace(/(?:攻击目标|目标).*$/, '')
    .replace(/造成.*$/, '')
    .replace(/[，,。；;：].*$/, '')
    .replace(/^[·•\-\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMoveLinkSeeds(
  nodeKey: string,
  skillName: string | undefined,
  rawDescription: string | undefined,
  params: readonly unknown[],
): MoveLinkSeed[] {
  const seeds: MoveLinkSeed[] = [];
  for (const section of descriptionSections(rawDescription)) {
    for (const quote of descriptionSentences(section.lines)) {
      const context = section.heading === undefined ? {} : { section: section.heading };
      const enhance = /下一次([^，。；：]+?)(?:获得|得到)(?:强化|强化效果)/.exec(quote);
      if (enhance) {
        const effectRaw = quote
          .slice(enhance.index + enhance[0].length)
          .replace(/^[：:，\s]+/, '')
          .trim();
        const before = quote.slice(0, enhance.index).replace(/[，,\s]*(?:使(?:自身)?)?$/, '');
        const cast = /施放([^，。；：]{1,40}?)(?=落地|时|后|，|。|；|$)/.exec(before);
        const sourceText = cast?.[1]?.trim();
        const sourceIsPronoun = sourceText !== undefined && /该技能|该招式/.test(sourceText);
        seeds.push({
          nodeKey,
          ...(skillName === undefined ? {} : { skillName }),
          ...context,
          kind: 'enhancement',
          quote,
          when: renderPlaceholders(params, before).trim(),
          ...(effectRaw === '' ? {} : { effect: renderPlaceholders(params, effectRaw) }),
          ...(effectRaw === '' ? {} : { params: placeholderValues(params, effectRaw) }),
          ...(sourceText === undefined || sourceIsPronoun ? { fromUseHeading: true } : { fromText: sourceText }),
          toTexts: [cleanMovePhrase(enhance[1])],
          note: 'Base row plus a reviewed/player-confirmed enhancement rule; do not also select a scaled variant for the same bonus.',
        });
        continue;
      }
      const follow = /(?:将会施放|可施放)([^，。；：]+)/.exec(quote);
      if (
        follow &&
        /(按下|短按|长按|普攻|重击|共鸣技能|共鸣解放)/.test(quote.slice(0, follow.index)) &&
        !quote.includes('替换为')
      ) {
        const targetTexts = follow[1].split('/').map(cleanMovePhrase).filter(Boolean);
        const cast = /施放([^，。；：]{1,40}?)(?=落地|时|后|，|。|；|$)/.exec(quote);
        const sourceText = cast?.[1]?.trim();
        const pronoun = sourceText !== undefined && /该技能|该招式/.test(sourceText);
        let fromText = sourceText !== undefined && !pronoun ? sourceText : undefined;
        if (fromText === undefined && !pronoun) {
          const after = /^([^，。；：]{1,30}?)(?:落地后|后(?:的)?一定时间内|后，)/.exec(quote);
          const candidate = after?.[1]?.trim();
          if (candidate && !/一定时间|该技能/.test(candidate)) fromText = candidate;
        }
        const when = renderPlaceholders(params, quote.slice(0, follow.index))
          .replace(/[，,。；\s]+$/, '')
          .trim();
        seeds.push({
          nodeKey,
          ...(skillName === undefined ? {} : { skillName }),
          ...context,
          kind: 'follow-up',
          quote,
          when,
          ...(fromText === undefined ? { fromUseHeading: true } : { fromText }),
          toTexts: targetTexts,
          ...(targetTexts.length > 1
            ? { note: 'The sentence lists alternatives; pick the one matching the current form or input.' }
            : {}),
        });
        continue;
      }
      const replace = /替换为([^。；]+)/.exec(quote);
      const replaceLeft = replace
        ? quote
            .slice(0, replace.index)
            .replace(/[，,\s]+$/, '')
            .trim()
        : '';
      const moveReplacement =
        replace !== null &&
        (/(技能|普攻|重击|空中攻击|闪避反击|变奏技能|共鸣解放|谐度破坏)/.test(replaceLeft) ||
          /[·・]/.test(replaceLeft));
      if (replace && moveReplacement) {
        const left = replaceLeft;
        const when = left.split(/[，,]/).slice(0, -1).join('，').trim();
        seeds.push({
          nodeKey,
          ...(skillName === undefined ? {} : { skillName }),
          ...context,
          kind: 'replacement',
          quote,
          when: renderPlaceholders(params, when === '' ? left : when).trim(),
          fromText: left,
          fromSearch: true,
          toTexts: [cleanMovePhrase(replace[1])],
          note: 'Replacement depends on the named state; choose the variant only when that state is declared.',
        });
        continue;
      }
      const selfBoost = /该技能[^。；]{0,12}(?:伤害倍率提升|倍率提升|伤害提升)/.exec(quote);
      if (selfBoost && section.heading !== undefined) {
        const when = quote
          .slice(0, selfBoost.index)
          .replace(/[，,\s]+$/, '')
          .trim();
        const effect = quote.slice(selfBoost.index).trim();
        seeds.push({
          nodeKey,
          ...(skillName === undefined ? {} : { skillName }),
          ...context,
          kind: 'conditional-boost',
          quote,
          when: renderPlaceholders(params, when).trim(),
          effect: renderPlaceholders(params, effect),
          params: placeholderValues(params, effect),
          fromUseHeading: false,
          toTexts: [],
          toUseHeading: true,
          allowGroupTarget: true,
          note: 'Conditional self boost for the rows under this section heading.',
        });
      }
    }
  }
  return seeds;
}

/**
 * Parse one character detail into move rows and damage entries.
 * Only `skill_trees` nodes that declare `skill.damage` or `skill.level` take part.
 */
export function parseMoveTree(detail: unknown, character: { id: number; name?: string }): ParsedMoveTree {
  const parsed: ParsedMoveTree = {
    characterId: character.id,
    ...(character.name === undefined ? {} : { characterName: character.name }),
    nodes: [],
    rows: [],
    entries: [],
    metaRows: 0,
    linkSeeds: [],
  };
  const trees = record(record(detail)?.skill_trees);
  if (!trees) return parsed;
  for (const [nodeKey, rawNode] of Object.entries(trees)) {
    const skill = record(record(rawNode)?.skill);
    if (!skill) continue;
    const skillType = typeof skill.type === 'string' ? skill.type : '技能';
    const skillName = typeof skill.name === 'string' && skill.name !== '' ? skill.name : undefined;
    const node: MoveNode = {
      key: nodeKey,
      skillType,
      ...(skillName === undefined ? {} : { skillName }),
      ...(finite(skill.id) === undefined ? {} : { skillId: String(skill.id) }),
    };
    if (typeof skill.desc === 'string' && skill.desc.trim()) {
      const params = Array.isArray(skill.param) ? skill.param : [];
      node.description = skill.desc
        .replace(/<[^>]+>/g, '')
        .replace(/\{(\d+)\}/g, (token, index) => {
          const value = params[Number(index)];
          return typeof value === 'string' || typeof value === 'number' ? String(value) : token;
        })
        .trim();
    }
    parsed.nodes.push(node);
    parsed.linkSeeds.push(
      ...extractMoveLinkSeeds(
        nodeKey,
        skillName,
        typeof skill.desc === 'string' ? skill.desc : undefined,
        Array.isArray(skill.param) ? skill.param : [],
      ),
    );

    const damage = record(skill.damage);
    for (const [entryId, rawEntry] of Object.entries(damage ?? {})) {
      const entry = record(rawEntry);
      const element = finite(entry?.element);
      const damageType = finite(entry?.type);
      if (!entry || element === undefined || damageType === undefined) continue;
      const curve = Array.isArray(entry.rate_lv) ? entry.rate_lv.map(value => finite(value) ?? 0) : [];
      parsed.entries.push({
        id: entryId,
        nodeKey,
        element,
        damageType,
        relatedProperty: typeof entry.related_property === 'string' ? entry.related_property : '',
        curve,
      });
    }

    const levels = record(skill.level);
    for (const [rowKey, rawLevel] of Object.entries(levels ?? {})) {
      const level = record(rawLevel);
      if (!level) continue;
      const label = String(level.name ?? '');
      const base = {
        id: `move:${character.id}:${nodeKey}:${rowKey}`,
        characterId: character.id,
        ...(character.name === undefined ? {} : { characterName: character.name }),
        nodeKey,
        rowKey,
        skillType,
        ...(skillName === undefined ? {} : { skillName }),
        ...(node.skillId === undefined ? {} : { skillId: node.skillId }),
        label,
      };
      if (!isMoveDamageRow(label)) {
        parsed.metaRows += 1;
        parsed.rows.push({ ...base, kind: 'meta', segments: [] });
        continue;
      }
      const columns = Array.isArray(level.param) ? level.param[0] : undefined;
      const first = Array.isArray(columns) && typeof columns[0] === 'string' ? columns[0] : undefined;
      const shapes = rowSegmentCurves(columns);
      if (!shapes) {
        parsed.rows.push({
          ...base,
          kind: 'unparseable',
          segments: [],
          ...(first === undefined ? {} : { display: first }),
          ...(Array.isArray(columns) ? { columns: columns.length } : {}),
        });
        continue;
      }
      parsed.rows.push({
        ...base,
        kind: 'damage',
        ...(first === undefined ? {} : { display: first }),
        columns: Array.isArray(columns) ? columns.length : 0,
        segments: shapes.curves.map((curve, index) => ({
          index,
          display: shapes.displays[index],
          curve,
          displayCount: shapes.counts[index][0],
          countsPerLevel: shapes.counts[index],
        })),
      });
    }
  }
  return parsed;
}

/** Equal when every comparable column is within the display half-step. */
export function sameMoveCurve(left: readonly number[], right: readonly number[]): boolean {
  const length = Math.min(left.length, right.length);
  if (length === 0) return false;
  for (let index = 0; index < length; index++) {
    if (Math.abs(left[index] - right[index]) > MOVE_DISPLAY_HALF_STEP) return false;
  }
  return true;
}

function curveResidual(left: readonly number[], right: readonly number[]): number {
  const length = Math.min(left.length, right.length);
  let residual = 0;
  for (let index = 0; index < length; index++) residual = Math.max(residual, Math.abs(left[index] - right[index]));
  return residual;
}

/** Constant ratio `right = left * k`; a scaled entry is a mechanism, not a named move. */
export function moveConstantRatio(left: readonly number[], right: readonly number[]): number | undefined {
  const length = Math.min(left.length, right.length);
  if (length === 0 || left[0] === 0) return undefined;
  const k = right[0] / left[0];
  if (!Number.isFinite(k) || k <= 0) return undefined;
  const tolerance = MOVE_DISPLAY_HALF_STEP * (1 + k);
  for (let index = 0; index < length; index++) {
    if (Math.abs(left[index] * k - right[index]) > tolerance) return undefined;
  }
  return k;
}

/** Constant offset `right = left + d`. */
export function moveConstantOffset(left: readonly number[], right: readonly number[]): number | undefined {
  const length = Math.min(left.length, right.length);
  if (length === 0) return undefined;
  const offset = right[0] - left[0];
  for (let index = 0; index < length; index++) {
    if (Math.abs(left[index] + offset - right[index]) > MOVE_DISPLAY_HALF_STEP) return undefined;
  }
  return offset;
}

export type MoveSegmentStatus = 'unique' | 'duplicate' | 'ambiguous' | 'unmatched';

export interface MatchedMoveSegment extends MoveSegment {
  /** Curve correspondence inside the same node. */
  status: MoveSegmentStatus;
  /** Candidate `skill.damage` ids, in node order. */
  candidates: string[];
  /** Distinct `element|type|related_property` of the candidates. */
  attributes: string[];
  /** Level columns that were actually compared. */
  comparableLevels: number;
  maxResidual: number;
  /** True when the equal curve covers fewer than `MOVE_MIN_COMPARABLE_LEVELS` columns. */
  lowEvidence: boolean;
  /** Candidates whose damage type fits the parent skill type; a hint, not a decision. */
  expectedTypeCandidates: string[];
}

export interface MatchedMoveRow extends Omit<MoveRow, 'segments'> {
  segments: MatchedMoveSegment[];
  /** Row-level state: every segment resolved, only interchangeable candidates, or review needed. */
  status: 'resolved' | 'duplicate' | 'review' | 'unparseable';
}

export type MoveOrphanKind = 'placeholder' | 'no-rows' | 'short-curve' | 'scaled' | 'offset' | 'unmapped';

export interface MatchedMoveEntry extends MoveDamageEntry {
  reachable: boolean;
  orphanKind?: MoveOrphanKind;
  /** Constant ratio or offset when the entry is a scaled/offset variant of a displayed row. */
  scale?: number;
  offset?: number;
}

export interface MoveCoverage {
  nodes: number;
  levelRows: number;
  damageRows: number;
  unparseableRows: number;
  metaRows: number;
  segments: number;
  unique: number;
  duplicate: number;
  ambiguous: number;
  unmatched: number;
  lowEvidence: number;
  entries: number;
  reachableEntries: number;
  orphanEntries: number;
  orphanKinds: Record<MoveOrphanKind, number>;
}

export interface MatchedMoveTree {
  characterId: number;
  characterName?: string;
  nodes: MoveNode[];
  rows: MatchedMoveRow[];
  entries: MatchedMoveEntry[];
  links: MoveLink[];
  hints: MoveLinkHint[];
  coverage: MoveCoverage;
}

function emptyOrphanCounts(): Record<MoveOrphanKind, number> {
  return { placeholder: 0, 'no-rows': 0, 'short-curve': 0, scaled: 0, offset: 0, unmapped: 0 };
}

/**
 * Attach each segment to the damage entries of its own skill-tree node.
 * Entries that no segment reaches are reported with their cause and are never turned into moves.
 */
function linkRef(row: MoveRow): MoveLinkRowRef {
  return {
    id: row.id,
    label: row.label,
    nodeKey: row.nodeKey,
    skillType: row.skillType,
    ...(row.skillName === undefined ? {} : { skillName: row.skillName }),
  };
}

function resolveMoveLinks(
  characterId: number,
  tree: ParsedMoveTree,
  rows: MatchedMoveRow[],
): { links: MoveLink[]; hints: MoveLinkHint[] } {
  const links: MoveLink[] = [];
  const hints: MoveLinkHint[] = [];
  const damageRows = rows.filter(row => row.kind === 'damage');
  for (const [index, seed] of tree.linkSeeds.entries()) {
    const id = `link:${characterId}:${seed.nodeKey}:${index + 1}`;
    const headingRows = (): MatchedMoveRow[] => {
      if (seed.section === undefined) return [];
      const resolved = resolveMoveReference(seed.section, rows);
      if (resolved.length > 0) return resolved;
      const nodeRows = damageRows.filter(row => row.nodeKey === seed.nodeKey);
      return nodeRows.length === 1 ? nodeRows : [];
    };
    let from: MatchedMoveRow[] = [];
    if (seed.fromUseHeading) from = headingRows();
    else if (seed.fromText !== undefined) {
      from = seed.fromSearch ? findMentionedMoveRows(seed.fromText, rows) : resolveMoveReference(seed.fromText, rows);
    }
    let to: MatchedMoveRow[] = [];
    let candidates: MatchedMoveRow[] = [];
    let reason = '';
    if (seed.toUseHeading) {
      to = headingRows();
      if (to.length === 0) reason = 'the section heading did not map to a displayed damage row';
    } else if (seed.toTexts.length === 0) {
      reason = 'no target move phrase was extracted from the sentence';
    } else {
      for (const targetText of seed.toTexts) {
        const matches = resolveMoveReference(targetText, rows);
        if (matches.length === 0) {
          reason = `target "${targetText}" does not match a displayed damage row`;
          break;
        }
        if (matches.length > 1) {
          reason = `target "${targetText}" matches ${matches.length} displayed damage rows; choose the exact row`;
          candidates = matches;
          break;
        }
        to.push(...matches);
      }
    }
    to = [...new Map(to.map(row => [row.id, row])).values()];
    if (reason === '' && to.length === 0) reason = 'no target move was resolved';
    if (reason === '' && from.length > 1) {
      reason = `source "${seed.fromText ?? seed.section ?? ''}" matches ${from.length} displayed damage rows; choose the exact row`;
      candidates = from;
    }
    if (reason === '' && seed.kind === 'follow-up' && from.length === 0) {
      reason = `source "${seed.fromText ?? seed.section ?? ''}" does not match a displayed damage row`;
    }
    if (
      reason === '' &&
      seed.kind === 'replacement' &&
      from.length === 0 &&
      !/(普攻|重击|空中攻击|闪避反击|共鸣技能|共鸣解放|变奏技能|延奏技能|谐度破坏)/.test(seed.fromText ?? '')
    ) {
      reason = 'replacement source is not a displayed damage row or a recognised move category';
    }
    if (reason !== '') {
      hints.push({
        id,
        nodeKey: seed.nodeKey,
        ...(seed.skillName === undefined ? {} : { skillName: seed.skillName }),
        ...(seed.section === undefined ? {} : { context: seed.section }),
        quote: seed.quote,
        reason,
        ...(candidates.length === 0 ? {} : { candidates: candidates.map(row => ({ id: row.id, label: row.label })) }),
      });
      continue;
    }
    const toText = seed.toTexts.join(' / ') || seed.section;
    links.push({
      id,
      kind: seed.kind,
      nodeKey: seed.nodeKey,
      ...(seed.skillName === undefined ? {} : { skillName: seed.skillName }),
      ...(seed.section === undefined ? {} : { context: seed.section }),
      from: from.map(linkRef),
      to: to.map(linkRef),
      ...(seed.fromText === undefined ? {} : { fromText: seed.fromText }),
      ...(toText === undefined || toText === '' ? {} : { toText }),
      when: seed.when,
      ...(seed.effect === undefined ? {} : { effect: seed.effect }),
      ...(seed.params === undefined || seed.params.length === 0 ? {} : { params: seed.params }),
      quote: seed.quote,
      ...(seed.note === undefined ? {} : { note: seed.note }),
    });
  }
  return { links, hints };
}

export function matchMoveTree(tree: ParsedMoveTree): MatchedMoveTree {
  const coverage: MoveCoverage = {
    nodes: 0,
    levelRows: tree.rows.length,
    damageRows: 0,
    unparseableRows: 0,
    metaRows: tree.metaRows,
    segments: 0,
    unique: 0,
    duplicate: 0,
    ambiguous: 0,
    unmatched: 0,
    lowEvidence: 0,
    entries: tree.entries.length,
    reachableEntries: 0,
    orphanEntries: 0,
    orphanKinds: emptyOrphanCounts(),
  };
  const rows: MatchedMoveRow[] = [];
  const entries: MatchedMoveEntry[] = tree.entries.map(entry => ({ ...entry, reachable: false }));
  const nodeKeys = new Set<string>();
  for (const row of tree.rows) nodeKeys.add(row.nodeKey);
  coverage.nodes = nodeKeys.size;

  const nodeSegments = new Map<string, MatchedMoveSegment[]>();
  const nodeRows = new Map<string, number>();
  for (const row of tree.rows) {
    if (row.kind === 'meta') {
      rows.push({ ...row, segments: [], status: 'unparseable' });
      continue;
    }
    if (row.kind === 'unparseable') {
      coverage.unparseableRows += 1;
      rows.push({ ...row, segments: [], status: 'unparseable' });
      continue;
    }
    coverage.damageRows += 1;
    nodeRows.set(row.nodeKey, (nodeRows.get(row.nodeKey) ?? 0) + 1);
    const expectedTypes = EXPECTED_DAMAGE_TYPES[row.skillType] ?? [];
    const candidatesOf = entries.filter(
      entry => entry.nodeKey === row.nodeKey && entry.element !== 0 && entry.curve.length > 0,
    );
    const segments: MatchedMoveSegment[] = row.segments.map(segment => {
      const candidates = candidatesOf.filter(entry => sameMoveCurve(segment.curve, entry.curve));
      const attributes = [
        ...new Set(candidates.map(item => `${item.element}|${item.damageType}|${item.relatedProperty}`)),
      ];
      const comparableLevels =
        candidates.length === 0
          ? 0
          : Math.min(...candidates.map(item => Math.min(segment.curve.length, item.curve.length)));
      const status: MoveSegmentStatus =
        candidates.length === 0
          ? 'unmatched'
          : candidates.length === 1
            ? 'unique'
            : attributes.length === 1
              ? 'duplicate'
              : 'ambiguous';
      return {
        ...segment,
        status,
        candidates: candidates.map(item => item.id),
        attributes,
        comparableLevels,
        maxResidual:
          candidates.length === 0 ? 0 : Math.max(...candidates.map(item => curveResidual(segment.curve, item.curve))),
        lowEvidence: status !== 'unmatched' && comparableLevels < MOVE_MIN_COMPARABLE_LEVELS,
        expectedTypeCandidates: candidates.filter(item => expectedTypes.includes(item.damageType)).map(item => item.id),
      };
    });
    coverage.segments += segments.length;
    for (const segment of segments) {
      coverage[segment.status] += 1;
      if (segment.lowEvidence) coverage.lowEvidence += 1;
    }
    const list = nodeSegments.get(row.nodeKey) ?? [];
    list.push(...segments);
    nodeSegments.set(row.nodeKey, list);
    rows.push({
      ...row,
      segments,
      status: segments.some(
        segment => segment.status === 'ambiguous' || segment.status === 'unmatched' || segment.lowEvidence,
      )
        ? 'review'
        : segments.some(segment => segment.status === 'duplicate')
          ? 'duplicate'
          : 'resolved',
    });
  }

  for (const row of rows) {
    if (row.kind !== 'damage') continue;
    for (const segment of row.segments) {
      for (const candidate of segment.candidates) {
        const entry = entries.find(item => item.id === candidate);
        if (entry) entry.reachable = true;
      }
    }
  }

  for (const entry of entries) {
    if (entry.reachable) {
      coverage.reachableEntries += 1;
      continue;
    }
    // Order matters: a placeholder is not a curve problem, and a short curve cannot be scaled reliably.
    const probes = nodeSegments.get(entry.nodeKey) ?? [];
    if (entry.element === 0 || entry.curve.length === 0 || entry.curve.every(value => value === 0)) {
      entry.orphanKind = 'placeholder';
    } else if ((nodeRows.get(entry.nodeKey) ?? 0) === 0) {
      entry.orphanKind = 'no-rows';
    } else if (entry.curve.length < MOVE_MIN_COMPARABLE_LEVELS) {
      entry.orphanKind = 'short-curve';
    } else {
      const scaledNode = rows.some(row => row.kind === 'damage' && row.nodeKey === entry.nodeKey);
      const scale = scaledNode
        ? probes
            .map(segment => moveConstantRatio(segment.curve, entry.curve))
            .find(k => k !== undefined && Math.abs(k - 1) > 1e-9)
        : undefined;
      const offset = scaledNode
        ? probes
            .map(segment => moveConstantOffset(segment.curve, entry.curve))
            .find(value => value !== undefined && Math.abs(value) > MOVE_DISPLAY_HALF_STEP)
        : undefined;
      if (scale !== undefined) {
        entry.orphanKind = 'scaled';
        entry.scale = scale;
      } else if (offset !== undefined) {
        entry.orphanKind = 'offset';
        entry.offset = offset;
      } else {
        entry.orphanKind = 'unmapped';
      }
    }
    coverage.orphanEntries += 1;
    coverage.orphanKinds[entry.orphanKind] += 1;
  }

  const { links, hints } = resolveMoveLinks(tree.characterId, tree, rows);
  return {
    characterId: tree.characterId,
    ...(tree.characterName === undefined ? {} : { characterName: tree.characterName }),
    nodes: tree.nodes,
    rows,
    entries,
    links,
    hints,
    coverage,
  };
}
