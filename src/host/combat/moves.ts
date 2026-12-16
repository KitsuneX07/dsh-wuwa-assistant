// Host side of the stage-8 move mapping: read the pinned Nanoka cache, then turn a matched move tree
// into named hits. The pure parse/match rules live in `src/shared/combat/moves.ts`.
//
// `loadMatchedMoveTree` never fetches: a missing or mismatched cache row is reported, not replaced
// with another version. `expandMoveHits` converts a caller's move reference into ordinary compact
// hits, so settlement keeps using the frozen `rate_lv` multiplier and the normal plan path.

import type {
  CombatCharacter,
  CombatIssue,
  CombatPlanState,
  GameDataRef,
  MoveHitRef,
} from '../../shared/combat/contracts.ts';
import type { CompactHit } from '../../shared/combat/service.ts';
import type {
  MatchedMoveEntry,
  MatchedMoveRow,
  MatchedMoveSegment,
  MatchedMoveTree,
  MoveLink,
  MoveLinkHint,
  MoveLinkRowRef,
} from '../../shared/combat/moves.ts';
import { MOVE_LINK_CHECKLIST, matchMoveTree, moveRowFamily, parseMoveTree } from '../../shared/combat/moves.ts';
import type { NanokaLookup } from './nanoka-read.ts';
import { findMoveVariant, type MoveVariantSpec } from './move-variants.ts';

/** Candidate ids kept on one segment; a candidate list is a diagnostic, not a settlement value. */
const CANDIDATE_LIMIT = 8;
export const MOVE_LIMIT = 60;
export const MOVE_ORPHAN_LIMIT = 20;
export const MOVE_LINK_LIMIT = 24;
export const MOVE_HINT_LIMIT = 10;

export type MoveResolution = 'damage-id' | 'duplicate' | 'chosen' | 'unresolved';

export interface MoveCatalogVariantOption {
  value: number;
  label: string;
  damageId: string;
  percent: number;
  element?: number;
  damageType?: number;
  relatedProperty?: string;
}

export interface MoveCatalogVariants {
  parameter: { id: string; name: string; unit: string; min: number; max: number };
  options: MoveCatalogVariantOption[];
  quote: string;
  refs: string[];
  note: string;
}

export interface MoveCatalogSegment {
  index: number;
  display: string;
  displayCount: number;
  /** Skill level the percent was taken at (1-based). */
  level: number;
  /** Percent per hit at `level`, from the resolved damage entry when one exists. */
  percent: number;
  /** Level columns of the displayed row. */
  levels: number;
  /** Level columns of the resolved damage entry. */
  settledLevels?: number;
  status: MatchedMoveSegment['status'];
  lowEvidence: boolean;
  comparableLevels: number;
  attributes: string[];
  candidates: string[];
  expectedTypeCandidates: string[];
  damageId?: string;
  element?: number;
  damageType?: number;
  relatedProperty?: string;
  resolution: MoveResolution;
  /** How a caller can disambiguate; empty when the segment is already usable. */
  resolve: string[];
  /** Evidence-backed choices when the displayed row maps to several entries by a declared rule. */
  variants?: MoveCatalogVariants;
}

export interface MoveCatalogRowLink {
  linkId: string;
  kind: MoveLink['kind'];
  to: MoveLinkRowRef[];
  when: string;
  effect?: string;
  context?: string;
  note?: string;
}

export interface MoveCatalogRow {
  id: string;
  label: string;
  skill: { type: string; name?: string; id?: string };
  nodeKey: string;
  columns: number;
  status: MatchedMoveRow['status'];
  segments: MoveCatalogSegment[];
  /** Outgoing follow-up/effect links from this row (full sentences are in the catalog `links`). */
  links?: MoveCatalogRowLink[];
}

export interface MoveCatalogUnreachable {
  id: string;
  /** Why the entry is not reachable from a displayed row. */
  reason: string;
  element: number;
  damageType: number;
  relatedProperty: string;
}

