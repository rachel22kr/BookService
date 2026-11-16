import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import ConfirmationDialog from './ConfirmationDialog.jsx';

export default function SpoilerReview({ preview, api, notify, renderReview, skipWarning, rememberSkipWarning }) {
  const [review, setReview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [skipNextTime, setSkipNextTime] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef(null);
  const toggle = useRef(null);
  const restoreToggleFocus = useRef(false);
  useEffect(() => () => request.current?.abort(), []);
  useLayoutEffect(() => {
    if (restoreToggleFocus.current) {
      toggle.current?.focus();
      restoreToggleFocus.current = false;
    }
  }, [review]);

  async function reveal() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setConfirming(false);
    setLoading(true);
    try {
      const result = await api.revealReview(preview.id, controller.signal);
      if (!controller.signal.aborted) {
        restoreToggleFocus.current = document.activeElement === toggle.current;
        setReview(result);
      }
    } catch (error) {
      if (!controller.signal.aborted) notify(error.message, true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function confirmReveal() {
    if (skipNextTime) rememberSkipWarning();
    reveal();
  }

  const toggleButton = <button ref={toggle} type="button"
      className={review ? 'btn-secondary btn-sm spoiler-hide' : 'btn-secondary'}
      aria-label={review ? `${preview.page}페이지 한줄평 다시 가리기` : `${preview.page}페이지 스포일러 보기`}
      aria-expanded={!!review} aria-disabled={loading}
      onClick={() => {
        if (loading) return;
        if (review) {
          restoreToggleFocus.current = document.activeElement === toggle.current;
          setReview(null);
        } else if (skipWarning) {
          reveal();
        } else {
          setSkipNextTime(false);
          setConfirming(true);
        }
      }}>
      {loading ? '불러오는 중…' : review ? '다시 가리기' : '스포일러 보기'}
    </button>;

  return <article className="spoiler-review" aria-busy={loading}>
    {review ? renderReview(review, toggleButton) : <>
      <span className="review-page">{preview.page}p</span>
      <div className="spoiler-mask" aria-hidden="true"><span /><span /></div>
      {toggleButton}
    </>}
    {confirming && <ConfirmationDialog title="스포일러를 볼까요?" cancel={() => setConfirming(false)}
      confirm={confirmReveal} confirmLabel="보기" option={<label className="spoiler-warning-option">
        <input type="checkbox" checked={skipNextTime} onChange={event => setSkipNextTime(event.target.checked)} />
        다시 보지 않기
      </label>}>
      아직 읽지 않은 {preview.page}페이지의 내용이 포함될 수 있어요.
    </ConfirmationDialog>}
  </article>;
}
