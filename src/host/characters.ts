import { asRecord } from '../shared/protocol.ts';
import type {
  Character,
  CharacterAttribute,
  CharacterChain,
  CharacterEcho,
  CharacterEchoes,
  CharacterFailure,
  CharacterSkill,
  CharacterStat,
  CharacterWeapon,
  Role,
} from '../shared/protocol.ts';
import { fetchCharacterDetail, fetchCharacterList, fetchSkillBreaks, httpsUrl, KuroError } from './kuro.ts';
import type { KuroSession } from './kuro.ts';

const DETAIL_CONCURRENCY = 4;
const SKILL_ORDER = ['常态攻击', '共鸣技能', '共鸣回路', '共鸣解放', '变奏技能', '延奏技能', '谐度破坏'];

interface CharacterRef {
  id: string;
  name: string;
  entry: Record<string, unknown>;
}

export interface CharacterCollection {
  /** Roster ids in API order; the client keeps rows in this order. */
  order: number[];
  roster: CharacterFailure[];
  characters: Character[];
  failures: CharacterFailure[];
}

function numberValue(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
}

function textValue(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value;
}

function mapStat(value: unknown, fallbackIcon?: string): CharacterStat | undefined {
  const record = asRecord(value);
  const name = textValue(record?.attributeName);
  const valueText = textValue(record?.attributeValue);
  if (!record || !name || valueText === undefined) return;
  const stat: CharacterStat = { name, value: valueText };
  const iconUrl = httpsUrl(record.iconUrl) ?? fallbackIcon;
  if (iconUrl) stat.iconUrl = iconUrl;
  if (typeof record.valid === 'boolean') stat.valid = record.valid;
  return stat;
}

function mapStats(value: unknown, fallbackIcon?: (item: unknown) => string | undefined): CharacterStat[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => mapStat(item, fallbackIcon?.(item))).filter((stat): stat is CharacterStat => Boolean(stat));
}

function mapAttribute(value: unknown): CharacterAttribute | undefined {
  const stat = mapStat(value);
  const record = asRecord(value);
  if (!stat || !record) return;
  const attribute: CharacterAttribute = { ...stat };
  const id = numberValue(record.attributeId);
  if (id !== undefined) attribute.id = id;
  const sort = numberValue(record.sort);
  if (sort !== undefined) attribute.sort = sort;
  return attribute;
}

function mapWeapon(value: unknown): CharacterWeapon | undefined {
  const data = asRecord(value);
  const weapon = asRecord(data?.weapon);
  if (!data || !weapon) return;
  const id = numberValue(weapon.weaponId);
  const name = textValue(weapon.weaponName);
  const typeId = numberValue(weapon.weaponType);
  const starLevel = numberValue(weapon.weaponStarLevel);
  const level = numberValue(data.level);
  if (id === undefined || !name || typeId === undefined || starLevel === undefined || level === undefined) return;
  const result: CharacterWeapon = { id, name, typeId, starLevel, level, mainStats: mapStats(data.mainPropList) };
  const breach = numberValue(data.breach);
  if (breach !== undefined) result.breach = breach;
  const resonanceLevel = numberValue(data.resonLevel);
  if (resonanceLevel !== undefined) result.resonanceLevel = resonanceLevel;
  const iconUrl = httpsUrl(weapon.weaponIcon);
  if (iconUrl) result.iconUrl = iconUrl;
  const effectName = textValue(weapon.weaponEffectName);
  if (effectName) result.effectName = effectName;
  const effectDescription = textValue(weapon.effectDescription);
  if (effectDescription) result.effectDescription = effectDescription;
  return result;
}

