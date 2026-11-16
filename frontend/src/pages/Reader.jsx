import { useEffect, useId, useRef, useState } from 'react';
import {
  Cover, Empty, Loading, Field, Review, ReviewContentField, ReviewEditForm,
  ReviewOwnerActions, blurOnWheel, isReviewContentTooLong,
} from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { useReviewEditing } from '../useReviewEditing.js';
import ReviewReactions from '../components/ReviewReactions.jsx';
import SpoilerReview from '../components/SpoilerReview.jsx';
import { progressOf, statusOf, READING_STATUS_LABELS } from '../readingProgress.js';

export default function Reader({ api, userId, book, setBook, refresh, notify, back, backLabel = '← 책장으로' }) {
  const warningPreferenceKey = `bookmarked.skipSpoilerWarning.${userId}`;
  const [skipWarning, setSkipWarning] = useState(() => {
    try { return localStorage.getItem(warningPreferenceKey) === 'true'; }
    catch { return false; }
  });
  const [currentPage, setCurrentPage] = useState(String(book.currentPage));
  const [page, setPage] = useState('');
  const [content, setContent] = useState('');
  const tooLong = isReviewContentTooLong(content);
  const [busy, setBusy] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const statusMenuId = useId();
  const statusControl = useRef(null);
  const statusToggle = useRef(null);
  useEffect(() => {
    if (!statusOpen) return;
    function closeOutside(event) {
      if (!statusControl.current?.contains(event.target)) setStatusOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [statusOpen]);
  const [revision, setRevision] = useState(0);
  const reviews = useResource(signal => api.nearby(book, signal), [api, book.bookId, book.currentPage, revision]);
  const spoilers = useResource(signal => api.spoilerPreviews(book.bookId, signal), [api, book.bookId, book.currentPage, revision]);
  const editing = useReviewEditing({ api, notify, onChanged: () => { setRevision(value => value + 1); refresh(); } });
  const hiddenReviews = spoilers.data.filter(review => review.page > book.currentPage);
  function rememberSkipWarning() {
    setSkipWarning(true);
    try { localStorage.setItem(warningPreferenceKey, 'true'); }
    catch { /* Keep the preference for this screen if storage is unavailable. */ }
  }
  const renderReview = (review, hideSpoiler) => editing.editingId === review.id
    ? <ReviewEditForm key={review.id} review={review} editing={editing}>{hideSpoiler}</ReviewEditForm>
    : <Review key={review.id} review={review} actions={<>
      <ReviewReactions review={review} canReact={review.writerId !== userId} api={api} notify={notify} />
      {review.writerId === userId
        ? <ReviewOwnerActions review={review} editing={editing}>{hideSpoiler}</ReviewOwnerActions>
        : hideSpoiler && <div className="review-actions">{hideSpoiler}</div>}
    </>} />;
  const progress = progressOf(book);
  const status = statusOf(book);
  const canChangeStatus = progress.total === null || book.completedManually || book.activeStatusOverride;
  async function saveProgress(event) {
    event.preventDefault();
    const value = Number(currentPage);
    if (currentPage.trim() === '' || !Number.isInteger(value) || value < 0) return notify('0 이상의 정수 페이지를 입력해주세요.', true);
    if (book.totalPages > 0 && value > book.totalPages) return notify(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`, true);
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.updatePage(book.bookId, value);
      setBook(updated); setCurrentPage(String(updated.currentPage));
      setRevision(value => value + 1); refresh(); notify('진행도 저장됨');
    } catch (e) { notify(e.message, true); }
    finally { setBusy(false); }
  }
  async function changeReadingStatus(nextStatus) {
    setStatusOpen(false);
    statusToggle.current?.focus();
    if (busy || nextStatus === status) return;
    setBusy(true);
    try {
      setBook(await api.setReadingStatus(book.bookId, nextStatus));
      refresh();
      notify('독서 상태를 변경했어요.');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function createReview(event) {
    event.preventDefault();
    if (busy || tooLong) return;
    const value = Number(page);
    if (!Number.isInteger(value) || value < 1 || !content.trim()) return notify('페이지와 내용을 입력해주세요.', true);
    if (value > book.currentPage) return notify(`현재 페이지(${book.currentPage})보다 뒤의 페이지에는 작성할 수 없습니다. 먼저 진행도를 갱신해주세요.`, true);
    if (book.totalPages > 0 && value > book.totalPages) return notify(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`, true);
    setBusy(true);
    try {
      await api.review({ bookId: book.bookId, page: value, content: content.trim() });
      setPage(''); setContent(''); setRevision(value => value + 1); refresh(); notify('한줄평 등록됨');
    } catch (e) { notify(e.message, true); }
    finally { setBusy(false); }
  }
  return <section className="reader-page">
    <button className="back-button" onClick={back}>{backLabel}</button>
    <div className="reader"><div className="reader-left"><div className="reader-cover-block">
      <Cover className="reader-cover" src={book.cover} title={book.title} />
      <div className="reader-summary">
        <h1 className="reader-title">{book.title}</h1>
        <div className="reader-author">{book.author}</div>
        {book.publisher && <div className="reader-publisher">{book.publisher}</div>}
        {(status || canChangeStatus) && <div className="reader-status-row" ref={statusControl}
          onKeyDown={event => {
            if (event.key === "Escape" && statusOpen) {
              setStatusOpen(false);
              statusToggle.current?.focus();
            }
          }}
          onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setStatusOpen(false);
          }}>
          {status && <span className={`status-badge status-${status}`}>{READING_STATUS_LABELS[status]}</span>}
          {canChangeStatus && <div className="reader-status-control">
            <button type="button" ref={statusToggle} className="reader-status-toggle status-NotStarted"
              aria-label="독서 상태 변경" aria-expanded={statusOpen} aria-controls={statusOpen ? statusMenuId : undefined}
              aria-disabled={busy} onClick={() => { if (!busy) setStatusOpen(open => !open); }}>
              <span className="reader-status-arrow" aria-hidden="true" />
            </button>
            {statusOpen && <div id={statusMenuId} className="reader-status-popover" role="group" aria-label="독서 상태 선택">
              {Object.entries(READING_STATUS_LABELS).map(([value, label]) => <button key={value} type="button"
                className="reader-status-option" aria-pressed={status === value} onClick={() => changeReadingStatus(value)}>
                <span className={`status-badge status-${value}`}>{label}</span>
              </button>)}
            </div>}
          </div>}
        </div>}
        <div className="reader-progress">
          <div className="reader-progress-label">
            <span>{progress.current ?? '?'} / {progress.total ?? '?'} 페이지</span>
            <span>{progress.percent !== null ? `${progress.percent}%` : '전체 페이지 정보 없음'}</span>
          </div>
          {progress.percent !== null && <div className="progress" role="progressbar"
            aria-label={`${book.title} 독서 진행률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}>
            <div className="progress-bar" style={{ width: `${progress.percent}%` }} />
          </div>}
          <form className="page-control" onSubmit={saveProgress}>
            <label htmlFor="current-page">현재 읽고 있는 페이지</label>
            <div className="page-input-row">
              <input id="current-page" type="number" min="0" step="1" max={book.totalPages || undefined}
                required value={currentPage} onChange={e => setCurrentPage(e.target.value)} onWheel={blurOnWheel} />
              <button type="submit" className="btn-secondary reader-save-progress" disabled={busy}>진행도 저장</button>
            </div>
          </form>
        </div>
      </div>
    </div>
      <div className="book-information"><h2>책 정보</h2><dl><div><dt>저자</dt><dd>{book.author || '정보 없음'}</dd></div><div><dt>출판사</dt><dd>{book.publisher || '정보 없음'}</dd></div><div><dt>ISBN</dt><dd>{book.isbn13 || '정보 없음'}</dd></div><div><dt>총 페이지</dt><dd>{progress.total ?? '정보 없음'}</dd></div></dl></div></div>
      <div className="reader-main"><div className="section-card"><h2 className="section-title">이 페이지까지의 한줄평</h2><p className="section-description">현재 읽은 페이지({book.currentPage}p) 이하의 한줄평만 보여드려요. 최대 5개까지 표시해요.</p>
        {reviews.loading ? <Loading /> : reviews.error ? <Empty error onRetry={reviews.retry}>{reviews.error}</Empty> : !reviews.data.length ?
          <Empty>현재 페이지 이하 한줄평이 없어요.</Empty> : reviews.data.map(review => renderReview(review))}
        {spoilers.error && <Empty error onRetry={spoilers.retry}>읽지 않은 페이지의 한줄평을 확인하지 못했어요. {spoilers.error}</Empty>}
        {hiddenReviews.length > 0 && <section className="spoiler-reviews" aria-labelledby="spoiler-reviews-title">
          <h3 id="spoiler-reviews-title">읽지 않은 페이지의 한줄평</h3>
          {hiddenReviews.map(preview => <SpoilerReview key={preview.id} preview={preview} api={api} notify={notify}
            renderReview={renderReview} skipWarning={skipWarning} rememberSkipWarning={rememberSkipWarning} />)}
        </section>}
      </div>
        <form className="section-card review-form" onSubmit={createReview}><h2 className="section-title">한줄평 작성하기</h2>
          <Field label="페이지" id="review-page" type="number" min="1" step="1" placeholder="쪽수" required value={page} onChange={e => setPage(e.target.value)} />
          <ReviewContentField id="review-content" value={content} tooLong={tooLong}
            placeholder="이 페이지에서의 한 줄 감상…" onChange={e => setContent(e.target.value)} />
          <button className="btn-primary" disabled={busy || tooLong}>등록</button>
        </form></div></div></section>;
}