export interface MoveCatalogAction {
  nodeKey: string;
  type: string;
  name?: string;
  damageRows: number;
  /** Suggested compact action for a no-damage or entry skill, when the skill type is unambiguous. */
  action?: 'outro' | 'intro';
}

export interface MoveCatalog {
  characterId: number;
  characterName?: string;
  gameData: { version: string; lang: string; fetchedAt?: string };
  /** Where the multiplier preview level came from. */
  levelBasis: 'frozen' | 'default';
  coverage: MatchedMoveTree['coverage'];
  skills: MatchedMoveTree['nodes'];
  /** All skill-tree entries including no-damage actions such as outro/intro skills. */
  actions: MoveCatalogAction[];
  moves: MoveCatalogRow[];
  unreachable: MoveCatalogUnreachable[];
  /** Versioned textual linkage hints resolved against this character's displayed rows. */
  links: MoveLink[];
  /** Trigger/enhancement sentences that did not resolve to rows with confidence. */
  hints: MoveLinkHint[];
  /** Generic checklist for using links/hints without guessing or double-counting. */
  checklist: string[];
  /** Set independently so a notice can name the limit that was hit. */
  truncated: { moves: boolean; unreachable: boolean; links: boolean; hints: boolean };
}

export interface MatchedMoveSource {
  matched: MatchedMoveTree;
  fetchedAt?: string;
}

export interface LoadMoveTreeRequest {
  characterId: number;
  characterName?: string;
  version: string;
  lang: string;
}

type Loaded =
  | { ok: true; value: MatchedMoveSource }
  | { ok: false; code: 'missing-cache' | 'version-mismatch'; issues: CombatIssue[] };

/**
 * Read one character's versioned detail and match its rows. The cache row must be the exact
 * game-data version and language the plan uses; anything else is refused with a located issue.
 */
export function loadMatchedMoveTree(lookup: NanokaLookup | undefined, request: LoadMoveTreeRequest): Loaded {
  const hit = lookup?.character(request.characterId);
  if (!hit) {
    return {
      ok: false,
      code: 'missing-cache',
      issues: [
        issue(
          'missing-input',
          `character.${request.characterId}`,
          `Nanoka ${request.version}/${request.lang} detail for ${request.characterId} is not cached; named moves need the versioned character detail, and the bundled template carries no row text`,
        ),
      ],
    };
  }
  if (hit.version !== request.version || hit.lang !== request.lang) {
    return {
      ok: false,
      code: 'version-mismatch',
      issues: [
        issue(
          'invalid-value',
          `character.${request.characterId}.version`,
          `cached Nanoka ${hit.version}/${hit.lang} does not match ${request.version}/${request.lang}`,
        ),
      ],
    };
  }
  const parsed = parseMoveTree(hit.data, {
    id: request.characterId,
    ...(request.characterName === undefined ? {} : { name: request.characterName }),
  });
  return {
    ok: true,
    value: {
      matched: matchMoveTree(parsed),
      ...(hit.fetchedAt === undefined ? {} : { fetchedAt: hit.fetchedAt }),
    },
  };
}

export interface MoveCatalogViewOptions {
  gameData: GameDataRef;
  levelFor?: (skill: { type: string; name?: string }) => number;
  skill?: string;
  move?: string;
  includeUnresolved?: boolean;
  limit?: number;
}

