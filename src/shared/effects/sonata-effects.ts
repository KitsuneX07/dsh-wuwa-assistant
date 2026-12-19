// Effect text and parameters are game data: tools/gen-effects-data.mjs writes the JSON next to this
// file from vendor/nanoka. Do not hand-edit the JSON; regenerate it when the pinned version changes.
import generated from './sonata-effects.generated.json' with { type: 'json' };
import type { SonataEffectSet } from './types.ts';

export const sonataEffects: readonly SonataEffectSet[] = generated;
