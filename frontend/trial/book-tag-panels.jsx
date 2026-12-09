import React, { useState } from 'react';
import { addCharacterNames, displayTagGroups, otherCreators, summarizeFavorites, tagFieldsFrom, tagGroups, tagKey, tagsForCopy, tagsFromFields } from './book-tags.js';

export function BookTagFields({ fields, onChange, disabled, characterSuggestions = [], seriesCast = false }) {
  const present = new Set(fields.characters.split('\n').map(tagKey));
  const suggestions = characterSuggestions.filter(name => !present.has(tagKey(name)));

  return <div className="tag-fields">
    <p className="status">One tag per line.</p>
    {tagGroups.map(([group, label]) => <React.Fragment key={group}>
      <label>{group === 'creators' ? 'Other creators' : label}
        <textarea name={group} rows={2} value={fields[group]} disabled={disabled}
          onChange={event => onChange({ ...fields, [group]: event.target.value })} />
      </label>
      {group === 'characters' && seriesCast && <p className="status">Kitsu lists characters for the full manga series.</p>}
      {group === 'characters' && suggestions.length > 0 && <label>Add from catalog characters
        <select value="" disabled={disabled} onChange={event =>
          onChange({ ...fields, characters: addCharacterNames(fields.characters, [event.target.value]) })}>
          <option value="" disabled>Choose a character</option>
          {suggestions.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>}
    </React.Fragment>)}
  </div>;
}

function TagGroups({ tags, withCounts = false, showEmptyCharacters = false }) {
  return displayTagGroups.map(([group, label]) => {
    const values = tags?.[group];
    if (!values?.length) {
      return showEmptyCharacters && group === 'characters'
        ? <div className="tag-group" key={group}><p>{label}</p><p className="status">None added</p></div>
        : null;
    }
    return <div className="tag-group" key={group}>
      <p>{label}</p>
      <ul className="tag-list" aria-label={label}>
        {values.map(value => withCounts
          ? <li key={value.name}>{value.name} <span>{value.count} {value.count === 1 ? 'book' : 'books'}</span></li>
          : <li key={value}>{value}</li>)}
      </ul>
    </div>;
  });
}

export function SavedBookTags({ copy, onSave, onLookupCast }) {
  const current = tagFieldsFrom(copy.tags);
  const [fields, setFields] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [cast, setCast] = useState(null);
  const [findingCast, setFindingCast] = useState(false);
  const hasTags = tagGroups.some(([group]) => current[group]);
  const changed = fields && tagGroups.some(([group]) => fields[group] !== current[group]);

  async function save(event) {
    event.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(copy.id, tagsFromFields(fields));
      setFields(null);
      setFeedback({ message: 'Tags saved.' });
    } catch (failure) {
      setFeedback({ message: failure.message, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function findCast() {
    if (findingCast) return;
    setFindingCast(true);
    setFeedback(null);
    try {
      const result = await onLookupCast(copy.id);
      setCast(result);
      if (!result.characters.length && !result.suggestions.length) {
        setFeedback({ message: 'No catalog cast found. You can enter names above.' });
      }
    } catch (failure) {
      setFeedback({ message: failure.message, error: true });
    } finally {
      setFindingCast(false);
    }
  }

  const castText = fields && addCharacterNames(fields.characters, cast?.characters || []);

  return <section className="saved-tags" aria-label="Book tags">
    <TagGroups tags={{ ...tagsForCopy(copy), creators: otherCreators(copy.tags || {}) }} showEmptyCharacters />
    {fields === null ? <button type="button" onClick={() => {
      setFields(current);
      setFeedback(null);
    }}>{hasTags ? 'Edit tags' : 'Add tags'}</button> : <form className="tag-form" onSubmit={save}>
      <BookTagFields fields={fields} onChange={setFields} disabled={saving}
        characterSuggestions={[...new Set([...(cast?.characters || []), ...(cast?.suggestions || [])])]}
        seriesCast={cast?.series_cast} />
      <div className="tag-actions">
        <button type="button" disabled={saving || findingCast} onClick={findCast}>
          {findingCast ? 'Finding cast…' : 'Find cast'}
        </button>
        {!!cast?.characters.length && castText !== fields.characters &&
          <button type="button" disabled={saving}
            onClick={() => setFields({ ...fields, characters: castText })}>Add recurring cast</button>}
      </div>
      <div className="tag-actions">
        <button className="primary" disabled={saving || !changed}>{saving ? 'Saving…' : 'Save tags'}</button>
        <button type="button" disabled={saving} onClick={() => { setFields(null); setFeedback(null); }}>Cancel</button>
      </div>
    </form>}
    {feedback && <p className="status" role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
  </section>;
}

export function WhatILike({ copies }) {
  const tags = summarizeFavorites(copies);
  const hasFavorites = displayTagGroups.some(([group]) => tags[group].length);
  return <details className="taste-summary">
    <summary>What I Like</summary>
    <div className="taste-content">
      {hasFavorites ? <>
        <p className="status">Most common tags in books you rated 4 or 5 stars.</p>
        <TagGroups tags={tags} withCounts />
      </> : <p className="status">Tag the books you rate 4 or 5 stars to see what you like most.</p>}
    </div>
  </details>;
}
