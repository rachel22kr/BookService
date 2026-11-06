import { useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf, READING_STATUS_LABELS } from '../readingProgress.js';

function StatusSummary({ books }) {
  const counts = Object.keys(READING_STATUS_LABELS).map(status => [status, books.filter(book => statusOf(book) === status).length]);
  return <p className="shelf-note" aria-label="독서 상태 요약">
    {counts.map(([status, count]) => `${READING_STATUS_LABELS[status]} ${count}권`).join(' · ')}</p>;
}

export default function Shelf({ api, revision, refresh, notify, openBook, searchBooks }) {
  const { data: books, loading, error, retry } = useResource(signal => api.shelf(signal), [api, revision]);
  const [removing, setRemoving] = useState(null);
  async function remove(book) {
    if (removing !== null || !window.confirm('정말 책장에서 제거할까요?')) return;
    setRemoving(book.bookId);
    try { await api.remove(book.bookId); notify('제거됨'); refresh(); }
    catch (e) { notify(e.message, true); }
    finally { setRemoving(null); }
  }
  return <section className="shelf-page"><div className="sr-only"><Heading title="내 책장">책을 선택하면 독서 화면으로 이동해요.</Heading></div>
    <div className="shelf-toolbar">
      {searchBooks && <button type="button" className="btn-primary btn-sm" onClick={searchBooks}>+ 책 추가</button>}
    </div>
    <h2 className="shelf-section-title">전체 책장</h2>
    {!loading && !error && books?.length > 0 && <StatusSummary books={books} />}
    <div className="shelf-grid">{loading ? <Loading /> : error ? <Empty error onRetry={retry}>{error}</Empty> : !books.length ?
      <Empty>아직 등록한 책이 없어요. 책 검색에서 추가해보세요.</Empty> : books.map(book => {
        const { current, total, percent } = progressOf(book);
        const status = statusOf(book);
        return (
        <article key={book.bookId} className="shelf-card" onClick={() => openBook(book)}>
          <Cover className="book-cover" src={book.cover} title={book.title} />
          <div className="book-info"><button className="book-open" onClick={e => { e.stopPropagation(); openBook(book); }}>
            <div className="book-title">{book.title}</div><div className="book-author">{book.author}</div></button>
            {status && <span className={`status-badge status-${status}`}>{READING_STATUS_LABELS[status]}</span>}
            {percent !== null ? <>
              <div className="progress" role="progressbar" aria-label={`${book.title} 독서 진행률`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${percent}%`}>
                <div className="progress-bar" style={{ width: `${percent}%` }} /></div>
              <div className="shelf-progress-text">{percent}%</div>
            </> : <p className="shelf-progress-text">진행률 계산 불가 · {total === null ? '전체 페이지 정보 없음' : '현재 페이지 정보 없음'}</p>}
            <div className="shelf-meta"><span>{current ?? '?'} / {total ?? '?'} p</span>
              <button className="btn-danger btn-sm" disabled={removing !== null} onClick={e => { e.stopPropagation(); remove(book); }}>제거</button></div>
          </div></article>);
      })}</div></section>;
}
