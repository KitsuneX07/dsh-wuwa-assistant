// Freeze template and personal builds together. A personal panel stays the saved baseline.
// A rebuild is frozen only when base stats, nodes and equipment can be replayed without guessing.

import { createHash } from 'node:crypto';
import type { Character, CharacterEcho } from '../../shared/protocol.ts';
import type {
  CombatCharacter,
  CombatIssue,
  CombatPlanState,
  CombatPlan,
  CombatSnapshot,
  EnemyState,
  GameDataRef,
  PlanHit,
  PlanStep,
  RebuildInput,
  WeaponBuildInput,
} from '../../shared/combat/contracts.ts';
import type { CompactActionTrace, PlanStepState } from '../../shared/combat/contracts.ts';
import { BOSS_TUNE_COEFFICIENT, isCoefficientFormula, tracksTargets } from '../../shared/combat/contracts.ts';
import { planAssumptions, standardFourRoundPlan } from '../../shared/combat/plan.ts';
import { coordinationRows } from '../../shared/combat/coordination.ts';
import type { CompactHit } from '../../shared/combat/service.ts';
import { statusRate } from '../../shared/combat/status.ts';
import { damageTypeOf, ELEMENT_BY_ID, ELEMENTS, tenThousandthsToPercent } from '../../shared/combat/units.ts';
import type { Element } from '../../shared/combat/units.ts';
import {
  damageEntryFromNanoka,
  echoInputsFromCharacter,
  equipmentRebuildInput,
  nanokaAttributeNodes,
  nanokaBaseStats,
  nanokaWeakness,
  sonataTierInputs,
  weaponInputFromNanoka,
} from './adapters.ts';
import type { SonataTierTable } from './adapters.ts';
import type { NanokaCharacterDetail, NanokaDamageRecord, NanokaWeaponDetail } from './adapters.ts';
import { buildFromPanel, buildFromRebuild, characterFromBuild, resolveBreakList } from './build.ts';
import { expandMoveHits, moveSequenceNotices } from './moves.ts';
import type { NanokaHit, NanokaLookup } from './nanoka-read.ts';
import {
  hasCompactActionFields,
  inferredCompactAction,
  inspectCompactEntries,
  isCompactActionOnly,
  normalizeCompactEffect,
} from './compact.ts';
import { createSnapshot } from './snapshot.ts';
import { echoSpecies, leadStats } from './equipment.ts';
import { auditPanel } from './panel-audit.ts';
import { EFFECT_DATA_VERSION } from '../../shared/effects/types.ts';
import type { SnapshotDraft, SnapshotResult } from './snapshot.ts';
import type { SavedRow } from '../snapshot.ts';
import { templateCharacter, templates, templateVersion } from './templates.ts';

export const HIT_LIMIT = 48;
export const EXPANDED_HIT_LIMIT = 192;
export const CYCLE_LIMIT = 16;

interface RotationPart {
  durationSeconds: number;
  hits: CompactHit[];
}

interface RotationInput {
  opener?: RotationPart;
  cycle: RotationPart & { repeat: number };
  finisher?: RotationPart;
}
const SAMPLE_LIMIT = 12;

export interface AssembledPlan {
  result: SnapshotResult;
  notices: string[];
  characterIds: number[];
  gameData: GameDataRef;
}

export interface AssembleInput {
  state?: CombatPlanState;
  rows: SavedRow[];
  characters: (number | string)[];
  personalIds?: number[];
  retained?: CombatCharacter[];
  hits?: CompactHit[];
  rotation?: RotationInput;
  effects?: import('../../shared/combat/contracts.ts').PlanEffect[];
  enemy?: EnemyState;
  enemies?: EnemyState[];
  resistance?: number;
  enemyLevel?: number;
  version?: string;
  lang?: string;
  source?: 'stated' | 'measured';
  planId?: string;
  name?: string;
  capturedAt?: string;
  nanoka?: NanokaLookup;
}

interface Seed {
  id: string;
  skillType: string;
  skillName?: string;
  record: NanokaDamageRecord;
}

