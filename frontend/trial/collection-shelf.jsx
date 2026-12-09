import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { SavedBookTags } from './book-tag-panels.jsx';
import { collectTags } from './book-tags.js';
import Cover from './cover.jsx';
import CollectionFilterPanel from './collection-filter-panel.jsx';
import { filterCopies, metadataFields } from './collection-filters.js';
import { ReadingFilters, ReadingProgress } from './reading.jsx';
import { readingStatus } from './reading.js';
import { SeriesEditor } from './series-panel.jsx';
import { seriesInfo } from './series.js';
import { collectionIndex, nearestSlide, swipeDestination, wrapDestination } from './shelf-wrap.js';

const blankReview = { rating: null, description: '' };

function CopySeries({ copy, onSave }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const series = seriesInfo(copy);

  async function save(event) {
    event.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onSave(copy.id, seriesInfo({ series: draft }));
      setDraft(null);
      setFeedback({ message: 'Series information saved.' });
    } catch (failure) {
      setFeedback({ message: failure.message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return <details className="copy-series">
    <summary>Series and contents</summary>
    <form className="copy-series-form" onSubmit={save}>
      <SeriesEditor series={draft || series} disabled={saving} onChange={value => {
        setDraft(value);
        setFeedback(null);
      }} />
      <button className="primary" disabled={saving || !draft}>{saving ? 'Saving…' : 'Save series'}</button>
      {feedback && <p className="status" role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </form>
  </details>;
}

function CopyDetails({
  copy, draft, onEdit, onSave, onSaveTags, onLookupCast, onSaveReading, onSaveSeries, pending, feedback,
}) {
  const fields = metadataFields.filter(([key]) => copy[key]);
  const saved = copy.review || blankReview;
  const changed = draft.rating !== saved.rating || draft.description !== saved.description;
  return <section className="shelf-details panel" aria-label="Book details">
    <h2>{copy.title}</h2>
    {fields.length > 0 && <dl>
      {fields.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{copy[key]}</dd></div>)}
    </dl>}
    <ReadingProgress key={'reading-' + copy.id} copy={copy} onSave={onSaveReading} />
    <CopySeries key={'series-' + copy.id} copy={copy} onSave={onSaveSeries} />
    <SavedBookTags key={copy.id} copy={copy} onSave={onSaveTags} onLookupCast={onLookupCast} />
    <form className="copy-review" onSubmit={event => { event.preventDefault(); onSave(copy.id, draft); }}>
      <fieldset className="star-rating" disabled={pending}>
        <legend>Your rating</legend>
        <div className="stars">
          {[1, 2, 3, 4, 5].map(rating => <label key={rating} className="star">
            <input type="radio" name="rating" aria-label={rating + (rating === 1 ? ' star' : ' stars')}
              checked={draft.rating === rating} onChange={() => onEdit(copy.id, { ...draft, rating })} />
            <span aria-hidden="true">{rating <= draft.rating ? '★' : '☆'}</span>
          </label>)}
        </div>
      </fieldset>
      <label>Description<textarea rows={3} maxLength={10000} value={draft.description} disabled={pending}
        onChange={event => onEdit(copy.id, { ...draft, description: event.target.value })} /></label>
      <button className="primary" disabled={pending || !changed}>{pending ? 'Saving…' : 'Save review'}</button>
      {feedback && <p className="status" role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
    </form>
  </section>;
}

export default function CollectionShelf({
  copies, onSaveReview, onSaveTags, onLookupCast, onSaveReading, onSaveSeries, focusRequest,
}) {
  const track = useRef(null);
  const timer = useRef(null);
  const wrapTimer = useRef(null);
  const jumpOffset = useRef(null);
  const gesture = useRef(null);
  const selectedIndex = useRef(0);
  const handledFocus = useRef(null);
  const [index, setIndex] = useState(0);
  const [settled, setSettled] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [filters, setFilters] = useState({});
  const [readingFilter, setReadingFilter] = useState('');
  const visibleCopies = filterCopies(copies, filters)
    .filter(item => !readingFilter || readingStatus(item) === readingFilter);
  const visibleIds = visibleCopies.map(item => item.id).join(',');
  const copy = visibleCopies[index];
  const count = visibleCopies.length;
  const wraps = count > 1;

  const revealAfterPause = useCallback(selected => {
    selectedIndex.current = selected;
    setIndex(selected);
    setSettled(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!gesture.current) setSettled(true);
    }, 500);
  }, []);

  const rebaseWrap = useCallback(() => {
    clearTimeout(wrapTimer.current);
    const viewport = track.current;
    if (!viewport?.clientWidth) return;
    const destination = wrapDestination(
      viewport.scrollLeft, viewport.getBoundingClientRect().width, count, Boolean(gesture.current),
    );
    if (destination === null) return;
    // The outer slide shows the same cover as its destination.
    jumpOffset.current = destination;
    viewport.scrollLeft = destination;
  }, [count]);

  const settleAfterScroll = useCallback(() => {
    const viewport = track.current;
    if (!viewport?.clientWidth) return;
    if (jumpOffset.current !== null) {
      const expected = jumpOffset.current;
      jumpOffset.current = null;
      if (Math.abs(viewport.scrollLeft - expected) < 1) return;
    }
    const slide = nearestSlide(viewport.scrollLeft, viewport.getBoundingClientRect().width, count);
    revealAfterPause(collectionIndex(slide, count));
    clearTimeout(wrapTimer.current);

    if (!gesture.current && count > 1 && (slide === 0 || slide === count + 1)) {
      // Older browsers may not dispatch scrollend. Wait for movement to stop.
      wrapTimer.current = setTimeout(rebaseWrap, 150);
    }
  }, [count, rebaseWrap, revealAfterPause]);

  useLayoutEffect(() => {
    const viewport = track.current;
    if (!viewport) return;
    jumpOffset.current = null;
    gesture.current = null;
    viewport.scrollLeft = wraps ? viewport.getBoundingClientRect().width : 0;
    settleAfterScroll();

    function preventHorizontalScroll(event) {
      const start = gesture.current;
      const touch = event.touches[0];
      if (start?.kind !== 'touch' || event.touches.length !== 1 || touch.identifier !== start.id) return;
      if (!start.axis) {
        const horizontal = Math.abs(touch.clientX - start.x);
        const vertical = Math.abs(touch.clientY - start.y);
        if (Math.max(horizontal, vertical) < 8) return;
        start.axis = horizontal > vertical ? 'horizontal' : 'vertical';
      }
      if (start.axis === 'horizontal' && event.cancelable) event.preventDefault();
    }

    // React's delegated touchmove listener is passive. Claim horizontal drags here.
    if (wraps) viewport.addEventListener('touchmove', preventHorizontalScroll, { passive: false });
    return () => {
      if (wraps) viewport.removeEventListener('touchmove', preventHorizontalScroll);
      clearTimeout(timer.current);
      clearTimeout(wrapTimer.current);
    };
  }, [wraps, settleAfterScroll, visibleIds]);

  useLayoutEffect(() => {
    if (!focusRequest || handledFocus.current === focusRequest) return;
    const position = visibleCopies.findIndex(item => item.id === focusRequest.id);
    if (position < 0) {
      if (copies.some(item => item.id === focusRequest.id)) {
        setFilters({});
        setReadingFilter('');
      } else {
        handledFocus.current = focusRequest;
      }
      return;
    }
    const viewport = track.current;
    if (!viewport) return;
    handledFocus.current = focusRequest;
    clearTimeout(wrapTimer.current);
    jumpOffset.current = (position + Number(wraps)) * viewport.getBoundingClientRect().width;
    viewport.scrollLeft = jumpOffset.current;
    revealAfterPause(position);
    viewport.scrollIntoView({ block: 'start' });
  }, [copies, visibleCopies, focusRequest, wraps, revealAfterPause]);

  function beginSwipe(kind, id, point) {
    gesture.current = { kind, id, x: point.clientX, y: point.clientY };
    clearTimeout(wrapTimer.current);
  }

  function cancelSwipe() {
    gesture.current = null;
    rebaseWrap();
    if (!settled) revealAfterPause(selectedIndex.current);
  }

  function finishSwipe(viewport, point) {
    const start = gesture.current;
    const target = swipeDestination(
      selectedIndex.current, count, point.clientX - start.x, point.clientY - start.y,
    );
    if (target === null) {
      cancelSwipe();
      return;
    }
    gesture.current = null;
    // A swipe lands on a real slide, so the next swipe can start immediately.
    jumpOffset.current = (target + 1) * viewport.getBoundingClientRect().width;
    viewport.scrollLeft = jumpOffset.current;
    revealAfterPause(target);
  }

  function beginTouch(event) {
    if (!wraps) return;
    if (event.touches.length !== 1) {
      if (gesture.current?.kind === 'touch') cancelSwipe();
      return;
    }
    const touch = event.touches[0];
    beginSwipe('touch', touch.identifier, touch);
  }

  function finishTouch(event) {
    const start = gesture.current;
    if (start?.kind !== 'touch') return;
    const touch = Array.from(event.changedTouches).find(point => point.identifier === start.id);
    if (!touch) return;
    if (event.type === 'touchcancel' || start.axis === 'vertical') {
      cancelSwipe();
      return;
    }
    finishSwipe(event.currentTarget, touch);
  }

  function beginPointer(event) {
    if (!wraps || event.pointerType === 'touch' || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    beginSwipe('pointer', event.pointerId, event);
  }

  function finishPointer(event) {
    const start = gesture.current;
    if (start?.kind !== 'pointer' || start.id !== event.pointerId) return;
    if (event.type === 'pointerup') finishSwipe(event.currentTarget, event);
    else cancelSwipe();
  }

  function move(offset) {
    if (!wraps || !track.current?.clientWidth) return;
    const viewport = track.current;
    const width = viewport.getBoundingClientRect().width;
    const slide = nearestSlide(viewport.scrollLeft, width, count);
    const realSlide = collectionIndex(slide, count) + 1;
    if (slide !== realSlide) {
      clearTimeout(wrapTimer.current);
      viewport.scrollLeft = realSlide * width;
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    viewport.scrollTo({
      left: (realSlide + offset) * width,
      behavior: reduceMotion ? 'instant' : 'smooth',
    });
  }

  function editReview(id, draft) {
    setDrafts(current => ({ ...current, [id]: draft }));
    if (feedback?.id === id) setFeedback(null);
  }

  async function saveReview(id, review) {
    if (saving !== null) return;
    setSaving(id);
    setFeedback(null);
    try {
      await onSaveReview(id, review);
      setFeedback({ id, message: 'Review saved.' });
    } catch (failure) {
      setFeedback({ id, message: failure.message, error: true });
    } finally {
      setSaving(null);
    }
  }

  return <>
    <ReadingFilters copies={copies} value={readingFilter} onChange={setReadingFilter} />
    <CollectionFilterPanel filters={filters} onChange={setFilters} count={count} total={copies.length}
      tags={collectTags(copies)} />
    {!count && <p>No books match these filters.</p>}
    {count > 0 && <section className="shelf" aria-label="Saved copies">
      <div ref={track} className="shelf-track" tabIndex={0} aria-label="Swipeable book covers"
        onScroll={settleAfterScroll} onScrollEnd={rebaseWrap}
        onTouchStart={beginTouch} onTouchEnd={finishTouch} onTouchCancel={finishTouch}
        onPointerDown={beginPointer} onPointerUp={finishPointer}
        onPointerCancel={finishPointer} onLostPointerCapture={finishPointer}
        onKeyDown={event => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault();
            move(event.key === 'ArrowLeft' ? -1 : 1);
          }
        }}>
        {wraps && <div className="shelf-slide" aria-hidden="true">
          <Cover key={visibleCopies[count - 1].id} src={visibleCopies[count - 1].cover} title={visibleCopies[count - 1].title} />
        </div>}
        {visibleCopies.map((item, position) => <div key={item.id} className="shelf-slide" aria-hidden={position !== index}>
          <Cover src={item.cover} title={item.title} />
        </div>)}
        {wraps && <div className="shelf-slide" aria-hidden="true">
          <Cover key={visibleCopies[0].id} src={visibleCopies[0].cover} title={visibleCopies[0].title} />
        </div>}
      </div>
      {wraps && <div className="shelf-navigation">
        <button type="button" onClick={() => move(-1)}>Previous</button>
        <span>{index + 1} of {count}</span>
        <button type="button" onClick={() => move(1)}>Next</button>
      </div>}
    </section>}
    {settled && copy && <CopyDetails copy={copy} draft={drafts[copy.id] || copy.review || blankReview}
      onEdit={editReview} onSave={saveReview} onSaveTags={onSaveTags} onLookupCast={onLookupCast}
      onSaveReading={onSaveReading} onSaveSeries={onSaveSeries} pending={saving === copy.id}
      feedback={feedback?.id === copy.id ? feedback : null} />}
  </>;
}
