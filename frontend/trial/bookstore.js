import { getBookCode } from './book-code.js';

function isbnCheckDigit(digits) {
  const sum = [...digits].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return (10 - sum % 10) % 10;
}

function isIsbn13(code) {
  return /^97[89]\d{10}$/.test(code) && isbnCheckDigit(code.slice(0, 12)) === Number(code.at(-1));
}

export function normalizeBookstoreCode(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  const code = (getBookCode(text, 'QR_CODE')?.value || text).replace(/[\s-]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(code)) return isIsbn13(code) ? code : '';
  if (/^\d{9}[\dX]$/.test(code)) {
    const sum = [...code].reduce((total, digit, index) => total + (digit === 'X' ? 10 : Number(digit)) * (10 - index), 0);
    if (sum % 11 !== 0) return '';
    const prefix = '978' + code.slice(0, 9);
    return prefix + isbnCheckDigit(prefix);
  }
  if (/^0(?:\d{12}|\d{17})$/.test(code)) return code.slice(1);
  return /^(?:\d{8}|\d{12,13}|\d{17,18})$/.test(code) ? code : '';
}

function comicBase(code) {
  if (/^\d{17,18}$/.test(code)) return code.slice(0, -5);
  return /^\d{12,13}$/.test(code) && !isIsbn13(code) ? code : '';
}

function recordCodes(record) {
  return [record.code, record.isbn || record.source?.isbn, record.upc || record.source?.upc]
    .map(normalizeBookstoreCode).filter(Boolean);
}

function sharesBase(record, base) {
  return Boolean(base) && recordCodes(record).some(code => comicBase(code) === base);
}

function hasVariantInformation(record) {
  return record.variant || record.provider === 'metron' || record.source?.provider === 'metron' ||
    recordCodes(record).some(code => code.length > 13);
}

export function findBookstoreMatches(value, copies, wishlist, matches = []) {
  const code = normalizeBookstoreCode(value);
  const base = comicBase(code);
  const ambiguousBase = Boolean(base && code === base && [...copies, ...wishlist, ...matches]
    .some(record => sharesBase(record, base) && hasVariantInformation(record)));
  const matchingEditions = new Set(matches.filter(match => match.provider === 'openlibrary' &&
    match.source_id && normalizeBookstoreCode(match.isbn) === code).map(match => match.source_id));
  const exactCopies = code && !ambiguousBase ? copies.filter(copy => {
    if (recordCodes(copy).includes(code)) return true;
    return isIsbn13(code) && !copy.isbn && !copy.source?.isbn &&
      copy.source?.provider === 'openlibrary' && matchingEditions.has(copy.source.source_id);
  }) : [];
  const baseCopies = copies.filter(copy => !exactCopies.includes(copy) && sharesBase(copy, base));
  const exactWishes = wishlist.filter(wish => code && normalizeBookstoreCode(wish.code) === code);
  const baseWishes = wishlist.filter(wish => !exactWishes.includes(wish) && sharesBase(wish, base));
  return { exactCopies, baseCopies, exactWishes, baseWishes, ambiguousBase };
}

export function catalogMatchesForCode(value, matches) {
  const code = normalizeBookstoreCode(value);
  const base = comicBase(code);
  const exact = matches.filter(match => recordCodes(match).includes(code));
  const candidates = base && code === base ? matches.filter(match => sharesBase(match, base)) : exact;
  const preferred = candidates.length === 1 && exact.length === 1 &&
    !(code === base && hasVariantInformation(candidates[0])) ? candidates[0] : null;
  return { candidates, preferred };
}
