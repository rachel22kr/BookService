import { useEffect, useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf, READING_STATUS_LABELS } from '../readingProgress.js';
import LikedBooks from './LikedBooks.jsx';
import RemoveConfirmation from '../components/RemoveConfirmation.jsx';

function StatusSummary({ books }) {
  const counts = Object.keys(READING_STATUS_LABELS).map(status => [status, books.filter(book => statusOf(book) === status).length]);
  return <p className="shelf-note" aria-label="독서 상태 요약">
    {counts.map(([status, count]) => `${READING_STATUS_LABELS[status]} ${count}권`).join(' · ')}</p>;
}

export default function Shelf({ api, revision, refresh, notify, openBook, searchBooks, cache }) {
  const { data: books, loading, error, retry } = useResource(signal => api.shelf(signal), [api, revision]);
  const likes = useResource(signal => api.likes ? api.likes(signal) : Promise.resolve([]), [api, revision]);
  const [tab, setTab] = useState(cache?.tab || 'all');
  useEffect(() => { if (cache) cache.tab = tab; }, [cache, tab]);
  const shown = books.filter(book => tab === 'all' || statusOf(book) === tab);
  const [removing, setRemoving] = useState(null);
  const [confirming, setConfirming] = useState(null);
  async function remove(book) {
    if (removing !== null) return;
    setRemoving(book.bookId);
    try { await api.remove(book.bookId); notify('제거됨'); setConfirming(null); refresh(); }
    catch (e) { notify(e.message, true); }
    finally { setRemoving(null); }
  }
  return <section className="shelf-page"><Heading title="내 책장">읽고 있는 책과 다음에 읽을 책을 모아보세요.</Heading>
    <div className="shelf-toolbar">
      {searchBooks && <button type="button" className="btn-primary btn-sm" onClick={searchBooks}>+ 책 추가</button>}
    </div>
    <h2 className="shelf-section-title">전체 책장</h2>
    {!loading && !error && books?.length > 0 && <StatusSummary books={books} />}
    <div className="shelf-tabs" role="tablist" aria-label="독서 상태">{[['all', '전체'], ...Object.entries(READING_STATUS_LABELS), ['liked', '읽고 싶은 책']].map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{label} <span>{key === 'liked' ? likes.loading || likes.error ? '—' : likes.data.length : loading || error ? '—' : key === 'all' ? books.length : books.filter(book => statusOf(book) === key).length}</span></button>)}</div>
    {tab === 'liked' ? <><p className="shelf-note">좋아요로 모은 목록이에요. 독서 상태 및 전체 책장 권수와 별도로 관리해요.</p><LikedBooks api={api} revision={revision} refresh={refresh} notify={notify} openBook={openBook} /></> : <div className="shelf-grid">{loading ? <Loading /> : error ? <Empty error onRetry={retry}>{error}</Empty> : !books.length ?
      <Empty>아직 등록한 책이 없어요. 책 검색에서 추가해보세요.</Empty> : !shown.length ? <Empty>이 상태에 해당하는 책이 없어요.</Empty> : shown.map(book => {
        const { current, total, percent } = progressOf(book);
        const status = statusOf(book);
        return (
        <article key={book.bookId} className="shelf-card" onClick={() => openBook(book)}>
          <Cover className="book-cover" src={book.cover} title={book.title} />
          <div className="book-info"><button className="book-open" onClick={e => { e.stopPropagation(); openBook(book); }}>
            <div className="book-title">{book.title}</div><div className="book-author">{book.author}</div></button>
            <div className="shelf-progress">
              <div className="shelf-progress-heading">
                {status && <span className={`status-badge status-${status}`}>{READING_STATUS_LABELS[status]}</span>}
                <span className="shelf-page-count">{current ?? '?'} / {total ?? '?'} p</span>
              </div>
              {percent !== null ? <div className="shelf-progress-row">
                <div className="progress" role="progressbar" aria-label={`${book.title} 독서 진행률`} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-valuetext={`${percent}%`}>
                  <div className="progress-bar" style={{ width: `${percent}%` }} />
                </div>
                <span className="shelf-progress-percent">{percent}%</span>
              </div> : <p className="shelf-progress-text">진행률 계산 불가 · {total === null ? '전체 페이지 정보 없음' : '현재 페이지 정보 없음'}</p>}
            </div>
            <div className="shelf-actions">
              <button className="btn-danger btn-sm" disabled={removing !== null} onClick={e => { e.stopPropagation(); setConfirming(book); }}>제거</button>
            </div>
          </div></article>);
      })}</div>}
    {likes.error && <Empty error onRetry={likes.retry}>읽고 싶은 책 권수를 확인하지 못했어요. {likes.error}</Empty>}
    {confirming && <RemoveConfirmation book={confirming} busy={removing !== null} cancel={() => setConfirming(null)} confirm={() => remove(confirming)} />}</section>;
}
