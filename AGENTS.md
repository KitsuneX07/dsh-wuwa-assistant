# Repository Purpose

This repository is for developing a plugin for DeepSeek Harness (DSH). DSH hosts agents, and plugins add features through its extension points.

For DSH plugin development, packaging, or debugging, consult [`dsh-doc`](.agents/skills/dsh-doc/SKILL.md).

## Source and build

Use TypeScript and TSX for source under `src/`. DSH loads the bundle from `dist/`. Run `npm run build` before testing the local plugin in DSH.

## UI theming

- Style plugin UI with DSH semantic CSS tokens (`--dsw-alias-*`) or inherit those colors. Use tokens for text, surfaces, borders, and interactive states. Keep fixed palette colors in [`character-themes.ts`](src/client/character-themes.ts) and allow artwork to use its own colors.
- Check [`themes.ts`](src/client/themes.ts) when a color should follow the selected character. Use the mapped token for its semantic role and extend the palette mapping when the component needs a new role that should follow the character.
- Keep text and controls readable over wallpapers. Use a themed surface where the wallpaper would make contrast depend on the image. Embedded third-party UI uses its own theme unless it exposes a theming API.

## UI verification

For plugin UI changes, launch DSH Web with the current local bundle loaded in a development profile. Use the available browser tools to exercise the changed flow yourself and confirm the visible result. Report what you verified so the user can also check it in their DSH app.

For new or changed components, test the default theme and at least one built-in character theme in both light and dark mode. Switch between them with the component visible and check text readability, control states, and contrast over the wallpaper when it is visible.

## Agent skills

### Issue tracker

Use GitHub Issues for this repository. See [issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the default triage labels. See [triage labels](docs/agents/triage-labels.md).

### Domain docs

Use the single-context layout. See [domain docs](docs/agents/domain.md).
