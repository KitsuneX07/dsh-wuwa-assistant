# vendor

Pinned snapshots of third-party data. They are build-time input: generators under `tools/` read them and
write `*.generated.json` files under `src/`.

## What belongs here

A source qualifies when all three hold:

- The data comes from outside this repository.
- A generator under `tools/` compiles it into a file under `src/`.
- The output must be reproducible from one fixed upstream revision or version.

Everything else stays out: project text (`locale/`), game art (`src/client/artwork/`), user data, and
measurements this project made itself.

## Layout

One directory per source, `vendor/<source>/`:

- `source.json` is written by the sync script and records where the data came from: `repo` or `url`,
  `ref` or `version`, `commit` for a git source, `syncedAt`. A source that locks its files also records
  `bytes` and `sha256` for each of them.
- Every other file is a verbatim upstream copy. Leave it as fetched; the sync script replaces the whole
  directory on each run.
- Keep contract notes in this file. `tools/sync-wwuid.mjs` deletes and recreates `vendor/wwuid`, so a
  note placed inside a source directory is lost on the next sync.

### Bulk a source locks instead of commits

A source too large for git keeps its bulk out of the tree. `source.json` locks every file by hash, the
sync script downloads the locked-only files into `.cache/<source>/<version>/`, and every read verifies
the hash. `vendor/nanoka` works this way: it commits the indexes, `zh/sonata.json` and the echo details
(1.1 MB) and locks the character and weapon details (14 MB).

## Rules

- Read a snapshot through its generated file. `src/` imports `*.generated.json`; nothing under `src/`
  imports `vendor/`.
- Keep snapshots out of the published package. `package.json` `files` ships `dist/`, `locale/`,
  `cordis.patch.yml` and `icon.svg`.
- Update a snapshot with its sync script, then regenerate, then run `npm test`. The generated file and
  the snapshot must agree; `test/scoring-data.test.ts` fails when they drift.
- A generator that needs a locked file fails with the sync command when the cache is missing, and its
  drift test skips with the same message. A fresh clone passes without the cache and checks the bulk
  data only after a sync.
- Review the snapshot diff before merging. Weight and stat values change the numbers users see.
- Check the source's licence before adding it.

## Adding a source

1. Write `tools/sync-<source>.mjs`. Fetch one fixed revision, validate the payload, replace
   `vendor/<source>/` atomically, write `source.json`. `tools/sync-wwuid.mjs` is the model.
2. Write `tools/gen-<name>.mjs` that reads only `vendor/<source>/` and writes one generated file
   under `src/`. For bulk a source locks, read through the shared verifier;
   `tools/nanoka-source.mjs` is the model.
3. Add a test that rebuilds the generated file from `vendor/<source>/` and compares it with the
   committed one. `test/scoring-data.test.ts` is the model.
4. Add an npm script for the sync and generate steps, and a scheduled workflow that opens a pull
   request with the snapshot and the generated file when the source drifts.
   `.github/workflows/sync-wwuid.yml` is the model. A source pinned to one version that must not
   change checks instead: re-sync on a schedule and fail when the tree differs.
   `.github/workflows/verify-nanoka.yml` is the model.

Done when the generator and its test rebuild the committed output from the snapshot alone, with no
network access; a source with locked files counts once `npm run sync:<source>` has filled the cache.
