import React, { useId } from 'react';
import { tagGroups, tagKey } from './book-tags.js';
import { catalogNames, filterFields } from './collection-filters.js';

const roleFilterLabels = { authors: 'Author', artists: 'Artist', creators: 'Any creator role' };

export default function CollectionFilterPanel({ filters, onChange, count, total, tags }) {
  const publishersId = useId();
  const active = Object.values(filters).filter(value => value.trim()).length;
  const update = (key, value) => onChange({ ...filters, [key]: value });

  return <details className="collection-filters">
    <summary><span>Filters{active > 0 && ' (' + active + ')'}</span>
      <span className="filter-count" role="status">{count} of {total} books</span>
    </summary>
    <div className="filter-fields">
      <label className="wide">Search all metadata
        <input type="search" value={filters.query || ''} onChange={event => update('query', event.target.value)} />
      </label>
      <label>Rating
        <select value={filters.rating || ''} onChange={event => update('rating', event.target.value)}>
          <option value="">Any rating</option>
          <option value="unrated">Unrated</option>
          {[1, 2, 3, 4, 5].map(rating => <option key={rating} value={rating}>
            {rating} {rating === 1 ? 'star' : 'stars'}
          </option>)}
        </select>
      </label>
      <label>Catalog source
        <select value={filters.provider || ''} onChange={event => update('provider', event.target.value)}>
          <option value="">Any catalog</option>
          {Object.entries(catalogNames).map(([provider, name]) => <option key={provider} value={provider}>{name}</option>)}
        </select>
      </label>
      {tagGroups.map(([group, label]) => {
        const field = 'tag_' + group;
        const selected = filters[field] || '';
        return <label key={group}>{roleFilterLabels[group] || label}
          <select name={field} value={selected} onChange={event => update(field, event.target.value)}>
            <option value="">Any</option>
            {selected && !tags[group].some(tag => tagKey(tag.name) === selected) &&
              <option value={selected}>{selected}</option>}
            {tags[group].map(({ name }) => <option key={tagKey(name)} value={tagKey(name)}>{name}</option>)}
          </select>
        </label>;
      })}
      {filterFields.map(([key, label]) => <label key={key}>
        {label}<input type="search" value={filters[key] || ''} onChange={event => update(key, event.target.value)}
          list={key === 'publisher' ? publishersId : undefined} />
      </label>)}
      <datalist id={publishersId}>
        {tags.publishers.map(({ name }) => <option key={tagKey(name)} value={name} />)}
      </datalist>
      <button type="button" className="wide" disabled={!active} onClick={() => onChange({})}>Clear filters</button>
    </div>
  </details>;
}
