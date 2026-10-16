import { useState } from 'react';
import { Cover, Empty, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';

export default function Shelf({ api, revision, refresh, notify, openBook }) {
  const { data: books, loading, error } = useResource(signal => api.shelf(signal), [api, revision]);
  const [removing, setRemoving] = useState(null);
  async function remove(book) {
    if (removing !== null || !window.confirm('정말 책장에서 제거할까요?')) return;
    setRemoving(book.bookId);
    try { await api.remove(book.bookId); notify('제거됨'); refresh(); }
    catch (e) { notify(e.message, true); }
    finally { setRemoving(null); }
  }
  return <section><Heading title="내 책장">읽고 있는 책을 선택하면 다른 사람의 한줄평을 볼 수 있어요.</Heading>
    <div className="shelf-grid">{loading ? <Empty>로딩 중…</Empty> : error ? <Empty error>{error}</Empty> : !books.length ?
      <Empty>아직 등록한 책이 없어요. 책 검색에서 추가해보세요.</Empty> : books.map(book =>
        <article key={book.bookId} className="shelf-card" onClick={() => openBook(book)}>
          <Cover className="book-cover" src={book.cover} title={book.title} />
          <div className="book-info"><button className="book-open" onClick={e => { e.stopPropagation(); openBook(book); }}>
            <div className="book-title">{book.title}</div><div className="book-author">{book.author}</div></button>
            <div className="progress" role="progressbar" aria-label="독서 진행률" aria-valuenow={book.currentPage} aria-valuemin={0} aria-valuemax={book.totalPages || Math.max(1, book.currentPage)}>
              <div className="progress-bar" style={{ width: `${book.totalPages > 0 ? Math.min(100, book.currentPage / book.totalPages * 100) : 0}%` }} /></div>
            <div className="shelf-meta"><span>{book.currentPage} / {book.totalPages || '?'} p</span>
              <button className="btn-danger btn-sm" disabled={removing !== null} onClick={e => { e.stopPropagation(); remove(book); }}>제거</button></div>
          </div></article>)}</div></section>;
}
