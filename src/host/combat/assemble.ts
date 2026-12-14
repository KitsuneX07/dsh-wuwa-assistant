// Freeze template and personal builds together. A personal panel stays the saved baseline.
// A rebuild is frozen only when base stats, nodes and equipment can be replayed without guessing.

import { createHash } from 'node:crypto';
import type { Character, CharacterEcho } from '../../shared/protocol.ts';
import type {
  CombatCharacter,
  CombatIssue,
  CombatSnapshot,
  EnemyState,
  GameDataRef,
  PlanHit,
  PlanStep,
  RebuildInput,
  WeaponBuildInput,
} from '../../shared/combat/contracts.ts';
import { BOSS_TUNE_COEFFICIENT, isCoefficientFormula } from '../../shared/combat/contracts.ts';
import { standardFourRoundPlan } from '../../shared/combat/plan.ts';
import type { CompactHit } from '../../shared/combat/service.ts';
import { statusRate } from '../../shared/combat/status.ts';
import { ELEMENT_BY_ID, ELEMENTS } from '../../shared/combat/units.ts';
import type { Element } from '../../shared/combat/units.ts';
import {
  damageEntryFromNanoka,
  echoInputsFromCharacter,
  equipmentRebuildInput,
  nanokaAttributeNodes,
  nanokaBaseStats,
  sonataTierInputs,
  weaponInputFromNanoka,
} from './adapters.ts';
import type { SonataTierTable } from './adapters.ts';
import type { NanokaCharacterDetail, NanokaDamageRecord, NanokaWeaponDetail } from './adapters.ts';
import { buildFromPanel, buildFromRebuild, characterFromBuild, resolveBreakList } from './build.ts';
import type { NanokaHit, NanokaLookup } from './nanoka-read.ts';
import { createSnapshot } from './snapshot.ts';
import type { SnapshotDraft, SnapshotResult } from './snapshot.ts';
import type { SavedRow } from '../snapshot.ts';
import { templateCharacter, templates, templateVersion } from './templates.ts';

const HIT_LIMIT = 12;

export interface AssembledPlan {
  result: SnapshotResult;
  notices: string[];
  characterIds: number[];
  gameData: GameDataRef;
}

