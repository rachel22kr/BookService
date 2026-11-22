import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Cover, Empty, Loading, Field, Review, ReviewContentField, ReviewEditForm,
  ReviewOwnerActions, blurOnWheel, isReviewContentTooLong,
} from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { useReviewEditing } from '../useReviewEditing.js';
import ReviewReactions from '../components/ReviewReactions.jsx';
import ReviewComments from '../components/ReviewComments.jsx';
import ScrollThumb from '../components/ScrollThumb.jsx';
import OptionMenu from '../components/OptionMenu.jsx';
import SpoilerReview from '../components/SpoilerReview.jsx';
import PrivateBookMemo from '../components/PrivateBookMemo.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';
import BookRating, { AverageBookRating, useBookRating } from '../components/BookRating.jsx';
import { progressOf, statusOf, READING_STATUS_LABELS } from '../readingProgress.js';

const newestFirst = (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || b.id - a.id;
const reviewOrder = {
  pageAsc: (a, b) => a.page - b.page || newestFirst(a, b),
  pageDesc: (a, b) => b.page - a.page || newestFirst(a, b),
  newest: newestFirst,
  likes: (a, b) => (b.likeCount ?? 0) - (a.likeCount ?? 0) || newestFirst(a, b),
};
const REVIEW_ORDERS = [
  ['pageAsc', '페이지 오름차순'], ['pageDesc', '페이지 내림차순'], ['newest', '최신순'], ['likes', '좋아요순'],
];

// 제목과 진행률 사이 빈 공간에 넣는 책 소개. 길면 4줄까지만 보이고 "더보기"로 펼침
function ReaderDescription({ loading, text }) {
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const body = useRef(null);
  useLayoutEffect(() => {
    const element = body.current;
    if (element) setOverflowing(element.scrollHeight > element.clientHeight + 1);
  }, [text, loading]);
  if (!loading && !text) return null;
  return <section className="reader-description" aria-label="책 소개">
    <p ref={body} className={expanded ? 'is-expanded' : undefined}>{loading ? '책 소개를 불러오는 중이에요…' : text}</p>
    {!loading && (overflowing || expanded) && <button type="button" className="text-link reader-description-toggle"
      aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? '접기' : '더보기'}</button>}
  </section>;
}

