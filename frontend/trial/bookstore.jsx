import React, { useCallback, useEffect, useRef, useState } from 'react';
import BookScanner from './book-scanner.jsx';
import { catalogMatchesForCode, findBookstoreMatches, normalizeBookstoreCode } from './bookstore.js';
import Cover from './cover.jsx';
import { seriesInfo, seriesOverlap } from './series.js';

function bookTitle(book) {
  return book.display_title || book.title;
}

function bookDetails(book) {
  return [book.volume || book.label, book.edition, book.variant].filter(Boolean).join(' · ');
}

function matchKey(match) {
  return [match.provider, match.source_id, match.upc, match.isbn, match.variant].join('/');
}

function OwnedMatches({ heading, books, onOpenCopy }) {
  if (!books.length) return null;
  return <section className="bookstore-owned">
    <h3>{heading}</h3>
    <ul className="matches">
      {books.map(book => <li key={book.id}>
        <button type="button" onClick={() => onOpenCopy(book.id)}>
          <Cover src={book.cover} title={bookTitle(book)} />
          <span><strong>{bookTitle(book)}</strong><small>{bookDetails(book)}</small></span>
        </button>
      </li>)}
    </ul>
  </section>;
}

export default function Bookstore({ copies, wishlist, onAddWish, onRemoveWish, searchMetadata, onClose, onOpenCopy,
  wishlistError = '', wishlistLoading = false }) {
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [chosenKey, setChosenKey] = useState('');
  const [scanning, setScanning] = useState(false);
  const [inputError, setInputError] = useState('');
  const [wishlistTitle, setWishlistTitle] = useState('');
  const [wishStatus, setWishStatus] = useState('');
  const [wishError, setWishError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  useEffect(() => {
    if (!checked) return undefined;
    let active = true;
    async function lookup() {
      try {
        const result = await searchMetadata(checked.code);
        if (active) setCatalog(result);
      } catch {
        if (active) setCatalog({ matches: [], warnings: [], failed: true });
      }
    }
    lookup();
    return () => { active = false; };
  }, [checked, searchMetadata]);

  const beginCheck = useCallback(value => {
    const code = normalizeBookstoreCode(value);
    setCatalog(null);
    setChosenKey('');
    setWishlistTitle('');
    setWishStatus('');
    setWishError('');
    setInputError(code ? '' : 'Enter an ISBN-10, ISBN-13, or UPC.');
    setChecked(code ? { code } : null);
  }, []);

  const handleScan = useCallback(({ value }) => {
    setScanning(false);
    setQuery(value);
    beginCheck(value);
  }, [beginCheck]);

  const matches = catalog?.matches || [];
  const code = checked?.code || '';
  const { candidates, preferred } = catalogMatchesForCode(code, matches);
  const selected = candidates.find(match => matchKey(match) === chosenKey) || preferred;
  const { exactCopies, baseCopies, exactWishes, baseWishes, ambiguousBase } =
    findBookstoreMatches(code, copies, wishlist, matches);
  const storyTargets = [selected, ...exactCopies, ...(!ambiguousBase ? exactWishes : [])].filter(Boolean);
  const otherCopies = copies.filter(copy => !exactCopies.includes(copy) &&
    storyTargets.some(target => seriesOverlap(target, copy)));
  const sharedBaseCopies = baseCopies.filter(copy => !otherCopies.includes(copy));
  const identifiedBook = selected || exactCopies[0] || exactWishes[0];
  const pending = checked && !catalog;

  async function changeWishlist(action, success) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setWishStatus('');
    setWishError('');
    try {
      await action();
      setWishStatus(success);
    } catch (error) {
      setWishError(error?.message || 'The wishlist could not be updated. Try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function addWish(event) {
    event.preventDefault();
    const title = (identifiedBook ? bookTitle(identifiedBook) : wishlistTitle).trim().slice(0, 200);
    if (!title || !code || exactWishes.length || wishlistLoading) return;
    const provider = selected?.provider || identifiedBook?.source?.provider;
    const sourceId = selected?.source_id || identifiedBook?.source?.source_id;
    const series = identifiedBook && seriesInfo(identifiedBook);
    const wish = { title, code, cover: identifiedBook?.cover || '' };
    if (provider && sourceId) wish.source = { provider, source_id: sourceId };
    if (series?.labels.length) wish.series = series;
    changeWishlist(() => onAddWish(wish), 'Added ' + title + ' to your wishlist.');
  }

  function removeWish(wish) {
    changeWishlist(() => onRemoveWish(wish.id), 'Removed ' + wish.title + ' from your wishlist.');
  }

  return <section className="panel bookstore" aria-labelledby="bookstore-heading">
    <div className="row header">
      <h2 id="bookstore-heading">Bookstore check</h2>
      <button type="button" disabled={busy} onClick={onClose}>Back to shelf</button>
    </div>
    {scanning ? <BookScanner onDetected={handleScan} onClose={() => setScanning(false)} /> : <>
      <form className="lookup" onSubmit={event => { event.preventDefault(); beginCheck(query); }}>
        <label>ISBN or UPC
          <input type="search" value={query} placeholder="e.g. 9781569319017" autoComplete="off" autoCapitalize="off"
            maxLength={512} spellCheck={false} disabled={busy} aria-invalid={Boolean(inputError)}
            aria-describedby={inputError ? 'bookstore-code-error' : undefined}
            onChange={event => {
              setQuery(event.target.value);
              setChecked(null);
              setInputError('');
            }} />
        </label>
        <button className="primary" disabled={busy || !query.trim()}>Check collection</button>
      </form>
      <button type="button" className="scan-button" disabled={busy} onClick={() => {
        setInputError('');
        setScanning(true);
      }}>Scan barcode or QR code</button>
    </>}
    {inputError && <p className="status" id="bookstore-code-error" role="alert">{inputError}</p>}
    {checked && !scanning && <section className="bookstore-result" aria-label="Check result">
      {identifiedBook && <article className="book">
        <Cover key={identifiedBook.cover} src={identifiedBook.cover} title={bookTitle(identifiedBook)} />
        <div><h3>{bookTitle(identifiedBook)}</h3><p>{bookDetails(identifiedBook) || code}</p></div>
      </article>}
      <div className="status" aria-live="polite">
        {pending && <p>Looking up the code…</p>}
        {!pending && catalog?.failed && <p>Catalog lookup failed. These results use saved barcodes and wishlist entries.</p>}
        {catalog?.warnings?.map(warning => <p key={warning}>{warning}</p>)}
        {!pending && !identifiedBook && !candidates.length && !catalog?.failed && <p>No catalog edition found for {code}.</p>}
        {ambiguousBase && <p>This comic barcode can cover multiple issues or covers. Enter the small five-digit barcode after it to check a specific edition.</p>}
        {!exactCopies.length && (storyTargets.length || !pending) && <p>{identifiedBook && !ambiguousBase
          ? 'No exact edition found in your collection.' : 'Exact ownership is unknown for this code.'}</p>}
        {exactWishes.length > 0 && <p>{ambiguousBase ? 'This base barcode is on your wishlist.' : 'On your wishlist.'}</p>}
        {baseWishes.length > 0 && <p>A wishlist entry shares this base barcode. The issue or cover may differ.</p>}
      </div>
      {candidates.length > 0 && !preferred && <section className="bookstore-matches">
        <h3>Choose a catalog edition</h3>
        <ul className="matches">
          {candidates.map(match => <li key={matchKey(match)}>
            <button type="button" disabled={busy} aria-pressed={chosenKey === matchKey(match)} onClick={() => setChosenKey(matchKey(match))}>
              <Cover src={match.cover} title={bookTitle(match)} />
              <span><strong>{bookTitle(match)}</strong>
                <small>{[bookDetails(match), match.upc].filter(Boolean).join(' · ')}</small>
              </span>
            </button>
          </li>)}
        </ul>
      </section>}
      <OwnedMatches heading={exactCopies.length === 1 ? 'Exact edition · 1 owned copy' : `Exact edition · ${exactCopies.length} owned copies`}
        books={exactCopies} onOpenCopy={onOpenCopy} />
      <OwnedMatches heading="Other owned editions with overlapping installments" books={otherCopies} onOpenCopy={onOpenCopy} />
      <OwnedMatches heading="Owned copies with a shared base barcode" books={sharedBaseCopies} onOpenCopy={onOpenCopy} />
      {exactWishes.length > 0 ? <div className="bookstore-actions">
        {exactWishes.map(wish => <button type="button" key={wish.id} disabled={busy} onClick={() => removeWish(wish)}>
          Remove from wishlist
        </button>)}
      </div> : (!pending || identifiedBook) && <form className="lookup bookstore-wish-form" onSubmit={addWish}>
        {!identifiedBook && <label>Wishlist title
          <input value={wishlistTitle} maxLength={200} autoComplete="off" disabled={busy}
            onChange={event => setWishlistTitle(event.target.value)} />
        </label>}
        <button type="submit" disabled={busy || wishlistLoading || (!identifiedBook && !wishlistTitle.trim())}>Add to wishlist</button>
      </form>}
    </section>}
    <section className="bookstore-wishlist" aria-labelledby="bookstore-wishlist-heading">
      <h3 id="bookstore-wishlist-heading">Wishlist</h3>
      {wishlistLoading && <p className="status" role="status">Loading wishlist…</p>}
      {wishlistError && <p className="status" role="alert">{wishlistError}</p>}
      {wishStatus && <p className="status" role="status">{wishStatus}</p>}
      {wishError && <p className="status" role="alert">{wishError}</p>}
      {wishlist.length > 0 ? <ul>
        {wishlist.map(wish => <li className="row" key={wish.id}>
          <span><strong>{wish.title}</strong><small>{wish.code}</small></span>
          <button type="button" disabled={busy} aria-label={'Remove ' + wish.title + ' from wishlist'}
            onClick={() => removeWish(wish)}>Remove</button>
        </li>)}
      </ul> : !wishlistLoading && !wishlistError && <p className="status">Your wishlist is empty.</p>}
    </section>
  </section>;
}
