/**
 * Legacy fallback framing for the list avatar.
 *
 * The primary path now crops Nanoka's `IconRolePile` with `portrait-crops.ts`. This table stays
 * for the KuroBBS `rolePicUrl` fallback, used only when the Nanoka index or its image is
 * unavailable, and for rows whose details predate the Nanoka source.
 *
 * Nothing is cropped, downloaded or bundled per character: the browser fetches the portrait and
 * CSS only moves and scales it inside the frame, so the framing below never changes the download
 * size.
 *
 * Coordinates
 * - `x`, `y`: the point of the source image that ends up in the middle of the frame,
 *   as fractions of the image width and height. `0` is the left/top edge, `1` the
 *   right/bottom edge. They are image coordinates, so transparent padding counts.
 * - `zoom`: how much of the image the frame shows. The image is first laid out with
 *   `object-fit: cover`, so `zoom: 1` shows the whole shorter side and `zoom: 3`
 *   shows a square window one third of the shorter side wide, centred on `x`/`y`.
 *
 * Default: `{ x: 0.5, y: 0.2, zoom: 3 }`, a head-and-shoulders window for the usual
 * full-body team portrait, whose head sits in the upper fifth of the canvas.
 *
 * Measured entries below were taken from the list's own artwork, the `rolePicUrl` bust card the
 * list already renders (a 1029 × 720 landscape canvas): the face box is located on that image,
 * the window is about 1.8 × the head height so avatars share one size across characters, and it
 * is nudged inside the canvas when it would otherwise show empty margin. Entries for characters
 * not currently on the account were never re-measured against this artwork and still carry their
 * earlier KuroBBS wiki team-portrait values.
 *
 * Adding or fixing a character: add one entry to `focusById`, keyed by `Character.id`
 * (the stable in-game resonator id the API returns). To measure it, open the portrait,
 * note the pixel you want in the middle of the frame, and divide by the image width
 * and height; divide the shorter side by the width of the square you want visible to
 * get `zoom`. Every avatar of that character follows the entry, so one character is
 * always one line here.
 */
export interface PortraitFocus {
  /** Horizontal focus, `0` = left edge, `1` = right edge. */
  x: number;
  /** Vertical focus, `0` = top edge, `1` = bottom edge. */
  y: number;
  /** Magnification over `object-fit: cover`; the frame shows the shorter side divided by this. */
  zoom: number;
}

/** Framing used for every character without its own entry. */
export const defaultPortraitFocus: PortraitFocus = { x: 0.5, y: 0.2, zoom: 3 };

