import assert from 'node:assert/strict';
import test from 'node:test';

import { boxToRoi, centerBoxInRect, containBoxToRoi, containRect, roiToContainBox } from '../services/roi.ts';

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test('containRect: landscape, portrait and square images are letterboxed correctly', () => {
  const container = { width: 400, height: 600 };
  assert.deepEqual(containRect(container, { width: 1280, height: 720 }), { left: 0, top: 187.5, width: 400, height: 225 });
  assert.deepEqual(containRect(container, { width: 720, height: 1280 }), { left: 31.25, top: 0, width: 337.5, height: 600 });
  assert.deepEqual(containRect(container, { width: 500, height: 500 }), { left: 0, top: 100, width: 400, height: 400 });
});

test('containBoxToRoi is the inverse of roiToContainBox (letterboxed portrait screenshot)', () => {
  const container = { width: 400, height: 600 };
  const image = { width: 1080, height: 2400 }; // 9:20 screenshot -> bars left and right
  const roi = { x: 0.1, y: 0.7, width: 0.25, height: 0.1125 };
  const drawn = roiToContainBox(roi, container, image);
  near(drawn.width, drawn.height); // square on screen
  const back = containBoxToRoi({ x: drawn.left, y: drawn.top, size: drawn.width }, container, image);
  near(back.x, roi.x);
  near(back.y, roi.y);
  near(back.width, roi.width);
  near(back.height, roi.height);
});

test('a tap on a known region maps to that region of the original pixels', () => {
  // Landscape 1280x720 split in two halves (left red, right blue), shown in a tall container.
  const container = { width: 360, height: 640 };
  const image = { width: 1280, height: 720 };
  const rect = containRect(container, image);
  const box = centerBoxInRect(rect.left + rect.width * 0.75, rect.top + rect.height / 2, 60, rect);
  const roi = containBoxToRoi(box, container, image);
  assert.ok(roi.x > 0.5, 'box lies fully inside the right (blue) half');
  assert.ok(roi.x + roi.width < 1);
});

test('centerBoxInRect keeps the box on the image, never in the letterbox bars', () => {
  const rect = { left: 0, top: 187.5, width: 400, height: 225 };
  const box = centerBoxInRect(5, 10, 120, rect); // tap in the top bar
  assert.equal(box.y, 187.5);
  assert.equal(box.x, 0);
  const small = centerBoxInRect(200, 300, 500, rect); // guide larger than the image
  assert.equal(small.size, 225);
});

test('camera "cover" mapping is unchanged', () => {
  const roi = boxToRoi({ x: 130, y: 230, size: 100 }, { width: 360, height: 560 }, { width: 960, height: 1280 });
  near(roi.x + roi.width / 2, 0.5);
  near(roi.y + roi.height / 2, 0.5);
});
