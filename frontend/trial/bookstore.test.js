import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogMatchesForCode, findBookstoreMatches, normalizeBookstoreCode } from './bookstore.js';

test('ISBN-10 and ISBN-13 identify the same edition', () => {
  assert.equal(normalizeBookstoreCode('ISBN-10: 0-8044-2957-X'), '9780804429573');
  assert.equal(normalizeBookstoreCode('978-0-8044-2957-3'), '9780804429573');
  assert.equal(normalizeBookstoreCode('https://openlibrary.org/isbn/0-8044-2957-X'), '9780804429573');
  assert.equal(normalizeBookstoreCode('https://example.com/comics'), '');
});

test('normalization keeps the five-digit comic barcode supplement', () => {
  assert.equal(normalizeBookstoreCode('0759606096233'), '759606096233');
  assert.equal(normalizeBookstoreCode('0759606096233-00121'), '75960609623300121');
  assert.equal(normalizeBookstoreCode('759606096233-0012'), '');
});

test('rejects ISBN-shaped barcodes with an incorrect check digit', () => {
  assert.equal(normalizeBookstoreCode('9781569319018'), '');
  assert.equal(normalizeBookstoreCode('0-8044-2957-2'), '');
});

test('all physical copies and wishlist entries with an equivalent ISBN are found', () => {
  const copies = [{ id: 1, isbn: '1569319014' }, { id: 2, source: { isbn: '9781569319017' } },
    { id: 3, isbn: '9781421536255', source: { isbn: '9781569319017' } }];
  const wishlist = [{ id: 10, code: '1-56931-901-4' }, { id: 11, code: '9781421536255' }];
  const result = findBookstoreMatches('9781569319017', copies, wishlist);
  assert.deepEqual(result.exactCopies.map(copy => copy.id), [1, 2]);
  assert.deepEqual(result.exactWishes.map(wish => wish.id), [10]);
});

test('a comic supplement identifies a single barcode while related covers share its base', () => {
  const copies = [{ id: 1, upc: '75960609623300111' }, { id: 2, upc: '75960609623300121' },
    { id: 3, source: { upc: '0759606096233' } }, { id: 4, upc: '012345678905' }];
  const wishlist = [{ id: 10, code: '075960609623300121' }, { id: 11, code: '759606096233' }];
  const result = findBookstoreMatches('75960609623300121', copies, wishlist);
  assert.deepEqual(result.exactCopies.map(copy => copy.id), [2]);
  assert.deepEqual(result.baseCopies.map(copy => copy.id), [1, 3]);
  assert.deepEqual(result.exactWishes.map(wish => wish.id), [10]);
  assert.deepEqual(result.baseWishes.map(wish => wish.id), [11]);
});

test('a base-only comic scan never claims an exact cover when a variant is known', () => {
  const copies = [{ id: 1, upc: '759606096233' }, { id: 2, upc: '75960609623300121' }];
  const wishlist = [{ id: 10, code: '759606096233' }];
  const result = findBookstoreMatches('759606096233', copies, wishlist);
  assert.deepEqual(result.exactCopies, []);
  assert.deepEqual(result.baseCopies.map(copy => copy.id), [1, 2]);
  assert.deepEqual(result.exactWishes.map(wish => wish.id), [10]);
  assert.equal(result.ambiguousBase, true);
});

test('an exact Open Library match can identify a legacy copy saved without an ISBN', () => {
  const source = { provider: 'openlibrary', source_id: 'OL8692999M' };
  const copies = [{ id: 1, source }, { id: 2, source, isbn: '9781421536255' }];
  const result = findBookstoreMatches('9781569319017', copies, [], [{ ...source, isbn: '1569319014' }]);
  assert.deepEqual(result.exactCopies.map(copy => copy.id), [1]);
});

test('catalog candidates with a shared comic base require a choice', () => {
  const matches = [{ source_id: '1', upc: '75960609623300111' }, { source_id: '2', upc: '75960609623300121' },
    { source_id: '3', upc: '012345678905' }];
  assert.deepEqual(catalogMatchesForCode('759606096233', matches).candidates.map(match => match.source_id), ['1', '2']);
  assert.equal(catalogMatchesForCode('759606096233', matches).preferred, null);
  assert.equal(catalogMatchesForCode('75960609623300121', matches).preferred?.source_id, '2');
});
