import { useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import BookLikeButton from '../components/BookLikeButton.jsx';

// 읽고 싶은 책(좋아요한 책). 책장(읽기 전과 읽는 중 합계 최대 3권)과 별개 목록이라 서버가 준 inShelf로 책장 보유 여부를 함께 보여준다.
export default function LikedBooks({ api, revision, refresh, notify, openBook }) {
  const likes = useResource(signal => api.likes(signal), [api, revision]);
  const [busy, setBusy] = useState(null);
  async function run(bookId, request, success) {
    if (busy !== null) return;
    setBusy(bookId);
    try { await request(); notify(success); refresh(); }
    catch (e) { notify(e?.message || '요청을 처리하지 못했어요.', true); }
    finally { setBusy(null); }
  }
  return <section className="liked-section" aria-labelledby="liked-title">
    <h2 className="shelf-section-title" id="liked-title">읽고 싶은 책</h2>
    <div className="shelf-grid">{likes.loading ? <Loading /> : likes.error ? <Empty error onRetry={likes.retry}>{likes.error}</Empty> : !likes.data.length ?
      <Empty>책 검색에서 ♡를 눌러 읽고 싶은 책을 모아보세요.</Empty> : likes.data.map(book => {
        const inShelf = book.inShelf === true;
        return (
        <article key={book.bookId} className="book-card liked-card">
          <Cover className="book-cover" src={book.cover} title={book.title} />
          <div className="book-info"><button className="book-title title-link" onClick={() => openBook?.(book)}>{book.title}</button><div className="book-author">{book.author}</div>
            <div className="book-pub">{book.publisher}</div>
            <div className="book-actions liked-actions">
              {openBook && <button className="btn-secondary btn-sm" onClick={() => openBook(book)}>상세 보기</button>}
              <button className={`btn-secondary btn-sm${inShelf ? ' book-registered' : ''}`}
                disabled={busy !== null || inShelf || !book.isbn13}
                onClick={() => run(book.bookId, () => api.add(book.isbn13), '책장에 추가됨')}>
                {inShelf ? '✓ 내 책장에 있음' : '+ 책장에 담기'}</button>
              <BookLikeButton title={book.title} pressed disabled={busy !== null}
                onClick={() => run(book.bookId, () => api.unlike(book.bookId), '좋아요를 취소했어요')} />
            </div></div></article>);
      })}</div></section>;
}
