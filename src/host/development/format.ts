import { z } from 'zod';
import manifest from '../../../package.json' with { type: 'json' };
import type { DevelopmentFile, ExportRole } from '../../shared/development.ts';
import { asRecord } from '../../shared/protocol.ts';
import { KuroError } from '../kuro.ts';
import { publicAsset } from './public-asset.ts';

const number = z.int().nonnegative();
const id = z.int().positive();
const name = z.string().min(1);
const iconUrl = z.string().transform(publicAsset).optional();
const named = z.object({ id, name });
const stat = z.object({ name, value: z.string(), iconUrl, valid: z.boolean().optional() });
const echo = named.extend({
  slot: number.max(4).optional(),
  iconUrl,
  cost: number,
  quality: number,
  level: number,
  skillDescription: z.string().optional(),
  sonata: named.extend({ iconUrl, pieces: number }).optional(),
  mainStats: z.array(stat),
  subStats: z.array(stat),
});
const character = named.extend({
  level: number,
  breach: number.optional(),
  starLevel: number,
  element: named,
  weaponType: named,
  iconUrl,
  portraitUrl: iconUrl,
  chainUnlocked: number,
  totalSkillLevel: number.optional(),
  attributes: z.array(stat.extend({ id: number.optional(), sort: z.int().optional() })),
  weapon: named
    .extend({
      typeId: number,
      starLevel: number,
      level: number,
      breach: number.optional(),
      resonanceLevel: number.optional(),
      iconUrl,
      effectName: z.string().optional(),
      effectDescription: z.string().optional(),
      mainStats: z.array(stat),
    })
    .optional(),
  skills: z.array(z.object({ id: number.optional(), type: name, name, level: number, iconUrl })),
  skillBreakList: z.array(z.string().regex(/^\d+-\d+$/)).optional(),
  chains: z.array(
    z.object({ order: number, name, description: z.string().optional(), iconUrl, unlocked: z.boolean() }),
  ),
  echoes: z.object({
    cost: number,
    items: z
      .array(echo)
      .max(5)
      .refine(items => new Set(items.map((item, index) => item.slot ?? index)).size === items.length),
  }),
});
const progress = z.object({ current: number, total: number });
const daily = z.object({ energy: progress, liveness: progress });
const issue = z.enum([
  'bad-data',
  'busy',
  'cancelled',
  'data-expired',
  'host-failure',
  'invalid-code',
  'invalid-input',
  'invalid-token',
  'login-expired',
  'network',
  'newer-schema',
  'not-loaded',
  'rate-limit',
  'sms-expired',
  'unknown-role',
  'upstream',
  'upstream-verification',
]);
const failure = named.extend({ level: number.optional(), portraitUrl: iconUrl, error: z.object({ code: issue }) });
const timestamp = number.max(8640000000000000);
const roster = z
  .object({
    order: z.array(id),
    characters: z.array(character),
    failures: z.array(failure),
    fetchedAt: timestamp.optional(),
    updatedAt: z.record(z.string().regex(/^\d+$/), timestamp).optional(),
  })
  .refine(value => {
    const order = new Set(value.order);
    const details = new Set(value.characters.map(row => row.id));
    const failures = new Set(value.failures.map(row => row.id));
    return (
      order.size === value.order.length &&
      details.size === value.characters.length &&
      failures.size === value.failures.length &&
      [...details, ...failures].every(key => order.has(key)) &&
      value.order.every(key => details.has(key) || failures.has(key)) &&
      Object.keys(value.updatedAt ?? {}).every(key => details.has(Number(key)))
    );
  });
const role = z.object({ id: name, name, daily: daily.optional(), roster });
const v1 = z
  .object({
    format: z.literal('dsh-wuwa-assistant-dev-data'),
    schemaVersion: z.literal(1),
    exportedAt: z.iso.datetime({ offset: true }),
    pluginVersion: name.max(80),
    data: z.object({ roles: z.array(role).min(1), selectedRole: name }),
  })
  .refine(({ data }) => {
    const ids = new Set(data.roles.map(item => item.id));
    return ids.size === data.roles.length && ids.has(data.selectedRole);
  });

export function envelope(roles: ExportRole[], selectedRole: string): DevelopmentFile {
  return {
    format: 'dsh-wuwa-assistant-dev-data',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    pluginVersion: manifest.version,
    data: { roles, selectedRole },
  };
}

// The pre-v1 tool projection grouped fields and numbered echo slots from one.
function migrateLegacy(input: Record<string, unknown>) {
  const legacy = z
    .object({
      daily: daily.optional(),
      characters: z
        .array(
          z.object({
            id,
            name,
            loaded: z.literal(true),
            basic: z.record(z.string(), z.unknown()),
            attributes: z.array(z.unknown()),
            weapon: z.object({}).loose().nullable(),
            skills: z.array(z.unknown()),
            chains: z.object({ items: z.array(z.unknown()) }),
            echoes: z.object({ cost: number, items: z.array(z.looseObject({ slot: id })) }),
          }),
        )
        .min(1),
    })
    .parse(input);
  const characters = legacy.characters.map(row =>
    character.parse({
      ...row.basic,
      id: row.id,
      name: row.name,
      attributes: row.attributes,
      weapon: row.weapon ?? undefined,
      skills: row.skills,
      chains: row.chains.items,
      echoes: { cost: row.echoes.cost, items: row.echoes.items.map(item => ({ ...item, slot: item.slot - 1 })) },
    }),
  );
  return {
    ...envelope(
      [
        {
          id: 'role-1',
          name: 'role-1',
          daily: legacy.daily,
          roster: { order: characters.map(item => item.id), characters, failures: [] },
        },
      ],
      'role-1',
    ),
    pluginVersion: 'legacy',
  };
}

export function parseFile(value: unknown): DevelopmentFile {
  const input = asRecord(value);
  if (!input) throw new KuroError('bad-data');
  if (
    input.format === 'dsh-wuwa-assistant-dev-data' &&
    typeof input.schemaVersion === 'number' &&
    input.schemaVersion > 1
  ) {
    throw new KuroError('newer-schema');
  }
  try {
    const file = v1.parse(
      input.format === undefined && input.schemaVersion === undefined ? migrateLegacy(input) : input,
    );
    const selected = file.data.roles.findIndex(item => item.id === file.data.selectedRole);
    file.data.roles.forEach((item, index) => {
      item.id = `role-${index + 1}`;
      item.name = item.id;
    });
    file.data.selectedRole = `role-${selected + 1}`;
    return file;
  } catch (error) {
    if (error instanceof z.ZodError) throw new KuroError('bad-data');
    throw error;
  }
}
