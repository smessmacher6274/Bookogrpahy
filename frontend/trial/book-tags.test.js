import assert from 'node:assert/strict';
import test from 'node:test';
import { addCharacterNames, collectTags, summarizeFavorites, tagFieldsFrom, tagsFromFields } from './book-tags.js';
import { filterCopies } from './collection-filters.js';

const books = [
  { title: 'One', publisher: 'VIZ Media', tags: { genres: ['Fantasy', 'Adventure'], creators: ['Oda, Eiichiro'], personal: ['Found Family'] }, review: { rating: 5 } },
  { title: 'Two', publisher: 'viz media', tags: { genres: ['FANTASY', 'Fantasy'], personal: ['found family'] }, review: { rating: 4 } },
  { title: 'Three', tags: { genres: ['Horror'], personal: ['Old Favorite'] }, review: { rating: 3 } },
  { title: 'Four', tags: { genres: ['Horror'] } },
  { title: 'Five', review: { rating: 4 } },
];

test('ranks tag groups using only four- and five-star books with one vote per tag per book', () => {
  const summary = summarizeFavorites(books);
  assert.deepEqual(summary.genres, [{ name: 'Fantasy', count: 2 }, { name: 'Adventure', count: 1 }]);
  assert.deepEqual(summary.creators, [{ name: 'Oda, Eiichiro', count: 1 }]);
  assert.deepEqual(summary.personal, [{ name: 'Found Family', count: 2 }]);
  assert.deepEqual(summary.publishers, [{ name: 'VIZ Media', count: 2 }]);
  assert.deepEqual(summarizeFavorites(books.slice(2)), {
    genres: [], authors: [], artists: [], characters: [], creators: [], personal: [], publishers: [],
  });
});

test('keeps a creator name with a comma intact and ignores blank lines', () => {
  assert.deepEqual(tagsFromFields({ ...tagFieldsFrom(books[0].tags), genres: 'Fantasy\n  \nAdventure' }), {
    ...books[0].tags, authors: [], artists: [], characters: [],
  });
});

test('uses creators from the selected edition without adding the same creator from title results', () => {
  assert.deepEqual(tagFieldsFrom(
    { creators: ['Hiromu Arakawa'] },
    { creators: ['荒川弘'], genres: ['Adventure'] },
  ), { genres: 'Adventure', authors: '', artists: '', characters: '', creators: 'Hiromu Arakawa', personal: '' });
});

test('main characters are editable, searchable and written independently of creator credits', () => {
  const favorite = { title: 'One Piece', tags: {
    characters: ['Monkey D. Luffy', 'Nami'], authors: ['Eiichiro Oda'],
  }, review: { rating: 5 } };
  const catalog = [favorite, { title: 'Other', tags: { authors: ['Monkey D. Luffy'] } }];
  assert.deepEqual(tagsFromFields(tagFieldsFrom(favorite.tags)).characters, favorite.tags.characters);
  assert.deepEqual(filterCopies(catalog, { tag_characters: 'nami', tag_authors: 'eiichiro oda' }), [favorite]);
  assert.deepEqual(filterCopies(catalog, { query: 'nami' }), [favorite]);
  assert.deepEqual(summarizeFavorites(catalog).characters, [
    { name: 'Monkey D. Luffy', count: 1 }, { name: 'Nami', count: 1 },
  ]);
});

test('adding a recurring cast preserves existing names and avoids duplicates', () => {
  assert.equal(addCharacterNames('Monkey D. Luffy\nA local addition', ['monkey d. luffy', 'Nami']),
    'Monkey D. Luffy\nA local addition\nNami');
});

test('author and artist filters match any person in the selected role and combine', () => {
  const shared = { title: 'Shared', tags: { authors: ['Rae Writer', 'Bo Both'], artists: ['Alex Artist', 'Bo Both'] } };
  const other = { title: 'Other', tags: { authors: ['Alex Artist'], artists: ['Rae Writer'] } };
  const legacy = { title: 'Old', tags: { creators: ['Rae Writer'] } };
  const catalog = [shared, other, legacy];
  assert.deepEqual(filterCopies(catalog, { tag_authors: 'rae writer', tag_artists: 'alex artist' }), [shared]);
  assert.deepEqual(filterCopies(catalog, { tag_authors: 'bo both', tag_artists: 'bo both' }), [shared]);
  assert.deepEqual(filterCopies(catalog, { tag_artists: 'rae writer' }), [other]);
  assert.deepEqual(filterCopies(catalog, { query: 'alex artist' }), [shared, other]);
  assert.deepEqual(filterCopies(catalog, { tag_creators: 'rae writer' }), catalog);
  assert.deepEqual(collectTags(catalog).artists.map(tag => tag.name), ['Alex Artist', 'Bo Both', 'Rae Writer']);
});

test('shows the top five tags and sorts equal counts by name', () => {
  const summary = summarizeFavorites([{
    tags: { genres: ['Western', 'Romance', 'Mystery', 'Fantasy', 'Drama', 'Comedy'] },
    review: { rating: 4 },
  }]);
  assert.deepEqual(summary.genres.map(tag => tag.name), ['Comedy', 'Drama', 'Fantasy', 'Mystery', 'Romance']);
});

test('combines exact tag group filters with ratings and searches personal tags', () => {
  assert.deepEqual(collectTags(books).genres.map(tag => tag.name), ['Adventure', 'Fantasy', 'Horror']);
  assert.deepEqual(filterCopies(books, { tag_genres: 'fantasy', tag_creators: 'oda, eiichiro', rating: '5' }), [books[0]]);
  assert.deepEqual(filterCopies(books, { query: 'found family' }), books.slice(0, 2));
  assert.deepEqual(filterCopies(books, { tag_genres: 'fant' }), []);
  assert.deepEqual(filterCopies(books, { publisher: 'viz', rating: '5' }), [books[0]]);
});
