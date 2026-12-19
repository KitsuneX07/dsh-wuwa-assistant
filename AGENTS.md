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
- Keep the deterministic combat simulator in `src/combat/`. It accepts prepared data and has no dependencies on DSH,
  the Host, the browser or upstream APIs. Group character modules by first release and Chinese name, for example
  `src/combat/characters/1_0/漂泊者-湮灭/`. Keep character behavior tests alongside each model.
- Keep plugin entry points focused on registration and lifecycle. Put feature logic in modules within its owning layer.

## Third-party data

`vendor/` holds pinned snapshots of third-party data that generators under `tools/` compile into `src/`.
Before adding a source, updating a snapshot, or writing a generator that reads one, read
[`vendor/README.md`](vendor/README.md).

## UI design

Before designing or changing a plugin component, layout, or theme, read [`DESIGN.md`](DESIGN.md). Follow its component patterns and DSH Web verification criteria.

## Localization

Keep all translations and translatable plugin text in [`locale/`](locale/). Reference that text by locale key from source.
Combat uses Chinese identifiers for character mechanics and English identifiers for engine concepts. Localize display text separately.

## Documentation

Reserve `docs/` for user guides. Keep development plans, research, and architecture decisions in `dev-docs/`.
Start with the [combat simulator plan](dev-docs/combat/combat-simulator-plan.md) for combat simulation work.

## Agent skills

### Issue tracker

Use GitHub Issues for this repository. See [issue tracker](dev-docs/agents/issue-tracker.md).

### Triage labels

Use the default triage labels. See [triage labels](dev-docs/agents/triage-labels.md).

### Domain docs

Use the single-context layout. See [domain docs](dev-docs/agents/domain.md).
