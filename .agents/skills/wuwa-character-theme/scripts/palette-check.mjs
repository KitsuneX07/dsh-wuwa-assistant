// Validate a character palette: field shape plus 13 WCAG sRGB contrast pairs per scheme at 4.5:1,
// compared on raw ratios. Exit 0 = pass, 1 = failures, 2 = usage.
// Usage: node palette-check.mjs <palette.json> [--write]
// --write stores status, minContrast and contrast back into the file.
import { readFile, writeFile } from 'node:fs/promises';

const SET_KEYS = ['page', 'surface', 'sidebar', 'text', 'mutedText', 'border', 'accent', 'accentSurface', 'action', 'actionHover'];
const HEX = /^#[0-9A-Fa-f]{6}$/;
const THRESHOLD = 4.5;
const PAIRS = [
  ['text', 'page'], ['text', 'surface'], ['text', 'sidebar'], ['text', 'accentSurface'],
  ['mutedText', 'page'], ['mutedText', 'surface'], ['mutedText', 'sidebar'], ['mutedText', 'accentSurface'],
  ['accent', 'page'], ['accent', 'surface'], ['accent', 'sidebar'],
  ['#FFFFFF', 'action'], ['#FFFFFF', 'actionHover'],
];

function channel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const n = hex.slice(1);
  return 0.2126 * channel(parseInt(n.slice(0, 2), 16))
    + 0.7152 * channel(parseInt(n.slice(2, 4), 16))
    + 0.0722 * channel(parseInt(n.slice(4, 6), 16));
}

function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function validate(raw) {
  const failures = [];
  const colors = raw?.sourceColors;
  if (!Array.isArray(colors) || colors.length < 3 || colors.length > 6) {
    failures.push(`sourceColors must be an array of 3-6 entries (got ${Array.isArray(colors) ? colors.length : typeof colors})`);
  } else {
    colors.forEach((entry, index) => {
      if (typeof entry?.part !== 'string' || entry.part.trim() === '') failures.push(`sourceColors[${index}].part is missing or empty`);
      if (typeof entry?.hex !== 'string' || !HEX.test(entry.hex)) failures.push(`sourceColors[${index}].hex is not #RRGGBB (${String(entry?.hex)})`);
    });
  }

  for (const scheme of ['light', 'dark']) {
    const set = raw?.[scheme];
    if (!set || typeof set !== 'object' || Array.isArray(set)) {
      failures.push(`${scheme} is missing or not an object`);
      continue;
    }
    for (const key of SET_KEYS) if (!(key in set)) failures.push(`${scheme}.${key} is missing`);
    for (const key of Object.keys(set)) if (!SET_KEYS.includes(key)) failures.push(`${scheme}.${key} is not an allowed field`);
    for (const key of SET_KEYS) {
      if (key in set && (typeof set[key] !== 'string' || !HEX.test(set[key]))) failures.push(`${scheme}.${key} is not #RRGGBB (${String(set[key])})`);
    }
  }
  if (failures.length > 0) return { failures, contrast: null, minContrast: null };

  const report = {};
  const minContrast = {};
  for (const scheme of ['light', 'dark']) {
    const set = raw[scheme];
    const pairs = {};
    let lowest = { ratio: Infinity, pair: null };
    for (const [fg, bg] of PAIRS) {
      const ratio = contrast(fg.startsWith('#') ? fg : set[fg], set[bg]);
      const label = `${fg} on ${bg}`;
      pairs[label] = Math.round(ratio * 1000) / 1000;
      if (ratio < THRESHOLD) failures.push(`${scheme}: ${label} = ${ratio.toFixed(3)} < ${THRESHOLD}`);
      if (ratio < lowest.ratio) lowest = { ratio, pair: label };
    }
    report[scheme] = pairs;
    minContrast[scheme] = { ratio: Math.round(lowest.ratio * 1000) / 1000, pair: lowest.pair };
  }
  return { failures, contrast: report, minContrast };
}

const [file, flag] = process.argv.slice(2);
if (!file || (flag !== undefined && flag !== '--write')) {
  console.error('usage: node palette-check.mjs <palette.json> [--write]');
  process.exit(2);
}

const record = JSON.parse(await readFile(file, 'utf8'));
const result = validate(record);
if (flag === '--write') {
  record.status = result.failures.length === 0 ? 'pass' : 'needs-adjustment';
  record.minContrast = result.minContrast;
  record.contrast = result.contrast;
  await writeFile(file, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}
console.log(JSON.stringify({ failures: result.failures, minContrast: result.minContrast }, null, 2));
process.exit(result.failures.length === 0 ? 0 : 1);
