import assert from 'node:assert/strict';
import test from 'node:test';
import { swipeDestination, wrapDestination } from './shelf-wrap.js';

const width = 346.21875;

test('a swipe landing slightly short of either end still wraps', () => {
  assert.equal(wrapDestination(2.25, width, 3, false), 3 * width);
  assert.equal(wrapDestination(4 * width - 2.25, width, 3, false), width);
});

test('an active touch never jumps the rail to the other side', () => {
  assert.equal(wrapDestination(0, width, 3, true), null);
  assert.equal(wrapDestination(4 * width, width, 3, true), null);
});

test('normal slides and a shelf with one book stay in place', () => {
  assert.equal(wrapDestination(2 * width, width, 3, false), null);
  assert.equal(wrapDestination(0, width, 1, false), null);
});

test('repeated gestures keep advancing immediately after wrapping in either direction', () => {
  for (const [deltaX, expected] of [
    [-120, [1, 2, 3, 0, 1, 2]],
    [120, [3, 2, 1, 0, 3, 2]],
  ]) {
    let index = 0;
    const visited = expected.map(() => {
      index = swipeDestination(index, 4, deltaX, 0);
      return index;
    });
    assert.deepEqual(visited, expected);
  }
});

test('taps, vertical drags, and a single copy do not paginate', () => {
  assert.equal(swipeDestination(0, 4, 12, 0), null);
  assert.equal(swipeDestination(0, 4, 60, 100), null);
  assert.equal(swipeDestination(0, 1, 120, 0), null);
});
