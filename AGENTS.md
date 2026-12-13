# Repository Purpose

This repository is for developing a plugin for DeepSeek Harness (DSH). DSH hosts agents, and plugins add features through its extension points.

For DSH plugin development, packaging, or debugging, consult [`dsh-doc`](.agents/skills/dsh-doc/SKILL.md).
When development or debugging needs a running DSH instance or imported game data, use
[`wuwa-web-preview`](.agents/skills/wuwa-web-preview/SKILL.md).

## Source and build

Use TypeScript and TSX for source under `src/`. DSH loads the bundle from `dist/`. Run `npm run build` before testing the local plugin in DSH.

## Source layout

- Put DSH Host integrations, upstream API calls, and Host-side persistence in `src/host/`. Put Web components,
  browser state, and browser storage in `src/client/`.
- Put request and response contracts and runtime-independent helpers used by both sides in `src/shared/`.
  Keep cross-runtime imports directed into `src/shared/`.
- Keep plugin entry points focused on registration and lifecycle. Put feature logic in modules within its owning layer.

## UI design

Before designing or changing a plugin component, layout, or theme, read [`DESIGN.md`](DESIGN.md). Follow its component patterns and DSH Web verification criteria.

## Localization

Keep all translations and translatable plugin text in [`locale/`](locale/). Reference that text by locale key from source.

## Documentation

Reserve `docs/` for user guides. Keep development plans, research, and architecture decisions in `dev-docs/`.
Start with the [combat calculator TODO](dev-docs/combat/combat-calculator-todo.md) for combat calculation work.

## Agent skills

### Issue tracker

Use GitHub Issues for this repository. See [issue tracker](dev-docs/agents/issue-tracker.md).

### Triage labels

Use the default triage labels. See [triage labels](dev-docs/agents/triage-labels.md).

### Domain docs

Use the single-context layout. See [domain docs](dev-docs/agents/domain.md).
