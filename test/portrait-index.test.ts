import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { avatarSource } from '../src/client/character-list-state.ts';
import { portraitFocus } from '../src/client/portrait-focus.ts';
import {
  assetUrl,
  createPortraitIndex,
  normalizeName,
  parsePortraitCatalog,
  portraitUrl,
} from '../src/client/portrait-index.ts';

/** Three index entries as `character.json` serves them, including the same-name Rover rows. */
const portraitIndex = {
  '1102': {
    zh: '散华',
    en: 'Sanhua',
    background:
      '/Game/Aki/UI/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_shanhua_UI.T_IconRole_Pile_shanhua_UI',
  },
  '1309': {
    zh: '漂泊者·导电',
    en: 'Rover: Electro',
    background:
      '/Game/Aki/UI/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_zhujuenan_UI.T_IconRole_Pile_zhujuenan_UI',
  },
  '1310': {
    zh: '漂泊者·导电',
    en: 'Rover: Electro',
    background:
      '/Game/Aki/UI/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_zhujue_UI.T_IconRole_Pile_zhujue_UI',
  },
  '1402': {
    zh: '秧秧',
    en: 'Yangyang',
    background:
      '/Game/Aki/UI/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_yangyang_UI.T_IconRole_Pile_yangyang_UI',
  },
};

await test('turns an index background path into the served asset', () => {
  assert.equal(
    assetUrl(portraitIndex['1102'].background),
    'https://static.nanoka.cc/assets/ww/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_shanhua_UI.webp',
  );
  // A path without the Unreal duplicate name still names the asset.
  assert.equal(
    assetUrl('/Game/Aki/UI/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_x_UI'),
    'https://static.nanoka.cc/assets/ww/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_x_UI.webp',
  );
  assert.equal(assetUrl('/Game/Other/UI/T_IconRole_Pile_x_UI.T_IconRole_Pile_x_UI'), undefined);
  assert.equal(assetUrl(''), undefined);
});

await test('folds names without merging a variant into its base character', () => {
  assert.equal(normalizeName('秧秧'), '秧秧');
  assert.equal(normalizeName(' 秧秧 · 玄翎 '), '秧秧玄翎');
  assert.notEqual(normalizeName('秧秧·玄翎'), normalizeName('秧秧'));
  assert.equal(normalizeName('Rover: Electro'), normalizeName('rover:electro'));
});

await test('resolves panel art by id, then by an unambiguous name', () => {
  const catalog = parsePortraitCatalog(portraitIndex);
  const male =
    'https://static.nanoka.cc/assets/ww/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_zhujuenan_UI.webp';
  const female =
    'https://static.nanoka.cc/assets/ww/UIResources/Common/Image/IconRolePile/T_IconRole_Pile_zhujue_UI.webp';

  // The two same-name Rover rows keep their own art.
  assert.equal(portraitUrl(catalog, 1309, '漂泊者·导电'), male);
  assert.equal(portraitUrl(catalog, 1310, '漂泊者·导电'), female);

  // An id the index does not have falls back to the name only when it identifies one entry.
  assert.equal(portraitUrl(catalog, 9999, '散华'), catalog.byId.get(1102));
  assert.equal(portraitUrl(catalog, 9999, '漂泊者·导电'), undefined);
  // A variant never falls back to its base character.
  assert.equal(portraitUrl(catalog, 9999, '秧秧·玄翎'), undefined);
  assert.equal(portraitUrl(catalog, 9999, '查无此人'), undefined);
});

await test('reads an index without art or without the expected shape as empty', () => {
  const noArt = parsePortraitCatalog({ '1102': { zh: '散华', en: 'Sanhua' }, bad: { background: 'x' } });
  assert.equal(noArt.byId.size, 0);
  assert.equal(portraitUrl(noArt, 1102, '散华'), undefined);
  assert.equal(portraitUrl(parsePortraitCatalog(null), 1102, '散华'), undefined);
});

await test('loads the portrait index once, on request, and retries after a failure', async t => {
  const urls: string[] = [];
  let fail = true;
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0]) => {
    urls.push(String(url));
    if (String(url).endsWith('manifest.json')) return Response.json({ ww: { live: '3.8' } });
    if (fail) return new Response('nope', { status: 500 });
    return Response.json(portraitIndex);
  });

  const portraits = createPortraitIndex();
  t.after(() => portraits.dispose());
  // Nothing loads before the panel asks for it.
  assert.equal(portraits.getSnapshot().status, 'idle');
  assert.deepEqual(urls, []);

  portraits.ensure();
  portraits.ensure();
  await setImmediate();
  await setImmediate();
  assert.equal(portraits.getSnapshot().status, 'failed');
  assert.deepEqual(urls, ['https://static.nanoka.cc/manifest.json', 'https://static.nanoka.cc/ww/3.8/character.json']);

  fail = false;
  portraits.ensure();
  await setImmediate();
  await setImmediate();
  const ready = portraits.getSnapshot();
  assert.equal(ready.status, 'ready');
  assert.equal(ready.version, '3.8');
  const catalog = ready.catalog;
  assert.ok(catalog);
  assert.equal(portraitUrl(catalog, 1102, '散华'), catalog.byId.get(1102));

  // A loaded index is kept for the session.
  const loaded = urls.length;
  portraits.ensure();
  await setImmediate();
  assert.equal(urls.length, loaded);
});

await test('keeps the list avatar framing independent of the panel art', () => {
  // The roster avatar still crops the KuroBBS portrait with its own focus and zoom.
  assert.deepEqual(portraitFocus(1102), { x: 0.686, y: 0.247, zoom: 2.02 });
  assert.equal(avatarSource(undefined), undefined);
  assert.equal(avatarSource('https://example.test/a.png', 'https://example.test/a.png'), undefined);
  assert.equal(avatarSource('https://example.test/a.png'), 'https://example.test/a.png');
});
