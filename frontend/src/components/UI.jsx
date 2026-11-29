import { useEffect, useState } from 'react';
import { dateParts, parseTimestamp } from '../dates.js';
import { ScrollTextarea } from './ScrollThumb.jsx';
import { DeleteConfirmation } from './ConfirmationDialog.jsx';

export function Cover({ src, title, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? <img src={src} alt={`${title} 표지`} className={className} onError={() => setFailed(true)} />
    : <div className={className} aria-label="표지 없음" />;
}

export function BookListRow({ book, onOpen, details, feedback, children }) {
  const info = <span className="book-info">
    <span className="book-title">{book.title}</span>
    <span className="book-author book-byline">{[book.author, book.publisher].filter(Boolean).join(' | ')}</span>
    {details}
  </span>;

  return <article className="book-card book-list-card">
    <Cover className="book-cover" src={book.cover} title={book.title} />
    <div className="book-list-details">
      {onOpen ? <button type="button" className="book-open book-list-open" aria-label={book.title} onClick={onOpen}>
        {info}
      </button> : info}
      {feedback}
    </div>
    <div className="book-actions book-list-actions">{children}</div>
  </article>;
}

export function Empty({ children, error = false, onRetry, loading = false }) {
  return <div className={`empty state-panel${error ? ' state-error' : ''}`} role={error ? 'alert' : 'status'} aria-live={error ? 'assertive' : 'polite'} aria-busy={loading}>
    {loading && <span className="state-spinner" aria-hidden="true" />}
    <div>{children}</div>
    {error && onRetry && <button type="button" className="btn-secondary state-retry" onClick={onRetry}>다시 시도</button>}
  </div>;
}

export function Loading({ children = '불러오는 중이에요…' }) {
  return <Empty loading>{children}</Empty>;
}

export function Heading({ title, children }) {
  return <><h1 className="page-title">{title}</h1><div className="page-desc">{children}</div></>;
}

// 숫자 칸에 커서가 있을 때 마우스 휠을 굴리면 브라우저가 값을 몰래 1씩 바꿈.
// 휠을 굴리면 칸에서 커서를 빼서 값은 그대로 두고 화면만 스크롤되게 함.
export function blurOnWheel(event) {
  if (document.activeElement === event.currentTarget) event.currentTarget.blur();
}

export function Field({ label, id, hideLabel = false, ...props }) {
  return <div className="field"><label className={hideLabel ? 'sr-only' : undefined} htmlFor={id}>{label}</label>
    <input id={id} {...(props.type === 'number' ? { onWheel: blurOnWheel } : {})} {...props} /></div>;
}

const MAX_REVIEW_LENGTH = 50;

export function isReviewContentTooLong(content) {
  return Array.from(content.trim()).length > MAX_REVIEW_LENGTH;
}

export function ReviewContentField({ id, value, onChange, placeholder = '이 페이지에서의 한 줄 감상…', tooLong, required = true }) {
  const errorId = `${id}-length-error`;
  return <div className="field">
    <label className="sr-only" htmlFor={id}>내용</label>
    <div>
      <ScrollTextarea id={id} value={value} onChange={onChange} placeholder={placeholder} required={required}
        aria-invalid={tooLong || undefined} aria-describedby={tooLong ? errorId : undefined} />
      {tooLong && <p className="review-length-error" id={errorId} role="alert">
        한줄평은 {MAX_REVIEW_LENGTH}자 이내로 입력해주세요.
      </p>}
    </div>
  </div>;
}

export function formatDate(iso, { timeZone, includeYear = false } = {}) {
  const timestamp = parseTimestamp(iso);
  if (timestamp === null) return '날짜 정보 없음';
  const date = dateParts(timestamp, timeZone);
  return `${includeYear ? `${date.year}. ` : ''}${Number(date.month)}/${Number(date.day)} ${date.hour}:${date.minute}`;
}

export function Review({ review, actions }) {
  return <div className="review-item"><span className="review-page">{review.page}p</span>{review.isPrivate && <span className="review-privacy">비공개</span>}
    <div className="review-content">{review.content}</div>
    <div className="review-meta">{review.writerName || '작성자'} · {formatDate(review.createdAt)}</div>
    {actions}</div>;
}

// 내 한줄평에만 보이는 수정·삭제 버튼
export function ReviewOwnerActions({ review, editing, children }) {
  const [confirming, setConfirming] = useState(false);
  const disabled = editing.busyId !== null;
  return <>
    <div className="review-actions">
      {children}
      <button type="button" className="btn-secondary btn-sm" disabled={disabled} onClick={() => editing.startEdit(review)} aria-label={`${review.page}페이지 한줄평 수정`}>수정</button>
      <button type="button" className="btn-danger btn-sm" disabled={disabled} onClick={() => setConfirming(true)} aria-label={`${review.page}페이지 한줄평 삭제`}>삭제</button>
    </div>
    {confirming && <DeleteConfirmation title="한줄평을 삭제할까요?" cancel={() => setConfirming(false)} confirm={() => {
      setConfirming(false);
      editing.remove(review);
    }}>댓글과 받은 좋아요·공감도 함께 사라져요.</DeleteConfirmation>}
  </>;
}

// 한줄평 수정 폼 (페이지·내용)
export function ReviewEditForm({ review, editing, children }) {
  const [page, setPage] = useState(String(review.page));
  const [content, setContent] = useState(review.content);
  const busy = editing.busyId === review.id;
  const tooLong = isReviewContentTooLong(content);
  return <form className="review-edit" aria-label="한줄평 수정" onSubmit={event => {
    event.preventDefault();
    if (!tooLong) editing.save(review, { page: Number(page), content });
  }}>
    <Field label="페이지" hideLabel id={`edit-review-page-${review.id}`} placeholder="쪽수" type="number" min="1" step="1" required value={page} onChange={e => setPage(e.target.value)} />
    <ReviewContentField id={`edit-review-content-${review.id}`} value={content} tooLong={tooLong}
      onChange={e => setContent(e.target.value)} />
    <div className="review-actions review-submit-row">
      {children}
      <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={editing.cancelEdit}>취소</button>
      <button type="submit" className="btn-primary btn-sm" disabled={busy || tooLong}>{busy ? '저장 중…' : '저장'}</button>
    </div></form>;
}

