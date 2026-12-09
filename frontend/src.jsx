import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

async function request(path, method = 'GET', data, signal) {
  const response = await fetch('/api/' + path, {
    method,
    signal,
    headers: data ? { 'Content-Type': 'application/json' } : undefined,
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(typeof body.detail === 'string' ? body.detail : 'Request failed. Check your entries and try again.');
  }
  if (response.status !== 204) return response.json();
}

const providers = { metron: 'Metron', openlibrary: 'Open Library' };

function matchSource(match) {
  return match.source_url;
}

function MatchList({ matches, action, disabled, onSelect }) {
  return <ul className="metadata-results">
    {matches.map((match, index) => <li key={match.provider + '/' + match.source_id + '/' + index}>
      {match.cover && <img src={match.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <div>
        <strong>{match.display_title || match.title}</strong>
        <p>{[match.variant, match.format, match.edition, match.publisher, match.published, match.isbn || match.upc].filter(Boolean).join(' · ')}</p>
        <a href={matchSource(match)} target="_blank" rel="noreferrer">{providers[match.provider]}</a>
      </div>
      <button type="button" disabled={disabled} onClick={() => onSelect(match)}>{action}</button>
    </li>)}
  </ul>;
}

function CopyEditor({ busy, onSave, onCancel }) {
  const [fields, setFields] = useState({ title: '', label: '', kind: 'Comic', edition: '', variant: '', location: '' });
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [result, setResult] = useState(null);
  const [details, setDetails] = useState(null);
  const [selected, setSelected] = useState(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [suggesting, setSuggesting] = useState(false);

  useEffect(() => {
    const term = query.trim();
    const code = term.replace(/[\s-]/g, '');
    const ready = /^[0-9]+[xX]?$/.test(code)
      ? /^(?:[0-9]{8}|[0-9]{9}[0-9Xx]|[0-9]{12,13}|[0-9]{17,18})$/.test(code)
      : term.length >= 3;
    if (!ready) return;

    const controller = new AbortController();
    setSuggesting(true);
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: term, suggest: 'true' });
      if (scope) params.set('kind', scope);
      try {
        const matches = await request('metadata/search?' + params, 'GET', undefined, controller.signal);
        if (!controller.signal.aborted) setResult(matches);
      } catch (failure) {
        if (!controller.signal.aborted) setLookupError(failure.message);
      } finally {
        if (!controller.signal.aborted) setSuggesting(false);
      }
    }, 800);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, scope]);

  function clearSuggestions() {
    setResult(null);
    setDetails(null);
    setLookupError('');
    setSuggesting(false);
  }

  function applyMatch(match) {
    setSelected(match);
    setFields((current) => ({
      ...current,
      title: match.title,
      kind: scope || (match.provider === 'metron' ? 'Comic' : current.kind),
      label: match.label || current.label,
      edition: match.edition,
      variant: match.provider === 'metron' ? match.variant : current.variant,
    }));
    setQuery('');
    clearSuggestions();
  }

  async function chooseRecord(match) {
    if (document.activeElement?.id === 'catalog-lookup') document.activeElement.blur();
    if (match.provider === 'openlibrary' && match.isbn) {
      applyMatch(match);
      return;
    }
    setLookupError('');
    setLookupBusy(true);
    setDetails(null);
    try {
      const path = 'metadata/' + match.provider + '/' + encodeURIComponent(match.source_id);
      const options = await request(path + '?upc=' + encodeURIComponent(result.barcode));
      if (options.length === 1) applyMatch(options[0]);
      else setDetails(options);
    } catch (failure) {
      setLookupError(failure.message);
    } finally {
      setLookupBusy(false);
    }
  }

  function editField(event) {
    const { name, value } = event.target;
    setFields((current) => ({ ...current, [name]: value }));
  }

  function saveCopy(event) {
    event.preventDefault();
    const data = { ...fields };
    if (selected) {
      const { provider, source_id, isbn, upc, publisher, published } = selected;
      data.metadata = { provider, source_id, isbn, upc, publisher, published };
    }
    onSave(data);
  }

  const blocked = busy || lookupBusy;
  return <>
    <section className="metadata-search" aria-labelledby="autofill-heading">
      <div className="actions">
        <h3 id="autofill-heading">Autofill from a catalog</h3>
        <select aria-label="Search scope" disabled={blocked} value={scope} onChange={(event) => {
          setScope(event.target.value);
          clearSuggestions();
        }}>
          <option value="">All</option><option>Comic</option><option>Manga</option>
        </select>
      </div>
      <label htmlFor="catalog-lookup">Title, ISBN, or comic UPC</label>
      <input id="catalog-lookup" autoComplete="off" maxLength={180} type="search" disabled={blocked}
        value={query} onChange={(event) => {
          setQuery(event.target.value);
          clearSuggestions();
        }} placeholder="Start typing to see matches" />
      {details ? <>
        <div className="actions"><h3>Choose a cover</h3><button type="button" onClick={() => setDetails(null)}>Back to matches</button></div>
        <MatchList matches={details} action="Use cover" disabled={blocked} onSelect={applyMatch} />
      </> : result?.matches.length > 0 &&
        <ul className="suggestion-list" aria-label="Catalog matches">
          {result.matches.map((match) => <li key={match.provider + '/' + match.source_id}>
            <button type="button" disabled={blocked} onClick={() => chooseRecord(match)}>
              {match.cover && <img src={match.cover} alt="" loading="lazy" referrerPolicy="no-referrer" />}
              <span>
                <strong>{match.display_title || match.title}</strong>
                <small>{[match.format, match.edition === match.source_id ? '' : match.edition, providers[match.provider]].filter(Boolean).join(' · ')}</small>
              </span>
            </button>
          </li>)}
        </ul>}
      <div aria-live="polite">
        {suggesting && <p>Finding matches…</p>}
        {lookupBusy && <p>Loading edition details…</p>}
        {lookupError && <p role="alert" className="error">{lookupError}</p>}
        {result?.warnings.map((warning) => <p className="meta" key={warning}>{warning}</p>)}
        {result && !result.matches.length && <p>No matches available. You can enter your copy below.</p>}
      </div>
    </section>
    <form onSubmit={saveCopy} aria-labelledby="copy-details-heading">
      <h3 id="copy-details-heading">Copy details</h3>
      {!selected && <p className="meta">You can also enter the details manually.</p>}
      {selected && <div className="actions">
        <a href={matchSource(selected)} target="_blank" rel="noreferrer">Autofilled from {providers[selected.provider]}</a>
        <button type="button" disabled={busy} onClick={() => setSelected(null)}>Unlink source</button>
      </div>}
      <label>Series title<input required maxLength={200} name="title" value={fields.title} onChange={editField} /></label>
      <label>Media type<select name="kind" value={fields.kind} onChange={editField}><option>Comic</option><option>Manga</option></select></label>
      <label>Issue or volume<input required maxLength={80} name="label" value={fields.label} onChange={editField} /></label>
      <label>Edition<input maxLength={100} name="edition" value={fields.edition} onChange={editField} /></label>
      <label>Cover variant<input maxLength={100} name="variant" value={fields.variant} onChange={editField} /></label>
      <label>Shelf or box<input maxLength={100} name="location" value={fields.location} onChange={editField} /></label>
      <div className="actions"><button className="primary" disabled={blocked}>Save</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
    </form>
  </>;
}

