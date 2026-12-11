---
name: wuwa-portrait-calibration
description: "Recalibrate Wuthering Waves list-avatar crops with offline anime face detection and a manual review page, using uv in a temporary workspace."
disable-model-invocation: true
---

This skill is user-invoked only. Do not load or act on it unless the user explicitly names
`wuwa-portrait-calibration`.

# Wuthering Waves portrait calibration

Produce normalized face boxes for Nanoka `IconRolePile` portraits, review the resulting avatar
crops, and feed the approved values into the list avatar. The list avatar is a crop of the same
portrait the panel displays, which is what makes the shared-element transition possible.

## Hard constraints

- Use `uv`. Do not `pip install` into the system Python and do not add OpenCV globally.
- Work in a temporary directory. Do not reuse an old calibration workspace; create a fresh
  temporary directory and delete it after review.
- Let the script own its dependencies through PEP 723; `uv run` creates an ephemeral environment.
- Do not replace the detector or its pinned versions unless you verify the replacement against
  the review page.

## Workflow

1. **Create a temporary workspace.** From the repository root:
   ```sh
   skill_dir=".agents/skills/wuwa-portrait-calibration"
   work="$(mktemp -d)"
   cp "$skill_dir/scripts/calibrate.py" "$work/"
   cd "$work"
   ```
   Completion: `calibrate.py` is in a writable temporary directory and no project cache is
   being reused.

2. **Run the detector.**
   ```sh
   uv run calibrate.py
   # quick check for a few ids
   uv run calibrate.py --ids 1102,1210,1608
   ```
   The first run downloads the Nanoka portraits and the HuggingFace face model. Everything stays
   under the current temporary directory (`.hf-cache/`, `assets/`, `output/`).
   Completion: the run prints `version <version>: N/N faces detected` and writes all three
   files under `output/`.

3. **Review before using data.**
   Open `output/review.html` in a browser. Each card shows the full portrait with the detected
   face box, the exact avatar crop, and X / Y / face-width sliders. A global face-width multiplier
   controls how tight the crop is.
   Adjust values as needed, then use **下载 JSON** to download `faces-reviewed.json`.
   Completion: the user has visually reviewed every card and supplied the approved JSON or
   corrections. The detector's confidence is not approval.

4. **Add approved faces to the existing plugin data.**
   The runtime path is already implemented in `src/client/portrait-crops.ts`; for a new character,
   merge its approved entry into the existing Map instead of recreating the module:
   ```ts
   [1102, { x: 0.4943, y: 0.3417, width: 0.2126 }],
   ```
   Round to four decimals and keep IDs numeric. The default face keeps an unreviewed character
   renderable. Update `PORTRAIT_WIDTH` / `PORTRAIT_HEIGHT` only when the new art has a different
   source size; re-review the whole set if that changes.
   Completion: every reviewed character has one entry and every `detected: false` entry is
   either corrected or intentionally left on the default.

5. **Verify the existing integration.**
   The list avatar already resolves the Nanoka URL from the catalog and passes `PortraitFace` to
   `CharacterAvatar`; the panel uses the same URL and `image-cache.ts`. A new ID needs no new list
   code. Verify with a narrow dock, a light/dark theme, and the planned shared-element transition.
   Completion: the list row shows the expected crop, switching to the panel keeps the same image
   URL/cache, and the chosen face position does not jump.

6. **Clean up.**
   Remove the temporary directory. Do not commit downloaded portraits, model caches, or the
   generated review files.

## Detector behavior

- `scripts/calibrate.py` uses `dghs-imgutils==0.19.0` (anime YOLO, ONNX) with CPU
  `onnxruntime`; it does not use OpenCV.
- It downloads the live Nanoka manifest and `character.json`, then only entries with a
  `background` asset path.
- It passes a PIL `Image` to `detect_faces`; raw image bytes are treated as a filename by the
  library.
- It selects the largest detected face. The script marks entries with no detection as
  `detected: false` and gives them a default face; review those first.
- At the time of writing, Nanoka 3.8 had 65 portraits (all 696×960) and 65/65 detections. Treat
  that as a sanity check, not a guarantee for new art.
- The model cache is local to the temporary workspace. Symlink warnings on Windows are harmless.

## Crop reference

Read [`references/crop-math.md`](references/crop-math.md) when implementing the avatar or the
shared-element transition. The short version: store a normalized face center and face width;
derive the square window from the image's shorter side and a head-scale factor; clamp the window
inside the image; position the image by pixels inside an overflow-hidden frame.

## Next step

For a new character, add its reviewed face to `portrait-crops.ts` and verify the existing list
avatar path; do not rebuild the crop component or the cache. The crop review is a gate: do not
silently use unapproved detector output. Only revisit the shared-element transition when the user
asks for it.
