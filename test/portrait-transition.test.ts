import assert from 'node:assert/strict';
import { test } from 'node:test';
import { motionKeyframes, overlaps, relativePose } from '../src/client/portrait-transition.ts';

const avatar = {
  frame: { left: 20, top: 100, width: 40, height: 40 },
  image: { left: 4, top: 90, width: 87, height: 120 },
};
const portrait = { left: 12, top: 60, width: 200, height: 276 };

test('moves a viewport pose into the overlay layer', () => {
  assert.deepEqual(relativePose(avatar, { left: 10, top: -50 }), {
    frame: { left: 10, top: 150, width: 40, height: 40 },
    image: { left: -6, top: 140, width: 87, height: 120 },
  });
});

test('starts at the avatar crop and ends at the whole portrait', () => {
  const keys = motionKeyframes(avatar, { frame: portrait, image: portrait });
  assert.deepEqual(keys.frame, [
    { left: '20px', top: '100px', width: '40px', height: '40px' },
    { left: '12px', top: '60px', width: '200px', height: '276px' },
  ]);
  assert.deepEqual(keys.image, [
    { left: '-16px', top: '-10px', width: '87px', height: '120px' },
    { left: '0px', top: '0px', width: '200px', height: '276px' },
  ]);
});

test('returns from the portrait to the avatar crop', () => {
  const keys = motionKeyframes({ frame: portrait, image: portrait }, avatar);
  assert.deepEqual(keys.image.at(-1), { left: '-16px', top: '-10px', width: '87px', height: '120px' });
});

test('treats an avatar scrolled past the edge as hidden', () => {
  const view = { left: 0, top: 0, width: 300, height: 400 };
  assert.equal(overlaps({ left: 20, top: 390, width: 40, height: 40 }, view), true);
  assert.equal(overlaps({ left: 20, top: 400, width: 40, height: 40 }, view), false);
  assert.equal(overlaps({ left: 20, top: -40, width: 40, height: 40 }, view), false);
});
