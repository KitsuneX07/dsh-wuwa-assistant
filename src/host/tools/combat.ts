import { z } from 'zod';
import { createBattle, type Estimate } from '../../combat/index.ts';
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

export function combatTool(text: Text) {
  const args = z.strictObject({
    character: z.literal(1604),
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
        estimates: list,
        catalog: list,
        assumptions: list,
        failure: object,
        modelVersion: { type: 'string' },
        dataVersion: { type: 'string' },
      },
      ['ok', 'state', 'trace', 'estimates', 'assumptions', 'modelVersion', 'dataVersion'],
    ),
    async execute(raw: unknown) {
      const parsed = args.safeParse(raw);
      if (!parsed.success) throw new Error(text.invalid);
      const { steps = [], ...options } = parsed.data;
      let battle: ReturnType<typeof createBattle>;
      try {
        battle = createBattle(options);
      } catch (error) {
        if (error instanceof RangeError) throw new Error(text.invalid);
        throw error;
      }
      const result = battle.run(steps);
      const { modelVersion, dataVersion, assumptions } = battle.record();
      const notices = [text.combatScope];
      if (result.estimates.length) notices.push(text.combatEstimates);
      const trace = result.events.flatMap((events, index) => {
        const cast = events.find(event => event.type === 'cast');
        if (!cast) return [];
        const changes = events.filter(event => event.type === 'resource');
        const change = changes.find(event => event.resource === '暗流');
        const resources = Object.fromEntries(changes.map(event => [event.resource, event.after.value]));
        const hits = events.filter(event => event.type === 'hit');
        const effects = events.filter(
          event => event.type !== 'resource' && event.type !== 'hit' && event.type !== 'cast',
        );
        return [
          {
            step: index + 1,
            ...cast,
            ...(change ? { change } : {}),
            ...(hits.length ? { node: hits[0].node, damageType: hits[0].damageType } : {}),
            resources,
            effects,
            damageIds: hits.map(hit => hit.damageId),
            modifiers: hits[0]?.modifiers ?? [],
          },
        ];
      });
      return {
        ok: result.ok,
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
