export const displayTagGroups = [
  ['genres', 'Genres'],
  ['authors', 'Authors'],
  ['artists', 'Artists'],
  ['characters', 'Main characters'],
  ['creators', 'Creators'],
  ['publishers', 'Publishers'],
  ['personal', 'Personal tags'],
];
export const tagGroups = displayTagGroups.filter(([group]) => group !== 'publishers');
const creditGroups = new Set(['authors', 'artists', 'creators']);

export function tagKey(value) {
  return value.trim().replace(/\s+/g, ' ').normalize('NFKC').toLowerCase();
}

export function tagFieldsFrom(tags = {}, fallback = {}) {
  const merged = Object.fromEntries(tagGroups.map(([group]) => {
    const names = new Map();
    const preferred = tags[group] || [];
    const supplemental = creditGroups.has(group) && preferred.length ? [] : fallback[group] || [];
    for (const name of [...preferred, ...supplemental]) {
      const key = tagKey(name);
      if (key && !names.has(key)) names.set(key, name);
    }
    return [group, [...names.values()]];
  }));
  merged.creators = otherCreators(merged);
  return Object.fromEntries(tagGroups.map(([group]) => [group, merged[group].join('\n')]));
}

export function tagsFromFields(fields) {
  return Object.fromEntries(tagGroups.map(([group]) => [
    group, fields[group].split('\n').map(name => name.trim()).filter(Boolean),
  ]));
}

export function addCharacterNames(text, names) {
  const lines = new Map();
  for (const name of [...text.split('\n'), ...names]) {
    const key = tagKey(name);
    if (key && !lines.has(key)) lines.set(key, name.trim());
  }
  return [...lines.values()].join('\n');
}

export function tagsForCopy(copy) {
  const tags = copy.tags || {};
  return {
    ...tags,
    creators: [...(tags.creators || []), ...(tags.authors || []), ...(tags.artists || [])],
    publishers: copy.publisher?.trim() ? [copy.publisher.trim()] : [],
  };
}

export function otherCreators(tags) {
  const credits = new Set([...(tags.authors || []), ...(tags.artists || [])].map(tagKey));
  return (tags.creators || []).filter(name => !credits.has(tagKey(name)));
}

export function collectTags(copies) {
  const books = copies.map(tagsForCopy);
  return Object.fromEntries(displayTagGroups.map(([group]) => {
    const seen = new Map();
    for (const tags of books) {
      const counted = new Set();
      for (const name of tags[group] || []) {
        const key = tagKey(name);
        if (!key || counted.has(key)) continue;
        counted.add(key);
        if (!seen.has(key)) seen.set(key, { name, count: 0 });
        seen.get(key).count += 1;
      }
    }
    const sorted = [...seen.values()].sort((left, right) => left.name.localeCompare(right.name));
    return [group, sorted];
  }));
}

export function summarizeFavorites(copies) {
  const favorites = copies.filter(copy => copy.review?.rating === 4 || copy.review?.rating === 5);
  const tags = collectTags(favorites);
  return Object.fromEntries(displayTagGroups.map(([group]) => [
    group, tags[group].sort((left, right) => right.count - left.count).slice(0, 5),
  ]));
}
