import { tagKey } from './book-tags.js';

const onePieceOmnibus = [
  // https://www.viz.com/manga-books/manga/one-piece-omnibus-edition-volume-1/product/2452
  ['9781421536255', '1421536250', ['1', '2', '3']],
  // https://www.simonandschuster.com/books/One-Piece-(Omnibus-Edition)-Vol-2/Eiichiro-Oda/One-Piece-(Omnibus-Edition)/9781421536262
  ['9781421536262', '1421536269', ['4', '5', '6']],
  // https://www.simonandschuster.com/books/One-Piece-(Omnibus-Edition)-Vol-3/Eiichiro-Oda/One-Piece-(Omnibus-Edition)/9781421536279
  ['9781421536279', '1421536277', ['7', '8', '9']],
];

const collectedEdition = /\b(?:omnibus|compendium|anthology|box(?:ed)? set|collected (?:edition|works)|[2-9][ ‐–-]in[ ‐–-]1)\b/i;
const numberedTitle = /(?:\s*(#)\s*|[\s,:(]+(vol(?:ume)?\.?|tome|issue)\s*#?\s*)(\d+(?:[a-z]|\.\d+)?)(?=$|\s*[:(),]|\s+[-–—]\s+\D)/i;
const numberedLabel = /^\d+(?:[a-z]|\.\d+)?$/i;
const volumePrefix = /^(?:vol(?:ume)?\.?|tome)\s*#?\s*(?=\d)/i;
const issuePrefix = /^(?:issue\s*)?#\s*|^issue\s+(?=\d)/i;
const collectedRange = /(?:\bvol(?:s|ume|umes)?\.?\s*#?\s*|#\s*)\d+\s*[-–—,&]\s*#?\d+/i;

function cleanText(value) {
  return typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ') : '';
}

function labelText(value) {
  const label = cleanText(value).replace(volumePrefix, '').replace(issuePrefix, '');
  return numberedLabel.test(label) ? label.replace(/^0+(?=\d)/, '') : label;
}

function uniqueLabels(values) {
  const labels = new Map();
  for (const value of values) {
    const label = labelText(value);
    const key = tagKey(label);
    if (key && !labels.has(key)) labels.set(key, label);
  }
  return [...labels.values()];
}

export function seriesInfo(copy) {
  const saved = copy?.series;
  if (saved != null) return {
    name: cleanText(saved.name),
    unit: saved.unit === 'issue' ? 'issue' : 'volume',
    labels: uniqueLabels(saved.labels || []),
    expected: uniqueLabels(saved.expected || []),
  };

  const isbn = cleanText(copy?.isbn).replace(/[\s-]/g, '');
  const published = onePieceOmnibus.find(([isbn13, isbn10]) => isbn === isbn13 || isbn === isbn10);
  if (published) return { name: 'One Piece', unit: 'volume', labels: [...published[2]], expected: [] };

  const title = cleanText(copy?.title);
  const displayTitle = cleanText(copy?.display_title) || title;
  const explicit = displayTitle.match(numberedTitle);
  const range = displayTitle.match(collectedRange);
  const sourceNumber = cleanText(copy?.volume || copy?.label);
  const sourceLabel = labelText(sourceNumber);
  const provider = copy?.source?.provider || copy?.provider;
  const issue = explicit
    ? explicit[1] || /^issue/i.test(explicit[2])
    : range?.[0].startsWith('#') || issuePrefix.test(sourceNumber)
      || (provider === 'metron' && !volumePrefix.test(sourceNumber));
  const unit = issue ? 'issue' : 'volume';
  const format = cleanText(copy?.format);
  const collected = range || collectedEdition.test(displayTitle) || collectedEdition.test(copy?.edition || '')
    || collectedEdition.test(format) || (provider === 'metron' && /\b(?:trade paperback|hardcover|tpb)\b/i.test(format));

  const numbering = range || explicit;
  const stem = numbering ? displayTitle.slice(0, numbering.index) : title || displayTitle;
  const collectionStart = stem.match(collectedEdition);
  const name = (collectionStart ? stem.slice(0, collectionStart.index) : stem).replace(/[\s,:(–—-]+$/, '');
  const labels = collected ? [] : uniqueLabels([explicit?.[3] || (numberedLabel.test(sourceLabel) ? sourceLabel : '')]);
  const run = provider === 'metron' ? /^Run \d+(?:\s*·\s*\d{4})?/i.exec(copy?.edition || '')?.[0] : '';
  const seriesName = name && run ? `${name} (${run})` : name;
  return { name: labels.length || collected ? seriesName : '', unit, labels, expected: [] };
}

export function seriesOverlap(candidate, copy) {
  const left = seriesInfo(candidate);
  const right = seriesInfo(copy);
  if (!left.name || tagKey(left.name) !== tagKey(right.name) || left.unit !== right.unit) return false;
  const owned = new Set(right.labels.map(tagKey));
  return left.labels.some(label => owned.has(tagKey(label)));
}

function sortedLabels(labels) {
  return uniqueLabels(labels).sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
}

function knownNumberedRun(owned) {
  if (!owned.length || !owned.every(label => /^\d+$/.test(label))) return [];
  const last = Number(owned.at(-1));
  if (last > 10000) return [];
  const first = owned.includes('0') ? 0 : 1;
  return Array.from({ length: last - first + 1 }, (_, index) => String(first + index));
}

export function seriesProgress(copies) {
  const groups = new Map();
  for (const copy of copies) {
    const { name, unit, labels, expected } = seriesInfo(copy);
    if (!name) continue;
    const key = `${unit}:${tagKey(name)}`;
    if (!groups.has(key)) groups.set(key, { key, name, unit, labels: [], expected: [], editions: [] });
    const group = groups.get(key);
    group.labels.push(...labels);
    group.expected.push(...expected);
    group.editions.push({ copy, labels: sortedLabels(labels) });
  }

  return [...groups.values()].map(({ labels, expected, ...group }) => {
    const owned = sortedLabels(labels);
    const targets = expected.length ? sortedLabels(expected) : knownNumberedRun(owned);
    const ownedKeys = new Set(owned.map(tagKey));
    const missing = targets.filter(label => !ownedKeys.has(tagKey(label)));
    const basis = expected.length ? 'expected' : targets.length ? 'numbered' : null;
    return { ...group, owned, missing, basis };
  }).sort((left, right) => left.name.localeCompare(right.name) || left.unit.localeCompare(right.unit));
}