/** Build the bounded, Agent-facing view. Filters apply before the limit so a query stays small. */
export function moveCatalogView(source: MatchedMoveSource, options: MoveCatalogViewOptions): MoveCatalog {
  const limit = options.limit ?? MOVE_LIMIT;
  const levelFor = options.levelFor ?? (() => 10);
  const matched = source.matched;
  const moves: MoveCatalogRow[] = [];
  let movesTruncated = false;
  for (const row of matched.rows) {
    if (row.kind !== 'damage') continue;
    if (!matchesFilter(row, options)) continue;
    if (options.includeUnresolved === false && row.status !== 'resolved' && row.status !== 'duplicate') continue;
    if (moves.length >= limit) {
      movesTruncated = true;
      break;
    }
    const level = levelFor({ type: row.skillType, ...(row.skillName === undefined ? {} : { name: row.skillName }) });
    moves.push({
      id: row.id,
      label: row.label,
      skill: {
        type: row.skillType,
        ...(row.skillName === undefined ? {} : { name: row.skillName }),
        ...(row.skillId === undefined ? {} : { id: row.skillId }),
      },
      nodeKey: row.nodeKey,
      columns: row.columns ?? 0,
      status: row.status,
      segments: row.segments.map(segment => segmentView(segment, matched.entries, level, matched.characterId, row.id)),
    });
  }
  const includedIds = new Set(moves.map(row => row.id));
  const includedNodes = new Set(moves.map(row => row.nodeKey));
  const filteredLinks = matched.links.filter(
    link =>
      [...link.from, ...link.to].some(ref => includedIds.has(ref.id)) ||
      (options.move === undefined && includedNodes.has(link.nodeKey)),
  );
  const links = filteredLinks.slice(0, MOVE_LINK_LIMIT);
  const linksTruncated = filteredLinks.length > links.length;
  for (const row of moves) {
    const outgoing = links.filter(link => link.from.some(ref => ref.id === row.id));
    if (outgoing.length === 0) continue;
    row.links = outgoing.map(link => ({
      linkId: link.id,
      kind: link.kind,
      to: link.to,
      when: link.when,
      ...(link.effect === undefined ? {} : { effect: link.effect }),
      ...(link.context === undefined ? {} : { context: link.context }),
      ...(link.note === undefined ? {} : { note: link.note }),
    }));
  }
  const filteredHints = matched.hints.filter(
    hint =>
      includedNodes.has(hint.nodeKey) ||
      (options.move !== undefined && hint.candidates?.some(candidate => includedIds.has(candidate.id))) ||
      (options.move === undefined && hint.candidates?.some(candidate => includedIds.has(candidate.id))),
  );
  const hints = filteredHints.slice(0, MOVE_HINT_LIMIT);
  const hintsTruncated = filteredHints.length > hints.length;
  const unreachable: MoveCatalogUnreachable[] = [];
  let unreachableTruncated = false;
  for (const entry of matched.entries) {
    if (entry.reachable) continue;
    if (unreachable.length >= MOVE_ORPHAN_LIMIT) {
      unreachableTruncated = true;
      break;
    }
    unreachable.push({
      id: entry.id,
      reason: entry.orphanKind ?? 'unmapped',
      element: entry.element,
      damageType: entry.damageType,
      relatedProperty: entry.relatedProperty,
    });
  }
  const actionTypes = new Set([
    '常态攻击',
    '共鸣技能',
    '共鸣解放',
    '固有技能',
    '变奏技能',
    '共鸣回路',
    '延奏技能',
    '谐度破坏',
  ]);
  const actions: MoveCatalogAction[] = matched.nodes
    .filter(node => actionTypes.has(node.skillType))
    .map(node => {
      const damageRows = matched.rows.filter(row => row.kind === 'damage' && row.nodeKey === node.key).length;
      const action =
        node.skillType === '延奏技能'
          ? ('outro' as const)
          : node.skillType === '变奏技能'
            ? ('intro' as const)
            : undefined;
      return {
        nodeKey: node.key,
        type: node.skillType,
        ...(node.skillName === undefined ? {} : { name: node.skillName }),
        damageRows,
        ...(action === undefined ? {} : { action }),
      };
    });
  return {
    characterId: matched.characterId,
    ...(matched.characterName === undefined ? {} : { characterName: matched.characterName }),
    gameData: {
      version: options.gameData.version,
      lang: options.gameData.lang,
      ...(source.fetchedAt === undefined ? {} : { fetchedAt: source.fetchedAt }),
    },
    levelBasis: options.levelFor === undefined ? 'default' : 'frozen',
    coverage: matched.coverage,
    skills: matched.nodes.filter(node =>
      options.skill !== undefined && options.move === undefined
        ? node.skillName === options.skill.trim() || node.skillType === options.skill.trim()
        : includedNodes.has(node.key),
    ),
    actions,
    moves,
    unreachable,
    links,
    hints,
    checklist: links.length > 0 || hints.length > 0 ? [...MOVE_LINK_CHECKLIST] : [],
    truncated: {
      moves: movesTruncated,
      unreachable: unreachableTruncated,
      links: linksTruncated,
      hints: hintsTruncated,
    },
  };
}