export default function Reader({ api, userId, book, setBook, refresh, notify, back, revision: appRevision, backLabel = '← 책장으로' }) {
  const rating = useBookRating(api, book.bookId);
  const warningPreferenceKey = `bookmarked.skipSpoilerWarning.${userId}`;
  const [skipWarning, setSkipWarning] = useState(() => {
    try { return localStorage.getItem(warningPreferenceKey) === 'true'; }
    catch { return false; }
  });
  const [currentPage, setCurrentPage] = useState(String(book.currentPage));
  const [page, setPage] = useState('');
  const [content, setContent] = useState('');
  const [order, setOrder] = useState('pageDesc');
  const [revealed, setRevealed] = useState({});
  const [reactionUpdates, setReactionUpdates] = useState({});
  const focusToggle = useRef(null);
  const reviewList = useRef(null);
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
  const status = statusOf(book);
  const completed = status === 'Completed';
  const reviews = useResource(signal => api.readingReviews(book, signal), [api, book.bookId, book.currentPage, completed, revision]);
  // 책 소개는 책장 데이터에 없어서 ISBN 단건 조회로 가져온다. 실패해도 화면은 그대로 쓸 수 있게 조용히 넘어감
  const isbn13 = book.isbn13?.trim();
  // 읽고 싶은 책(하트): 책장에 담긴 책도 따로 담고 뺄 수 있음 (undefined = 서버 값, null = 취소함, 숫자 = 담은 bookId)
  const likes = useResource(signal => api.likes ? api.likes(signal) : Promise.resolve([]), [api, appRevision]);
  const [likeOverride, setLikeOverride] = useState(undefined);
  const [liking, setLiking] = useState(false);
  const serverLikedId = likes.data.find(item => isbn13 ? item.isbn13?.trim() === isbn13 : item.bookId === book.bookId)?.bookId;
  const likedId = likeOverride === undefined ? serverLikedId : likeOverride ?? undefined;
  async function toggleLike() {
    if (liking || likes.loading || likes.error) return;
    setLiking(true);
    try {
      if (likedId !== undefined) {
        await api.unlike(likedId);
        setLikeOverride(null);
        notify('좋아요를 취소했어요');
      } else {
        const liked = await api.like(isbn13);
        setLikeOverride(liked.bookId);
        notify('읽고 싶은 책에 담았어요');
      }
    } catch (e) {
      notify(e?.message || '좋아요를 처리하지 못했어요. 다시 시도해주세요.', true);
    } finally { setLiking(false); }
  }
  const description = useResource(signal => isbn13 && api.lookup
    ? api.lookup(isbn13, signal).then(info => info?.description || '').catch(() => '')
    : Promise.resolve(''), [api, isbn13]);
  const spoilers = useResource(signal => completed ? Promise.resolve([]) : api.spoilerPreviews(book.bookId, signal),
    [api, book.bookId, book.currentPage, completed, revision]);
  const editing = useReviewEditing({ api, notify, onChanged: id => {
    updateRevealed(id, null, false);
    setRevision(value => value + 1);
    refresh();
  } });
  const spoilerPreviews = completed ? [] : spoilers.data.filter(review => review.page > book.currentPage);
  const visibleReviews = [
    ...reviews.data.filter(review => completed || review.page <= book.currentPage),
    ...spoilerPreviews.map(preview => revealed[preview.id]).filter(Boolean),
  ].map(review => ({ ...review, ...reactionUpdates[review.id] })).sort(reviewOrder[order]);
  const hiddenReviews = spoilerPreviews.filter(review => !revealed[review.id]);

  useLayoutEffect(() => {
    if (focusToggle.current === null) return;
    document.getElementById(`spoiler-toggle-${focusToggle.current}`)?.focus();
    focusToggle.current = null;
  }, [revealed]);

  function updateRevealed(id, review, moveFocus = true) {
    if (moveFocus) focusToggle.current = id;
    setRevealed(values => {
      const next = { ...values };
      if (review) next[id] = review;
      else delete next[id];
      return next;
    });
  }
  function rememberSkipWarning() {
    setSkipWarning(true);
    try { localStorage.setItem(warningPreferenceKey, 'true'); }
    catch { /* Keep the preference for this screen if storage is unavailable. */ }
  }
  function renderReview(review) {
    const openedSpoiler = !completed && review.page > book.currentPage;
    const hideSpoiler = openedSpoiler && <button id={`spoiler-toggle-${review.id}`} type="button"
      className="btn-secondary btn-sm spoiler-hide" aria-label={`${review.page}페이지 한줄평 다시 가리기`}
      aria-expanded onClick={() => { editing.cancelEdit(); updateRevealed(review.id, null); }}>다시 가리기</button>;
    function renderActions(commentToggle) {
      if (review.writerId === userId) return <ReviewOwnerActions review={review} editing={editing}>
        {hideSpoiler}{commentToggle}
      </ReviewOwnerActions>;
      return (hideSpoiler || commentToggle) && <div className="review-actions">{hideSpoiler}{commentToggle}</div>;
    }
    return editing.editingId === review.id
      ? <ReviewEditForm key={review.id} review={review} editing={editing}>{hideSpoiler}</ReviewEditForm>
      : <Review key={review.id} review={review} actions={<>
        {!review.isPrivate && <ReviewReactions review={review} canReact={review.writerId !== userId} api={api} notify={notify}
          onChange={summary => setReactionUpdates(values => ({ ...values, [review.id]: summary }))} />}
        {review.isPrivate ? renderActions() : <ReviewComments review={review} userId={userId} api={api} notify={notify}
          revealed={openedSpoiler} renderActions={renderActions} />}
      </>} />;
  }
  const progress = progressOf(book);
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
      if (updated.currentPage < book.currentPage || (completed && statusOf(updated) !== 'Completed')) setRevealed({});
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
      const updated = await api.setReadingStatus(book.bookId, nextStatus);
      setRevealed({});
      setBook(updated);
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
      <div className="reader-cover-stack">
        <Cover className="reader-cover" src={book.cover} title={book.title} />
        <BookRating api={api} bookId={book.bookId} rating={rating} canRate={book.currentPage > 0} notify={notify} refresh={refresh} />
      </div>
      <div className="reader-summary">
        {isbn13 && api.like && <BookLikeButton className="reader-like" title={book.title} pressed={likedId !== undefined}
          disabled={liking || likes.loading || !!likes.error} onClick={toggleLike} />}
        <h1 className={`reader-title${isbn13 && api.like ? ' has-like' : ''}`}>{book.title}</h1>
        <div className="reader-author">{book.author}</div>
        <div className="reader-average-rating"><AverageBookRating rating={rating.averageRating} /></div>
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
            {statusOpen && <div id={statusMenuId} className="reader-status-popover option-menu-list" role="group" aria-label="독서 상태 선택">
              {Object.entries(READING_STATUS_LABELS).map(([value, label]) => <button key={value} type="button"
                className="reader-status-option" aria-pressed={status === value} onClick={() => changeReadingStatus(value)}>
                <span className={`status-badge status-${value}`}>{label}</span>
              </button>)}
            </div>}
          </div>}
        </div>}
        <ReaderDescription loading={description.loading} text={description.data} />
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
      <div className="book-information"><h2>책 정보</h2><dl><div><dt>저자</dt><dd>{book.author || '정보 없음'}</dd></div><div><dt>출판사</dt><dd>{book.publisher || '정보 없음'}</dd></div><div><dt>ISBN</dt><dd>{book.isbn13 || '정보 없음'}</dd></div><div><dt>총 페이지</dt><dd>{progress.total ?? '정보 없음'}</dd></div></dl></div>
      <PrivateBookMemo userId={userId} isbn13={book.isbn13} bookId={book.bookId} totalPages={book.totalPages} /></div>
      <div className="reader-main"><div className="section-card">
        <div className="review-list-toolbar book-list-controls">
          <h2 className="section-title">{completed ? '전체 한줄평' : '이 페이지까지의 한줄평'}</h2>
          <OptionMenu label="한줄평 정렬" options={REVIEW_ORDERS} value={order} onChange={setOrder} />
        </div>
        <div className="review-list-frame">
        <div ref={reviewList} className="review-list-scroll" role="region" aria-label="한줄평 목록" tabIndex={0}>
        {reviews.loading && <Loading />}
        {reviews.error && <Empty error onRetry={reviews.retry}>{reviews.error}</Empty>}
        {!reviews.loading && !reviews.error && !visibleReviews.length &&
          <Empty>{completed ? '아직 한줄평이 없어요.' : '현재 페이지 이하 한줄평이 없어요.'}</Empty>}
        {visibleReviews.map(renderReview)}
        {!completed && spoilers.error && <Empty error onRetry={spoilers.retry}>읽지 않은 페이지의 한줄평을 확인하지 못했어요. {spoilers.error}</Empty>}
        {hiddenReviews.length > 0 && <section className="spoiler-reviews" aria-labelledby="spoiler-reviews-title">
          <h3 id="spoiler-reviews-title">읽지 않은 페이지의 한줄평</h3>
          {hiddenReviews.map(preview => <SpoilerReview key={preview.id} preview={preview} api={api} notify={notify}
            onReveal={review => updateRevealed(preview.id, review)}
            skipWarning={skipWarning} rememberSkipWarning={rememberSkipWarning} />)}
        </section>}
        </div>
        <ScrollThumb scrollRef={reviewList} />
        </div>
      </div>
        <form className="section-card review-form" onSubmit={createReview}><h2 className="section-title">한줄평 작성하기</h2>
          <Field label="페이지" hideLabel id="review-page" type="number" min="1" step="1" placeholder="쪽수" required value={page} onChange={e => setPage(e.target.value)} />
          <ReviewContentField id="review-content" value={content} tooLong={tooLong}
            onChange={e => setContent(e.target.value)} />
          <div className="review-submit-row">
            <button className="btn-primary" disabled={busy || tooLong}>등록</button>
          </div>
        </form></div></div></section>;
}
