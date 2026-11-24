import { useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';
import { BulkSelectBar, SelectCheckbox, useBulkSelection } from '../components/BulkSelect.jsx';

export default function LikedBooks({ likes, editing, api, refresh, notify, openBook }) {
  const [busy, setBusy] = useState(null);
  async function run(bookId, request, success) {
    if (busy !== null) return;
    setBusy(bookId);
    try { await request(); notify(success); refresh(); }
    catch (e) { notify(e?.message || '요청을 처리하지 못했어요.', true); }
    finally { setBusy(null); }
  }
  const selection = useBulkSelection(!editing || likes.loading || likes.error ? [] : likes.data.map(book => book.bookId));
  return <>
  {editing && !likes.loading && !likes.error && <BulkSelectBar selection={selection} total={likes.data.length} actionLabel="빼기" doneLabel="읽고 싶은 책에서 뺐어요."
    confirmTitle={count => `${count}권을 읽고 싶은 책에서 뺄까요?`} pendingLabel="빼는 중…"
    confirmMessage="선택한 책의 하트가 취소됩니다. 내 책장에 담긴 책은 그대로 남아요."
    remove={bookId => api.unlike(bookId)} notify={notify} refresh={refresh} />}
  <section className="shelf-grid" aria-label="읽고 싶은 책 목록">
    {likes.loading ? <Loading /> : likes.error ? <Empty error onRetry={likes.retry}>{likes.error}</Empty> : !likes.data.length ?
      <Empty>책 검색에서 ♡를 눌러 읽고 싶은 책을 모아보세요.</Empty> : likes.data.map(book => (
        <article key={book.bookId} className="book-card liked-card">
          {editing && <SelectCheckbox selection={selection} id={book.bookId} label={book.title} />}
          <div className="bulk-cover"><Cover className="book-cover" src={book.cover} title={book.title} /></div>
          <button type="button" className="book-open liked-book-open" aria-label={book.title}
            onClick={() => openBook?.(book)}>
            <span className="book-info">
              <span className="book-title">{book.title}</span>
              <span className="book-author book-byline">{[book.author, book.publisher].filter(Boolean).join(' | ')}</span>
            </span>
          </button>
          <div className="book-actions liked-actions">
            <button type="button" className="btn-secondary btn-sm"
              disabled={busy !== null || !book.isbn13}
              onClick={() => run(book.bookId, () => api.add(book.isbn13), '책장에 추가됨')}>
              + 책장에 담기
            </button>
            <BookLikeButton title={book.title} pressed disabled={busy !== null}
              onClick={() => run(book.bookId, () => api.unlike(book.bookId), '좋아요를 취소했어요')} />
          </div>
        </article>
      ))}
  </section>
  </>;
}
