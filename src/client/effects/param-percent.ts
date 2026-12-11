/**
 * Read a percentage parameter from the generated effect data, such as `12.00%`.
 * Effect text keeps the game's own formatting, so parsing stays separate from the rule table.
 */
export function paramPercent(value: string | undefined): number | undefined {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))%$/.exec(value?.trim() ?? '');
  if (!match) return;
  const amount = Number(match[1]);
  return Number.isFinite(amount) ? amount : undefined;
}