function matchesFilter(row: MatchedMoveRow, options: MoveCatalogViewOptions): boolean {
  if (options.move !== undefined) {
    const key = options.move.trim();
    if (row.id !== key && row.label !== key) return false;
  }
  if (options.skill !== undefined) {
    const key = options.skill.trim();
    if (row.skillType !== key && row.skillName !== key) return false;
  }
  return true;
}

interface MovePick {
  value?: string;
  resolution: MoveResolution;
  resolve?: string[];
  detail?: string;
}

function segmentView(
  segment: MatchedMoveSegment,
  entries: MatchedMoveEntry[],
  requestedLevel: number,
  characterId: number,
  rowId: string,
): MoveCatalogSegment {
  const levels = segment.curve.length;
  const level = Math.min(Math.max(Math.trunc(requestedLevel) || 1, 1), Math.max(levels, 1));
  const picked = pickDamageId(segment);
  const entry = picked.value === undefined ? undefined : entries.find(item => item.id === picked.value);
  const curve = entry?.curve.length ? entry.curve : segment.curve;
  const levelIndex = Math.min(level, curve.length) - 1;
  const count = segment.countsPerLevel[level - 1] ?? segment.displayCount;
  const display = `${((curve[levelIndex] ?? 0) / 100).toFixed(2)}%${count > 1 ? `*${count}` : ''}`;
  const spec = findMoveVariant(characterId, rowId, segment.index);
  const variants =
    spec === undefined
      ? undefined
      : {
          parameter: spec.parameter,
          options: spec.options.flatMap(option => {
            const candidate = entries.find(item => item.id === option.damageId);
            if (!candidate) return [];
            const optionLevel = Math.min(level, candidate.curve.length) - 1;
            return [
              {
                value: option.value,
                label: option.label,
                damageId: option.damageId,
                percent: (candidate.curve[optionLevel] ?? 0) / 100,
                element: candidate.element,
                damageType: candidate.damageType,
                relatedProperty: candidate.relatedProperty,
              },
            ];
          }),
          quote: spec.quote,
          refs: spec.refs,
          note: spec.note,
        };
  return {
    index: segment.index,
    display,
    displayCount: segment.displayCount,
    level,
    percent: (curve[levelIndex] ?? 0) / 100,
    levels,
    ...(entry === undefined ? {} : { settledLevels: entry.curve.length }),
    status: segment.status,
    lowEvidence: segment.lowEvidence,
    comparableLevels: segment.comparableLevels,
    attributes: segment.attributes,
    candidates: segment.candidates.slice(0, CANDIDATE_LIMIT),
    expectedTypeCandidates: segment.expectedTypeCandidates.slice(0, CANDIDATE_LIMIT),
    ...(entry === undefined
      ? {}
      : {
          damageId: entry.id,
          element: entry.element,
          damageType: entry.damageType,
          relatedProperty: entry.relatedProperty,
        }),
    resolution: spec === undefined ? picked.resolution : 'unresolved',
    resolve: spec === undefined ? (picked.resolve ?? []) : ['choose-variant-damage-id'],
    ...(variants === undefined ? {} : { variants }),
  };
}

