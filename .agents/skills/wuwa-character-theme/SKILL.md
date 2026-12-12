---
name: wuwa-character-theme
description: "Add a Wuthering Waves character theme: collect the portrait and launch wallpaper, read the portrait to draft light and dark palettes, check contrast, and wire the theme into the plugin."
disable-model-invocation: true
---

# Wuthering Waves character theme

Turn a character into a theme under DSH → 设置 → 通用 → 角色主题: a light and a dark palette read
from the character's transparent 编队立绘, and a default background that links the character's
latest 上线壁纸. The existing themes came from the same prompt, check and wallpaper rule; reuse
them unchanged so new themes match the set.

## Input

The text after the skill name lists characters by their Chinese Wiki name, middle dot included
(`秧秧·玄翎`). Take them one at a time through every step. With no names given, ask which
characters to add. A character that already has an entry in `src/client/character-themes.ts`:
report it and ask whether to regenerate.

Local material lives in `slop/wuthering-waves/` (git-ignored). Below,
`skill=.agents/skills/wuwa-character-theme`.

## Steps

1. **Collect the portrait.** Find the character in the 共鸣者图鉴 catalogue
   <https://wiki.kurobbs.com/mc/catalogue/list?fid=1099&sid=1105>; its entry ID is the last path
   segment of `https://wiki.kurobbs.com/mc/item/<id>`. Fetch the entry detail:
   ```js
   const r = await fetch('https://api.kurobbs.com/wiki/core/catalogue/item/getEntryDetail', {
     method: 'POST',
     headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8', source: 'h5', wiki_type: '9' },
     body: new URLSearchParams({ id }),
   });
   const role = (await r.json()).data.content.modules.flatMap(m => m.components ?? []).find(c => c.role)?.role;
   const art = role.figures.find(f => f.name === '编队立绘');
   ```
   Download `art.url` to `character-art/<角色>.png`, decode it, and measure the fraction of fully
   transparent alpha pixels. Append an `images` entry to `character-art/manifest.json` with the
   fields the existing entries use (`name, page, kind, url, format, width, height,
   transparentFraction, bytes, file, sha256`). Keep `role.title` and `role.subtitle` for step 6.
   Completion: the PNG decodes, `transparentFraction` ≥ 0.10, and the manifest has exactly one
   entry for the character. No 编队立绘 (some entries only carry 角色预告): stop and report.

2. **Collect the launch wallpapers.** The wallpaper catalogue
   <https://wiki.kurobbs.com/mc/catalogue/list?fid=1292&sid=1342> holds one collection per major
   version: 1.x `1375857909531066368`, 2.x `1370459724700995584`, 3.x `1453145857040904192`. A new
   major version appears there as a new collection. The collection pages render client-side, so
   open them in a browser and read the DOM:
   - a character is a `.module`; its name is `:scope > .module-title`;
   - its sections are `:scope > .component-container > .J-component-layout`; take the one whose
     `.component-title-text` is `上线壁纸`;
   - tab labels are `.tab-wrapper > .tabs > .tab`; each
     `.component-content-tabs-component .component-content-inner` holds the matching `img`
     (`data-src`, else `src`), one per tab.

   A tab label can name a second character after a space (`… 上线 丽贝卡`): that image belongs to
   the named character, labelled with the part before the space. Take every tab, 复刻 and 预告
   included. Save each to `launch-wallpapers/<volume>/<角色>/<label>.jpg` and append entries with
   `volume, character, section, label, file, wikiPage, url, bytes`.
   Completion: every tab of the character's 上线壁纸 section has one manifest entry and its file
   decodes. No 上线壁纸 section: stop and report; themes cover only characters with one.

3. **Draft the palette.** Read [`references/palette-prompt.md`](references/palette-prompt.md),
   open the PNG and answer that prompt for this character yourself. Write the result to
   `palette-trials/generated/<角色>.json` with `role`, `image` (`../character-art/<file>`),
   `source: "agent-vision"`, `sourceColors`, `light`, `dark`.
   Completion: the file parses as JSON and holds all six fields.

4. **Check contrast.**
   ```sh
   node $skill/scripts/palette-check.mjs slop/wuthering-waves/palette-trials/generated/<角色>.json --write
   ```
   On failures, change only the tokens in the failing pairs, and only their lightness: hue and
   saturation stay. Move the foreground (`text`, `mutedText`, `accent`) away from its
   background, since backgrounds sit in many pairs; for `#FFFFFF on action*`, darken that
   `action` token. Log each change in `adjustments: [{ scheme, token, from, to }]` and rerun.
   Completion: exit code 0, no failures.

5. **Pick the background.**
   ```sh
   node $skill/scripts/latest-wallpaper.mjs <角色>
   ```
   The script owns the ordering rule. Send a `HEAD` to the printed `url`.
   Completion: one entry, and the response is `ok` with `content-type: image/*`.

6. **Wire it in.**
   - `src/client/character-themes.ts`: add one `CharacterTheme` at the character's position in
     `character-art/manifest.json`. `id` is the English name in kebab-case (`luuk-herssen`);
     `label` is `theme` + the PascalCase English name (`themeLuukHerssen`); the 20 colours are the
     record's values, lowercased; `background` is the URL from step 5.
   - `locale/zh.json` and `locale/en.json`: add the label key after the other `theme*` keys, with
     the Chinese and English names.

   Take the English name from `role.subtitle` when it is one; otherwise ask the user.
   Completion: all 20 colours equal the record's (case-insensitive) and both locales carry the
   key.

7. **Verify.** Run `npm run build` and `npm run check:style`. Then start DSH Web with
   `wuwa-web-preview`, pick the character under 设置 → 通用 → 角色主题, and view it in light and
   dark.
   Completion: both commands pass, and the preview shows the new palette and wallpaper in both
   modes.

The background is always the CDN link; images stay in `slop/` and out of `src/`, `dist/` and
commits.
