import React, { useMemo, useState } from 'react';
import { readingCounts, readingOptions, readingStatus, readingSuggestions } from './reading.js';

export function ReadingProgress({ copy, onSave }) {
  const [draft, setDraft] = useState(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const saved = { status: readingStatus(copy), progress: copy.reading?.progress || '' };
  const current = draft || saved;
  const progress = current.progress.trim();
  const changed = saved.status !== current.status || saved.progress !== progress;

  function edit(update) {
    setDraft({ ...current, ...update });
    setFeedback(null);
  }

  async function save(event) {
    event.preventDefault();
    if (pending || !changed) return;
    setPending(true);
    setFeedback(null);
    try {
      await onSave(copy.id, { status: current.status, progress });
      setDraft(null);
      setFeedback({ message: 'Reading progress saved.' });
    } catch (failure) {
      setFeedback({ message: failure?.message || 'Reading progress could not be saved.', error: true });
    } finally {
      setPending(false);
    }
  }

  return <form className="reading-progress" aria-label="Reading progress" onSubmit={save}>
    <h3>Reading progress</h3>
    <label>Reading status
      <select value={current.status} disabled={pending} onChange={event => edit({ status: event.target.value })}>
        {readingOptions.map(([status, label]) => <option key={status} value={status}>{label}</option>)}
      </select>
    </label>
    <label>Page or chapter (optional)
      <input type="text" maxLength={80} value={current.progress} disabled={pending}
        onChange={event => edit({ progress: event.target.value })} />
    </label>
    <button type="submit" className="primary" disabled={pending || !changed}>
      {pending ? 'Saving…' : 'Save reading progress'}
    </button>
    {feedback && <p className="status" role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
  </form>;
}

export function ReadingFilters({ value, onChange, copies }) {
  const counts = readingCounts(copies);
  return <div className="reading-filters" role="group" aria-label="Filter by reading status">
    {[['', 'All'], ...readingOptions].map(([status, label]) => <button type="button" key={status}
      aria-pressed={value === status} onClick={() => onChange(status)}>
      {label} <span>{status ? counts[status] : copies.length}</span>
    </button>)}
  </div>;
}

export function NextRead({ copies, onSelect }) {
  const suggestions = useMemo(() => readingSuggestions(copies), [copies]);
  return <details className="next-read">
    <summary>Next read</summary>
    {suggestions.length ? <ul className="next-read-list">
      {suggestions.map(({ copy, reason }) => {
        const release = [copy.volume, copy.edition, copy.variant].filter(Boolean).join(' · ');
        return <li key={copy.id}>
          <button type="button" onClick={() => onSelect(copy.id)}>
            {copy.title}{release && <span className="next-read-label"> · {release}</span>}
          </button>
          <p>{reason}</p>
        </li>;
      })}
    </ul> : <p>There are no unread suggestions for your shelf right now.</p>}
  </details>;
}
