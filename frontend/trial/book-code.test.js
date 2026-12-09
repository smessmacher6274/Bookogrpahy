import assert from 'node:assert/strict';
import test from 'node:test';
import { getBookCode } from './book-code.js';

test('extracts an ISBN from QR text or an ISBN link', () => {
  const expected = { value: '9781569319017', isbnOnly: true };
  assert.deepEqual(getBookCode('ISBN: 978-1-56931-901-7', 'QR_CODE'), expected);
  assert.deepEqual(getBookCode('https://openlibrary.org/isbn/9781569319017', 'QR_CODE'), expected);
  assert.deepEqual(getBookCode('https://example.com/?isbn=9781569319017&tracking=abc', 'QR_CODE'), expected);
});

test('ignores QR content without a book identifier', () => {
  assert.equal(getBookCode('https://example.com/?ref=12345678', 'QR_CODE'), null);
  assert.equal(getBookCode('https://example.com/', 'QR_CODE'), null);
});

test('keeps an EAN ISBN and normalizes a zero-padded UPC', () => {
  assert.deepEqual(getBookCode('9781569319017', 'EAN_13'), { value: '9781569319017', isbnOnly: true });
  assert.deepEqual(getBookCode('0759606096233', 'EAN_13'), { value: '759606096233', isbnOnly: false });
});