/** Same decision the plan expansion makes, so a query and a hit cannot disagree. */
function pickDamageId(segment: MatchedMoveSegment): MovePick {
  if (segment.lowEvidence)
    return {
      resolution: 'unresolved',
      resolve: ['supply-damage-id'],
      detail: 'the equal curve covers too few levels to confirm; supply damageId',
    };
  if (segment.status === 'unmatched')
    return {
      resolution: 'unresolved',
      resolve: ['supply-multiplier-element-type'],
      detail: 'no damage row shares this segment curve; supply multiplierPercent, element and damageType',
    };
  if (segment.status === 'ambiguous')
    return {
      resolution: 'unresolved',
      resolve: ['supply-damage-id'],
      detail: 'candidates differ in element or damage type; choose one with damageId',
    };
  if (segment.status === 'unique') return { value: segment.candidates[0], resolution: 'damage-id', resolve: [] };
  return { value: segment.candidates[0], resolution: 'duplicate', resolve: [] };
}

function issue(code: CombatIssue['code'], path: string, detail: string): CombatIssue {
  return { code, severity: 'error', path, detail };
}

export interface MoveExpansionContext {
  actionResources?: CombatPlanState['actionResources'];
  characters: CombatCharacter[];
  gameData: GameDataRef;
  nanoka?: NanokaLookup;
}

export type MoveExpansion =
  | {
      ok: true;
      hits: CompactHit[];
      attribution: Map<string, MoveHitRef>;
      coreVariants: Map<string, { damageId: string; values: number[] }[]>;
      displayHits: boolean;
      sourceIndex: Map<string, number>;
    }
  | { ok: false; issues: CombatIssue[] };

const MOVE_OVERRIDE_FIELDS = [
  'multiplierPercent',
  'status',
  'element',
  'damageType',
  'baseStat',
  'skillType',
  'skillName',
  'skillId',
] as const;

/**
 * Replace every move reference with one compact hit per selected segment. The damage id, element,
 * damage type and skill name come from the matched Nanoka entry; the hit count is never inferred
 * from `*N` unless the caller declared `displayHits`.
 */