function App() {
  const [copies, setCopies] = useState([]);
  const [tab, setTab] = useState('Collection');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [sort, setSort] = useState(false);
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    request('collection').then(setCopies).catch((failure) => setError(failure.message))
      .finally(() => setLoading(false));
  }, []);

  async function save(path, method, data, closeEditor = false) {
    setBusy(true);
    setError('');
    try {
      await request(path, method, data);
      if (closeEditor) setEditor(null);
      setCopies(await request('collection'));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const releases = [...new Map(copies.map((copy) => [copy.release_id, copy])).values()];
  const readCount = releases.filter((release) => release.is_read).length;
  const term = search.trim().toLowerCase();
  const visible = (tab === 'Collection' ? copies : releases)
    .filter((item) => tab === 'Collection' || item.is_read === (tab === 'Read'))
    .filter((item) => (!kind || item.kind === kind) &&
      [item.title, item.label, item.location, item.metadata?.isbn ?? '', item.metadata?.upc ?? ''].some((value) => value.toLowerCase().includes(term)))
    .sort((first, second) => sort ? (second.rating ?? 0) - (first.rating ?? 0) : 0);

  return <main>
    <header>
      <div><h1>Comics &amp; Manga</h1><p>{copies.length} owned copies · {releases.length} releases</p></div>
      <button className="primary" onClick={() => setEditor({ type: 'copy' })}>Add copy</button>
    </header>
    {editor?.type === 'copy' && <section className="editor copy-editor" aria-labelledby="copy-heading">
      <h2 id="copy-heading">Add an owned copy</h2>
      <CopyEditor busy={busy} onSave={(data) => save('copies', 'POST', data, true)} onCancel={() => setEditor(null)} />
    </section>}
    <nav aria-label="Collection views">
      {['Collection', 'Unread', 'Read'].map((name) =>
        <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)}>
          {name} {name === 'Read' ? readCount : name === 'Unread' ? releases.length - readCount : ''}
        </button>)}
    </nav>
    <section className="filters" aria-label="Filters">
      <input type="search" aria-label="Search owned copies" placeholder="Search owned copies" value={search} onChange={(event) => setSearch(event.target.value)} />
      <select aria-label="Media type" value={kind} onChange={(event) => setKind(event.target.value)}>
        <option value="">All formats</option><option>Comic</option><option>Manga</option>
      </select>
      <label className="checkbox"><input type="checkbox" checked={sort} onChange={(event) => setSort(event.target.checked)} /> Highest rated first</label>
    </section>
    {error && <p role="alert" className="error">{error}</p>}
    {loading ? <p>Loading collection…</p> : visible.length === 0 && <p>{copies.length ? 'No matching releases.' : 'Add your first comic or manga to begin.'}</p>}
    <section className="cards" aria-label={tab}>
      {visible.map((item) => <article key={item.id}>
        <p className="meta">{item.kind} · {item.label}{item.edition && ' · ' + item.edition}</p>
        <h2>{item.title}</h2>
        {tab === 'Collection' && (item.variant || item.location) && <p>{[item.variant, item.location].filter(Boolean).join(' · ')}</p>}
        {item.metadata && <p className="meta">
          {[item.metadata.publisher, item.metadata.published, item.metadata.isbn || item.metadata.upc].filter(Boolean).join(' · ')}{' '}
          <a href={item.metadata.source_url} target="_blank" rel="noreferrer">{providers[item.metadata.provider]}</a>
          {item.metadata.provider === 'metron' && <> · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a> · Catalog fields may be edited</>}
        </p>}
        <p>{item.is_read ? 'Read' : 'Unread'}{item.rating && ' · ' + item.rating + '/10'}</p>
        <div className="actions">
          <button disabled={busy} onClick={() => save('releases/' + item.release_id + '/reading', 'PUT', { is_read: !item.is_read })}>Mark {item.is_read ? 'unread' : 'read'}</button>
          <button onClick={() => setEditor({ type: 'review', item })}>{item.rating ? 'Edit review' : 'Review'}</button>
        </div>
      </article>)}
    </section>
    {editor?.type === 'review' && <section className="editor" aria-labelledby="editor-heading">
      <h2 id="editor-heading">Review {editor.item.title}</h2>
      <form key={editor.item.id} onSubmit={(event) => {
          event.preventDefault();
          const data = Object.fromEntries(new FormData(event.currentTarget));
          save('releases/' + editor.item.release_id + '/review', 'PUT', { ...data, rating: Number(data.rating) }, true);
        }}>
          <label>Rating (1–10)<input autoFocus required name="rating" type="number" min="1" max="10" step="1" defaultValue={editor.item.rating ?? ''} /></label>
          <label>Review notes<textarea name="notes" maxLength={10000} defaultValue={editor.item.review_notes ?? ''} rows={5} /></label>
          <div className="actions"><button className="primary" disabled={busy}>Save</button><button type="button" disabled={busy} onClick={() => setEditor(null)}>Cancel</button></div>
      </form>
    </section>}
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
