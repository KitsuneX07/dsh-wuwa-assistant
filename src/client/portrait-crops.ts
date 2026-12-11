/**
 * Avatar faces measured on Nanoka's `IconRolePile` portraits.
 *
 * Coordinates are normalized to the source image; the crop window is derived at render time.
 * Generated from the reviewed detector output for Nanoka 3.8 (65 characters).
 */

export const PORTRAIT_HEAD_SCALE = 2.2;
export const PORTRAIT_WIDTH = 696;
export const PORTRAIT_HEIGHT = 960;

export interface PortraitFace {
  /** Face center, as a fraction of the image width. */
  x: number;
  /** Face center, as a fraction of the image height. */
  y: number;
  /** Face width, as a fraction of the image width. */
  width: number;
}

/** Used for a character that is missing from the calibrated table. */
export const defaultPortraitFace: PortraitFace = { x: 0.5, y: 0.2, width: 0.22 };

export const portraitFaces: ReadonlyMap<number, PortraitFace> = new Map([
  [1102, { x: 0.4943, y: 0.3417, width: 0.2126 }],
  [1103, { x: 0.4655, y: 0.349, width: 0.204 }],
  [1104, { x: 0.6286, y: 0.3438, width: 0.1825 }],
  [1105, { x: 0.4684, y: 0.3417, width: 0.227 }],
  [1106, { x: 0.5208, y: 0.4156, width: 0.2055 }],
  [1107, { x: 0.5316, y: 0.3448, width: 0.2213 }],
  [1108, { x: 0.5503, y: 0.3448, width: 0.2241 }],
  [1109, { x: 0.4864, y: 0.349, width: 0.2457 }],
  [1110, { x: 0.5201, y: 0.337, width: 0.25 }],
  [1202, { x: 0.5151, y: 0.3339, width: 0.2399 }],
  [1203, { x: 0.4943, y: 0.4135, width: 0.2126 }],
  [1204, { x: 0.5036, y: 0.3182, width: 0.2313 }],
  [1205, { x: 0.4698, y: 0.3396, width: 0.2213 }],
  [1206, { x: 0.5101, y: 0.313, width: 0.2385 }],
  [1207, { x: 0.5136, y: 0.3495, width: 0.2026 }],
  [1208, { x: 0.5359, y: 0.3328, width: 0.2213 }],
  [1209, { x: 0.4993, y: 0.3479, width: 0.2026 }],
  [1210, { x: 0.482, y: 0.3208, width: 0.194 }],
  [1211, { x: 0.4943, y: 0.3328, width: 0.2443 }],
  [1212, { x: 0.5201, y: 0.3536, width: 0.2385 }],
  [1301, { x: 0.3391, y: 0.3224, width: 0.1868 }],
  [1302, { x: 0.4907, y: 0.3391, width: 0.2227 }],
  [1303, { x: 0.5302, y: 0.3073, width: 0.1954 }],
  [1304, { x: 0.4878, y: 0.3422, width: 0.2198 }],
  [1305, { x: 0.4849, y: 0.3078, width: 0.2313 }],
  [1306, { x: 0.5273, y: 0.3344, width: 0.2414 }],
  [1307, { x: 0.4598, y: 0.362, width: 0.1868 }],
  [1308, { x: 0.5517, y: 0.3214, width: 0.2299 }],
  [1309, { x: 0.4978, y: 0.3208, width: 0.2256 }],
  [1310, { x: 0.4332, y: 0.3411, width: 0.194 }],
  [1311, { x: 0.5302, y: 0.3302, width: 0.2443 }],
  [1312, { x: 0.5208, y: 0.3453, width: 0.2658 }],
  [1402, { x: 0.5101, y: 0.3479, width: 0.2184 }],
  [1403, { x: 0.5453, y: 0.3167, width: 0.2371 }],
  [1404, { x: 0.3455, y: 0.3016, width: 0.2428 }],
  [1405, { x: 0.4921, y: 0.3401, width: 0.2399 }],
  [1406, { x: 0.4978, y: 0.3208, width: 0.2256 }],
  [1407, { x: 0.5316, y: 0.3604, width: 0.2213 }],
  [1408, { x: 0.4332, y: 0.3411, width: 0.194 }],
  [1409, { x: 0.5216, y: 0.3458, width: 0.2184 }],
  [1410, { x: 0.5187, y: 0.3438, width: 0.2299 }],
  [1411, { x: 0.4756, y: 0.3234, width: 0.1868 }],
  [1412, { x: 0.5036, y: 0.3281, width: 0.2141 }],
  [1413, { x: 0.556, y: 0.3422, width: 0.2328 }],
  [1501, { x: 0.4978, y: 0.3208, width: 0.2256 }],
  [1502, { x: 0.4332, y: 0.3411, width: 0.194 }],
  [1503, { x: 0.4907, y: 0.4005, width: 0.217 }],
  [1504, { x: 0.4907, y: 0.3411, width: 0.2284 }],
  [1505, { x: 0.5424, y: 0.3547, width: 0.1825 }],
  [1506, { x: 0.5172, y: 0.3505, width: 0.2213 }],
  [1507, { x: 0.5352, y: 0.3531, width: 0.2371 }],
  [1508, { x: 0.5568, y: 0.3604, width: 0.2284 }],
  [1509, { x: 0.4131, y: 0.338, width: 0.2026 }],
  [1510, { x: 0.5309, y: 0.313, width: 0.2457 }],
  [1511, { x: 0.5338, y: 0.3292, width: 0.2457 }],
  [1512, { x: 0.5007, y: 0.3448, width: 0.2227 }],
  [1601, { x: 0.4935, y: 0.3438, width: 0.217 }],
  [1602, { x: 0.4102, y: 0.3411, width: 0.2083 }],
  [1603, { x: 0.518, y: 0.3417, width: 0.2313 }],
  [1604, { x: 0.4332, y: 0.3411, width: 0.194 }],
  [1605, { x: 0.4978, y: 0.3208, width: 0.2256 }],
  [1606, { x: 0.4921, y: 0.412, width: 0.2256 }],
  [1607, { x: 0.5043, y: 0.3625, width: 0.2213 }],
  [1608, { x: 0.5316, y: 0.3411, width: 0.1983 }],
  [1610, { x: 0.5374, y: 0.3401, width: 0.2557 }],
]);

/** The calibrated face, or the safe head-and-shoulders default. */
export function portraitFace(id: number): PortraitFace {
  return portraitFaces.get(id) ?? defaultPortraitFace;
}

export interface PortraitWindow {
  /** Clamped face center, normalized. */
  x: number;
  y: number;
  /** Magnification relative to the shorter image side. */
  zoom: number;
  /** Side of the square source window, in image pixels. */
  window: number;
}

/** The square source window an avatar frame shows for one calibrated face. */
export function portraitWindow(
  face: PortraitFace,
  width = PORTRAIT_WIDTH,
  height = PORTRAIT_HEIGHT,
  headScale = PORTRAIT_HEAD_SCALE,
): PortraitWindow {
  const short = Math.min(width, height);
  const window = Math.min(face.width * width * headScale, short);
  const zoom = short / window;
  const half = window / 2;
  return {
    x: Math.min(Math.max(face.x * width, half), width - half) / width,
    y: Math.min(Math.max(face.y * height, half), height - half) / height,
    zoom,
    window,
  };
}