function mapSkills(value: unknown): CharacterSkill[] {
  const best = new Map<string, CharacterSkill>();
  for (const item of Array.isArray(value) ? value : []) {
    const data = asRecord(item);
    const skill = asRecord(data?.skill);
    const type = textValue(skill?.type);
    const name = textValue(skill?.name);
    const level = numberValue(data?.level);
    if (!data || !skill || !type || !name || level === undefined) continue;
    const previous = best.get(type);
    if (previous && previous.level >= level) continue;
    const entry: CharacterSkill = { type, name, level };
    const id = numberValue(skill.id);
    if (id !== undefined) entry.id = id;
    const iconUrl = httpsUrl(skill.iconUrl);
    if (iconUrl) entry.iconUrl = iconUrl;
    best.set(type, entry);
  }
  const known = SKILL_ORDER.flatMap(type => {
    const skill = best.get(type);
    return skill ? [skill] : [];
  });
  const extra = [...best.values()].filter(skill => !SKILL_ORDER.includes(skill.type));
  return [...known, ...extra];
}

function mapChains(value: unknown): CharacterChain[] {
  const chains: CharacterChain[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const record = asRecord(item);
    const order = numberValue(record?.order);
    const name = textValue(record?.name);
    if (!record || order === undefined || !name) continue;
    const chain: CharacterChain = { order, name, unlocked: record.unlocked === true };
    const description = textValue(record.description);
    if (description) chain.description = description;
    const iconUrl = httpsUrl(record.iconUrl);
    if (iconUrl) chain.iconUrl = iconUrl;
    chains.push(chain);
  }
  return chains.sort((left, right) => left.order - right.order);
}

function echoIconLookup(value: unknown): (item: unknown) => string | undefined {
  const byKey = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const item of Array.isArray(value) ? value : []) {
    const record = asRecord(item);
    const iconUrl = httpsUrl(record?.iconUrl);
    if (!record || !iconUrl) continue;
    const key = textValue(record.key);
    if (key && !byKey.has(key)) byKey.set(key, iconUrl);
    const name = textValue(record.attributeName);
    if (name && !byName.has(name)) byName.set(name, iconUrl);
  }
  return item => {
    const record = asRecord(item);
    if (!record) return;
    const key = textValue(record.key);
    const name = textValue(record.attributeName);
    return (key ? byKey.get(key) : undefined) ?? (name ? byName.get(name) : undefined);
  };
}

function mapEcho(
  value: unknown,
  iconForStat?: (item: unknown) => string | undefined,
  slot?: number,
): CharacterEcho | undefined {
  const data = asRecord(value);
  const prop = asRecord(data?.phantomProp);
  if (!data || !prop) return;
  const id = numberValue(prop.phantomPropId) ?? numberValue(prop.phantomId);
  const name = textValue(prop.name);
  const cost = numberValue(data.cost) ?? numberValue(prop.cost);
  const quality = numberValue(data.quality) ?? numberValue(prop.quality);
  const level = numberValue(data.level);
  if (id === undefined || !name || cost === undefined || quality === undefined || level === undefined) return;
  const mainProps = Array.isArray(data.mainProps) ? data.mainProps : [];
  const mainStat = mapStat(mainProps[0], iconForStat?.(mainProps[0]));
  // KuroBBS puts the first secondary stat directly after the main stat inside mainProps.
  const subStats = mapStats(
    [...mainProps.slice(1), ...(Array.isArray(data.subProps) ? data.subProps : [])],
    iconForStat,
  );
  const echo: CharacterEcho = {
    id,
    name,
    cost,
    quality,
    level,
    mainStats: mainStat ? [mainStat] : [],
    subStats,
  };
  if (slot !== undefined) echo.slot = slot;
  const iconUrl = httpsUrl(prop.iconUrl);
  if (iconUrl) echo.iconUrl = iconUrl;
  const skillDescription = textValue(prop.skillDescription);
  if (skillDescription) echo.skillDescription = skillDescription;
  const fetter = asRecord(data.fetterDetail);
  const sonataId = numberValue(fetter?.groupId);
  const sonataName = textValue(fetter?.name);
  if (fetter && sonataId !== undefined && sonataName) {
    const sonata = { id: sonataId, name: sonataName, pieces: numberValue(fetter.num) ?? 0 };
    const sonataIcon = httpsUrl(fetter.iconUrl);
    echo.sonata = sonataIcon ? { ...sonata, iconUrl: sonataIcon } : sonata;
  }
  return echo;
}

