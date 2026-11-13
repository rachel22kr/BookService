import { useEffect, useState } from 'react';
import { dateParts, parseTimestamp } from '../dates.js';

export function Cover({ src, title, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? <img src={src} alt={`${title} 표지`} className={className} onError={() => setFailed(true)} />
    : <div className={className} aria-label="표지 없음" />;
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

export function Field({ label, id, ...props }) {
  return <div className="field"><label htmlFor={id}>{label}</label>
    <input id={id} {...(props.type === 'number' ? { onWheel: blurOnWheel } : {})} {...props} /></div>;
}

export function formatDate(iso, { timeZone, includeYear = false } = {}) {
  const timestamp = parseTimestamp(iso);
  if (timestamp === null) return '날짜 정보 없음';
  const date = dateParts(timestamp, timeZone);
  return `${includeYear ? `${date.year}. ` : ''}${Number(date.month)}/${Number(date.day)} ${date.hour}:${date.minute}`;
}

export function Review({ review }) {
  return <div className="review-item"><span className="review-page">{review.page}p</span>
    <div className="review-content">{review.content}</div>
    <div className="review-meta">작성자 #{review.writerId} · {formatDate(review.createdAt)}</div></div>;
}