export function personalFingerprint(rows: SavedRow[], ids: number[]): string {
  const payload = [...ids]
    .sort((left, right) => left - right)
    .map(id => {
      const row = rows.find(item => item.id === id);
      const character = row?.character;
      return {
        id,
        updatedAt: row?.updatedAt ?? null,
        level: character?.level ?? null,
        chain: character?.chainUnlocked ?? null,
        attributes: character?.attributes.map(item => [item.name, item.value]) ?? [],
        weapon: character?.weapon
          ? {
              id: character.weapon.id,
              level: character.weapon.level,
              breach: character.weapon.breach ?? null,
              resonance: character.weapon.resonanceLevel ?? null,
            }
          : null,
        echoes:
          character?.echoes.items.map(item => ({
            id: item.id,
            slot: item.slot ?? null,
            cost: item.cost,
            main: item.mainStats.map(stat => [stat.name, stat.value]),
            sub: item.subStats.map(stat => [stat.name, stat.value]),
            sonata: item.sonata?.id ?? null,
            pieces: item.sonata?.pieces ?? null,
          })) ?? [],
        breaks: character?.skillBreakList ?? null,
        skills: character?.skills.map(item => [item.type, item.name, item.level]) ?? [],
      };
    });
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function assemblePlan(input: AssembleInput, allowDraft = false): AssembledPlan {
  const notices: string[] = [];
  const lang = input.lang ?? 'zh';
  const personal = input.personalIds ?? [];
  const ids = input.characters.map(query => {
    const key = String(query).trim();
    if (/^\d+$/.test(key)) return Number(key);
    const matching = [...templates.values()].filter(c => c.name === key);
    if (matching.length > 1) return NaN;
    return matching[0]?.id ?? findRow(input.rows, query)?.id ?? NaN;
  });
  const invalid = (path: string, detail: string): AssembledPlan => ({
    result: { ok: false, issues: [issue('missing-input', path, detail)] },
    notices,
    characterIds: [],
    gameData: { kind: 'nanoka', version: input.version ?? 'unversioned', lang },
  });
  if (ids.length !== 3 || !ids.every(Number.isSafeInteger) || new Set(ids).size !== 3)
    return invalid('characters', 'choose three distinct resonators; use numeric IDs for ambiguous names');
  if (!Array.isArray(personal) || new Set(personal).size !== personal.length || personal.some(id => !ids.includes(id)))
    return invalid('personalIds', 'select personal builds by team member ID');
  const usesTemplates = personal.length < 3;
  const gameVersion = { value: input.version ?? (usesTemplates ? templateVersion : undefined) };
  const levels = new Map<number, Character>();
  let fetchedAt: string | undefined;
  const characters: CombatCharacter[] = [];
  const seeds = new Map<number, Seed[]>();
  for (const id of ids) {
    const retained = input.retained?.find(c => c.id === id && !!c.template === !personal.includes(id));
    if (retained) {
      characters.push(retained);
      continue;
    }
    if (!personal.includes(id)) {
      const recipe = templates.get(id);
      if (!recipe || gameVersion.value !== templateVersion || lang !== 'zh')
        return invalid(`templates.${id}`, `template unavailable for ${gameVersion.value}/${lang}`);
      characters.push(templateCharacter(recipe));
      seeds.set(id, readSeeds(recipe));
      continue;
    }
    const character = findRow(input.rows, id)?.character;
    if (!character) return invalid(`roster.${id}`, 'saved resonator detail is missing');
    levels.set(id, character);
    const element = elementOf(character);
    if (!element) {
      return {
        result: {
          ok: false,
          issues: [issue('unknown-element', `characters.${character.id}.element`, 'element is not modelled')],
        },
        notices,
        characterIds: ids,
        gameData: { kind: 'nanoka', version: gameVersion.value ?? 'unversioned', lang },
      };
    }
    const cached = boundHit(input.nanoka?.character(character.id), 'character', character.id, lang, gameVersion.value);
    if (cached.mismatch) {
      return {
        result: { ok: false, issues: [cached.mismatch] },
        notices,
        characterIds: ids,
        gameData: { kind: 'nanoka', version: gameVersion.value ?? 'unversioned', lang },
      };
    }
    if (cached.hit) {
      gameVersion.value ??= cached.hit.version;
      fetchedAt ??= cached.hit.fetchedAt;
      seeds.set(character.id, readSeeds(cached.hit.data));
    } else if (lang === 'zh' && (!gameVersion.value || gameVersion.value === templateVersion) && templates.has(id)) {
      gameVersion.value = templateVersion;
      seeds.set(id, readSeeds(templates.get(id)));
    }
    const panel = buildFromPanel({
      id: character.id,
      name: character.name,
      level: character.level,
      element,
      attributes: character.attributes,
    });
    const combat = characterFromBuild(
      { id: character.id, name: character.name, level: character.level, element },
      panel,
    );
    combat.chains = character.chainUnlocked;
    combat.personalBuild = {
      fingerprint: personalFingerprint(input.rows, [id]),
      skills: character.skills.map(({ type, name, level }) => ({ type, name, level })),
    };
    const rebuild = freezeRebuild(character, element, cached.hit, input.nanoka, gameVersion, lang, notices);
    if (rebuild) combat.rebuild = rebuild;
    // The export omits always-on lead skill bonuses. Keep the same bonus on both sides.
    const lead = character.echoes.items.find(e => e.slot === 0);
    if (lead && gameVersion.value === EFFECT_DATA_VERSION) {
      const first = rebuild?.echoes.find(e => e.slot === 0);
      for (const bonus of leadStats(combat, echoSpecies(lead))) {
        panel.stats[bonus.stat] = (panel.stats[bonus.stat] ?? 0) + bonus.amount;
        panel.contributions.push(bonus);
        first?.contributions.push(bonus);
      }
    }
    characters.push(combat);
  }

  const gameData: GameDataRef = {
    kind: 'nanoka',
    version: gameVersion.value ?? 'unversioned',
    lang,
    ...(fetchedAt === undefined ? {} : { fetchedAt }),
  };
  const rotation = input.rotation;
  if (rotation !== undefined) {
    if (input.hits !== undefined) return invalid('rotation', 'choose rotation or top-level hits, not both');
    if (
      !rotation?.cycle ||
      !Number.isInteger(rotation.cycle.repeat) ||
      rotation.cycle.repeat < 1 ||
      rotation.cycle.repeat > CYCLE_LIMIT
    )
      return invalid('rotation.cycle.repeat', `expected 1 to ${CYCLE_LIMIT} cycles`);
  }
  let displayHits = false;
  const parts: Record<'opener' | 'cycle' | 'finisher', PlanStep[]> = { opener: [], cycle: [], finisher: [] };
  for (const key of ['opener', 'cycle', 'finisher'] as const) {
    const part = rotation?.[key];
    if (part === undefined && key !== 'cycle') continue;
    const path = rotation ? `rotation.${key}.` : '';
    if (rotation && (!part || !Number.isFinite(part.durationSeconds) || part.durationSeconds <= 0))
      return invalid(`${path}durationSeconds`, 'expected a positive duration in seconds');
    const raw = rotation ? part?.hits : input.hits;
    if (
      (rotation && !raw?.length) ||
      (raw !== undefined &&
        (!Array.isArray(raw) || raw.length > HIT_LIMIT || raw.some(hit => !hit || typeof hit !== 'object')))
    )
      return invalid(`${path}hits`, `expected 1 to ${HIT_LIMIT} input hits per part`);
    if (raw !== undefined) {
      if (!tracksTargets(input.state?.actionResources) && raw.some(hit => hit.defeat !== undefined))
        return invalid(`${path}hits`, 'defeat requires actionResources v2 or v3');
      if (!input.state?.coordination && raw.some(hit => hit.cast !== undefined))
        return invalid(`${path}hits`, 'cast requires coordination');
      if (
        raw.some(
          hit =>
            hit.areaTargets !== undefined &&
            (!input.state?.coordination?.encore || hit.ownerId !== 1203 || hit.action !== 'outro'),
        )
      )
        return invalid(`${path}hits`, 'areaTargets requires an enabled Encore outro');
      const compactIssues = inspectCompactEntries(raw, characters);
      if (compactIssues.length > 0) {
        return {
          result: {
            ok: false,
            issues: compactIssues.map(item => ({ ...item, path: path + item.path })),
          },
          notices,
          characterIds: ids,
          gameData,
        };
      }
    }
    const expansion = raw?.some(hit => hit.move !== undefined)
      ? expandMoveHits(raw, {
          characters,
          gameData,
          nanoka: input.nanoka,
          actionResources: input.state?.actionResources,
        })
      : undefined;
    if (expansion?.ok) {
      const seenExpanded = new Set<string>();
      const duplicates = new Set<string>();
      for (const hit of expansion.hits) {
        if (seenExpanded.has(hit.id)) duplicates.add(hit.id);
        seenExpanded.add(hit.id);
      }
      if (duplicates.size > 0) {
        return {
          result: {
            ok: false,
            issues: [...duplicates].map(id =>
              issue(
                'duplicate-id',
                `${path}hits.${id}.id`,
                `id "${id}" conflicts between an expanded move segment and another entry or action in this part`,
              ),
            ),
          },
          notices,
          characterIds: ids,
          gameData,
        };
      }
    }
    const callerHits = expansion?.ok ? expansion.hits : raw;
    const sourceIndexOf = new Map<string, number>();
    if (expansion?.ok) {
      for (const [id, index] of expansion.sourceIndex) sourceIndexOf.set(id, index);
    } else if (callerHits !== undefined) {
      for (const [index, hit] of callerHits.entries()) sourceIndexOf.set(hit.id, index);
    }
    const resolved =
      expansion && !expansion.ok
        ? expansion
        : callerHits?.length
          ? hitsFromCaller(callerHits, characters, seeds, levels, gameData, notices, sourceIndexOf)
          : allowDraft
            ? { ok: true as const, hits: [], sources: [] }
            : missingHits(characters, seeds, notices);
    if (!resolved.ok) {
      return {
        result: { ok: false, issues: resolved.issues.map(item => ({ ...item, path: path + item.path })) },
        notices,
        characterIds: ids,
        gameData,
      };
    }
    displayHits ||= expansion?.ok === true && expansion.displayHits;
    if (expansion?.ok && expansion.attribution.size > 0) {
      for (const planHit of resolved.hits) {
        const attribution = expansion.attribution.get(planHit.id);
        if (!attribution) continue;
        planHit.move = attribution;
        const variants = expansion.coreVariants.get(planHit.id);
        if (variants) planHit.coreVariants = variants;
        planHit.label ??=
          attribution.segments > 1 ? `${attribution.label} #${attribution.segment + 1}` : attribution.label;
        if (attribution.hitCountSource === 'single' && attribution.displayCount > 1) {
          notices.push(
            `hit ${planHit.id} is counted once although the row shows *${attribution.displayCount}; pass displayHits to declare that assumption`,
          );
        }
      }
      for (const notice of moveSequenceNotices(resolved.hits, { characters, gameData, nanoka: input.nanoka })) {
        if (!notices.includes(notice)) notices.push(notice);
      }
    }
    if (!rotation || key === 'opener') parts.opener = cloneSteps('open', raw ?? [], resolved);
    if (key === 'cycle') parts.cycle = cloneSteps('cycle', raw ?? [], resolved);
    if (!rotation || key === 'finisher') parts.finisher = cloneSteps('end', raw ?? [], resolved);
  }
  const level = input.enemyLevel ?? 100;
  const resistance = input.resistance ?? 20;
  if (
    input.enemies !== undefined &&
    (input.enemy !== undefined ||
      !Array.isArray(input.enemies) ||
      !input.enemies.length ||
      input.enemies.some(item => typeof item?.id !== 'string' || !item.id.trim()))
  )
    return invalid('enemies', 'supply distinct enemies with ids instead of enemy');
  const enemies = input.enemies ?? [input.enemy ?? defaultEnemy(level, resistance)];
  const assumedEnemy =
    !input.enemies && input.enemy === undefined && (input.enemyLevel === undefined || input.resistance === undefined);
  if (assumedEnemy) notices.push(`assumed enemy settings: level ${level}, ${resistance}% resistance on every element`);
  const source = input.source ?? 'stated';
  const plan = standardFourRoundPlan({
    ...(input.planId === undefined ? {} : { id: input.planId }),
    team: characters.map((character, index) => ({
      id: `slot-${index + 1}`,
      characterId: character.id,
      ...(character.name === undefined ? {} : { label: character.name }),
    })),
    opener: parts.opener,
    cycle: { id: 'cycle', label: '循环', steps: parts.cycle },
    finisher: parts.finisher,
    source,
    assumptions: [
      {
        id: 'declared-timing',
        text: '',
      },
      ...(displayHits
        ? [
            {
              id: 'move-display-hits',
              text: '招式显示的 *N 已按调用方声明当作命中次数；实战命中数仍需核对。',
            },
          ]
        : []),
      ...(assumedEnemy
        ? [
            {
              id: 'default-enemy',
              text: `敌人条件按 ${level} 级、全元素 ${resistance}% 抗性计算。`,
            },
          ]
        : []),
    ],
    effects: input.effects,
    enemyIds: enemies.map(enemy => enemy.id),
  });
  if (rotation) {
    const [opener, cycle, , finisher] = plan.rounds;
    plan.rounds = [];
    let seconds = 0;
    const append = (round: typeof cycle, part: RotationPart) => {
      plan.rounds.push({ ...round, id: `round-${plan.rounds.length + 1}`, durationSeconds: part.durationSeconds });
      seconds += part.durationSeconds;
    };
    if (rotation.opener) append(opener, rotation.opener);
    for (let index = 0; index < rotation.cycle.repeat; index++) append(cycle, rotation.cycle);
    if (rotation.finisher) append(finisher, rotation.finisher);
    plan.timing.windowSeconds = seconds;
  }
  if (input.state) plan.state = input.state;
  freezeCoordination(plan, characters, gameData);
  plan.assumptions = planAssumptions(plan);
  const draft: SnapshotDraft = {
    provenance: {
      gameData,
      personal: personal.length
        ? { kind: 'kurobbs', ...(input.capturedAt === undefined ? {} : { fetchedAt: input.capturedAt }) }
        : null,
    },
    characters,
    enemies,
    turns: [],
    conditions: [],
    plan,
  };
  return { result: createSnapshot(draft), notices, characterIds: characters.map(item => item.id), gameData };
}

export function rebuildCharacter(character: CombatCharacter, rebuild: RebuildInput): CombatCharacter {
  const next = characterFromBuild(
    { id: character.id, name: character.name, level: character.level, element: character.element },
    buildFromRebuild(rebuild),
    rebuild,
  );
  if (character.chains !== undefined) next.chains = character.chains;
  if (character.template) next.template = character.template;
  if (character.personalBuild) next.personalBuild = character.personalBuild;
  return next;
}

function freezeRebuild(
  character: Character,
  element: Element,
  cached: NanokaHit | undefined,
  nanoka: NanokaLookup | undefined,
  gameVersion: { value?: string },
  lang: string,
  notices: string[],
): RebuildInput | undefined {
  const detail = cached?.data as NanokaCharacterDetail | undefined;
  const breach = character.breach ?? 0;
  const base = nanokaBaseStats(detail, breach, character.level);
  if (base.atk === undefined || base.hp === undefined || base.def === undefined) {
    notices.push(`rebuild for ${character.id} was not frozen: Nanoka base stats are missing`);
    return undefined;
  }
  const nodes = resolveBreakList(character.skillBreakList);
  if (nodes.state !== 'complete' && nodes.state !== 'none') {
    notices.push(`rebuild for ${character.id} was not frozen: skill nodes are ${nodes.state}`);
    return undefined;
  }
  const pieces = new Map<number, number>();
  for (const echo of character.echoes.items) {
    if (echo.sonata && echo.sonata.pieces >= 2) pieces.set(echo.sonata.id, echo.sonata.pieces);
  }
  const tiers: SonataTierTable = {};
  for (const setId of pieces.keys()) {
    const row = boundHit(nanoka?.sonata(setId), 'sonata', setId, lang, gameVersion.value);
    if (row.mismatch || !row.hit) {
      notices.push(
        `rebuild for ${character.id} was not frozen: sonata ${setId} is not in the ${gameVersion.value ?? 'same'}/${lang} cache`,
      );
      return undefined;
    }
    gameVersion.value ??= row.hit.version;
    const table = sonataTable(row.hit.data);
    if (!table) {
      notices.push(`rebuild for ${character.id} was not frozen: sonata ${setId} has no tier table`);
      return undefined;
    }
    tiers[String(setId)] = table;
  }
  const sonataTiers = sonataTierInputs(tiers, pieces);
  if (!sonataTiers.value) {
    notices.push(`rebuild for ${character.id} was not frozen: sonata tiers could not be read`);
    return undefined;
  }
  const echoes = echoInputsFromCharacter(character.echoes.items.map(echoRow));
  for (const [i, echo] of (echoes.value ?? []).entries()) {
    const source = character.echoes.items[i];
    if (gameVersion.value === EFFECT_DATA_VERSION) echo.id = echoSpecies(source);
    echo.cost = source.cost;
    if (source.sonata) echo.setId = source.sonata.id;
  }
  if (echoes.issues.some(item => item.severity === 'error') || !echoes.value) {
    notices.push(`rebuild for ${character.id} was not frozen: echo stats could not be read`);
    return undefined;
  }
  let weapon: WeaponBuildInput | null = null;
  if (character.weapon) {
    const weaponCache = boundHit(
      nanoka?.weapon(character.weapon.id),
      'weapon',
      character.weapon.id,
      lang,
      gameVersion.value,
    );
    if (weaponCache.mismatch || !weaponCache.hit) {
      notices.push(
        `rebuild for ${character.id} was not frozen: weapon ${character.weapon.id} is not in the ${gameVersion.value ?? 'same'}/${lang} cache`,
      );
      return undefined;
    }
    gameVersion.value ??= weaponCache.hit.version;
    const resolved = weaponInputFromNanoka(weaponCache.hit.data as NanokaWeaponDetail | undefined, {
      level: character.weapon.level,
      breach: character.weapon.breach ?? 0,
      resonanceLevel: character.weapon.resonanceLevel,
    });
    if (!resolved.value || resolved.issues.some(item => item.severity === 'error')) {
      notices.push(
        `rebuild for ${character.id} was not frozen: weapon ${character.weapon.id} is not in the Nanoka cache`,
      );
      return undefined;
    }
    weapon = resolved.value;
  }
  const attributeNodes = nanokaAttributeNodes(detail);
  const applied = nodes.state === 'complete' ? (attributeNodes.value ?? []) : [];
  const rebuild = equipmentRebuildInput({
    base,
    weakness: nanokaWeakness(detail),
    element,
    nodes: applied,
    nodeState: nodes.state,
    weapon,
    echoes: echoes.value,
    sonataTiers: sonataTiers.value,
  });
  rebuild.weaponType = character.weaponType.id;
  rebuild.sonataCatalog = sonataTierInputs(tiers, new Map([...pieces.keys()].map(id => [id, 5]))).value ?? [];
  return rebuild;
}

function echoRow(echo: CharacterEcho) {
  return { id: echo.id, slot: echo.slot, mainStats: echo.mainStats, subStats: echo.subStats };
}

function findRow(rows: SavedRow[], query: number | string): SavedRow | undefined {
  const key = String(query).trim();
  return rows.find(row => String(row.id) === key || row.name === key);
}

function elementOf(character: Character): Element | undefined {
  if (ELEMENTS.includes(character.element.name as Element)) return character.element.name as Element;
  return ELEMENT_BY_ID[character.element.id];
}

function readSeeds(data: unknown): Seed[] {
  const root = asRecord(data);
  if (!root) return [];
  const groups: { type: string; name?: string; damage: unknown }[] = [];
  for (const node of Object.values(asRecord(root.skill_trees) ?? {})) {
    const detail = asRecord(asRecord(node)?.skill);
    const damage = asRecord(detail?.damage);
    if (!detail || !damage || typeof detail.type !== 'string') continue;
    groups.push({
      type: detail.type,
      name: typeof detail.name === 'string' ? detail.name : undefined,
      damage: Object.entries(damage).map(([id, values]) => ({ ...asRecord(values), id })),
    });
  }
  const skill = asRecord(root.skill);
  if (skill && Array.isArray(skill.damage)) groups.push({ type: '技能', damage: skill.damage });
  for (const key of ['skills', 'skill']) {
    const value = root[key];
    if (!Array.isArray(value)) continue;
    for (const group of value) {
      const record = asRecord(group);
      if (!record || !Array.isArray(record.damage)) continue;
      groups.push({
        type: typeof record.type === 'string' ? record.type : '技能',
        ...(typeof record.name === 'string' ? { name: record.name } : {}),
        damage: record.damage,
      });
    }
  }
  const seeds: Seed[] = [];
  for (const group of groups) {
    if (!Array.isArray(group.damage)) continue;
    for (const item of group.damage) {
      const record = asRecord(item);
      if (!record) continue;
      const id = record.id === undefined ? '' : String(record.id);
      if (!id) continue;
      seeds.push({
        id,
        skillType: group.type,
        ...(group.name === undefined ? {} : { skillName: group.name }),
        record: {
          id: record.id,
          element: record.element,
          type: record.type,
          related_property: record.related_property,
          rate_lv: record.rate_lv,
        },
      });
    }
  }
  return seeds;
}

export function availableHits(
  snapshot: CombatSnapshot,
  rows: SavedRow[],
  lookup: NanokaLookup,
  filter?: {
    ownerId?: number;
    skill?: string;
    excluded: Record<string, string>;
  },
) {
  const result: PlanHit[] = [];
  const data = snapshot.provenance.gameData;
  const levels = new Map<number, Character>();
  for (const row of rows) if (row.character) levels.set(row.id, row.character);
  for (const member of snapshot.characters) {
    if (filter?.ownerId !== undefined && filter.ownerId !== member.id) continue;
    const bundled = data.lang === 'zh' && data.version === templateVersion ? templates.get(member.id) : undefined;
    const detail = member.template
      ? bundled
      : (boundHit(lookup.character(member.id), 'character', member.id, data.lang, data.version).hit?.data ?? bundled);
    if (!detail) continue;
    const seeds = readSeeds(detail);
    const byMember = new Map<number, Seed[]>();
    for (const seed of seeds) {
      if (filter?.skill && filter.skill !== seed.skillType && filter.skill !== seed.skillName) continue;
      byMember.set(member.id, [seed]);
      const option = hitsFromCaller(
        [{ id: seed.id, ownerId: member.id, damageId: seed.id, hits: 1, canCrit: true }],
        snapshot.characters,
        byMember,
        levels,
        data,
        [],
      );
      if (option.ok) result.push(...option.hits);
      else if (filter) filter.excluded[seed.id] = option.issues[0].code;
    }
  }
  return result;
}

interface DamageGroup {
  skill: PlanHit['skill'];
  level: number;
  element: number;
  damageType: number;
  baseStat: PlanHit['baseStat'];
  percentByDamageId: Record<string, number>;
}

export interface TeamInspection {
  gameData: GameDataRef;
  members: (Pick<CombatCharacter, 'name' | 'level' | 'chains'> & {
    ownerId: number;
    source: 'template' | 'personal';
    audit: ReturnType<typeof auditPanel>;
    echoes?: RebuildInput['echoes'];
    stats: CombatCharacter['build']['stats'];
    gaps: CombatCharacter['build']['gaps'];
    weapon?: WeaponBuildInput | null;
    weaponName?: string;
    weaponLevel?: number;
    resonanceLevel?: number;
    sets?: string[];
    candidates: DamageGroup[];
  })[];
  excluded: Record<string, string>;
}

export function inspectTeam(
  snapshot: CombatSnapshot,
  rows: SavedRow[],
  lookup: NanokaLookup,
  ownerId?: number,
  skill?: string,
): TeamInspection {
  const excluded: Record<string, string> = {};
  const hits = availableHits(snapshot, rows, lookup, { ownerId, skill, excluded });
  const members = snapshot.characters
    .filter(c => ownerId === undefined || c.id === ownerId)
    .map<TeamInspection['members'][number]>(c => {
      const groups = new Map<string, DamageGroup>();
      for (const hit of hits) {
        if (hit.ownerId !== c.id || hit.multiplier.kind !== 'rate_lv') continue;
        const { values, index } = hit.multiplier;
        const rate = tenThousandthsToPercent(values[index]);
        const { element, damageType, baseStat } = hit;
        if (!rate.ok) {
          excluded[hit.id] = 'invalid-multiplier';
          continue;
        }
        if (values.every(value => value === 0)) excluded[hit.id] = 'multiplier-placeholder';
        else if (!damageTypeOf(hit)) excluded[hit.id] = 'unknown-damage-type';
        else if (!ELEMENT_BY_ID[element]) excluded[hit.id] = 'unknown-element';
        if (Object.hasOwn(excluded, hit.id)) continue;
        const { type, name } = hit.skill;
        const key = JSON.stringify([type, name, index, element, damageType, baseStat]);
        let group = groups.get(key);
        if (!group) {
          group = {
            skill: name === undefined ? { type } : { type, name },
            level: index + 1,
            element,
            damageType,
            baseStat,
            percentByDamageId: {},
          };
          groups.set(key, group);
        }
        group.percentByDamageId[hit.id] = rate.value;
      }
      const template = c.template;
      return {
        ownerId: c.id,
        ...(c.name === undefined ? {} : { name: c.name }),
        source: template ? 'template' : 'personal',
        level: c.level,
        ...(c.chains === undefined ? {} : { chains: c.chains }),
        stats: c.build.stats,
        gaps: c.build.gaps,
        audit: auditPanel(c),
        ...(c.rebuild && { weapon: c.rebuild.weapon, echoes: c.rebuild.echoes }),
        ...(template && {
          weaponName: template.weaponName,
          weaponLevel: template.weaponLevel,
          resonanceLevel: template.resonanceLevel,
          sets: template.sets,
        }),
        candidates: [...groups.values()],
      };
    });
  return { gameData: snapshot.provenance.gameData, members, excluded };
}

function missingHits(
  characters: CombatCharacter[],
  seeds: Map<number, Seed[]>,
  notices: string[],
): { ok: false; issues: CombatIssue[] } {
  const issues: CombatIssue[] = [];
  for (const character of characters) {
    const rows = seeds.get(character.id) ?? [];
    const shown = rows.slice(0, SAMPLE_LIMIT);
    const names = shown.map(seed => `${seed.id}${seed.skillName ? ` ${seed.skillName}` : ''}`).join(', ');
    if (rows.length === 0) {
      issues.push(
        issue('missing-input', `characters.${character.id}.hits`, 'no Nanoka damage rows and no hits were supplied'),
      );
      continue;
    }
    notices.push(
      rows.length > shown.length
        ? `damage candidates for ${character.id} (first ${SAMPLE_LIMIT} of ${rows.length}, use inspect for all): ${names}`
        : `damage candidates for ${character.id}: ${names}`,
    );
    issues.push(
      issue(
        'missing-input',
        'hits',
        `Nanoka damage rows for ${character.id} are alternate branches. Supply hits with damageId and an explicit hit count; they are not counted once each.`,
      ),
    );
  }
  return { ok: false, issues };
}

export function freezeCoordination(plan: CombatPlan, characters: CombatCharacter[], gameData: GameDataRef) {
  if (!plan.state?.coordination || gameData.version !== templateVersion || gameData.lang !== 'zh') return;
  const sources: PlanHit[] = [];
  for (const character of characters) {
    const damageId = coordinationRows.get(character.id);
    if (!damageId) continue;
    const seed = readSeeds(templates.get(character.id)).find(row => row.id === damageId);
    if (!seed) continue;
    const adapted = damageEntryFromNanoka(seed.record, {
      id: damageId,
      ownerId: character.id,
      turnId: 'round-1',
      gameData,
      skill: { type: seed.skillType, name: seed.skillName, id: damageId },
      skillLevel:
        character.template?.skillLevel ?? skillLevelOf(character.personalBuild, seed.skillType, seed.skillName),
      hits: 1,
      canCrit: true,
      formula: 'triggered',
    });
    if (adapted.value) sources.push(entryToHit(adapted.value));
  }
  if (sources.length) plan.coordinationSources = sources;
}

export function refreshPlanSkillLevels(snapshot: CombatSnapshot, rows: SavedRow[], ids: number[]): void {
  const levels = new Map(rows.map(row => [row.id, row.character]));
  const visit = (hit: PlanHit) => {
    if (hit.multiplier.kind !== 'rate_lv' || !ids.includes(hit.ownerId)) return;
    const level =
      snapshot.characters.find(c => c.id === hit.ownerId)?.template?.skillLevel ??
      skillLevelOf(levels.get(hit.ownerId), hit.skill.type, hit.skill.name);
    const max = hit.multiplier.values.length;
    hit.multiplier.index = Math.min(Math.max(level, 1), max) - 1;
  };
  const visitSteps = (steps: PlanStep[] | undefined) => {
    for (const step of steps ?? []) step.hits.forEach(visit);
  };
  snapshot.plan?.coordinationSources?.forEach(visit);
  for (const line of snapshot.plan?.summary ?? []) visit(line.hit);
  for (const template of snapshot.plan?.templates ?? []) visitSteps(template.steps);
  for (const round of snapshot.plan?.rounds ?? []) {
    visitSteps(round.steps);
    visitSteps(round.extraSteps);
    for (const override of round.overrides ?? []) override.hits?.forEach(visit);
  }
}

function boundHit(
  hit: NanokaHit | undefined,
  kind: string,
  id: number,
  lang: string,
  version: string | undefined,
): { hit?: NanokaHit; mismatch?: CombatIssue } {
  if (!hit) return {};
  if (hit.lang !== lang || (version !== undefined && hit.version !== version)) {
    return {
      mismatch: issue(
        'invalid-value',
        `${kind}.${id}.version`,
        `Nanoka ${hit.version}/${hit.lang} does not match ${version ?? 'unbound'}/${lang}`,
      ),
    };
  }
  return { hit };
}

function sonataTable(data: unknown): SonataTierTable[string] | undefined {
  const root = asRecord(data);
  const table = asRecord(root?.set) ?? root;
  if (!table) return undefined;
  const entries = Object.entries(table).filter(([key, value]) => /^\d+$/.test(key) && asRecord(value));
  if (entries.length === 0) return undefined;
  return Object.fromEntries(entries) as SonataTierTable[string];
}

function hitsFromCaller(
  compact: CompactHit[],
  characters: CombatCharacter[],
  seeds: Map<number, Seed[]>,
  levels: Map<number, Character>,
  gameData: GameDataRef,
  notices: string[],
  sourceIndexOf?: ReadonlyMap<string, number>,
): { ok: true; hits: PlanHit[]; sources: number[] } | { ok: false; issues: CombatIssue[] } {
  if (compact.length > EXPANDED_HIT_LIMIT) {
    return {
      ok: false,
      issues: [issue('invalid-value', 'hits', `at most ${EXPANDED_HIT_LIMIT} expanded hits per part`)],
    };
  }
  const hits: PlanHit[] = [];
  const sources: number[] = [];
  const seen = new Set<string>();
  for (const [inputIndex, input] of compact.entries()) {
    if (isCompactActionOnly(input)) continue;
    if (input.step !== undefined && (typeof input.step !== 'string' || !input.step.trim()))
      return { ok: false, issues: [issue('invalid-value', `hits.${input.id}.step`, 'expected a step label')] };
    let hit = input;
    if (input.status !== undefined) {
      const rate = input.status && statusRate(input.status);
      if (
        !rate ||
        input.damageId !== undefined ||
        input.multiplierPercent !== undefined ||
        (input.formula !== undefined && input.formula !== 'effect')
      )
        return {
          ok: false,
          issues: [
            issue('invalid-value', `hits.${input.id}.status`, 'invalid status layers or conflicting multiplier'),
          ],
        };
      hit = {
        ...input,
        ...rate,
        formula: 'effect',
        skillName: input.skillName ?? `${input.status.name} ×${input.status.layers}`,
      };
    } else if (
      input.formula === 'tune' &&
      input.damageId === undefined &&
      (input.element === undefined || input.element === 0)
    ) {
      hit = { ...input, element: 0, multiplierPercent: input.multiplierPercent ?? 1600 };
    }
    if (!hit.id || seen.has(hit.id))
      return { ok: false, issues: [issue('duplicate-id', 'hits', 'hit ids must be unique')] };
    seen.add(hit.id);
    const owner = hit.ownerId ?? characters[0]?.id;
    const character = characters.find(item => item.id === owner);
    if (!character || owner === undefined) {
      return {
        ok: false,
        issues: [issue('unknown-reference', `hits.${hit.id}.ownerId`, 'hit owner is not on the team')],
      };
    }
    const seed =
      hit.damageId === undefined ? undefined : (seeds.get(character.id) ?? []).find(item => item.id === hit.damageId);
    if (hit.multiplierPercent === undefined && !seed) {
      return {
        ok: false,
        issues: [
          issue(
            'missing-input',
            `hits.${hit.id}`,
            hit.damageId === undefined
              ? 'supply multiplierPercent or a cached damageId'
              : `damageId ${hit.damageId} not found for ownerId ${owner}. Use the resonator's numeric ownerId and a string damageId from that member.`,
          ),
        ],
      };
    }
    const canCrit = hit.canCrit ?? !isCoefficientFormula(hit.formula);
    if (hit.canCrit === undefined) notices.push(`hit ${hit.id} defaults to canCrit=${canCrit}`);
    if (hit.hits === undefined) notices.push(`hit ${hit.id} is counted once because no hit count was supplied`);
    const skillLevel =
      character.template?.skillLevel ??
      skillLevelOf(
        character.personalBuild ?? levels.get(character.id),
        hit.skillType ?? seed?.skillType,
        hit.skillName ?? seed?.skillName,
      );
    if (seed) {
      const adapted = damageEntryFromNanoka(seed.record, {
        id: hit.id,
        ownerId: character.id,
        turnId: 'round-1',
        skill: {
          type: hit.skillType ?? seed.skillType,
          ...(hit.skillName || seed.skillName ? { name: hit.skillName ?? seed.skillName } : {}),
          id: hit.skillId ?? seed.id,
        },
        skillLevel: Array.isArray(seed.record.rate_lv) ? Math.min(skillLevel, seed.record.rate_lv.length) : skillLevel,
        hits: hit.hits ?? 1,
        canCrit,
        ...(hit.formula === undefined ? {} : { formula: hit.formula }),
        ...(hit.baseStat === undefined ? {} : { baseStat: hit.baseStat }),
        gameData,
      });
      if (!adapted.value) return { ok: false, issues: adapted.issues };
      const planHit = entryToHit(adapted.value);
      if (hit.tuneKind !== undefined) planHit.tuneKind = hit.tuneKind;
      if (hit.element !== undefined) planHit.element = hit.element;
      if (hit.damageType !== undefined) planHit.damageType = hit.damageType;
      hits.push(planHit);
      sources.push(sourceIndexOf?.get(input.id) ?? inputIndex);
      continue;
    }
    const damageType = isCoefficientFormula(hit.formula) ? 0 : hit.damageType;
    if (hit.element === undefined || damageType === undefined || hit.multiplierPercent === undefined) {
      return {
        ok: false,
        issues: [
          issue('missing-input', `hits.${hit.id}`, 'manual hits need element, damageType and multiplierPercent'),
        ],
      };
    }
    hits.push({
      id: hit.id,
      ownerId: character.id,
      skill: {
        type:
          hit.skillType ??
          (hit.formula === 'effect'
            ? '效应伤害'
            : hit.formula === 'tune'
              ? hit.element === 0
                ? '谐度破坏'
                : hit.tuneKind === 'additional'
                  ? '偏谐追加'
                  : '偏谐响应'
              : '技能'),
        ...(hit.skillName === undefined ? {} : { name: hit.skillName }),
        ...(hit.skillId === undefined ? {} : { id: hit.skillId }),
      },
      formula: hit.formula ?? 'direct',
      ...(hit.tuneKind === undefined ? {} : { tuneKind: hit.tuneKind }),
      element: hit.element,
      damageType,
      baseStat: hit.baseStat ?? 'atk',
      multiplier: { kind: 'manual', percent: hit.multiplierPercent },
      hits: hit.hits ?? 1,
      canCrit,
      source: { kind: 'manual', note: 'caller-supplied hit', version: gameData.version, lang: gameData.lang },
    });
    sources.push(sourceIndexOf?.get(input.id) ?? inputIndex);
  }
  return { ok: true, hits, sources };
}

function skillLevelOf(character: Pick<Character, 'skills'> | undefined, type?: string, name?: string): number {
  const skill = character?.skills.find(
    item => (type !== undefined && item.type === type) || (name !== undefined && item.name === name),
  );
  return typeof skill?.level === 'number' && Number.isInteger(skill.level) && skill.level > 0 ? skill.level : 1;
}

function entryToHit(entry: {
  id: string;
  ownerId: number;
  skill: PlanHit['skill'];
  formula: PlanHit['formula'];
  element: number;
  damageType: number;
  baseStat: PlanHit['baseStat'];
  multiplier: PlanHit['multiplier'];
  hits: number;
  canCrit: boolean;
  source: PlanHit['source'];
}): PlanHit {
  return {
    id: entry.id,
    ownerId: entry.ownerId,
    skill: entry.skill,
    formula: entry.formula,
    element: entry.element,
    damageType: entry.damageType,
    baseStat: entry.baseStat,
    multiplier: entry.multiplier,
    hits: entry.hits,
    canCrit: entry.canCrit,
    source: entry.source,
  };
}

function cloneSteps(prefix: string, raw: CompactHit[], resolved: { hits: PlanHit[]; sources: number[] }): PlanStep[] {
  const hitsBySource = new Map<number, PlanHit[]>();
  for (const [index, hit] of resolved.hits.entries()) {
    const source = resolved.sources[index] ?? index;
    const list = hitsBySource.get(source) ?? [];
    list.push(hit);
    hitsBySource.set(source, list);
  }
  interface Group {
    label?: string;
    atSeconds?: number;
    hits: PlanHit[];
    traces: CompactActionTrace[];
  }
  const groups: Group[] = [];
  for (const [source, input] of raw.entries()) {
    const structured = hasCompactActionFields(input);
    const label = input.step;
    const current = groups.at(-1);
    const canJoin =
      current !== undefined &&
      current.atSeconds === input.atSeconds &&
      (label !== undefined ? current.label === label : current.label === undefined && !structured);
    const group: Group = canJoin
      ? (current as Group)
      : label === undefined
        ? { hits: [], traces: [] }
        : { label, hits: [], traces: [] };
    if (!canJoin) {
      if (input.atSeconds !== undefined) group.atSeconds = input.atSeconds;
      groups.push(group);
    }
    const localHits = (hitsBySource.get(source) ?? []).map(hit => ({ ...hit, id: `${prefix}-${hit.id}` }));
    if (input.enemyId !== undefined) for (const hit of localHits) hit.enemyId = input.enemyId;
    group.hits.push(...localHits);
    if (!structured && localHits.length === 0) continue;
    const moveRef = localHits[0]?.move;
    const explicit = inferredCompactAction(input);
    const action: CompactActionTrace['action'] =
      explicit ?? ((moveRef?.skill.type ?? localHits[0]?.skill.type) === '变奏技能' ? 'intro' : 'skill');
    const characterId = localHits[0]?.ownerId ?? input.ownerId;
    if (characterId === undefined) continue;
    const skill = moveRef?.skill ?? localHits[0]?.skill;
    const trace: CompactActionTrace = {
      id: input.id,
      action,
      ...(input.cast === undefined ? {} : { cast: input.cast }),
      ...(input.areaTargets === undefined ? {} : { areaTargets: input.areaTargets }),
      characterId,
      ...(input.enemyId === undefined ? {} : { enemyId: input.enemyId }),
      ...(input.defeat === undefined ? {} : { defeat: input.defeat }),
      ...(input.mode === undefined ? {} : { mode: input.mode.trim() }),
      ...(input.effect === undefined ? {} : { effect: normalizeCompactEffect(input.effect) }),
      ...(input.basis === undefined ? {} : { basis: input.basis.trim() }),
      ...(moveRef === undefined ? {} : { moveId: moveRef.id }),
      ...(skill === undefined ? {} : { skill: { ...skill } }),
      ...(localHits.length === 0 ? {} : { hitIds: localHits.map(hit => hit.id) }),
    };
    group.traces.push(trace);
  }
  return groups.map((group, index) => {
    const state: PlanStepState = group.traces.length > 0 ? { actions: group.traces } : {};
    if (group.atSeconds !== undefined) state.atSeconds = group.atSeconds;
    return {
      id: index === 0 ? `${prefix}-cast` : `${prefix}-cast-${index + 1}`,
      kind: group.hits.length > 0 ? 'combo' : 'event',
      ...(group.label === undefined ? {} : { label: group.label }),
      hits: group.hits,
      ...(group.traces.length > 0 ? { state } : {}),
    };
  });
}

function defaultEnemy(level: number, resistance: number): EnemyState {
  return {
    id: 'enemy',
    label: `level ${level}`,
    tuneCoefficient: BOSS_TUNE_COEFFICIENT,
    level,
    resistance: {
      冷凝: resistance,
      热熔: resistance,
      导电: resistance,
      气动: resistance,
      衍射: resistance,
      湮灭: resistance,
      physical: resistance,
    },
  };
}

function issue(code: CombatIssue['code'], path: string, detail: string): CombatIssue {
  return { code, severity: 'error', path, detail };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