function mapEchoes(phantomValue: unknown, attributeValue: unknown): CharacterEchoes {
  const phantom = asRecord(phantomValue);
  const iconForStat = echoIconLookup(attributeValue);
  const items = (Array.isArray(phantom?.equipPhantomList) ? phantom.equipPhantomList : [])
    .map((item, slot) => mapEcho(item, iconForStat, slot))
    .filter((echo): echo is CharacterEcho => Boolean(echo));
  const total = numberValue(phantom?.cost) ?? items.reduce((sum, echo) => sum + echo.cost, 0);
  return { cost: total, items };
}

function mapCharacter(entry: Record<string, unknown>, detail: Record<string, unknown>): Character {
  const role = asRecord(detail.role);
  if (!role) throw new KuroError('bad-data');
  const id = numberValue(role.roleId) ?? numberValue(entry.roleId);
  const name = textValue(role.roleName) ?? textValue(entry.roleName);
  const level = numberValue(detail.level) ?? numberValue(role.level) ?? numberValue(entry.level);
  const starLevel = numberValue(role.starLevel) ?? numberValue(entry.starLevel);
  const elementId = numberValue(role.attributeId) ?? numberValue(entry.attributeId);
  const elementName = textValue(role.attributeName) ?? textValue(entry.attributeName);
  const weaponTypeId = numberValue(role.weaponTypeId) ?? numberValue(entry.weaponTypeId);
  const weaponTypeName = textValue(role.weaponTypeName) ?? textValue(entry.weaponTypeName);
  if (
    id === undefined ||
    !name ||
    level === undefined ||
    starLevel === undefined ||
    elementId === undefined ||
    !elementName ||
    weaponTypeId === undefined ||
    !weaponTypeName
  ) {
    throw new KuroError('bad-data');
  }

  const chains = mapChains(detail.chainList);
  const unlockedChains = chains.filter(chain => chain.unlocked).length;
  const chainUnlockNum = numberValue(role.chainUnlockNum) ?? numberValue(entry.chainUnlockNum);
  const character: Character = {
    id,
    name,
    level,
    starLevel,
    element: { id: elementId, name: elementName },
    weaponType: { id: weaponTypeId, name: weaponTypeName },
    chainUnlocked: chains.length ? unlockedChains : (chainUnlockNum ?? 0),
    attributes: (Array.isArray(detail.roleAttributeList) ? detail.roleAttributeList : [])
      .map(mapAttribute)
      .filter((attribute): attribute is CharacterAttribute => Boolean(attribute)),
    skills: mapSkills(detail.skillList),
    chains,
    echoes: mapEchoes(detail.phantomData, detail.equipPhantomAttributeList),
  };
  const breach = numberValue(role.breach) ?? numberValue(entry.breach);
  if (breach !== undefined) character.breach = breach;
  const iconUrl = httpsUrl(role.roleIconUrl) ?? httpsUrl(entry.roleIconUrl);
  if (iconUrl) character.iconUrl = iconUrl;
  const portraitUrl = httpsUrl(role.rolePicUrl) ?? httpsUrl(entry.rolePicUrl);
  if (portraitUrl) character.portraitUrl = portraitUrl;
  const totalSkillLevel = numberValue(entry.totalSkillLevel) ?? numberValue(role.totalSkillLevel);
  if (totalSkillLevel !== undefined) character.totalSkillLevel = totalSkillLevel;
  const weapon = mapWeapon(detail.weaponData);
  if (weapon) character.weapon = weapon;
  return character;
}

async function fetchDetail(
  session: KuroSession,
  role: Role,
  characterId: string,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  try {
    return await fetchCharacterDetail(session, role, characterId, signal);
  } catch (error) {
    if (error instanceof KuroError && (error.code === 'network' || error.code === 'upstream')) {
      return await fetchCharacterDetail(session, role, characterId, signal);
    }
    throw error;
  }
}

function characterFailure(ref: CharacterRef, error: unknown): CharacterFailure {
  const failure: CharacterFailure = {
    id: Number(ref.id),
    name: ref.name,
    error:
      error instanceof KuroError ? { code: error.code, upstreamCode: error.upstreamCode } : { code: 'host-failure' },
  };
  const level = numberValue(ref.entry.level);
  if (level !== undefined) failure.level = level;
  const portraitUrl = httpsUrl(ref.entry.rolePicUrl);
  if (portraitUrl) failure.portraitUrl = portraitUrl;
  return failure;
}

