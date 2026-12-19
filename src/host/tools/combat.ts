import { changeEcho, compareEchoBuild } from '../combat/compare.ts';
import { z } from 'zod';
import { selectedRoster } from './characters.ts';
import type { Credentials } from '../grant.ts';
import { prepareHavocRover } from '../combat/rover.ts';
import { createBattle, settleHavocRoverDamage, type Estimate } from '../../combat/index.ts';
import { output, type Text } from './common.ts';

const name = z.string().min(1).max(64);
const command = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('input'),
    input: z.enum([
      'basicAttack',
      'heavyAttack',
      'resonanceSkill',
      'liberation',
      'intro',
      'swapIn',
      'swapOut',
      'jump',
      'dodge',
    ]),
  }),
  z.strictObject({ type: z.literal('execute'), action: name }),
  z.strictObject({ type: z.literal('dodgeSuccess') }),
  z.strictObject({ type: z.literal('cooldownReady'), group: name }),
  z.strictObject({ type: z.literal('stateExpired'), state: name }),
]);

export function combatTool(text: Text, credentials?: Credentials) {
  const args = z.strictObject({
    character: z.literal(1604),
    compareEcho: z
      .strictObject({
        slot: z.int().min(1).max(5),
        mainStat: z.enum(['攻击', '湮灭伤害加成']).optional(),
        sonataId: z.int().positive().optional(),
      })
      .optional()
      .describe(text.combatCompare),
    saved: z
      .strictObject({
        enemyLevel: z.int().positive(),
        havocResistance: z.number(),
        echoSkillLevel: z.int().min(1).max(5).optional(),
      })
      .optional()
      .describe(text.combatSaved),
    active: z.boolean().optional(),
    passives: z
      .array(z.enum(['变格', '拢音']))
      .max(2)
      .optional(),
    hp: z.strictObject({ current: z.number().positive(), max: z.number().positive() }).optional(),
    sequence: z.int().min(0).max(6).optional(),
    resources: z
      .strictObject({
        resonance: z.number().min(0).max(125).optional(),
        concerto: z.number().min(0).max(100).optional(),
        暗流: z.number().min(0).max(100).optional(),
      })
      .optional(),
    states: z.array(z.literal('暗涌')).max(1).optional(),
    cooldowns: z
      .array(z.enum(['resonanceSkill', 'liberation', '拢音']))
      .max(3)
      .optional(),
    stamina: z.number().nonnegative().optional(),
    steps: z.array(command).max(64).optional().describe(text.combatSteps),
  });
  const { $schema: _, ...parameters } = z.toJSONSchema(args, { target: 'draft-7' });
  const explain = <T extends Estimate>(entry: T) => ({ ...entry, basis: text.combatBasis[entry.method] });
  const object = { type: 'object' };
  const list = { type: 'array', items: object };
  return {
    name: 'wuwa_combat',
    description: text.combat,
    parameters,
    output: output(
      {
        ok: { type: 'boolean' },
        state: object,
        trace: list,
        build: object,
        damage: object,
        comparison: object,
        estimates: list,
        catalog: list,
        assumptions: list,
        failure: object,
        modelVersion: { type: 'string' },
        dataVersion: { type: 'string' },
      },
      ['ok', 'state', 'trace', 'estimates', 'assumptions', 'modelVersion', 'dataVersion'],
    ),
    async execute(raw: unknown, exec?: { signal: AbortSignal }) {
      const parsed = args.safeParse(raw);
      if (!parsed.success) throw new Error(text.invalid);
      const { steps = [], saved, compareEcho, ...options } = parsed.data;
      let prepared: ReturnType<typeof prepareHavocRover> | undefined;
      let change: ReturnType<typeof changeEcho>;
      if (compareEcho && (!saved || (!compareEcho.mainStat && !compareEcho.sonataId))) throw new Error(text.invalid);
      if (saved) {
        if (options.sequence !== undefined || options.passives !== undefined) throw new Error(text.invalid);
        const { snapshot } = await selectedRoster(credentials, text, exec?.signal ?? new AbortController().signal);
        const row = snapshot?.rows.find(row => row.id === options.character);
        if (row?.character?.id !== 1604 || row.character.element.id !== 6) throw new Error(text.combatMissing);
        prepared = prepareHavocRover(row.character, saved, row.updatedAt, row.issue);
        if (prepared.panel.gaps.length) throw new Error(text.combatGaps + prepared.panel.gaps.join(', '));
        if (compareEcho) {
          change = changeEcho(row.character, compareEcho);
          if (!change) throw new Error(text.combatCompareInvalid);
        }
        options.sequence = prepared.sequence;
        options.passives = prepared.passives;
      }
      let battle: ReturnType<typeof createBattle>;
      try {
        battle = createBattle({ ...options, equipment: prepared?.equipment });
      } catch (error) {
        if (error instanceof RangeError) throw new Error(text.invalid);
        throw error;
      }
      const result = battle.run(steps);
      const { modelVersion, dataVersion, assumptions } = battle.record();
      const notices = [prepared ? text.combatSavedScope : text.combatScope];
      if (prepared?.equipment.echo && saved?.echoSkillLevel === undefined) notices.push(text.combatEchoDefault);
      if (prepared?.issue) notices.push(text.update);
      if (result.estimates.length) notices.push(text.combatEstimates);
      const trace = result.events.flatMap((events, index) => {
        const cast = events.find(event => event.type === 'cast');
        if (!cast) return [];
        const changes = events.filter(event => event.type === 'resource');
        const change = changes.find(event => event.resource === '暗流');
        const resources = Object.fromEntries(changes.map(event => [event.resource, event.after.value]));
        const hits = events.filter(event => event.type === 'hit' || event.type === 'echoHit');
        const effects = events.filter(
          event =>
            event.type !== 'resource' && event.type !== 'hit' && event.type !== 'echoHit' && event.type !== 'cast',
        );
        return [
          {
            step: index + 1,
            ...cast,
            ...(change ? { change } : {}),
            ...(hits.length
              ? {
                  node: hits[0].type === 'hit' ? hits[0].node : undefined,
                  damageType: hits[0].type === 'hit' ? hits[0].damageType : 'echo',
                }
              : {}),
            resources,
            effects,
            damageIds: hits.map(hit => hit.damageId),
            modifiers: hits[0]?.modifiers ?? [],
          },
        ];
      });
      const damage = prepared ? settleHavocRoverDamage(result.events, prepared.setup) : undefined;
      const comparison =
        change && saved && prepared && damage
          ? compareEchoBuild(change, saved, options, steps, prepared, damage, result.ok)
          : undefined;
      if (comparison) {
        notices.push(text.combatComparisonScope);
        if (comparison.excluded.before.length || comparison.excluded.after.length)
          notices.push(text.combatComparisonExcluded);
      }
      return {
        ok: result.ok,
        ...(prepared ? { build: prepared, damage } : {}),
        ...(comparison ? { comparison } : {}),
        modelVersion,
        dataVersion,
        state: result.state,
        trace,
        estimates: result.estimates.map(explain),
        assumptions,
        notices,
        ...(steps.length ? {} : { catalog: battle.estimateCatalog().map(explain) }),
        ...(result.ok
          ? {}
          : {
              failure: {
                step: result.step,
                reason: result.reason,
                ...(result.estimatedResource ? { estimatedResource: result.estimatedResource } : {}),
              },
            }),
      };
    },
  };
}
