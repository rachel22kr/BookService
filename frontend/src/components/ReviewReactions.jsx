import { useRef, useState } from 'react';

const kinds = [
  { type: 'like', label: '좋아요', countKey: 'likeCount' },
  { type: 'empathy', label: '공감', countKey: 'empathyCount' },
];

export default function ReviewReactions({ review, canReact = false, api, notify, onChange }) {
  const [updated, setUpdated] = useState(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const summary = updated ?? review;
  const selected = summary.myReactions ?? [];

  async function toggle(type) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await api.setReviewReaction(review.id, type, !selected.includes(type));
      setUpdated(result);
      onChange?.(result);
    } catch (error) {
      notify(error.message, true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <div className="review-reactions" role="group" aria-label={canReact ? '한줄평 반응' : '받은 반응'} aria-busy={busy}>
    {kinds.map(({ type, label, countKey }) => canReact
      ? <button key={type} type="button" aria-pressed={selected.includes(type)} disabled={busy} onClick={() => toggle(type)}>
        {label} {summary[countKey] ?? 0}
      </button>
      : <span key={type}>{label} {summary[countKey] ?? 0}</span>)}
  </div>;
}
