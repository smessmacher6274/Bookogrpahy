import assert from 'node:assert/strict';
import test from 'node:test';
import { seriesInfo, seriesOverlap, seriesProgress } from './series.js';

const volume5 = { title: 'One Piece, Vol. 5', volume: '5', source: { provider: 'openlibrary' } };
const omnibus = { title: 'One Piece (Omnibus Edition), Vol. 2', isbn: '9781421536262', volume: '2' };

test('published omnibus contents overlap single volumes using case-insensitive normalized labels', () => {
  assert.deepEqual(seriesInfo({ isbn: '978-1-4215-3625-5' }).labels, ['1', '2', '3']);
  assert.deepEqual(seriesInfo(omnibus).labels, ['4', '5', '6']);
  assert.deepEqual(seriesInfo({ isbn: '9781421536279' }).labels, ['7', '8', '9']);
  assert.equal(seriesOverlap(omnibus, volume5), true);
  assert.equal(seriesOverlap(omnibus, {
    series: { name: '  one PIECE ', unit: 'volume', labels: ['Volume #05'] },
  }), true);
  assert.equal(seriesOverlap(omnibus, {
    series: { name: 'One Piece', unit: 'issue', labels: ['#5'] },
  }), false);
});

test('unverified collections keep their contents unknown even if the edition has a number', () => {
  assert.deepEqual(seriesInfo({ ...omnibus, isbn: '' }), {
    name: 'One Piece', unit: 'volume', labels: [], expected: [],
  });
  assert.deepEqual(seriesInfo({ title: 'Story Vol. 1–3', volume: '1' }), {
    name: 'Story', unit: 'volume', labels: [], expected: [],
  });
  assert.deepEqual(seriesInfo({ title: 'Story Vol. 1, 2 & 3', volume: '1' }).labels, []);
  assert.deepEqual(seriesInfo({ title: 'Story', label: '1', provider: 'metron', format: 'Collected Edition' }).labels, []);
  assert.equal(seriesOverlap({ ...omnibus, isbn: '' }, volume5), false);
});

test('an explicit empty series suppresses saved-title inference', () => {
  assert.equal(seriesInfo({ ...volume5, series: { name: '' } }).name, '');
  assert.deepEqual(seriesInfo({ ...volume5, series: { name: 'One Piece', unit: 'volume', labels: [] } }).labels, []);
  assert.equal(seriesInfo({ ...volume5, series: null }).name, 'One Piece');
});

test('provider issues and explicit numbered titles can prefill an installment', () => {
  assert.deepEqual(seriesInfo({ title: 'Example', display_title: 'Example #1', provider: 'metron', label: '1' }), {
    name: 'Example', unit: 'issue', labels: ['1'], expected: [],
  });
  assert.deepEqual(seriesInfo({ title: 'Example #2: Chapter title' }), {
    name: 'Example', unit: 'issue', labels: ['2'], expected: [],
  });
  assert.deepEqual(seriesInfo({ title: 'Example #3 (Variant Cover)' }), {
    name: 'Example', unit: 'issue', labels: ['3'], expected: [],
  });
  assert.equal(seriesInfo({ title: 'Example 2099' }).name, '');
});

test('comic runs with the same name and issue number remain distinct', () => {
  const issue = { title: 'Example #1', source: { provider: 'metron' } };
  const earlier = { ...issue, edition: 'Run 1 · 1990' };
  const later = { ...issue, edition: 'Run 2 · 2000' };
  assert.equal(seriesOverlap(earlier, later), false);
  assert.equal(seriesOverlap(earlier, { ...earlier, variant: 'Cover B' }), true);
});

test('coverage counts unique volumes and fills gaps only through the latest known volume', () => {
  const [group] = seriesProgress([volume5, omnibus]);
  assert.deepEqual(group.owned, ['4', '5', '6']);
  assert.deepEqual(group.missing, ['1', '2', '3']);
  assert.equal(group.editions.length, 2);
});

test('explicit expected labels replace gap inference and accept nonnumeric installments', () => {
  const [group] = seriesProgress([volume5, {
    series: { name: 'One Piece', unit: 'volume', labels: ['Special'], expected: ['#5', 'special', 'Special II'] },
  }]);
  assert.deepEqual(group.missing, ['Special II']);
});
