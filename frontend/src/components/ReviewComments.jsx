import { useId, useState } from 'react';
import { Empty, Loading, formatDate } from './UI.jsx';
import { useResource } from '../useResource.js';
import { ScrollTextarea } from './ScrollThumb.jsx';
import { DeleteConfirmation } from './ConfirmationDialog.jsx';

export default function ReviewComments({ review, renderActions, ...props }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggle = <button type="button" className="btn-secondary btn-sm" aria-expanded={open} aria-controls={panelId}
    onClick={() => setOpen(value => !value)}>댓글</button>;
  return <>
    {renderActions(toggle)}
    <div className="review-comments" id={panelId} hidden={!open}>
      {open && <CommentThread reviewId={review.id} {...props} />}
    </div>
  </>;
}

function CommentThread({ reviewId, userId, revealed, api, notify }) {
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const inputId = useId();
  const comments = useResource(signal => api.reviewComments(reviewId, revealed, signal), [api, reviewId, revealed]);
  const tooLong = Array.from(content.trim()).length > 500;
  async function mutate(action) {
    setBusy(true);
    try {
      await action();
      comments.retry();
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  }
  return <>
    {comments.loading ? <Loading /> : comments.error ? <Empty error onRetry={comments.retry}>{comments.error}</Empty>
      : !comments.data.length ? <p className="muted">아직 댓글이 없어요.</p>
      : <ul className="review-comment-list">{comments.data.map(comment => <li key={comment.id}>
        <div className="review-comment-meta">{comment.writerName} · {formatDate(comment.createdAt)}</div>
        <div className="review-comment-body">
          <p>{comment.content}</p>
          {comment.writerId === userId && <button type="button" className="btn-danger btn-sm" disabled={busy}
            aria-label={`${comment.content} 댓글 삭제`} onClick={() => setRemovingId(comment.id)}>삭제</button>}
        </div>
      </li>)}</ul>}
    <form onSubmit={event => {
      event.preventDefault();
      if (busy || !content.trim() || tooLong) return;
      mutate(async () => {
        await api.addReviewComment(reviewId, content.trim(), revealed);
        setContent('');
      });
    }}>
      <label htmlFor={inputId}>댓글</label>
      <ScrollTextarea id={inputId} value={content} onChange={event => setContent(event.target.value)} />
      {tooLong && <p role="alert">댓글은 500자까지 입력할 수 있어요.</p>}
      <div className="review-actions">
        <button type="submit" className="btn-secondary btn-sm" disabled={busy || !content.trim() || tooLong}>댓글 등록</button>
      </div>
    </form>
    {removingId !== null && <DeleteConfirmation title="댓글을 삭제할까요?" cancel={() => setRemovingId(null)} confirm={() => {
      setRemovingId(null);
      mutate(() => api.deleteReviewComment(reviewId, removingId));
    }}>삭제한 댓글은 되돌릴 수 없어요.</DeleteConfirmation>}
  </>;
}