const focusById = new Map<number, PortraitFocus>([
  // 散华, live rolePicUrl 1029 × 720: 356 px window on the face box.
  [1102, { x: 0.686, y: 0.247, zoom: 2.02 }],
  // 白芷, live rolePicUrl 1029 × 720: 323 px window on the face box.
  [1103, { x: 0.661, y: 0.224, zoom: 2.23 }],
  // 凌阳, live rolePicUrl 1029 × 720: 359 px window on the face box.
  [1104, { x: 0.736, y: 0.249, zoom: 2.01 }],
  // 折枝, live rolePicUrl 1029 × 720: 391 px window on the face box.
  [1105, { x: 0.671, y: 0.272, zoom: 1.84 }],
  // 釉瑚, live rolePicUrl 1029 × 720: 394 px window on the face box.
  [1106, { x: 0.719, y: 0.273, zoom: 1.83 }],
  // 珂莱塔, live rolePicUrl 1029 × 720: 334 px window on the face box.
  [1107, { x: 0.688, y: 0.232, zoom: 2.15 }],
  // 绯雪, official team portrait 1868 × 2739: 727 px window centred on (985, 363) px (face box centre 985, 230).
  [1108, { x: 0.527, y: 0.133, zoom: 2.57 }],
  // 洛瑟菈, official team portrait 1440 × 2491: 376 px window centred on (687, 272) px.
  [1109, { x: 0.477, y: 0.109, zoom: 3.83 }],
  // 穗穗, live rolePicUrl 1029 × 720: 386 px window on the face box.
  [1110, { x: 0.686, y: 0.268, zoom: 1.87 }],
  // 炽霞, live rolePicUrl 1029 × 720: 334 px window on the face box.
  [1202, { x: 0.657, y: 0.232, zoom: 2.15 }],
  // 安可, live rolePicUrl 1029 × 720: 372 px window on the face box.
  [1203, { x: 0.696, y: 0.258, zoom: 1.94 }],
  // 莫特斐, live rolePicUrl 1029 × 720: 345 px window on the face box.
  [1204, { x: 0.655, y: 0.239, zoom: 2.09 }],
  // 长离, live rolePicUrl 1029 × 720: 341 px window on the face box.
  [1205, { x: 0.655, y: 0.237, zoom: 2.11 }],
  // 布兰特, official team portrait 1200 × 1688: 252 px window centred on (530, 235) px.
  [1206, { x: 0.442, y: 0.139, zoom: 4.76 }],
  // 露帕, official team portrait 1600 × 1846: 385 px window centred on (707, 419) px.
  [1207, { x: 0.442, y: 0.227, zoom: 4.16 }],
  // 嘉贝莉娜, official team portrait 1655 × 2076: 396 px window centred on (846, 345) px.
  [1208, { x: 0.511, y: 0.166, zoom: 4.18 }],
  // 莫宁, live rolePicUrl 1029 × 720: 334 px window on the face box.
  [1209, { x: 0.648, y: 0.254, zoom: 2.15 }],
  // 爱弥斯, live rolePicUrl 1029 × 720: 324 px window on the face box.
  [1210, { x: 0.642, y: 0.225, zoom: 2.22 }],
  // 达妮娅, live rolePicUrl 1029 × 720: 405 px window on the face box.
  [1211, { x: 0.689, y: 0.282, zoom: 1.78 }],
  // 景燃, official team portrait 1280 × 2017: 324 px window centred on (585, 385) px.
  [1212, { x: 0.457, y: 0.191, zoom: 3.95 }],
  // 卡卡罗, live rolePicUrl 1029 × 720: 356 px window on the face box.
  [1301, { x: 0.664, y: 0.247, zoom: 2.02 }],
  // 吟霖, live rolePicUrl 1029 × 720: 395 px window on the face box.
  [1302, { x: 0.669, y: 0.274, zoom: 1.82 }],
  // 渊武, live rolePicUrl 1029 × 720: 372 px window on the face box.
  [1303, { x: 0.639, y: 0.258, zoom: 1.94 }],
  // 今汐, live rolePicUrl 1029 × 720: 311 px window on the face box.
  [1304, { x: 0.666, y: 0.216, zoom: 2.32 }],
  // 相里要, live rolePicUrl 1029 × 720: 354 px window on the face box.
  [1305, { x: 0.688, y: 0.246, zoom: 2.04 }],
  // 奥古斯塔, live rolePicUrl 1029 × 720: 267 px window on the face box.
  [1306, { x: 0.68, y: 0.215, zoom: 2.7 }],
  // 卜灵, live rolePicUrl 1029 × 720: 342 px window on the face box.
  [1307, { x: 0.604, y: 0.237, zoom: 2.11 }],
  // 丽贝卡, live rolePicUrl 1029 × 720: 378 px window on the face box.
  [1308, { x: 0.625, y: 0.266, zoom: 1.9 }],
  // 漂泊者-男-导电, official Rover team portrait 1129 × 1654, shared by every element: 349 px window centred on (561, 231) px.
  [1309, { x: 0.497, y: 0.14, zoom: 3.23 }],
  // 漂泊者-女-导电, official Rover team portrait 1129 × 1654, shared by every element: 408 px window centred on (486, 311) px.
  [1310, { x: 0.431, y: 0.188, zoom: 2.76 }],
  // 心, official team portrait 1440 × 2016: 356 px window centred on (972, 317) px.
  [1311, { x: 0.675, y: 0.157, zoom: 4.04 }],
  // 锁暝, official team portrait 1497 × 1915: 414 px window centred on (810, 525) px.
  [1312, { x: 0.541, y: 0.274, zoom: 3.62 }],
  // 秧秧, live rolePicUrl 1029 × 720: 365 px window on the face box.
  [1402, { x: 0.666, y: 0.254, zoom: 1.97 }],
  // 秋水, live rolePicUrl 1029 × 720: 376 px window on the face box.
  [1403, { x: 0.613, y: 0.261, zoom: 1.92 }],
  // 忌炎, official team portrait 1830 × 1796: 338 px window centred on (862, 293) px.
  [1404, { x: 0.471, y: 0.163, zoom: 5.31 }],
  // 鉴心, live rolePicUrl 1029 × 720: 311 px window on the face box.
  [1405, { x: 0.69, y: 0.216, zoom: 2.32 }],
  // 漂泊者-男-气动, official Rover team portrait 1129 × 1654, shared by every element: 349 px window centred on (561, 231) px.
  [1406, { x: 0.497, y: 0.14, zoom: 3.23 }],
  // 夏空, live rolePicUrl 1029 × 720: 272 px window on the face box.
  [1407, { x: 0.665, y: 0.213, zoom: 2.65 }],
  // 漂泊者-女-气动, live rolePicUrl 1029 × 720: 330 px window on the face box.
  [1408, { x: 0.674, y: 0.229, zoom: 2.18 }],
  // 卡提希娅, live rolePicUrl 1029 × 720: 332 px window on the face box.
  [1409, { x: 0.659, y: 0.23, zoom: 2.17 }],
  // 尤诺, official team portrait 1692 × 1817: 495 px window centred on (770, 247) px (face box centre 770, 188).
  [1410, { x: 0.455, y: 0.136, zoom: 3.42 }],
  // 仇远, official team portrait 1800 × 2400: 647 px window centred on (855, 324) px (face box centre 855, 240).
  [1411, { x: 0.475, y: 0.135, zoom: 2.78 }],
  // 西格莉卡, official team portrait 1665 × 2240: 553 px window centred on (881, 278) px (face box centre 880, 242).
  [1412, { x: 0.529, y: 0.124, zoom: 3.01 }],
  // 清宵, official team portrait 1440 × 1876: 401 px window centred on (850, 307) px.
  [1413, { x: 0.59, y: 0.163, zoom: 3.59 }],
  // 漂泊者-男-衍射, official Rover team portrait 1129 × 1654, shared by every element: 349 px window centred on (561, 231) px.
  [1501, { x: 0.497, y: 0.14, zoom: 3.23 }],
  // 漂泊者-女-衍射, official Rover team portrait 1129 × 1654, shared by every element: 408 px window centred on (486, 311) px.
  [1502, { x: 0.431, y: 0.188, zoom: 2.76 }],
  // 维里奈, live rolePicUrl 1029 × 720: 333 px window on the face box.
  [1503, { x: 0.695, y: 0.231, zoom: 2.16 }],
  // 灯灯, live rolePicUrl 1029 × 720: 399 px window on the face box.
  [1504, { x: 0.666, y: 0.277, zoom: 1.8 }],
  // 守岸人, live rolePicUrl 1029 × 720: 377 px window on the face box.
  [1505, { x: 0.723, y: 0.262, zoom: 1.91 }],
  // 菲比, live rolePicUrl 1029 × 720: 404 px window on the face box.
  [1506, { x: 0.634, y: 0.281, zoom: 1.78 }],
  // 赞妮, official team portrait 1459 × 2130: 450 px window centred on (802, 226) px (face box centre 803, 210).
  [1507, { x: 0.55, y: 0.106, zoom: 3.24 }],
  // 千咲, live rolePicUrl 1029 × 720: 374 px window on the face box.
  [1508, { x: 0.669, y: 0.26, zoom: 1.92 }],
  // 琳奈, live rolePicUrl 1029 × 720: 285 px window on the face box.
  [1509, { x: 0.637, y: 0.198, zoom: 2.53 }],
  // 陆·赫斯, official team portrait 1980 × 2970: 567 px window centred on (994, 285) px (face box centre 995, 218).
  [1510, { x: 0.502, y: 0.096, zoom: 3.49 }],
  // 露西, official team portrait 1772 × 2727: 608 px window centred on (932, 367) px.
  [1511, { x: 0.526, y: 0.135, zoom: 2.91 }],
  // 莉莉, official team portrait 1308 × 1909: 264 px window centred on (695, 247) px.
  [1512, { x: 0.531, y: 0.13, zoom: 4.95 }],
  // 桃祈, live rolePicUrl 1029 × 720: 367 px window on the face box.
  [1601, { x: 0.669, y: 0.255, zoom: 1.96 }],
  // 丹瑾, live rolePicUrl 1029 × 720: 355 px window on the face box.
  [1602, { x: 0.602, y: 0.246, zoom: 2.03 }],
  // 椿, live rolePicUrl 1029 × 720: 364 px window on the face box.
  [1603, { x: 0.652, y: 0.253, zoom: 1.98 }],
  // 漂泊者-女-湮灭, official Rover team portrait 1129 × 1654, shared by every element: 408 px window centred on (486, 311) px.
  [1604, { x: 0.431, y: 0.188, zoom: 2.76 }],
  // 漂泊者-男-湮灭, official Rover team portrait 1129 × 1654, shared by every element: 349 px window centred on (561, 231) px.
  [1605, { x: 0.497, y: 0.14, zoom: 3.23 }],
  // 洛可可, official team portrait 1090 × 1644: 419 px window centred on (644, 621) px.
  [1606, { x: 0.591, y: 0.378, zoom: 2.6 }],
  // 坎特蕾拉, live rolePicUrl 1029 × 720: 311 px window on the face box.
  [1607, { x: 0.672, y: 0.216, zoom: 2.32 }],
  // 弗洛洛, live rolePicUrl 1029 × 720: 337 px window on the face box.
  [1608, { x: 0.66, y: 0.234, zoom: 2.14 }],
  // 秧秧·玄翎, official team portrait 1440 × 1934: 468 px window centred on (812, 234) px (face box centre 813, 230).
  [1610, { x: 0.564, y: 0.121, zoom: 3.08 }],
]);

/**
 * Framing for one character.
 * @param id - the character's stable `Character.id`.
 * @returns its entry, or the default framing.
 */
export function portraitFocus(id: number): PortraitFocus {
  return focusById.get(id) ?? defaultPortraitFocus;
}
