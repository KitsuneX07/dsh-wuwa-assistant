#!/usr/bin/env python3
# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = [
#   "dghs-imgutils==0.19.0",
#   "numpy>=1.26,<2",
#   "onnxruntime>=1.32,<2",
#   "pillow>=11,<14",
# ]
# ///
"""Download Nanoka portraits, detect anime faces, and build a manual review page.

Run this script from a temporary working directory. It writes only local paths there:

  .hf-cache/      HuggingFace model cache
  assets/<ver>/   downloaded portraits
  output/         faces JSON, review.html, contact sheet

Run with uv so dependencies stay ephemeral:

  uv run calibrate.py
"""

from __future__ import annotations

import argparse
import html
import json
import math
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path.cwd()
os.environ["HF_HOME"] = str(ROOT / ".hf-cache")
os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

from PIL import Image, ImageDraw, ImageFont  # noqa: E402
from imgutils.detect import detect_faces  # noqa: E402

MANIFEST_URL = "https://static.nanoka.cc/manifest.json"
INDEX_URL = "https://static.nanoka.cc/ww/{version}/character.json"
ASSET_ROOT = "https://static.nanoka.cc/assets/ww/"
GAME_ROOT = "/Game/Aki/UI/"
USER_AGENT = "dsh-wuwa-assistant-portrait-calibration/0.1"
DEFAULT_HEAD_SCALE = 2.2
DEFAULT_FACE = {"x": 0.5, "y": 0.2, "width": 0.22}


def get_bytes(url: str, retries: int = 3) -> bytes:
    last: Exception | None = None
    for attempt in range(retries):
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return response.read()
        except (urllib.error.URLError, TimeoutError) as error:
            last = error
            time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"GET {url} failed: {last}")


def get_json(url: str) -> object:
    return json.loads(get_bytes(url))


def asset_url(background: str) -> str | None:
    if not background.startswith(GAME_ROOT):
        return None
    path = background[len(GAME_ROOT) :]
    dot = path.rfind(".")
    asset = path[:dot] if dot > 0 else path
    return f"{ASSET_ROOT}{asset}.webp" if asset else None


def download_portrait(version: str, character_id: str, url: str, force: bool) -> Path:
    directory = ROOT / "assets" / version
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{character_id}.webp"
    if target.exists() and target.stat().st_size > 0 and not force:
        return target
    body = get_bytes(url)
    temporary = target.with_suffix(".part")
    temporary.write_bytes(body)
    temporary.replace(target)
    return target


def detect_face(image: Image.Image, confidence: float) -> tuple[dict[str, float] | None, list[int] | None, float | None]:
    """Return normalized face center/width, pixel box, and confidence for the largest face."""
    faces = detect_faces(image, level="s", conf_threshold=confidence)
    candidates = []
    for box, label, score in faces:
        if label != "face":
            continue
        x0, y0, x1, y1 = (int(value) for value in box)
        width = max(0, x1 - x0)
        height = max(0, y1 - y0)
        candidates.append((width * height, (x0, y0, x1, y1), float(score)))
    if not candidates:
        return None, None, None

    _, (x0, y0, x1, y1), score = max(candidates, key=lambda item: item[0])
    image_width, image_height = image.size
    face = {
        "x": ((x0 + x1) / 2) / image_width,
        "y": ((y0 + y1) / 2) / image_height,
        "width": (x1 - x0) / image_width,
    }
    return face, [x0, y0, x1, y1], score


def crop_metrics(face: dict[str, float], width: int, height: int, head_scale: float) -> dict[str, float]:
    """Match the avatar CSS: cover the frame, then scale around the clamped face center."""
    short = min(width, height)
    zoom = short / (face["width"] * width * head_scale)
    window = short / zoom
    center_x = min(max(face["x"] * width, window / 2), width - window / 2)
    center_y = min(max(face["y"] * height, window / 2), height - window / 2)
    return {
        "x": center_x / width,
        "y": center_y / height,
        "zoom": zoom,
        "window": window,
    }


