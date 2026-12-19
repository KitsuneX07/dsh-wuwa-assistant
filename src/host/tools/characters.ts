import { preparePanel } from '../../combat/builds/panel.ts';
import type { Character, Role } from '../../shared/protocol.ts';
import { createGrantStore } from '../grant.ts';
import type { Credentials } from '../grant.ts';
import { readSnapshot } from '../snapshot.ts';
import { localSnapshot, readState } from '../development/store.ts';
import type { SavedRow, Snapshot } from '../snapshot.ts';
import { fields, isTarget, output, target } from './common.ts';
import type { Text } from './common.ts';
import { scoreBatch } from './score.ts';

const defaults = ['basic', 'attributes', 'weapon', 'skills', 'chains', 'echoes', 'scoring'];
const groups = [...defaults, 'panel'];

const omitAssets = (key: string, value: unknown) => (key.endsWith('Url') ? undefined : value);

function scores(character: Character, text: Text, summary: boolean) {
  const { items } = character.echoes;
  return scoreBatch(
    String(character.id),
    character.element.name,
    character.chainUnlocked,
    items.find(item => item.sonata && item.sonata.pieces >= 5)?.sonata?.name ?? '',
    items,
    text,
    summary,
  );
}

function project(row: SavedRow, include: string[] | undefined, text: Text) {
  const c = row.character;
  const status = {
    id: row.id,
    name: row.name,
    loaded: Boolean(c),
    ...(row.issue && { issue: row.issue }),
    updatedAt: row.updatedAt === undefined ? null : new Date(row.updatedAt).toISOString(),
  };
  if (!c) return { ...status, ...(row.level !== undefined && { level: row.level }) };
  const { level, breach, starLevel, element, weaponType, chainUnlocked, totalSkillLevel, weapon, echoes } = c;
  const basic = {
    level,
    starLevel,
    element,
    weaponType,
    chainUnlocked,
    ...(breach !== undefined && { breach }),
    ...(totalSkillLevel !== undefined && { totalSkillLevel }),
  };
  if (!include) {
    const sets = new Map(echoes.items.flatMap(({ sonata }) => (sonata ? [[sonata.id, sonata] as const] : [])));
    const scoring = scores(c, text, true);
    return {
      ...status,
      ...basic,
      skills: c.skills.map(({ type, level }) => ({ type, level })),
      weapon: weapon
        ? {
            id: weapon.id,
            name: weapon.name,
            level: weapon.level,
            ...(weapon.resonanceLevel !== undefined && { resonanceLevel: weapon.resonanceLevel }),
          }
        : null,
      sonatas: [...sets.values()],
      totalScore: scoring.totalScore,
      notices: scoring.notices,
    };
  }
  return {
    ...status,
    ...(include.includes('basic') && { basic }),
    ...(include.includes('attributes') && { attributes: c.attributes }),
    ...(include.includes('panel') && { panel: preparePanel(c) }),
    ...(include.includes('weapon') && { weapon: weapon ?? null }),
    ...(include.includes('skills') && { skills: c.skills }),
    ...(include.includes('skills') && c.skillBreakList && { skillBreakList: c.skillBreakList }),
    ...(include.includes('chains') && { chains: { unlocked: chainUnlocked, items: c.chains } }),
    ...(include.includes('echoes') && {
      echoes: {
        cost: echoes.cost,
        items: echoes.items.map((item, index) => ({ ...item, slot: (item.slot ?? index) + 1 })),
      },
    }),
    ...(include.includes('scoring') && { scoring: scores(c, text, false) }),
  };
}

export async function selectedRoster(credentials: Credentials | undefined, text: Text, signal: AbortSignal) {
  const state = readState(omitAssets);
  let role: Role | undefined;
  let snapshot: Snapshot | undefined;
  if (state.local) {
    if (!state.imported || state.imported.disconnected) throw new Error(text.login);
    ({ role, snapshot } = localSnapshot(state.imported));
  } else {
    if (!credentials) throw new Error(text.login);
    const grant = await createGrantStore(credentials)(signal).read();
    if (!grant || readState().local) throw new Error(text.login);
    role = grant.roles?.find(item => item.id === grant.selected);
    if (!role) throw new Error(text.role);
    try {
      snapshot = readSnapshot(grant, role, omitAssets);
    } catch {
      throw new Error(text.cache);
    }
  }
  return { role, snapshot };
}

export function characterTool(credentials: Credentials, text: Text) {
  const properties = {
    operation: { type: 'string', enum: ['list', 'detail'], description: text.operation },
    characters: { type: 'array', items: target, minItems: 1, maxItems: 8, description: text.targets },
    include: { type: 'array', items: { type: 'string', enum: groups }, minItems: 1, description: text.include },
  };
  return {
    name: 'wuwa_characters',
    description: text.characters,
    parameters: { type: 'object', properties, required: ['operation'], additionalProperties: false },
    output: output(
      {
        operation: properties.operation,
        roleName: { type: 'string' },
        serverId: { type: 'string' },
        rosterAt: { type: 'string' },
        characters: { type: 'array', items: { type: 'object' } },
        missing: { type: 'array', items: target },
      },
      ['operation', 'characters', 'missing'],
    ),
    async execute(raw: unknown, { signal }: { signal: AbortSignal }) {
      const { operation, characters, include } = fields(raw, properties, text.invalid);
      if (operation === 'list') {
        if (characters !== undefined || include !== undefined) throw new Error(text.invalid);
      } else if (
        operation !== 'detail' ||
        !Array.isArray(characters) ||
        !characters.length ||
        characters.length > 8 ||
        !characters.every(isTarget) ||
        (include !== undefined &&
          (!Array.isArray(include) || !include.length || !include.every(key => groups.includes(key))))
      ) {
        throw new Error(text.invalid);
      }
      const { role, snapshot } = await selectedRoster(credentials, text, signal);
      const roster = snapshot?.rows ?? [];
      const missing: (number | string)[] = [];
      const rows = Array.isArray(characters)
        ? characters.flatMap(value => {
            const key = String(value).trim();
            const row = roster.find(item => String(item.id) === key || item.name === key);
            if (row) return [row];
            missing.push(value);
            return [];
          })
        : roster;
      const notices = [];
      if (missing.length && snapshot) notices.push(text.missing);
      if (!snapshot || missing.length || rows.some(row => !row.character || row.issue)) notices.push(text.update);
      const selection = operation === 'detail' ? ((include as string[] | undefined) ?? defaults) : undefined;
      return {
        operation,
        roleName: role.roleName,
        serverId: role.serverId,
        ...(snapshot && { rosterAt: new Date(snapshot.rosterAt).toISOString() }),
        characters: rows.map(row => project(row, selection, text)),
        missing,
        notices,
      };
    },
  };
}
