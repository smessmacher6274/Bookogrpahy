import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import BookScanner from './book-scanner.jsx';
import Bookstore from './bookstore.jsx';
import { normalizeBookstoreCode } from './bookstore.js';
import { BookTagFields, WhatILike } from './book-tag-panels.jsx';
import { tagFieldsFrom, tagsFromFields } from './book-tags.js';
import { catalogNames } from './collection-filters.js';
import CollectionShelf from './collection-shelf.jsx';
import Cover from './cover.jsx';
import { NextRead } from './reading.jsx';
import SeriesPanel, { SeriesEditor } from './series-panel.jsx';
import { seriesInfo } from './series.js';
import './style.css';

async function api(path, options) {
  const response = await fetch('/api/' + path, options);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const detail = error?.detail;
    const message = Array.isArray(detail) ? detail[0]?.msg?.replace(/^Value error, /, '') : detail;
    throw new Error(typeof message === 'string' ? message : 'Request failed. Please try again.');
  }
  return response.status === 204 ? null : response.json();
}

function writeJson(path, method, body) {
  return api(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

async function searchBookstoreMetadata(code) {
  const result = await api('metadata/search?' + new URLSearchParams({ q: code }));
  const listed = result.matches || [];
  const issue = code.length > 13 && result.barcode && listed.find(match => match.provider === 'metron');
  if (!issue || listed.some(match => normalizeBookstoreCode(match.upc) === code)) return result;
  try {
    const editions = await api('metadata/metron/' + encodeURIComponent(issue.source_id) + '?' +
      new URLSearchParams({ upc: code }));
    return { ...result, matches: [...editions, ...listed.filter(match => match !== issue)] };
  } catch {
    return result;
  }
}

function editionName(match) {
  return match.edition.split(' · ')
    .filter(part => part !== match.source_id && part !== match.isbn)
    .join(' · ') || match.format || '';
}

function makeDraft(match, fallback = {}) {
  return {
    title: match.display_title || match.title,
    volume: match.label,
    edition: editionName(match),
    printing: '',
    date: match.published,
    isbn: match.isbn,
    upc: match.upc || '',
    publisher: match.publisher,
    variant: match.variant,
    cover: match.cover,
    source: { provider: match.provider, source_id: match.source_id },
    tags: tagFieldsFrom(match.tags, fallback.tags),
    characterSuggestions: [...new Set([...(match.character_suggestions || []), ...(fallback.character_suggestions || [])])],
    seriesCast: Boolean(match.series_cast),
    series: seriesInfo({ ...match, source: { provider: match.provider, source_id: match.source_id } }),
  };
}

const editableFields = [
  ['title', 'Title', 200],
  ['volume', 'Issue or volume', 80],
  ['edition', 'Edition', 100],
  ['printing', 'Printing', 100],
  ['date', 'Publication date', 80],
  ['isbn', 'ISBN', 20],
  ['upc', 'Comic UPC', 20],
  ['publisher', 'Publisher', 200],
  ['variant', 'Cover variant', 100],
];

function AddCopy({ onSave, onCancel }) {
  const [searchMode, setSearchMode] = useState('title');
  const [query, setQuery] = useState('');
  const [submittedIsbn, setSubmittedIsbn] = useState(null);
  const [result, setResult] = useState(null);
  const [searching, setSearching] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);

  const isbnMode = searchMode === 'isbn';
  const searchTerm = isbnMode ? submittedIsbn?.value : query;

  useEffect(() => {
    const term = searchTerm?.trim() || '';
    if (!searching || scanning || term.length < 3) return;
    const code = term.replace(/[\s-]/g, '');
    if (!isbnMode && /^\d+[xX]?$/.test(code) && !/^(?:\d{8}|\d{9}[\dXx]|\d{12,13}|\d{17,18})$/.test(code)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ q: term });
        if (!isbnMode) params.set('suggest', 'true');
        else if (submittedIsbn.isbnOnly !== false) params.set('isbn_only', 'true');
        const data = await api('metadata/search?' + params, { signal: controller.signal });
        if (!controller.signal.aborted) setResult(data);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, isbnMode ? 0 : 750);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchTerm, submittedIsbn, searching, scanning, isbnMode]);

  function clearLookup() {
    setResult(null);
    setLoading(false);
    setError('');
  }

  function changeMode(mode) {
    if (mode === searchMode) return;
    setSearchMode(mode);
    setSubmittedIsbn(null);
    setQuery('');
    clearLookup();
  }

  function searchIsbn(event) {
    event.preventDefault();
    clearLookup();
    setSubmittedIsbn({ value: query, isbnOnly: submittedIsbn?.isbnOnly !== false });
  }

  const handleScan = useCallback(code => {
    setScanning(false);
    setSearchMode('isbn');
    setQuery(code.value);
    setSubmittedIsbn(code);
    setResult(null);
    setLoading(false);
    setError('');
  }, []);

  async function chooseMatch(match) {
    setBusy(true);
    setError('');
    try {
      let selected = match;
      if (match.provider === 'metron' || match.is_manga || !match.isbn) {
        const id = encodeURIComponent(match.source_id);
        const suffix = new URLSearchParams({ upc: result.barcode, cast: 'true' });
        const records = await api('metadata/' + match.provider + '/' + id + '?' + suffix);
        selected = records[0] || match;
      }
      setDraft(makeDraft(selected, match));
      setDetailsOpen(false);
      setSearching(false);
    } catch (failure) {
      setDraft(makeDraft(match));
      setDetailsOpen(false);
      setSearching(false);
      setError('Some edition details could not be loaded. Check the suggested values before saving.');
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (busy || !draft.title.trim()) return;
    setBusy(true);
    setError('');
    try {
      const { characterSuggestions, seriesCast, ...copy } = draft;
      const saved = await writeJson('trial/copies', 'POST', {
        ...copy, series: seriesInfo({ series: copy.series }), tags: tagsFromFields(copy.tags),
      });
      onSave(saved);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function edit(event) {
    const { name, value } = event.target;
    setDraft(current => ({ ...current, [name]: value }));
  }

  return <section className="panel" aria-labelledby="add-heading">
    <div className="row header">
      <h2 id="add-heading">Add copy</h2>
      <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
    {scanning ? <BookScanner onDetected={handleScan} onClose={() => setScanning(false)} /> : searching ? <>
      <div className="lookup-modes" role="group" aria-label="Find a copy">
        <button type="button" aria-pressed={!isbnMode} disabled={busy} onClick={() => changeMode('title')}>By title</button>
        <button type="button" aria-pressed={isbnMode} disabled={busy} onClick={() => changeMode('isbn')}>By ISBN</button>
      </div>
      <form className="lookup" onSubmit={event => isbnMode ? searchIsbn(event) : event.preventDefault()}>
        <label>{isbnMode ? (submittedIsbn?.isbnOnly === false ? 'Scanned comic barcode' : 'ISBN-10 or ISBN-13') : 'Search by title'}
          <input type="search" autoComplete="off" autoCapitalize="off" spellCheck={false}
            value={query} placeholder={isbnMode ? 'e.g. 9781569319017' : 'e.g. One Piece'}
            maxLength={isbnMode ? 32 : 180} disabled={busy}
            onChange={event => {
              setQuery(event.target.value);
              setSubmittedIsbn(null);
              clearLookup();
            }} />
        </label>
        {isbnMode && <button className="primary" disabled={busy || loading || query.trim().length < 3}>
          {submittedIsbn?.isbnOnly === false ? 'Find barcode' : 'Find ISBN'}
        </button>}
      </form>
      <button type="button" className="scan-button" disabled={busy} onClick={() => {
        setSubmittedIsbn(null);
        clearLookup();
        setScanning(true);
      }}>Scan barcode or QR code</button>
      {result?.matches.length > 0 && <ul className="matches" aria-label="Catalog matches">
        {result.matches.map(match => <li key={match.provider + '/' + match.source_id}>
          <button type="button" disabled={busy} onClick={() => chooseMatch(match)}>
            <Cover src={match.cover} title={match.display_title || match.title} />
            <span><strong>{match.display_title || match.title}</strong>
              <small>{[editionName(match), catalogNames[match.provider]].filter(Boolean).join(' · ')}</small>
            </span>
          </button>
        </li>)}
      </ul>}
      <div className="status" aria-live="polite">
        {loading && <p>Finding matches…</p>}
        {busy && <p>Loading copy details…</p>}
        {result && !result.matches.length && <p>{isbnMode ? 'No edition found for that code.' : 'No matches. Try a different title.'}</p>}
        {result?.warnings.map(warning => <p key={warning}>{warning}</p>)}
      </div>
      {draft && <button type="button" disabled={busy} onClick={() => { setSearching(false); setError(''); }}>
        Back to copy
      </button>}
    </> : <form onSubmit={save}>
      <article className="book">
        <Cover key={draft.cover} src={draft.cover} title={draft.title} />
        <div><h3>{draft.title || 'Untitled copy'}</h3>{draft.edition && <p>{draft.edition}</p>}</div>
      </article>
      <details open={detailsOpen} onToggle={event => setDetailsOpen(event.currentTarget.open)}>
        <summary>More details</summary>
        <div className="fields">
          {editableFields.map(([name, label, length]) => <label key={name}
            className={name === 'title' || name === 'isbn' ? 'wide' : undefined}>
            {label}<input name={name} value={draft[name]} onChange={edit} maxLength={length} disabled={busy} />
          </label>)}
          <div className="wide">
            <SeriesEditor series={draft.series} disabled={busy}
              onChange={series => setDraft(current => ({ ...current, series }))} />
          </div>
          <div className="wide">
            <BookTagFields fields={draft.tags} characterSuggestions={draft.characterSuggestions}
              seriesCast={draft.seriesCast} disabled={busy} onChange={tags =>
              setDraft(current => ({ ...current, tags }))} />
          </div>
        </div>
      </details>
      <button className="primary save" disabled={busy || !draft.title.trim()}>
        {busy ? 'Saving…' : 'Save copy'}
      </button>
      <button type="button" className="change" disabled={busy} onClick={() => {
        clearLookup();
        setSubmittedIsbn(null);
        setSearching(true);
      }}>Change match</button>
    </form>}
    {error && <p className="status" role="alert">{error}</p>}
  </section>;
}

function App() {
  const [view, setView] = useState('shelf');
  const [copies, setCopies] = useState([]);
  const [wishlist, setWishlist] = useState([]);
  const [wishlistError, setWishlistError] = useState('');
  const [wishlistLoading, setWishlistLoading] = useState(true);
  const [focusRequest, setFocusRequest] = useState(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    api('trial/copies').then(setCopies).catch(error => setStatus(error.message));
    api('trial/wishlist').then(setWishlist).catch(error => setWishlistError(error.message))
      .finally(() => setWishlistLoading(false));
  }, []);

  async function saveCopyField(id, field, value) {
    const saved = await writeJson('trial/copies/' + id + '/' + field, 'PUT', value);
    setCopies(current => current.map(copy => copy.id === saved.id ? { ...copy, [field]: saved[field] } : copy));
  }

  async function saveReading(id, reading) {
    const update = await writeJson('trial/copies/' + id + '/reading', 'PUT', reading);
    const affected = new Set(update.copy_ids);
    setCopies(current => current.map(copy => affected.has(copy.id) ? { ...copy, reading: update.reading } : copy));
  }

  async function addWish(entry) {
    const saved = await writeJson('trial/wishlist', 'POST', entry);
    setWishlist(current => [saved, ...current.filter(item => item.id !== saved.id)]);
    return saved;
  }

  async function removeWish(id) {
    await api('trial/wishlist/' + id, { method: 'DELETE' });
    setWishlist(current => current.filter(item => item.id !== id));
  }

  function openCopy(id) {
    setFocusRequest({ id });
    setView('shelf');
  }

  return <main>
    <header className="row header">
      <h1>Comics &amp; Manga</h1>
      {view === 'shelf' && <div className="shelf-actions">
        <button type="button" onClick={() => { setStatus(''); setView('bookstore'); }}>Bookstore</button>
        <button className="primary" type="button" onClick={() => { setStatus(''); setView('add'); }}>Add copy</button>
      </div>}
    </header>
    {view === 'add' ? <AddCopy onCancel={() => setView('shelf')} onSave={saved => {
      setCopies(current => [saved, ...current]);
      setFocusRequest(null);
      setView('shelf');
      setStatus('Saved ' + saved.title + '.');
    }} /> : view === 'bookstore' ? <Bookstore copies={copies} wishlist={wishlist}
      wishlistError={wishlistError} wishlistLoading={wishlistLoading}
      onAddWish={addWish} onRemoveWish={removeWish} onClose={() => setView('shelf')} onOpenCopy={openCopy}
      searchMetadata={searchBookstoreMetadata} /> : <>
      {status && <p role="status">{status}</p>}
      {copies.length > 0
        ? <CollectionShelf copies={copies} focusRequest={focusRequest} onSaveReading={saveReading}
          onSaveSeries={(id, series) => saveCopyField(id, 'series', series)}
          onSaveReview={(id, review) => saveCopyField(id, 'review', review)}
          onSaveTags={(id, tags) => saveCopyField(id, 'tags', tags)}
          onLookupCast={id => api('trial/copies/' + id + '/cast')} />
        : <p>Use Add copy to try the catalog lookup.</p>}
      <section className="shelf-tools" aria-label="Collection tools">
        <NextRead copies={copies} onSelect={openCopy} />
        <SeriesPanel copies={copies} onOpenCopy={openCopy} />
        <WhatILike copies={copies} />
      </section>
    </>}
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