export function expandMoveHits(input: CompactHit[], context: MoveExpansionContext): MoveExpansion {
  const coreVariants = new Map<string, { damageId: string; values: number[] }[]>();
  const hits: CompactHit[] = [];
  const attribution = new Map<string, MoveHitRef>();
  const sourceIndex = new Map<string, number>();
  const issues: CombatIssue[] = [];
  let displayHits = false;
  const seen = new Set<string>();
  const catalogs = new Map<number, MatchedMoveTree | undefined>();
  const catalogOf = (ownerId: number): MatchedMoveTree | undefined => {
    if (catalogs.has(ownerId)) return catalogs.get(ownerId);
    const character = context.characters.find(item => item.id === ownerId);
    const loaded = loadMatchedMoveTree(context.nanoka, {
      characterId: ownerId,
      ...(character?.name === undefined ? {} : { characterName: character.name }),
      version: context.gameData.version,
      lang: context.gameData.lang,
    });
    const value = loaded.ok ? loaded.value.matched : undefined;
    catalogs.set(ownerId, value);
    return value;
  };

  for (const [inputIndex, raw] of input.entries()) {
    if (raw.move === undefined) {
      hits.push(raw);
      sourceIndex.set(raw.id, inputIndex);
      continue;
    }
    const path = `hits.${raw.id}`;
    if (typeof raw.move !== 'string' || raw.move.trim() === '') {
      issues.push(issue('invalid-value', `${path}.move`, 'move must be a row id or row label from the moves action'));
      continue;
    }
    const overridden = MOVE_OVERRIDE_FIELDS.filter(field => raw[field] !== undefined);
    if (overridden.length > 0) {
      issues.push(
        issue(
          'invalid-value',
          path,
          `a move hit takes its ${overridden.join(', ')} from the move; use damageId to choose among candidates`,
        ),
      );
      continue;
    }
    const owner = raw.ownerId ?? context.characters[0]?.id;
    const character = context.characters.find(item => item.id === owner);
    if (!character || owner === undefined) {
      issues.push(issue('unknown-reference', `${path}.ownerId`, 'move owner is not on the team'));
      continue;
    }
    const matched = catalogOf(character.id);
    if (!matched) {
      issues.push(
        issue(
          'missing-input',
          `${path}.move`,
          `Nanoka ${context.gameData.version}/${context.gameData.lang} skill rows for ${character.id} are not cached; supply damageId and multiplierPercent instead`,
        ),
      );
      continue;
    }
    const found = findRows(matched, raw.move.trim());
    if (found.length === 0) {
      issues.push(
        issue(
          'unknown-reference',
          `${path}.move`,
          `"${raw.move}" is not a damage row of ${character.id}; list the ids and labels with the moves action`,
        ),
      );
      continue;
    }
    if (found.length > 1) {
      issues.push(
        issue(
          'invalid-value',
          `${path}.move`,
          `"${raw.move}" names ${found.length} rows: ${found.map(item => item.id).join(', ')}; pass the move id because the same label sits under another skill`,
        ),
      );
      continue;
    }
    const row = found[0];
    const selection = raw.segments ?? row.segments.map(segment => segment.index);
    if (
      !Array.isArray(selection) ||
      selection.length === 0 ||
      new Set(selection).size !== selection.length ||
      selection.some(index => !Number.isInteger(index) || !row.segments.some(segment => segment.index === index))
    ) {
      issues.push(
        issue(
          'invalid-value',
          `${path}.segments`,
          `segments must be distinct indexes from 0 to ${row.segments.length - 1}`,
        ),
      );
      continue;
    }
    if (raw.damageId !== undefined && selection.length !== 1) {
      issues.push(
        issue(
          'invalid-value',
          `${path}.damageId`,
          'supply damageId with exactly one segment so each segment keeps its own entry',
        ),
      );
      continue;
    }
    const outputs = selection.length === 1 ? [raw.id] : selection.map(index => `${raw.id}-s${index + 1}`);
    let blocked = false;
    const expanded: CompactHit[] = [];
    for (const [position, index] of selection.entries()) {
      const segment = row.segments.find(item => item.index === index) as MatchedMoveSegment;
      const variant = findMoveVariant(character.id, row.id, index);
      const automatic =
        context.actionResources !== undefined && variant?.parameter.id === 'cores' && raw.damageId === undefined;
      if (automatic) {
        const curves = variant.options.flatMap(({ damageId }) => {
          const entry = matched.entries.find(item => item.id === damageId && item.nodeKey === row.nodeKey);
          return entry?.curve.length ? [{ damageId, values: entry.curve }] : [];
        });
        if (curves.length !== variant.options.length) {
          issues.push(issue('missing-input', `${path}.move`, 'missing core variant curves'));
          blocked = true;
          break;
        }
        coreVariants.set(outputs[position], curves);
      }
      const picked =
        variant !== undefined
          ? pickVariant(variant, automatic ? variant.options[0].damageId : raw.damageId, matched, row.nodeKey)
          : raw.damageId === undefined
            ? pickDamageId(segment)
            : pickExplicit(segment, raw.damageId);
      if (picked.value === undefined || picked.detail !== undefined) {
        const field = variant !== undefined || raw.damageId !== undefined ? '.damageId' : '.segments';
        const candidates =
          variant !== undefined
            ? ''
            : `; candidates ${segment.candidates.slice(0, CANDIDATE_LIMIT).join(', ') || '(none)'}`;
        issues.push(issue('missing-input', `${path}${field}`, `${picked.detail ?? picked.resolve?.[0]}${candidates}`));
        blocked = true;
        break;
      }
      const count = hitCountOf(raw, segment, path, issues);
      if (count === undefined) {
        blocked = true;
        break;
      }
      if (count.source === 'display-count') displayHits = true;
      const id = outputs[position];
      if (seen.has(id)) {
        issues.push(issue('duplicate-id', `${path}.id`, `expanded hit id ${id} is not unique`));
        blocked = true;
        break;
      }
      seen.add(id);
      sourceIndex.set(id, inputIndex);
      const compact: CompactHit = { id, ownerId: character.id, damageId: picked.value, hits: count.hits };
      if (raw.step !== undefined) compact.step = raw.step;
      if (raw.canCrit !== undefined) compact.canCrit = raw.canCrit;
      if (raw.formula !== undefined) compact.formula = raw.formula;
      expanded.push(compact);
      attribution.set(id, {
        id: row.id,
        label: row.label,
        skill: {
          type: row.skillType,
          ...(row.skillName === undefined ? {} : { name: row.skillName }),
          ...(row.skillId === undefined ? {} : { id: row.skillId }),
        },
        segment: index,
        segments: row.segments.length,
        displayCount: segment.displayCount,
        resolution: picked.resolution as MoveHitRef['resolution'],
        damageId: picked.value,
        hitCountSource: count.source,
        ...(segment.status === 'duplicate' || segment.status === 'ambiguous'
          ? { candidates: segment.candidates.slice(0, CANDIDATE_LIMIT) }
          : {}),
      });
    }
    if (blocked) continue;
    hits.push(...expanded);
  }
  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, hits, attribution, coreVariants, displayHits, sourceIndex };
}