/** Roster entries for the bound role, in the order the API returned them. */
async function loadRefs(session: KuroSession, role: Role, signal: AbortSignal): Promise<CharacterRef[]> {
  const entries = (await fetchCharacterList(session, role, signal)).map(entry => {
    const id = numberValue(entry.roleId);
    const name = textValue(entry.roleName);
    if (id === undefined || !name) throw new KuroError('bad-data');
    return { id: String(id), name, entry };
  });
  const seen = new Set<string>();
  const refs: CharacterRef[] = [];
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    refs.push(entry);
  }
  return refs;
}

/** One row per owned resonator, carrying only what the roster itself returned. */
function placeholder(ref: CharacterRef): CharacterFailure {
  const failure: CharacterFailure = { id: Number(ref.id), name: ref.name, error: { code: 'not-loaded' } };
  const level = numberValue(ref.entry.level);
  if (level !== undefined) failure.level = level;
  const portraitUrl = httpsUrl(ref.entry.rolePicUrl);
  if (portraitUrl) failure.portraitUrl = portraitUrl;
  return failure;
}

/**
 * The roster alone: one request, no character detail behind it.
 * Rows without a saved detail read as placeholders until the user updates them.
 */
export async function readRoster(session: KuroSession, role: Role, signal: AbortSignal): Promise<CharacterCollection> {
  const refs = await loadRefs(session, role, signal);
  const roster = refs.map(placeholder);
  return { order: roster.map(item => item.id), roster, characters: [], failures: roster };
}

/**
 * Details for every owned resonator, or only the given ids.
 * The first verification answer stops new requests so the rest are not asked again.
 */
export async function readDetails(
  session: KuroSession,
  role: Role,
  ids: number[] | undefined,
  signal: AbortSignal,
): Promise<CharacterCollection> {
  const refs = await loadRefs(session, role, signal);
  const order = refs.map(ref => Number(ref.id));
  const wanted = ids ? refs.filter(ref => ids.includes(Number(ref.id))) : refs;

  const characters = new Array<Character | undefined>(wanted.length);
  const failures = new Array<CharacterFailure | undefined>(wanted.length);
  let verification: KuroError | undefined;
  let next = 0;
  const workers = Array.from({ length: Math.min(DETAIL_CONCURRENCY, wanted.length) }, async () => {
    while (!verification) {
      const index = next++;
      if (index >= wanted.length) return;
      const ref = wanted[index] as CharacterRef;
      try {
        characters[index] = mapCharacter(ref.entry, await fetchDetail(session, role, ref.id, signal));
      } catch (error) {
        signal.throwIfAborted();
        if (
          error instanceof KuroError &&
          (error.code === 'data-expired' || error.code === 'login-expired' || error.code === 'cancelled')
        ) {
          throw error;
        }
        if (error instanceof KuroError && error.code === 'upstream-verification') verification ??= error;
        failures[index] = characterFailure(ref, error);
      }
    }
  });
  const settled = await Promise.allSettled(workers);
  const rejected = settled.find(result => result.status === 'rejected');
  if (rejected?.status === 'rejected') throw rejected.reason;
  const loaded = characters.filter((character): character is Character => Boolean(character));
  if (verification) {
    for (; next < wanted.length; next++) failures[next] = characterFailure(wanted[next], verification);
  } else if (loaded.length) {
    try {
      const nodes = await fetchSkillBreaks(
        session,
        role,
        loaded.map(item => item.id),
        signal,
      );
      for (const character of loaded) {
        const list = nodes.get(character.id);
        if (list) character.skillBreakList = list;
      }
    } catch (error) {
      // Optional cultivation data must not discard successfully refreshed role-box details.
      signal.throwIfAborted();
      if (!(error instanceof KuroError)) throw error;
    }
  }

  return {
    order,
    roster: refs.map(placeholder),
    characters: loaded,
    failures: failures.filter((failure): failure is CharacterFailure => Boolean(failure)),
  };
}
