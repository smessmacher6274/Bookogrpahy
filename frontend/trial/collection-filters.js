import { tagGroups, tagKey, tagsForCopy } from './book-tags.js';

export const metadataFields = [
  ['volume', 'Issue or volume'],
  ['edition', 'Edition'],
  ['printing', 'Printing'],
  ['date', 'Publication date'],
  ['isbn', 'ISBN'],
  ['upc', 'Comic UPC'],
  ['publisher', 'Publisher'],
  ['variant', 'Cover variant'],
];

export const filterFields = [
  ['title', 'Title'],
  ...metadataFields,
  ['sourceId', 'Catalog record ID'],
  ['description', 'Review description'],
];

export const catalogNames = { openlibrary: 'Open Library', metron: 'Metron' };

function normalize(value) {
  return (value ?? '').trim().toLowerCase().normalize('NFD').replace(/\p{Mark}/gu, '');
}

function compactIsbn(value) {
  return normalize(value).replace(/[\s-]/g, '');
}

export function filterCopies(copies, filters) {
  const query = normalize(filters.query);
  const queryIsbn = compactIsbn(query);
  const terms = filterFields.map(([key]) => [
    key,
    key === 'isbn' ? compactIsbn(filters[key]) : normalize(filters[key]),
  ]).filter(([, value]) => value);

  return copies.filter(copy => {
    const provider = copy.source?.provider;
    if (filters.provider && filters.provider !== provider) return false;
    if (filters.rating && filters.rating !== String(copy.review?.rating ?? 'unrated')) return false;
    const tags = tagsForCopy(copy);
    if (!tagGroups.every(([group]) => {
      const selected = filters['tag_' + group];
      return !selected || (tags[group] || []).some(name => tagKey(name) === selected);
    })) return false;

    const fields = { ...copy, sourceId: copy.source?.source_id, description: copy.review?.description };
    if (!terms.every(([key, term]) =>
      (key === 'isbn' ? compactIsbn(fields.isbn) : normalize(fields[key])).includes(term)
    )) return false;

    return !query || filterFields.some(([key]) => normalize(fields[key]).includes(query))
      || tagGroups.some(([group]) => (tags[group] || []).some(name => normalize(name).includes(query)))
      || normalize(catalogNames[provider]).includes(query)
      || (queryIsbn && compactIsbn(copy.isbn).includes(queryIsbn));
  });
}
