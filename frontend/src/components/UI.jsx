import { useEffect, useState } from 'react';

export function Cover({ src, title, className }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? <img src={src} alt={`${title} 표지`} className={className} onError={() => setFailed(true)} />
    : <div className={className} aria-label="표지 없음" />;
}

export function Empty({ children, error = false }) {
  return <div className="empty" role={error ? 'alert' : 'status'}>{children}</div>;
}

export function Heading({ title, children }) {
  return <><h1 className="page-title">{title}</h1><div className="page-desc">{children}</div></>;
}

export function Field({ label, id, ...props }) {
  return <div className="field"><label htmlFor={id}>{label}</label><input id={id} {...props} /></div>;
}

export function formatDate(iso) {
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function Review({ review }) {
  return <div className="review-item"><span className="review-page">{review.page}p</span>
    <div className="review-content">{review.content}</div>
    <div className="review-meta">작성자 #{review.writerId} · {formatDate(review.createdAt)}</div></div>;
}
