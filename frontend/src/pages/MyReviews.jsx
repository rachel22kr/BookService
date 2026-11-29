import { Cover, Empty, Loading, Heading, formatDate, ReviewEditForm, ReviewOwnerActions } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { useReviewEditing } from '../useReviewEditing.js';
import ReviewReactions from '../components/ReviewReactions.jsx';
import { BulkSelectBar, SelectCheckbox, useBulkSelection } from '../components/BulkSelect.jsx';
import { dateParts, parseTimestamp, REVIEW_TIME_ZONE } from '../dates.js';
import { useEffect, useId, useRef, useState } from 'react';
import MemoHistory from './MemoHistory.jsx';

export default function MyReviews(props) {
  const { cache } = props;
  const [view, setView] = useState(cache?.view ?? 'reviews');

  function chooseView(nextView) {
    if (cache) cache.view = nextView;
    setView(nextView);
  }

  return <section className="history-page">
    <header className="history-heading">
      <Heading title="감상 기록">책 속에서 만난 생각을 다시 펼쳐보세요.</Heading>
      <div className="history-view-switch" role="group" aria-label="감상 기록 종류">
        <button type="button" aria-pressed={view === 'reviews'} onClick={() => chooseView('reviews')}>한줄평</button>
        <button type="button" aria-pressed={view === 'memos'} onClick={() => chooseView('memos')}>개인 메모</button>
      </div>
    </header>
    {view === 'memos' ? <MemoHistory {...props} /> : <ReviewHistory {...props} />}
  </section>;
}

