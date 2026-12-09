const ISBN = /^(?:[0-9]{9}[0-9X]|97[89][0-9]{10})$/;
const normalize = value => value.replace(/[\s-]/g, '').toUpperCase();

function qrIsbn(text) {
  const plain = normalize(text.replace(/^ISBN(?:-1[03])?\s*:?\s*/i, ''));
  if (ISBN.test(plain)) return plain;

  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    for (const [name, value] of url.searchParams) {
      if (/^isbn(?:-?1[03])?$/i.test(name) && ISBN.test(normalize(value))) {
        return normalize(value);
      }
    }
    const last = normalize(decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) || ''));
    return ISBN.test(last) ? last : null;
  } catch {
    return null;
  }
}

export function getBookCode(text, format) {
  if (format === 'QR_CODE') {
    const value = qrIsbn(text.trim());
    return value ? { value, isbnOnly: true } : null;
  }

  const code = normalize(text);
  if (ISBN.test(code)) return { value: code, isbnOnly: true };
  if (!/^(?:EAN_13|EAN_8|UPC_A|UPC_E)$/.test(format) || !/^(?:[0-9]{8}|[0-9]{12,13})$/.test(code)) return null;
  const value = code.length === 13 && code.startsWith('0') ? code.slice(1) : code;
  return { value, isbnOnly: false };
}
