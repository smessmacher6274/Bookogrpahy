import { otherCreators, tagKey, tagsForCopy } from './book-tags.js';

export const readingOptions = [
  ['unread', 'Unread'],
  ['reading', 'Reading'],
  ['read', 'Read'],
];

export function readingStatus(copy) {
  const status = copy.reading?.status;
  return status === 'reading' || status === 'read' ? status : 'unread';
}

export function readingCounts(copies) {
  const counts = { unread: 0, reading: 0, read: 0 };
  for (const copy of copies) counts[readingStatus(copy)] += 1;
  return counts;
}

function isbn13Weight(digits) {
  return [...digits].reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0);
}

function normalizeReleaseIsbn(value) {
  const isbn = value.replace(/[\s-]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(isbn) && isbn13Weight(isbn) % 10 === 0) return isbn;
  if (!/^\d{9}[\dX]$/.test(isbn)) return '';

  const weight = [...isbn].reduce((sum, digit, index) => sum + (digit === 'X' ? 10 : Number(digit)) * (10 - index), 0);
  if (weight % 11 !== 0) return '';
  const base = '978' + isbn.slice(0, 9);
  return base + (10 - isbn13Weight(base) % 10) % 10;
}

export function readingReleaseKey(copy) {
  const { provider, source_id: sourceId } = copy.source || {};
  const sourceKey = provider && sourceId ? `${provider}:${sourceId}` : '';
  if (provider === 'metron' && sourceKey) return sourceKey;
  const isbn = normalizeReleaseIsbn(copy.isbn || copy.source?.isbn || '');
  return isbn ? `isbn:${isbn}` : sourceKey || `copy:${copy.id}`;
}

const suggestionGroups = [
  ['authors', 'credited author', 3],
  ['artists', 'credited artist', 3],
  ['characters', 'main character', 3],
  ['creators', 'creator', 2],
  ['personal', 'personal tag', 2],
  ['genres', 'genre', 1],
  ['publishers', 'publisher', 1],
];

function signalsFor(copy) {
  const tags = tagsForCopy(copy);
  tags.creators = otherCreators(tags);
  const signals = new Map();
  for (const [group, label, weight] of suggestionGroups) {
    for (const name of tags[group] || []) {
      const key = tagKey(name);
      if (key) signals.set(`${group}:${key}`, { name, label, weight });
    }
  }
  return signals;
}

export function readingSuggestions(copies) {
  const unavailable = new Set();
  const favoritesByTag = new Map();
  let hasFavorites = false;
  for (const copy of copies) {
    const release = readingReleaseKey(copy);
    const rating = copy.review?.rating;
    if (readingStatus(copy) !== 'unread') unavailable.add(release);
    if (rating !== 4 && rating !== 5) continue;
    hasFavorites = true;
    unavailable.add(release);
    for (const key of signalsFor(copy).keys()) {
      if (!favoritesByTag.has(key)) favoritesByTag.set(key, new Set());
      favoritesByTag.get(key).add(release);
    }
  }

  const fallback = hasFavorites
    ? 'Unread on your shelf. It has no shared tags with your favorites.'
    : 'Unread on your shelf. You have no 4- or 5-star ratings yet.';
  const candidates = [];
  for (const copy of copies) {
    const release = readingReleaseKey(copy);
    if (unavailable.has(release)) continue;
    let score = 0;
    let bestMatch = 0;
    let reason = fallback;
    for (const [key, { name, label, weight }] of signalsFor(copy)) {
      const count = favoritesByTag.get(key)?.size || 0;
      const strength = weight * count;
      score += strength;
      if (strength <= bestMatch) continue;
      bestMatch = strength;
      reason = `Same ${label} (${name}) as ${count} ${count === 1 ? 'favorite' : 'favorites'}.`;
    }
    candidates.push({ copy, release, reason, score });
  }

  const suggestions = [];
  candidates.sort((left, right) => right.score - left.score);
  for (const { copy, release, reason } of candidates) {
    if (unavailable.has(release)) continue;
    unavailable.add(release);
    suggestions.push({ copy, reason });
    if (suggestions.length === 3) break;
  }
  return suggestions;
}
