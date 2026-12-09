import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCopies } from './collection-filters.js';

const copies = [
  { id: 1, title: 'Café Hero', volume: '2', edition: 'Omnibus', date: 'March 2010',
    isbn: '978-1-4215-3626-2', publisher: 'Viz Media', source: { provider: 'openlibrary' },
    review: { rating: 4, description: 'Favorite cover' } },
  { id: 2, title: 'Café Hero', volume: '1', edition: 'Omnibus', source: { provider: 'openlibrary' },
    review: { rating: 5, description: '' } },
  { id: 3, title: 'Moon Cat', printing: 'Second', variant: 'Cover B', source: { provider: 'metron', source_id: '567' } },
];

test('combines metadata fields with an exact saved rating', () => {
  assert.deepEqual(filterCopies(copies, { title: 'cafe', edition: 'omni', date: '2010', rating: '4' }), [copies[0]]);
  assert.deepEqual(filterCopies(copies, { publisher: 'Viz', rating: '5' }), []);
});

test('finds ISBNs with either punctuation style and searches other saved metadata', () => {
  assert.deepEqual(filterCopies(copies, { isbn: '9781421536262', description: 'favorite' }), [copies[0]]);
  assert.deepEqual(filterCopies(copies, { query: '978-1-4215-3626-2' }), [copies[0]]);
  assert.deepEqual(filterCopies(copies, { query: 'cover b' }), [copies[2]]);
});

test('includes older copies without a saved review when filtering for Unrated', () => {
  assert.deepEqual(filterCopies(copies, { rating: 'unrated', printing: 'second', provider: 'metron', sourceId: '567' }), [copies[2]]);
  assert.deepEqual(filterCopies(copies, {}), copies);
});