function pickVariant(
  spec: MoveVariantSpec,
  id: string | undefined,
  matched: MatchedMoveTree,
  nodeKey: string,
): MovePick {
  const choices = spec.options.map(option => `${option.label}→${option.damageId}`).join(', ');
  if (id === undefined) {
    return {
      resolution: 'unresolved',
      detail: `this row has no single damage entry; supply damageId by ${spec.parameter.name}: ${choices}`,
    };
  }
  const option = spec.options.find(item => item.damageId === id);
  if (!option) {
    return {
      resolution: 'unresolved',
      detail: `damageId ${id} is not a declared ${spec.parameter.name} variant (${choices})`,
    };
  }
  if (!matched.entries.some(item => item.id === id && item.nodeKey === nodeKey)) {
    return { resolution: 'unresolved', detail: `variant damageId ${id} is not present under this skill node` };
  }
  return { value: id, resolution: 'chosen' };
}

function pickExplicit(segment: MatchedMoveSegment, id: string): MovePick {
  if (!segment.candidates.includes(id)) {
    return {
      resolution: 'unresolved',
      detail: `damageId ${id} does not share this segment's curve`,
    };
  }
  if (segment.lowEvidence) {
    return { resolution: 'unresolved', detail: 'the equal curve covers too few levels to confirm' };
  }
  return {
    value: id,
    resolution: segment.status === 'ambiguous' ? 'chosen' : 'damage-id',
  };
}

function hitCountOf(
  raw: CompactHit,
  segment: MatchedMoveSegment,
  path: string,
  issues: CombatIssue[],
): { hits: number; source: 'declared' | 'display-count' | 'single' } | undefined {
  if (raw.displayHits === true) {
    if (raw.hits !== undefined) {
      issues.push(issue('invalid-value', `${path}.hits`, 'declare either hits or displayHits, not both'));
      return undefined;
    }
    return { hits: segment.displayCount, source: 'display-count' };
  }
  if (raw.hits === undefined) return { hits: 1, source: 'single' };
  if (!Number.isInteger(raw.hits) || raw.hits < 1) {
    issues.push(issue('invalid-value', `${path}.hits`, 'hits must be a positive integer'));
    return undefined;
  }
  return { hits: raw.hits, source: 'declared' };
}

