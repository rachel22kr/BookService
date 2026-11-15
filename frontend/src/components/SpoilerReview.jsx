import { useEffect, useRef, useState } from 'react';
import ConfirmationDialog from './ConfirmationDialog.jsx';

export default function SpoilerReview({ preview, api, notify, renderReview }) {
  const [review, setReview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function reveal() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setConfirming(false);
    setLoading(true);
    try {
      const result = await api.revealReview(preview.id, controller.signal);
      if (!controller.signal.aborted) setReview(result);
    } catch (error) {
      if (!controller.signal.aborted) notify(error.message, true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <article className="spoiler-review" aria-busy={loading}>
    {review ? renderReview(review) : <>
      <span className="review-page">{preview.page}p</span>
      <div className="spoiler-mask" aria-hidden="true"><span /><span /></div>
    </>}
    <button type="button" className="btn-secondary" aria-label={review ? `${preview.page}페이지 한줄평 다시 가리기` : `${preview.page}페이지 스포일러 보기`}
      aria-expanded={!!review} aria-disabled={loading}
      onClick={() => { if (loading) return; if (review) setReview(null); else setConfirming(true); }}>
      {loading ? '불러오는 중…' : review ? '다시 가리기' : '스포일러 보기'}
    </button>
    {confirming && <ConfirmationDialog title="스포일러를 볼까요?" cancel={() => setConfirming(false)} confirm={reveal}
      confirmLabel="보기">
      아직 읽지 않은 {preview.page}페이지의 내용이 포함될 수 있어요.
    </ConfirmationDialog>}
  </article>;
}
