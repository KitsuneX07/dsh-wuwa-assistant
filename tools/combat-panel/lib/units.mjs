// The unit/stat vocabulary now lives in the combat kernel so the experiment and the kernel cannot
// drift apart. This module re-exports it; `src/shared/combat/units.ts` is the single implementation.

export * from '../../../src/shared/combat/units.ts';
