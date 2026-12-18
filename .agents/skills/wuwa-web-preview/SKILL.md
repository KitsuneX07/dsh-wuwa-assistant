---
name: wuwa-web-preview
description: Start an isolated DSH Web environment with pnpm whenever developing, debugging or verifying dsh-wuwa-assistant. Use for Host routes, data and cache behavior, Agent presets and tools, plugin loading, UI flows, or working with imported resonator data.
---

# Develop with an isolated DSH Web instance

Use this environment whenever a running Harness helps answer a development question. Identify the operation, the state it needs and an observable result. Choose the shortest path to that result. A browser is optional for Host or tooling work.

## Choose the data source

- **Working tree** (default). Link the actual package. Use a fresh profile for startup, installation, signed-out behavior and independent features. For real account operations, let the user authorize the temporary session through the normal login flow.
- **Local export**. Use the same build. After launch, follow [Import saved data](development-data.md) for roster operations, scoring and state changes shared by Web and the WW tools without KuroBBS credentials.

DSH model access and KuroBBS authorization are separate. Configure the model or sign in when the task needs it and the user has authorized it. An imported roster supplies neither. Never copy another profile's credentials.

## Launch

Use npm for this repository's build. Use pnpm outside the checkout to avoid an implicit install in an npm project. From the repository root in a dedicated Bash shell, run each step only after the preceding one succeeds. In PowerShell use equivalent absolute paths and process-scoped `$env:DSH_HOME`.

Resolve the highest stable DSH version once per preview. If npm lists only prereleases, use the publisher's `latest` tag and report the prerelease explicitly. Reuse the resolved CLI for setup, startup and restarts. Stop on registry or resolution errors.

```bash
npm run build
repo="$PWD"
work=$(mktemp -d)
cd "$work" || exit 1
export DSH_HOME="$work/home"
metadata=$(npm view @deepseek-ai/dsh versions dist-tags.latest --json --prefer-online) || exit 1
version=$(node -e '
  const data = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const stable = data.versions.filter(v => /^\d+\.\d+\.\d+$/.test(v))
  const version = stable.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1) ?? data["dist-tags.latest"]
  if (!version || !data.versions.includes(version)) throw Error("Cannot resolve DSH version")
  if (!stable.length) console.error("No stable DSH release available. Using prerelease", version)
  console.log(version)
' <<< "$metadata") || exit 1
cli="@deepseek-ai/dsh@$version"
printf 'Preview CLI %s\n' "$cli"
bundle="$repo"
```

When the resolved version changes, check `pnpm dlx "$cli" --help`, `plugin --help` and `web --help` before launch. To reproduce a specific installation, [identify its exact version](../dsh-doc/references/locate-docs.md) and use it for that preview.

```bash
pnpm dlx "$cli" plugin --profile web add "link:$bundle"
pnpm dlx "$cli" web --patch "$bundle/cordis.patch.yml" --no-open --port 0
```

Keep the server in a managed background job with private output. The link resolves the package and the overlay activates it. Use the complete printed launch URL for the new session. A bare port may require authentication. Keep the URL out of reports and screenshots.

## Exercise the relevant path

- **Registration or startup**. Inspect launch diagnostics and the mounted capability. For configuration questions use `pnpm dlx "$cli" web --patch "$bundle/cordis.patch.yml" --dump-config` privately. A composed entry alone does not prove activation.
- **Host or persistence**. Drive the relevant operation through its normal caller. Check request, response, subsequent read and restart behavior as applicable. Distinguish browser cache from Host snapshots. Compare a second caller when state is shared.
- **Agent tools**. Select the WW preset in a new session. Verify the requested tool is available, execute it and compare its actual output to the input or saved state. Without a model, direct tool tests can verify execution logic. Report preset discovery and model invocation separately.
- **UI**. Follow [DESIGN.md](../../../DESIGN.md) and [DSH verification guidance](../dsh-doc/references/verification.md). Navigate to the affected surface, capture relevant states, inspect the screenshots and check for slot crashes. For example, a theme picker needs no login. Close onboarding if present, compare the built-in settings selector, then check the plugin picker closed, expanded, selected and dismissed in both themes.

Use any available browser driver. In Orca, for example, use `orca tab create --url "$url" --json`, retain `browserPageId`, then `orca snapshot --page "$page" --interactive`, `orca click --page "$page" --element @eN` and `orca screenshot --page "$page"`. Refresh refs after navigation and dialog changes.

## Iterate and finish

Rebuild from the repository after code changes. Restart the owned server for Host or registration changes. Reload the client and verify the current artifact before interpreting results. Use a fresh workspace for a clean reset.

Report the version, data source, steps exercised, evidence and unverified boundaries. Close owned tabs, stop the server and await exit. Remove only the temporary directory created above, including logs and local copies. Keep the user's original exports outside it.
