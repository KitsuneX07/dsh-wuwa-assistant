import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  defaultPortraitFace,
  PORTRAIT_HEAD_SCALE,
  portraitFace,
  portraitFaces,
  portraitWindow,
} from '../src/client/portrait-crops.ts';

test('keeps a calibrated face for a known character', () => {
  assert.ok(portraitFaces.size > 0);
  assert.deepEqual(portraitFace(1102), { x: 0.4943, y: 0.3417, width: 0.2126 });
});

test('uses the default face for a character without calibration', () => {
  assert.deepEqual(portraitFace(999999), defaultPortraitFace);
});

test('centers the calibrated face and clamps it inside the portrait', () => {
  const centered = portraitWindow({ x: 0.5, y: 0.5, width: 0.2 });
  assert.equal(centered.x, 0.5);
  assert.equal(centered.y, 0.5);
  assert.equal(centered.window, 0.2 * 696 * PORTRAIT_HEAD_SCALE);

  const corner = portraitWindow({ x: 0, y: 0, width: 0.2 });
  assert.ok(corner.x > 0);
  assert.ok(corner.y > 0);
  assert.equal(corner.x, corner.window / 2 / 696);
  assert.equal(corner.y, corner.window / 2 / 960);
});

test('keeps an oversized crop window inside the shorter side', () => {
  const view = portraitWindow({ x: 0.5, y: 0.5, width: 0.6 });
  assert.equal(view.window, 696);
  assert.equal(view.zoom, 1);
  assert.equal(view.x, 0.5);
  assert.equal(view.y, 0.5);
});
