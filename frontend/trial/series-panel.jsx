import React from 'react';
import { seriesProgress } from './series.js';

export function SeriesEditor({ series, onChange, disabled }) {
  const value = series || { name: '', unit: 'volume', labels: [], expected: [] };
  const changeList = (field, text) => onChange({ ...value, [field]: text.split('\n') });

  return <fieldset className="series-editor" disabled={disabled}>
    <legend>Series coverage</legend>
    <label>Series name
      <input value={value.name} maxLength={200} onChange={event => onChange({ ...value, name: event.target.value })} />
    </label>
    <label>Track by
      <select value={value.unit} onChange={event => onChange({ ...value, unit: event.target.value })}>
        <option value="volume">Volume</option>
        <option value="issue">Issue</option>
      </select>
    </label>
    <label>Included {value.unit}s
      <textarea rows={2} value={value.labels.join('\n')} onChange={event => changeList('labels', event.target.value)} />
    </label>
    <label>Expected {value.unit}s (optional)
      <textarea rows={2} value={value.expected.join('\n')} onChange={event => changeList('expected', event.target.value)} />
    </label>
    <p className="status">Enter one label per line. Leave included {value.unit}s blank if you’re unsure what this edition contains.</p>
  </fieldset>;
}

function showLabels(labels, unit) {
  return labels.map(label => unit === 'issue' && /^\d/.test(label) ? `#${label}` : label).join(', ');
}

export default function SeriesPanel({ copies, onOpenCopy }) {
  const groups = seriesProgress(copies);
  return <details className="series-panel">
    <summary>Series completion</summary>
    <div className="series-content">
      {groups.length === 0 && <p className="status">Add series coverage to your books to track missing volumes or issues.</p>}
      {groups.map(({ key, name, unit, owned, missing, basis, editions }) => <section className="series-group" key={key}>
        <h3>{name}</h3>
        <p><strong>{owned.length} {owned.length === 1 ? unit : `${unit}s`} owned</strong>{owned.length > 0 && <> · {showLabels(owned, unit)}</>}</p>
        <p className="status">
          {missing.length > 0 ? <><strong>{basis === 'expected' ? 'Missing' : 'Gaps in the known run'}</strong> · {showLabels(missing, unit)}</>
            : basis === 'expected' ? `All expected ${unit}s owned.`
              : basis === 'numbered' ? 'No gaps in the known run.'
                : `Add expected ${unit}s to check for gaps.`}
        </p>
        <ul className="series-editions" aria-label={`Owned editions of ${name}`}>
          {editions.map(({ copy, labels }) => <li key={copy.id}>
            <button type="button" onClick={() => onOpenCopy(copy.id)}>{copy.title}</button>
            <span className="status">{labels.length ? `Covers ${labels.length === 1 ? unit : `${unit}s`} ${showLabels(labels, unit)}` : 'Contents unknown'}</span>
          </li>)}
        </ul>
      </section>)}
    </div>
  </details>;
}
