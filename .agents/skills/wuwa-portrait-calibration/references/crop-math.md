# Portrait crop math

## Data

The reviewed JSON/file stores a normalized face box per character:

```ts
interface PortraitFace {
  /** Face center as a fraction of the image width. */
  x: number;
  /** Face center as a fraction of the image height. */
  y: number;
  /** Face width as a fraction of the image width. */
  width: number;
}
```

`headScale` is a design constant, default `2.2`: the avatar window is about 2.2 face widths
across. Changing it changes every character's crop, so keep it in one exported constant and use
the same value in the review page and the plugin.

## Square window

For an image of `W × H`, the avatar frame is square. It shows a square source window whose side is
derived from the shorter image side:

```text
short  = min(W, H)
window = face.width * W * headScale
zoom   = short / window
```

For the 696×960 Nanoka portraits this reduces to:

```text
window = face.width * 696 * headScale
zoom   = 1 / (face.width * headScale)
```

Clamp the window center so the square stays inside the canvas:

```text
half = window / 2
cx   = clamp(face.x * W, half, W - half)
cy   = clamp(face.y * H, half, H - half)
```

Store the original `face` values; recompute `cx`/`cy` at render time. Do not store only the
clamped center, or changing `headScale` later will not re-clamp correctly.

## Exact CSS

Do not use `object-fit: cover` plus a percentage transform for this crop. That method mixes frame
coordinates with source coordinates and drifts near the portrait edges. Use a pixel-positioned
image inside an overflow-hidden frame:

```text
frame  = avatar square size (for example 40px)
scale  = frame / window
drawW  = W * scale
drawH  = H * scale
left   = frame / 2 - cx * scale
top    = frame / 2 - cy * scale
```

Markup:

```html
<div class="avatar">
  <img
    src="<same Nanoka URL as the panel>"
    style="position:absolute; max-width:none; max-height:none;
           width:drawWpx; height:drawHpx; left:leftpx; toppx"
  >
</div>
```

The `.avatar` itself is `position: relative; overflow: hidden; width/height: frame`. This produces
the same crop as the calibration contact sheet.

## Why the old focus table cannot be reused

`src/client/portrait-focus.ts` stores `{ x, y, zoom }` calibrated against KuroBBS `rolePicUrl`
(about 1029×720, a landscape bust card). The values are normalized to that canvas and `zoom` is
relative to that image's shorter side. Nanoka art is 696×960 and has a different canvas and
composition. Reusing the old values changes both the face mapping and the visible window; it is
not a path migration.

## Shared-element transition

The list avatar and panel portrait must use the same Nanoka URL (and therefore the same cache
entry) for an image-continuous transition.

- Prefer a single `<img>` or a cloned `<img>` with the same blob URL.
- Animate the frame's rectangle and the image's `width`/`height`/`left`/`top` (or equivalent
  transform) between the avatar and panel geometry. Keep the face point stable during the
  expansion.
- View Transitions API can snapshot the two states, but its default is a cross-fade. Customize
  the group animation or use FLIP when the goal is "the avatar reveals the portrait".
- A separate `roleIconUrl` image can share a container animation, but it cannot be pixel-continuous
  with the portrait; expect a cross-fade rather than a reveal.

## Validation

- Open the review page: the 160px preview must match `output/contact-sheet.webp`.
- In the plugin, compare the 40px avatar with the panel portrait at the same face point.
- Check at least one edge case where the face is near the left/right/top of the canvas.
- Check a new character without an entry: it should show the default face, not a broken layout.