function findRows(matched: MatchedMoveTree, query: string): MatchedMoveRow[] {
  const exact = matched.rows.filter(row => row.kind === 'damage' && row.id === query);
  if (exact.length > 0) return exact;
  return matched.rows.filter(row => row.kind === 'damage' && row.label === query);
}

export interface MoveSequenceHit {
  id: string;
  ownerId?: number;
  move?: { id: string; label: string };
}

export interface MoveSequenceContext {
  characters: CombatCharacter[];
  gameData: GameDataRef;
  nanoka?: NanokaLookup;
}

/**
 * Non-blocking diagnostics for adjacent move hits of one owner. A scripted follow-up that is
 * recorded as an earlier segment of the target family is called out, as is an enhanced target row
 * recorded without a rule. Deliberate dummy combos and alternate branches remain valid; the notices
 * only ask the caller to verify the trigger and row choice.
 */
export function moveSequenceNotices(hits: readonly MoveSequenceHit[], context: MoveSequenceContext): string[] {
  const trees = new Map<number, MatchedMoveTree | undefined>();
  const treeOf = (ownerId: number): MatchedMoveTree | undefined => {
    if (trees.has(ownerId)) return trees.get(ownerId);
    const character = context.characters.find(item => item.id === ownerId);
    const loaded = loadMatchedMoveTree(context.nanoka, {
      characterId: ownerId,
      ...(character?.name === undefined ? {} : { characterName: character.name }),
      version: context.gameData.version,
      lang: context.gameData.lang,
    });
    const tree = loaded.ok ? loaded.value.matched : undefined;
    trees.set(ownerId, tree);
    return tree;
  };
  const lastByOwner = new Map<number, { hit: MoveSequenceHit; row: MatchedMoveRow }>();
  const notices: string[] = [];
  const add = (text: string) => {
    if (!notices.includes(text)) notices.push(text);
  };
  for (const hit of hits) {
    if (!hit.move || hit.ownerId === undefined) continue;
    const tree = treeOf(hit.ownerId);
    const row = tree?.rows.find(item => item.kind === 'damage' && item.id === hit.move?.id);
    if (!tree || !row) continue;
    const previous = lastByOwner.get(hit.ownerId);
    if (previous) {
      const outgoing = tree.links.filter(link => link.from.some(ref => ref.id === previous.row.id));
      const followUps = outgoing.filter(link => link.kind === 'follow-up');
      if (followUps.length > 0) {
        const targetIds = new Set(followUps.flatMap(link => link.to.map(target => target.id)));
        if (!targetIds.has(row.id)) {
          const current = moveRowFamily(row.label);
          const mismatch = followUps.find(link =>
            link.to.some(target => {
              const family = moveRowFamily(target.label);
              return family.base === current.base && family.segment !== current.segment;
            }),
          );
          if (mismatch) {
            add(
              `move link: hit ${previous.hit.id} (${previous.row.label}) states a follow-up to ${mismatch.to
                .map(target => target.label)
                .join(
                  ' / ',
                )} (${mismatch.id}), but hit ${hit.id} uses ${row.label}. Description: "${mismatch.quote}" Use the linked row if this rotation performs that follow-up; for a deliberate dummy combo or another branch keep the current row and verify the trigger.`,
            );
          }
        }
      }
      for (const link of outgoing.filter(item => item.kind === 'enhancement')) {
        if (!link.to.some(target => target.id === row.id)) continue;
        add(
          `move link: hit ${hit.id} uses ${row.label}, the target enhanced by hit ${previous.hit.id} (${previous.row.label}). The displayed row settles the base multiplier; confirm a reviewed and player-confirmed enhancement rule accounts for it${link.effect ? ` (${link.effect})` : ''} instead of selecting an already-scaled variant entry or applying the boost twice.`,
        );
      }
    }
    lastByOwner.set(hit.ownerId, { hit, row });
  }
  return notices.slice(0, 12);
}
