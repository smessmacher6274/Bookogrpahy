import assert from 'node:assert/strict';
import test from 'node:test';
import { readingCounts, readingReleaseKey, readingStatus, readingSuggestions } from './reading.js';

test('old copies count as unread alongside explicitly saved reading states', () => {
  const copies = [
    { id: 1 },
    { id: 2, reading: { status: 'unread' } },
    { id: 3, reading: { status: 'reading', progress: 'Page 19' } },
    { id: 4, reading: { status: 'read' } },
  ];
  assert.equal(readingStatus(copies[0]), 'unread');
  assert.deepEqual(readingCounts(copies), { unread: 2, reading: 1, read: 1 });
});

test('ISBN forms and Metron cover variants share their release identity', () => {
  const isbn10 = { id: 1, isbn: '0-306-40615-2' };
  const isbn13 = { id: 2, isbn: '9780306406157' };
  const metron = { provider: 'metron', source_id: '41' };
  assert.equal(readingReleaseKey(isbn10), readingReleaseKey(isbn13));
  assert.equal(readingReleaseKey({ id: 3, source: metron }),
    readingReleaseKey({ ...isbn10, source: metron, variant: 'Variant B' }));
  assert.notEqual(readingReleaseKey({ id: 4, title: 'Untitled' }),
    readingReleaseKey({ id: 5, title: 'Untitled' }));
});

test('an ISBN with an invalid check digit falls back to its catalog record', () => {
  const source = { provider: 'openlibrary', source_id: 'OL11M' };
  const withoutIsbn = { id: 1, source };
  assert.equal(readingReleaseKey({ id: 2, isbn: '9780306406150', source }), readingReleaseKey(withoutIsbn));
  assert.equal(readingReleaseKey({ id: 3, isbn: '0306406150', source }), readingReleaseKey(withoutIsbn));
});

test('artist evidence counts distinct releases and does not misstate the creator role', () => {
  const tags = { artists: ['Alex Rivera'], creators: ['Alex Rivera'] };
  const favoriteA = { id: 1, isbn: '0-306-40615-2', review: { rating: 5 }, tags };
  const favoriteB = { id: 2, review: { rating: 4 }, tags };
  const duplicate = { ...favoriteA, id: 3, isbn: '9780306406157' };
  const authorMatch = { id: 4, tags: { authors: ['Alex Rivera'], creators: ['Alex Rivera'] } };
  const artistMatch = { id: 5, tags: { artists: ['alex rivera'], creators: ['alex rivera'] } };
  const picks = readingSuggestions([authorMatch, artistMatch, favoriteA, favoriteB, duplicate]);
  assert.equal(picks[0].copy.id, artistMatch.id);
  assert.match(picks[0].reason, /artist.*alex rivera.*2 favorites/i);
  assert.doesNotMatch(picks[1].reason, /credited artist/i);
});

test('only unread distinct releases that have not been rated as favorites are suggested', () => {
  const saved = { id: 1, isbn: '9780306406157', review: { rating: 5 } };
  const savedDuplicate = { id: 2, isbn: '0-306-40615-2' };
  const source = { provider: 'openlibrary', source_id: 'OL11M' };
  const catalogCopies = [{ id: 3, source }, { id: 4, source }];
  const picks = readingSuggestions([
    saved, savedDuplicate, ...catalogCopies,
    { id: 5, reading: { status: 'reading' } },
    { id: 6, reading: { status: 'read' } },
    { id: 7 }, { id: 8 }, { id: 9 },
  ]);
  assert.deepEqual(picks.map(pick => pick.copy.id), [3, 7, 8]);
  assert.match(picks[0].reason, /no shared tags/i);
});

test('unread fallback gives an honest reason without any saved favorites', () => {
  const [pick] = readingSuggestions([{ id: 1, review: { rating: 3 } }]);
  assert.equal(pick.copy.id, 1);
  assert.match(pick.reason, /no 4- or 5-star ratings/i);
});
