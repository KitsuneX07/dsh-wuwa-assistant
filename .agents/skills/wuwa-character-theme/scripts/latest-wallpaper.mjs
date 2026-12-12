// Print the latest 上线壁纸 entry for one character from launch-wallpapers/manifest.json.
// Order: version in the label, then the CDN date in the file name, then the tab number after
// 上线 / 上线预告, then manifest position. 复刻 entries compete on the same terms.
// Usage: node latest-wallpaper.mjs <角色> [manifest]
import { readFile } from 'node:fs/promises';

const [name, manifestPath = 'slop/wuthering-waves/launch-wallpapers/manifest.json'] = process.argv.slice(2);
if (!name) {
  console.error('usage: node latest-wallpaper.mjs <角色> [manifest]');
  process.exit(2);
}

function order(entry, index) {
  const version = entry.label.match(/(\d+)\.(\d+)/);
  if (!version) throw new Error(`No version in label ${entry.label}`);
  const date = entry.url.match(/(20\d{6})\.[^./]+$/)?.[1] ?? 0;
  const numbered = entry.label.match(/上线(?:预告)?(\d+)$/)?.[1] ?? 0;
  return [+version[1], +version[2], +date, +numbered, index];
}

function compare(a, b) {
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

const { images } = JSON.parse(await readFile(manifestPath, 'utf8'));
let best = null;
images.forEach((entry, index) => {
  if (entry.character !== name) return;
  const key = order(entry, index);
  if (best === null || compare(key, best.key) > 0) best = { entry, key };
});

if (!best) {
  console.error(`No 上线壁纸 entry for ${name} in ${manifestPath}`);
  process.exit(1);
}
console.log(JSON.stringify(best.entry, null, 2));
