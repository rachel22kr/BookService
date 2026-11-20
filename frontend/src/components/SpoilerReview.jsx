import { useEffect, useRef, useState } from 'react';
import ConfirmationDialog from './ConfirmationDialog.jsx';

export default function SpoilerReview({ preview, api, notify, onReveal, skipWarning, rememberSkipWarning }) {
  const [confirming, setConfirming] = useState(false);
  const [skipNextTime, setSkipNextTime] = useState(false);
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
      if (!controller.signal.aborted) onReveal(result);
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

  return <article className="spoiler-review" aria-busy={loading}>
    <span className="review-page">{preview.page}p</span>
    <div className="spoiler-mask" aria-hidden="true"><span /><span /></div>
    <button id={`spoiler-toggle-${preview.id}`} type="button" className="btn-secondary"
      aria-label={`${preview.page}페이지 스포일러 보기`} aria-expanded={false} aria-disabled={loading}
      onClick={() => {
        if (loading) return;
        if (skipWarning) reveal();
        else { setSkipNextTime(false); setConfirming(true); }
      }}>{loading ? '불러오는 중…' : '스포일러 보기'}</button>
    {confirming && <ConfirmationDialog title="스포일러를 볼까요?" cancel={() => setConfirming(false)}
      confirm={confirmReveal} confirmLabel="보기" option={<label className="spoiler-warning-option">
        <input type="checkbox" checked={skipNextTime} onChange={event => setSkipNextTime(event.target.checked)} />
        다시 보지 않기
      </label>}>
      아직 읽지 않은 {preview.page}페이지의 내용이 포함될 수 있어요.
    </ConfirmationDialog>}
  </article>;
}
