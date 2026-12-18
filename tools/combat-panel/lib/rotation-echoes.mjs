import assert from 'node:assert/strict';
import { contributionKey } from '../../../src/host/combat/index.ts';

export function applyEchoStats(input, gear, swap) {
  for (const slot of input.echoes) {
    const echo = gear.echoes[slot.slot];
    assert.equal(echo.cost, slot.cost);
    slot.contributions = slot.contributions.filter(x => x.origin.includes(':lead:'));
    const parts = [echo.mainStat, echo.secondMainStat, ...echo.substats];
    if (swap && slot.slot === 2) {
      assert.equal(parts[0].type, swap.from);
      parts[0] = { ...parts[0], type: swap.to };
    }
    for (const [i, part] of parts.entries()) {
      const percent = part.unit === '%';
      const stat = contributionKey(part.type.replace(/%$/, ''), percent);
      assert.ok(stat, part.type);
      slot.contributions.push({ stat, amount: part.value, unit: percent ? 'percent' : 'points',
        origin: `echo:${slot.slot}:${i === 0 ? 'main' : i === 1 ? 'fixed' : 'sub'}`, confidence: 'stated' });
    }
  }
}