function ReviewHistory({ api, revision, refresh, notify, openBook, cache }) {
  const [selectedBook, setSelectedBook] = useState(cache?.selectedBook ?? null);
  const [selectedMonth, setSelectedMonth] = useState(cache?.selectedMonth ?? null);
  const [editMode, setEditMode] = useState(false);
  const [bookListOpen, setBookListOpen] = useState(false);
  const bookListId = useId();
  const bookListToggle = useRef(null);
  useEffect(() => {
    if (cache) Object.assign(cache, { selectedBook, selectedMonth });
  }, [cache, selectedBook, selectedMonth]);
  const { data, loading, error, retry } = useResource(signal => api.mine(signal), [api, revision]);
  const editing = useReviewEditing({ api, notify, onChanged: () => refresh() });
  const entries = data.map(review => ({ review, timestamp: parseTimestamp(review.createdAt) })).sort((a, b) => {
    if (a.timestamp === null) return b.timestamp === null ? 0 : 1;
    if (b.timestamp === null) return -1;
    return b.timestamp - a.timestamp;
  });
  const books = new Map();
  const months = new Map();
  const activeBook = data.some(review => review.bookId === selectedBook) ? selectedBook : null;
  for (const entry of entries) {
    const { review, timestamp } = entry;
    const previous = books.get(review.bookId);
    books.set(review.bookId, { title: review.bookTitle, cover: review.cover, count: (previous?.count ?? 0) + 1 });
    if (activeBook !== null && review.bookId !== activeBook) continue;
    const date = timestamp === null ? null : dateParts(timestamp, REVIEW_TIME_ZONE);
    const month = date ? Number(date.year) * 12 + Number(date.month) - 1 : null;
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(entry);
  }
  const datedMonths = [...months.keys()].filter(month => month !== null);
  const latest = datedMonths[0];
  const earliest = datedMonths.at(-1);
  const month = latest === undefined ? null : Math.min(latest, Math.max(earliest, selectedMonth ?? latest));
  const monthLabel = month === null ? '' : `${Math.floor(month / 12)}년 ${month % 12 + 1}월`;

  // 지금 화면에 보이는 감상평(선택한 달 + 날짜 없음)만 전체 선택 대상
  const visibleReviews = [...(month !== null && months.has(month) ? months.get(month) : []), ...(months.get(null) ?? [])];
  const selection = useBulkSelection(editMode && !loading && !error ? visibleReviews.map(({ review }) => review.id) : []);

  function toggleEditMode() {
    selection.clear();
    editing.cancelEdit();
    setEditMode(mode => !mode);
  }

  function closeBookList() {
    setBookListOpen(false);
    bookListToggle.current?.focus();
  }

  function chooseBook(bookId) {
    if (bookListOpen) closeBookList();
    if (bookId === activeBook) return;
    setSelectedBook(bookId);
    setSelectedMonth(null);
    selection.clear();
    editing.cancelEdit();
  }

  function moveMonth(offset) {
    setSelectedMonth(month + offset);
    selection.clear();
    editing.cancelEdit();
  }

  function renderReviews(reviews) {
    return <div className="history-entries">{reviews.map(({ review, timestamp }) => <article className="my-review-card" key={review.id}>
      <Cover className="review-cover" src={review.cover} title={review.bookTitle} />
      {editMode && <SelectCheckbox selection={selection} id={review.id} label={`${review.bookTitle} ${review.page}p 감상평`} />}
      <div className="body">
        <div className="history-card-heading">
          <button className="book-name title-link" onClick={() => openBook?.({ bookId: review.bookId, bookTitle: review.bookTitle, cover: review.cover })}>
            {review.bookTitle} · {review.page}p{review.isPrivate && <span className="review-privacy">비공개</span>}
          </button>
          <div className="review-meta">{timestamp === null ? '날짜 정보 없음' : <time dateTime={new Date(timestamp).toISOString()}>
            {formatDate(review.createdAt, { timeZone: REVIEW_TIME_ZONE, includeYear: true })}
          </time>}</div>
        </div>
        {editing.editingId === review.id ? <ReviewEditForm review={review} editing={editing} /> : <>
          <div className="review-content">{review.content}</div>
          <div className="history-review-actions">
            {!review.isPrivate && <ReviewReactions review={review} />}
            {editMode && <ReviewOwnerActions review={review} editing={editing} />}
          </div>
        </>}
      </div>
    </article>)}</div>;
  }

  return <>
    {loading ? <Loading /> : error ? <Empty error onRetry={retry}>{error}</Empty> : !data.length ? <Empty>아직 작성한 감상평이 없어요.</Empty> :
      <div className="history-layout">
        <aside className="history-summary" aria-label="감상 기록 요약" onKeyDown={event => {
          if (event.key === 'Escape' && bookListOpen) closeBookList();
        }}>
          <button type="button" ref={bookListToggle} className="history-book-toggle"
            aria-expanded={bookListOpen} aria-controls={bookListId} onClick={() => setBookListOpen(open => !open)}>
            <span>{activeBook === null ? '책 선택 · 전체' : `책 선택 · ${books.get(activeBook).title}`}</span>
          </button>
          <div id={bookListId} className="history-book-options">
            <button type="button" className="history-total" aria-pressed={activeBook === null} onClick={() => chooseBook(null)}>전체 ({data.length})</button>
            <ul>{[...books].map(([id, book]) => <li key={id}>
              <button type="button" className="history-filter" aria-label={`${book.title} (${book.count})`} aria-pressed={activeBook === id} onClick={() => chooseBook(id)}>
                <Cover className="history-cover" src={book.cover} title={book.title} /><span>{book.title} ({book.count})</span>
              </button>
            </li>)}</ul>
          </div>
        </aside>
        <div className="history-timeline">
          {(visibleReviews.length > 0 || editMode) && <div className="history-toolbar">
            {editMode && <BulkSelectBar selection={selection} total={visibleReviews.length} actionLabel="삭제" doneLabel="삭제했어요."
              confirmTitle={count => `감상평 ${count}개를 삭제할까요?`} pendingLabel="삭제 중…"
              confirmMessage="삭제한 감상평은 되돌릴 수 없어요."
              remove={id => api.deleteReview(id)} notify={notify} refresh={refresh} />}
            <button type="button" className="list-edit-button" data-active={editMode}
              disabled={editing.busyId !== null} onClick={toggleEditMode}>
              {editMode ? '편집 완료' : '편집'}
            </button>
          </div>}
          {month !== null && <section className="history-month">
            <div className="history-month-nav" role="group" aria-label="감상 기록 월 이동">
              <button type="button" aria-label="이전 달" disabled={month === earliest} onClick={() => moveMonth(-1)}><span aria-hidden="true">‹</span></button>
              <h2 aria-live="polite">{monthLabel}</h2>
              <button type="button" aria-label="다음 달" disabled={month === latest} onClick={() => moveMonth(1)}><span aria-hidden="true">›</span></button>
            </div>
            {months.has(month) ? renderReviews(months.get(month)) : <Empty>이달에 작성한 감상평이 없어요.</Empty>}
          </section>}
          {months.has(null) && <section className="history-month history-undated">
            <h2>날짜 정보 없음</h2>
            {renderReviews(months.get(null))}
          </section>}
        </div>
      </div>}
  </>;
}
