// Only echoes whose skill grants a first-slot effect are kept. Effect text and parameters are game
// data: tools/gen-effects-data.mjs writes the JSON next to this file from vendor/nanoka. Do not
// hand-edit the JSON; regenerate it when the pinned version changes.
import generated from './lead-echo-effects.generated.json' with { type: 'json' };
import type { LeadEchoEffect } from './types.ts';

export const leadEchoEffects: readonly LeadEchoEffect[] = generated;
