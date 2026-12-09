# Repository Purpose

This repository is for developing a plugin for DeepSeek Harness (DSH). DSH hosts agents, and plugins add features through its extension points.

For DSH plugin development, packaging, or debugging, consult [`dsh-doc`](.agents/skills/dsh-doc/SKILL.md).

## Source and build

Use TypeScript and TSX for source under `src/`. DSH loads the bundle from `dist/`. Run `npm run build` before testing the local plugin in DSH.

## Agent skills

### Issue tracker

Use GitHub Issues for this repository. See [issue tracker](docs/agents/issue-tracker.md).

### Triage labels

Use the default triage labels. See [triage labels](docs/agents/triage-labels.md).

### Domain docs

Use the single-context layout. See [domain docs](docs/agents/domain.md).
