import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { Cover } from './UI.jsx';
import { progressOf } from '../readingProgress.js';

const EDGE_TOLERANCE = 1;

export default function HomeBookCarousel({ books, openBook, label, showProgress = false }) {
  const id = useId();
  const viewport = useRef(null);
  const previousArrow = useRef(null);
  const nextArrow = useRef(null);
  const focusAfterMove = useRef(null);
  const scrollTarget = useRef(null);
  const [{ atStart, atEnd }, setEdges] = useState({ atStart: true, atEnd: true });

  const syncEdges = useCallback(element => {
    const left = element.scrollLeft;
    const limit = element.scrollWidth - element.clientWidth;
    if (scrollTarget.current !== null && Math.abs(left - scrollTarget.current) <= EDGE_TOLERANCE) scrollTarget.current = null;
    const atStart = left <= EDGE_TOLERANCE;
    const atEnd = limit - left <= EDGE_TOLERANCE;
    setEdges(previous => previous.atStart === atStart && previous.atEnd === atEnd ? previous : { atStart, atEnd });
  }, []);

  useLayoutEffect(() => {
    const element = viewport.current;
    function onResize() {
      scrollTarget.current = null;
      syncEdges(element);
    }
    onResize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(onResize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [books.length, syncEdges]);

  useLayoutEffect(() => {
    if (!focusAfterMove.current?.current || (!atStart && !atEnd)) return;
    focusAfterMove.current.current.focus({ preventScroll: true });
    focusAfterMove.current = null;
  }, [atStart, atEnd]);

  function move(direction, event) {
    const element = viewport.current;
    const [first, second] = element.firstElementChild.children;
    if (!second) return;
    const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    if (step <= 0) return;
    const columns = Number(getComputedStyle(element).getPropertyValue('--home-book-columns')) || 2;
    const last = books.length - columns;
    const current = Math.round((scrollTarget.current ?? element.scrollLeft) / step);
    // The last window can overlap the previous one so its final slot is always filled.
    const requested = direction < 0 && current === last
      ? Math.floor((last - 1) / columns) * columns : current + direction * columns;
    const index = Math.max(0, Math.min(last, requested));
    const offset = index === last ? element.scrollWidth - element.clientWidth : index * step;
    focusAfterMove.current = null;
    if (event.currentTarget.matches(':focus-visible')) {
      if (index === 0) focusAfterMove.current = nextArrow;
      else if (index === last) focusAfterMove.current = previousArrow;
    }
    scrollTarget.current = offset;
    element.scrollTo({ left: offset });
  }

  function clearScrollTarget() {
    scrollTarget.current = null;
    focusAfterMove.current = null;
  }

  return <div className="home-book-carousel" role="group" aria-label={label}>
    {!atStart && <button type="button" className="home-book-arrow home-book-prev" ref={previousArrow}
      aria-label={`${label} 이전 목록`} onClick={event => move(-1, event)} />}
    <div className="home-book-viewport" ref={viewport} onScroll={event => syncEdges(event.currentTarget)}
      onPointerDown={clearScrollTarget} onWheel={clearScrollTarget}>
      <ul className="home-book-track">
        {books.map((book, index) => {
          const progress = showProgress ? progressOf(book) : null;
          const progressId = progress?.current != null ? `${id}-progress-${index}` : undefined;
          return <li className="home-book-card" key={book.isbn13 || book.bookId}>
            <button type="button" className="home-book-open" aria-label={book.title} aria-describedby={progressId}
              onClick={() => openBook?.(book)}>
              <span className="home-book-art">
                <Cover src={book.cover} title={book.title} className="home-book-cover" />
                {progressId && <span className="home-book-progress" aria-hidden="true">
                  <span>{progress.current}쪽</span>
                  {progress.percent !== null && <>
                    <span className="home-book-progress-track">
                      <span style={{ width: `${progress.percent}%` }} />
                    </span>
                    <span>{progress.percent}%</span>
                  </>}
                </span>}
              </span>
              <span className="home-book-title">{book.title}</span>
            </button>
            {progressId && <span className="sr-only" id={progressId}>
              읽은 페이지 {progress.current}쪽{progress.percent !== null && `, 진행률 ${progress.percent}%`}
            </span>}
            {book.author && <span className="home-book-author">{book.author}</span>}
          </li>;
        })}
      </ul>
    </div>
    {!atEnd && <button type="button" className="home-book-arrow home-book-next" ref={nextArrow}
      aria-label={`${label} 다음 목록`} onClick={event => move(1, event)} />}
  </div>;
}