export interface AssembleInput {
  rows: SavedRow[];
  characters: (number | string)[];
  personalIds?: number[];
  retained?: CombatCharacter[];
  hits?: CompactHit[];
  effects?: import('../../shared/combat/contracts.ts').PlanEffect[];
  enemy?: EnemyState;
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
    characters.push(combat);
  }

  const gameData: GameDataRef = {
    kind: 'nanoka',
    version: gameVersion.value ?? 'unversioned',
    lang,
    ...(fetchedAt === undefined ? {} : { fetchedAt }),
  };
  const hits = input.hits?.length
    ? hitsFromCaller(input.hits, characters, seeds, levels, gameData, notices)
    : allowDraft
      ? { ok: true as const, hits: [] }
      : missingHits(characters, seeds, notices);
  if (!hits.ok) {
    return {
      result: { ok: false, issues: hits.issues },
      notices,
      characterIds: characters.map(item => item.id),
      gameData,
    };
  }
  const level = input.enemyLevel ?? 100;
  const resistance = input.resistance ?? 20;
  const enemy = input.enemy ?? defaultEnemy(level, resistance);
  const assumedEnemy = input.enemy === undefined && (input.enemyLevel === undefined || input.resistance === undefined);
  if (assumedEnemy) notices.push(`assumed enemy settings: level ${level}, ${resistance}% resistance on every element`);
  const source = input.source ?? 'stated';
  const plan = standardFourRoundPlan({
    ...(input.planId === undefined ? {} : { id: input.planId }),
    team: characters.map((character, index) => ({
      id: `slot-${index + 1}`,
      characterId: character.id,
      ...(character.name === undefined ? {} : { label: character.name }),
    })),
    opener: cloneSteps('open', hits.hits),
    cycle: { id: 'cycle', label: '循环', steps: cloneSteps('cycle', hits.hits) },
    finisher: cloneSteps('end', hits.hits),
    source,
    assumptions: [
      {
        id: 'declared-timing',
        text: '120 秒窗口和每轮 30 秒来自调用方声明，不是按键或动画推算。',
      },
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
    enemyIds: [enemy.id],
  });
  const draft: SnapshotDraft = {
    provenance: {
      gameData,
      personal: personal.length
        ? { kind: 'kurobbs', ...(input.capturedAt === undefined ? {} : { fetchedAt: input.capturedAt }) }
        : null,
    },
    characters,
    enemies: [enemy],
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
      resonanceLevel: character.weapon.resonanceLevel ?? 1,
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
  return equipmentRebuildInput({
    base,
    element,
    nodes: applied,
    nodeState: nodes.state,
    weapon,
    echoes: echoes.value,
    sonataTiers: sonataTiers.value,
  });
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

export function availableHits(snapshot: CombatSnapshot, rows: SavedRow[], lookup: NanokaLookup) {
  const result: PlanHit[] = [];
  const data = snapshot.provenance.gameData;
  const levels = new Map<number, Character>();
  for (const row of rows) if (row.character) levels.set(row.id, row.character);
  for (const member of snapshot.characters) {
    const bundled = data.lang === 'zh' && data.version === templateVersion ? templates.get(member.id) : undefined;
    const detail = member.template
      ? bundled
      : (boundHit(lookup.character(member.id), 'character', member.id, data.lang, data.version).hit?.data ?? bundled);
    if (!detail) continue;
    const seeds = readSeeds(detail);
    const byMember = new Map<number, Seed[]>();
    for (const seed of seeds) {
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
    }
  }
  return result;
}

function missingHits(
  characters: CombatCharacter[],
  seeds: Map<number, Seed[]>,
  notices: string[],
): { ok: false; issues: CombatIssue[] } {
  const issues: CombatIssue[] = [];
  for (const character of characters) {
    const rows = seeds.get(character.id) ?? [];
    const shown = rows.slice(0, HIT_LIMIT);
    const names = shown.map(seed => `${seed.id}${seed.skillName ? ` ${seed.skillName}` : ''}`).join(', ');
    if (rows.length === 0) {
      issues.push(
        issue('missing-input', `characters.${character.id}.hits`, 'no Nanoka damage rows and no hits were supplied'),
      );
      continue;
    }
    notices.push(
      rows.length > shown.length
        ? `damage candidates for ${character.id} (first ${HIT_LIMIT} of ${rows.length}): ${names}`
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
): { ok: true; hits: PlanHit[] } | { ok: false; issues: CombatIssue[] } {
  if (compact.length > HIT_LIMIT) {
    return { ok: false, issues: [issue('invalid-value', 'hits', `at most ${HIT_LIMIT} hits`)] };
  }
  const hits: PlanHit[] = [];
  const seen = new Set<string>();
  for (const input of compact) {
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
        issues: [issue('missing-input', `hits.${hit.id}`, 'supply multiplierPercent or a cached damageId')],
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
      if (hit.element !== undefined) planHit.element = hit.element;
      if (hit.damageType !== undefined) planHit.damageType = hit.damageType;
      hits.push(planHit);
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
                : '偏谐响应'
              : '技能'),
        ...(hit.skillName === undefined ? {} : { name: hit.skillName }),
        ...(hit.skillId === undefined ? {} : { id: hit.skillId }),
      },
      formula: hit.formula ?? 'direct',
      element: hit.element,
      damageType,
      baseStat: hit.baseStat ?? 'atk',
      multiplier: { kind: 'manual', percent: hit.multiplierPercent },
      hits: hit.hits ?? 1,
      canCrit,
      source: { kind: 'manual', note: 'caller-supplied hit', version: gameData.version, lang: gameData.lang },
    });
  }
  return { ok: true, hits };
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

function cloneSteps(prefix: string, hits: PlanHit[]): PlanStep[] {
  if (!hits.length) return [];
  return [
    {
      id: `${prefix}-cast`,
      kind: 'combo',
      hits: hits.map(hit => ({ ...hit, id: `${prefix}-${hit.id}` })),
    },
  ];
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
