import { useState } from 'react';
import { useResource } from '../useResource.js';
import ConfirmationDialog from './ConfirmationDialog.jsx';

const scores = Array.from({ length: 10 }, (_, index) => index + 1);
const eligibilityMessage = '내 책장에 책을 추가한 뒤, 읽은 페이지를 저장하면 별점을 남길 수 있어요.';

export function compareRatings(a, b) {
  return (Number.isFinite(b) ? b : -1) - (Number.isFinite(a) ? a : -1);
}

export function AverageBookRating({ rating, fallback = <span className="book-average-rating">아직 평가가 없어요.</span> }) {
  if (!Number.isFinite(rating)) return fallback;
  return <span className="book-average-rating">평균 <span aria-hidden="true">★</span><span className="sr-only">별점 </span>{rating.toFixed(1)}</span>;
}

export function useBookRating(api, bookId, isbn) {
  const rating = useResource(async signal => {
    if (bookId) return api.bookRating?.(bookId, signal);
    if (isbn) {
      const counts = await api.ratingsByIsbn?.([isbn], signal);
      return { averageRating: counts?.[isbn] ?? null };
    }
    return null;
  }, [api, bookId, isbn]);
  const [saved, setSaved] = useState(null);
  const { averageRating, myRating } = saved ?? rating.data ?? {};
  return { averageRating, myRating, setSaved };
}

export default function BookRating({ api, bookId, rating, canRate = false, notify, refresh, value, onChange, disabled = false }) {
  const [hover, setHover] = useState(null);
  const [keyboardPreview, setKeyboardPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const { myRating, setSaved } = rating;
  const selected = value !== undefined ? value : myRating ? myRating * 2 : 0;
  const displayed = hover ?? keyboardPreview ?? selected;

  async function choose(score) {
    if (busy || disabled) return;
    if (onChange) { onChange(score); return; }
    const removing = score === selected;
    if (!canRate && !(removing && bookId)) {
      setHover(null);
      setKeyboardPreview(null);
      setShowGuide(true);
      return;
    }
    setBusy(true);
    try {
      const updated = removing ? await api.removeBookRating(bookId) : await api.saveBookRating(bookId, score);
      if (removing) {
        setHover(null);
        setKeyboardPreview(null);
      }
      setSaved(updated);
      refresh?.();
    } catch (error) {
      if (error.status === 403) setShowGuide(true);
      else notify?.(error.message, true);
    } finally { setBusy(false); }
  }

  function moveFocus(event, score) {
    const target = {
      ArrowLeft: Math.max(1, score - 1), ArrowDown: Math.max(1, score - 1),
      ArrowRight: Math.min(10, score + 1), ArrowUp: Math.min(10, score + 1),
      Home: 1, End: 10,
    }[event.key];
    if (!target) return;
    event.preventDefault();
    setHover(null);
    setKeyboardPreview(target);
    event.currentTarget.parentElement.querySelector(`[data-score="${target}"]`)?.focus();
  }

  return <div className="book-rating">
    <div className="rating-stars" role="group" aria-label="별점 남기기" aria-busy={busy}
      onPointerLeave={() => setHover(null)} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardPreview(null);
      }}>
      <div className="rating-star-display" aria-hidden="true">{scores.slice(0, 5).map((_, index) => {
        const fill = Math.max(0, Math.min(2, displayed - index * 2)) * 50;
        return <span className="rating-star" key={index}>★<span className="rating-star-fill" style={{ clipPath: `inset(0 ${100 - fill}% 0 0)` }}>★</span></span>;
      })}</div>
      <div className="rating-targets">{scores.map(score => <button type="button" key={score} data-score={score}
        aria-label={`${(score / 2).toFixed(1)}점`} aria-pressed={score === selected} aria-disabled={busy || disabled} disabled={disabled}
        tabIndex={score === (keyboardPreview || selected || 1) ? 0 : -1}
        onPointerEnter={event => { if (event.pointerType !== 'touch') setHover(score); }}
        onKeyDown={event => moveFocus(event, score)} onClick={() => choose(score)} />)}</div>
    </div>
    {onChange && <span className="rating-selected-score" role="status">{selected ? (selected / 2).toFixed(1) + ' / 5점' : '별점 선택 (선택사항)'}</span>}
    {showGuide && <ConfirmationDialog className="rating-guide-dialog" title="별점을 남기려면" cancel={() => setShowGuide(false)}
      confirm={() => setShowGuide(false)} confirmLabel="확인" hideCancel>{eligibilityMessage}</ConfirmationDialog>}
  </div>;
}
