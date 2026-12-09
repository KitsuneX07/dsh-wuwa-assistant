# Repository Purpose

This repository is for developing a plugin for DeepSeek Harness (DSH). DSH hosts agents, and plugins add features through its extension points.

For DSH plugin development, packaging, or debugging, consult [`dsh-doc`](.agents/skills/dsh-doc/SKILL.md).

## Source and build

Use TypeScript and TSX for source under `src/`. DSH loads the bundle from `dist/`. Run `npm run build` before testing the local plugin in DSH.

## UI verification

For plugin UI changes, launch DSH Web with the current local bundle loaded in a development profile. Use the available browser tools to exercise the changed flow yourself and confirm the visible result. Report what you verified so the user can also check it in their DSH app.

## Agent skills

### Issue tracker

Use GitHub Issues for this repository. See [issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the default triage labels. See [triage labels](docs/agents/triage-labels.md).

### Domain docs

Use the single-context layout. See [domain docs](docs/agents/domain.md).