def crop_box(focus: dict[str, float], width: int, height: int) -> tuple[int, int, int, int]:
    window = focus["window"]
    left = min(max(focus["x"] * width - window / 2, 0), width - window)
    top = min(max(focus["y"] * height - window / 2, 0), height - window)
    return (round(left), round(top), round(left + window), round(top + window))


def load_font(size: int) -> ImageFont.ImageFont:
    for path in (
        "C:/Windows/Fonts/arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


def make_contact_sheet(entries: list[dict], head_scale: float) -> Path:
    cell = 160
    label_height = 24
    columns = 6
    rows = math.ceil(len(entries) / columns)
    sheet = Image.new("RGB", (cell * columns, (cell + label_height) * rows), (245, 245, 245))
    draw = ImageDraw.Draw(sheet)
    font = load_font(13)
    for index, entry in enumerate(entries):
        column = index % columns
        row = index // columns
        x = column * cell
        y = row * (cell + label_height)
        path = entry.get("_path")
        if path and path.exists():
            image = Image.open(path).convert("RGB")
            focus = crop_metrics(entry["face"], image.width, image.height, head_scale)
            crop = image.crop(crop_box(focus, image.width, image.height)).resize(
                (cell, cell), Image.Resampling.LANCZOS
            )
            sheet.paste(crop, (x, y))
        else:
            draw.rectangle((x, y, x + cell - 1, y + cell - 1), fill=(225, 225, 225))
        label = f'{entry["id"]} {entry.get("en") or entry.get("zh") or ""}'[:24]
        if not entry["detected"]:
            label += " ?"
        draw.text((x + 5, y + cell + 4), label, fill=(30, 30, 30), font=font)
        if not entry["detected"]:
            draw.rectangle((x + 1, y + 1, x + cell - 2, y + cell - 2), outline=(200, 40, 40), width=3)
    target = ROOT / "output" / "contact-sheet.webp"
    sheet.save(target, quality=90)
    return target


def make_review_html(data: dict) -> str:
    payload = json.dumps(data, ensure_ascii=False)
    cards = []
    for entry in data["characters"]:
        name = html.escape(entry.get("zh") or entry.get("en") or entry["id"])
        en = html.escape(entry.get("en") or "")
        flag = "" if entry["detected"] else '<span class="flag">未检测到，使用默认值</span>'
        cards.append(
            f"""
<article class="card" data-id="{entry['id']}">
  <div class="source">
    <img src="../assets/{data['version']}/{entry['id']}.webp" alt="{name}">
    <i class="face-box"></i>
  </div>
  <div class="meta"><b>{entry['id']}</b> {name} <small>{en}</small>{flag}</div>
  <div class="avatar"><img src="../assets/{data['version']}/{entry['id']}.webp" alt=""></div>
  <label>X <input data-field="x" type="range" min="0" max="1" step="0.001"></label>
  <label>Y <input data-field="y" type="range" min="0" max="1" step="0.001"></label>
  <label>脸宽 <input data-field="width" type="range" min="0.04" max="0.6" step="0.001"></label>
</article>"""
        )

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>Nanoka 头像裁剪复核 · {data['version']}</title>
<style>
  :root {{ color-scheme: light dark; }}
  body {{ margin: 18px; font: 14px/1.4 system-ui, sans-serif; background: #f6f6f4; color: #171717; }}
  header {{ display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 14px; }}
  header h1 {{ font-size: 20px; margin: 0 18px 0 0; }}
  header button {{ padding: 6px 12px; }}
  #grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }}
  .card {{ display: grid; gap: 5px; padding: 8px; border: 1px solid #d4d4d0; border-radius: 8px; background: #fff; }}
  .source {{ position: relative; overflow: hidden; border-radius: 4px; background: #ececea; }}
  .source img {{ display: block; width: 100%; height: auto; }}
  .face-box {{ position: absolute; border: 2px solid #e5484d; background: rgb(229 72 77 / 12%); pointer-events: none; }}
  .avatar {{ position: relative; width: 160px; height: 160px; overflow: hidden; justify-self: center; border-radius: 6px; background: #ececea; }}
  .avatar img {{ position: absolute; max-width: none; max-height: none; }}
  .meta {{ min-height: 22px; }}
  .meta small {{ color: #777; }}
  .flag {{ margin-left: 6px; color: #b42318; font-size: 12px; }}
  label {{ display: grid; grid-template-columns: 34px 1fr; align-items: center; gap: 6px; font-size: 12px; }}
  input[type=range] {{ width: 100%; }}
  #json {{ width: 100%; min-height: 110px; margin-top: 14px; font: 12px/1.4 ui-monospace, monospace; }}
  @media (prefers-color-scheme: dark) {{
    body {{ background: #1d1d1b; color: #eee; }}
    .card {{ background: #282826; border-color: #444; }}
    .source, .avatar {{ background: #333; }}
    .meta small {{ color: #aaa; }}
  }}
</style>
</head>
<body>
<header>
  <h1>Nanoka 头像裁剪复核</h1>
  <span>版本 {data['version']} · 检测 {data['detectedCount']}/{data['total']}</span>
  <label style="display:flex;grid-template-columns:none;gap:6px">脸宽倍数
    <input id="headScale" type="range" min="1.5" max="3.5" step="0.05" value="{data['headScale']}">
    <output id="headScaleValue">{data['headScale']}</output>
  </label>
  <button id="download">下载 JSON</button>
</header>
<div id="grid">{''.join(cards)}</div>
<textarea id="json" spellcheck="false"></textarea>
<script>
const DATA = {payload};
const state = new Map(DATA.characters.map(c => [c.id, {{...c, face: {{...c.face}}}}]));
let headScale = DATA.headScale;
const grid = document.querySelector('#grid');
const json = document.querySelector('#json');

function metrics(face, width, height) {{
  const short = Math.min(width, height);
  const zoom = short / (face.width * width * headScale);
  const window = short / zoom;
  const cx = Math.min(Math.max(face.x * width, window / 2), width - window / 2);
  const cy = Math.min(Math.max(face.y * height, window / 2), height - window / 2);
  return {{ x: cx / width, y: cy / height, zoom, window }};
}}

function render(card) {{
  const entry = state.get(card.dataset.id);
  const face = entry.face;
  const img = card.querySelector('.avatar img');
  const box = card.querySelector('.face-box');
  const focus = metrics(face, entry.width, entry.height);
  const size = 160;
  const scale = size / focus.window;
  const cx = focus.x * entry.width;
  const cy = focus.y * entry.height;
  img.style.width = `${{entry.width * scale}}px`;
  img.style.height = `${{entry.height * scale}}px`;
  img.style.left = `${{size / 2 - cx * scale}}px`;
  img.style.top = `${{size / 2 - cy * scale}}px`;
  box.style.left = `${{face.x * 100 - face.width * 50}}%`;
  box.style.top = `${{face.y * 100 - (face.width * entry.width / entry.height) * 50}}%`;
  box.style.width = `${{face.width * 100}}%`;
  box.style.height = `${{face.width * entry.width / entry.height * 100}}%`;
  card.querySelector('[data-field=x]').value = face.x;
  card.querySelector('[data-field=y]').value = face.y;
  card.querySelector('[data-field=width]').value = face.width;
}}

function refreshJson() {{
  const characters = DATA.characters.map(c => {{
    const entry = state.get(c.id);
    return {{ ...c, face: {{...entry.face}} }};
  }});
  json.value = JSON.stringify({{...DATA, headScale, characters}}, null, 2);
}}

for (const card of grid.querySelectorAll('.card')) {{
  card.querySelectorAll('input[type=range]').forEach(input => {{
    input.addEventListener('input', () => {{
      const entry = state.get(card.dataset.id);
      entry.face[input.dataset.field] = Number(input.value);
      render(card);
      refreshJson();
    }});
  }});
  render(card);
}}
document.querySelector('#headScale').addEventListener('input', event => {{
  headScale = Number(event.target.value);
  document.querySelector('#headScaleValue').textContent = headScale;
  for (const card of grid.querySelectorAll('.card')) render(card);
  refreshJson();
}});
document.querySelector('#download').addEventListener('click', () => {{
  const blob = new Blob([json.value], {{type: 'application/json'}});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'faces-reviewed.json';
  link.click();
  URL.revokeObjectURL(link.href);
}});
refreshJson();
</script>
</body>
</html>"""


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--version", help="Nanoka version; defaults to the live manifest")
    parser.add_argument("--head-scale", type=float, default=DEFAULT_HEAD_SCALE)
    parser.add_argument("--confidence", type=float, default=0.2)
    parser.add_argument("--ids", help="comma-separated character ids for a quick pass")
    parser.add_argument("--force", action="store_true", help="redownload existing portraits")
    args = parser.parse_args()

    version = args.version
    if not version:
        manifest = get_json(MANIFEST_URL)
        version = manifest["ww"]["live"]
    index = get_json(INDEX_URL.format(version=version))
    selected = {item.strip() for item in args.ids.split(",")} if args.ids else None

    entries = []
    total = 0
    for character_id, entry in index.items():
        if selected and character_id not in selected:
            continue
        background = entry.get("background") if isinstance(entry, dict) else None
        url = asset_url(background) if isinstance(background, str) else None
        if not url:
            continue
        total += 1
        try:
            path = download_portrait(version, character_id, url, args.force)
            image = Image.open(path).convert("RGB")
            face, box, confidence = detect_face(image, args.confidence)
            detected = face is not None
            if face is None:
                face = dict(DEFAULT_FACE)
            entries.append(
                {
                    "id": character_id,
                    "zh": entry.get("zh"),
                    "en": entry.get("en"),
                    "url": url,
                    "width": image.width,
                    "height": image.height,
                    "face": face,
                    "box": box,
                    "confidence": confidence,
                    "detected": detected,
                    "_path": path,
                }
            )
            mark = f"face {box} {confidence:.2f}" if detected else "no face"
            print(f"[{len(entries)}/{total}] {character_id} {entry.get('zh')}: {mark}", flush=True)
        except Exception as error:  # Keep going; one bad image should not stop the review set.
            print(f"[{total}] {character_id} {entry.get('zh')}: ERROR {error}", file=sys.stderr, flush=True)
            entries.append(
                {
                    "id": character_id,
                    "zh": entry.get("zh"),
                    "en": entry.get("en"),
                    "url": url,
                    "width": 696,
                    "height": 960,
                    "face": dict(DEFAULT_FACE),
                    "box": None,
                    "confidence": None,
                    "detected": False,
                    "error": str(error),
                    "_path": ROOT / "assets" / version / f"{character_id}.webp",
                }
            )

    entries.sort(key=lambda item: int(item["id"]) if item["id"].isdigit() else item["id"])
    detected_count = sum(1 for entry in entries if entry["detected"])
    generated_at = datetime.now(timezone.utc).isoformat()
    serializable_entries = [
        {key: value for key, value in entry.items() if key != "_path"} for entry in entries
    ]
    data = {
        "version": version,
        "generatedAt": generated_at,
        "headScale": args.head_scale,
        "total": total,
        "detectedCount": detected_count,
        "characters": serializable_entries,
    }

    output = ROOT / "output"
    output.mkdir(parents=True, exist_ok=True)
    faces_path = output / "faces.json"
    faces_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    review_path = output / "review.html"
    review_path.write_text(make_review_html(data), encoding="utf-8")
    # The review and contact sheet are generated from the same in-memory entries.
    contact_path = make_contact_sheet(entries, args.head_scale)

    print(f"\nversion {version}: {detected_count}/{total} faces detected")
    print(f"JSON:      {faces_path}")
    print(f"Review:    {review_path}")
    print(f"Contact:   {contact_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
