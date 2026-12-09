# Repository Purpose

This repository is for developing a plugin for DeepSeek Harness (DSH). DSH hosts agents, and plugins add features through its extension points.

For DSH plugin development, packaging, or debugging, consult [`dsh-doc`](.agents/skills/dsh-doc/SKILL.md).

## Source and build

Use TypeScript and TSX for source under `src/`. DSH loads the bundle from `dist/`. Run `npm run build` before testing the local plugin in DSH.

## UI design

Before designing or changing a plugin component, layout, or theme, read [`DESIGN.md`](DESIGN.md). Follow its component patterns and DSH Web verification criteria.

## Naming

The product name comes from the `title` locale key: `wuwa Helper` in English, with its Chinese counterpart in the zh dictionary. Use that key for the sidebar tab, the settings navigation entry, and all product copy instead of hardcoding either name. The game's localized titles are game references, not the plugin's name.

## Agent skills

### Issue tracker

Use GitHub Issues for this repository. See [issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the default triage labels. See [triage labels](docs/agents/triage-labels.md).

### Domain docs

Use the single-context layout. See [domain docs](docs/agents/domain.md).
