import shelfCharacter from '../assets/characters/quiet-reading.png';
import { useEffect, useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf, READING_STATUS_LABELS } from '../readingProgress.js';
import LikedBooks from './LikedBooks.jsx';
import RemoveConfirmation from '../components/RemoveConfirmation.jsx';
import HelpHeading from '../components/HelpHeading.jsx';
import { BulkSelectBar, SelectCheckbox, useBulkSelection } from '../components/BulkSelect.jsx';

export default function Shelf({ api, revision, refresh, notify, openBook, searchBooks, cache }) {
  const { data: books, loading, error, retry } = useResource(signal => api.shelf(signal), [api, revision]);
  const likes = useResource(async signal => {
    const data = api.likes ? await api.likes(signal) : [];
    return data.filter(book => book.inShelf !== true);
  }, [api, revision]);
  const [tab, setTab] = useState(cache?.tab || 'all');
  useEffect(() => { if (cache) cache.tab = tab; }, [cache, tab]);
  const shown = books.filter(book => tab === 'all' || statusOf(book) === tab);
  const [editing, setEditing] = useState(false);
  const isLiked = tab === 'liked';
  const editableBooks = isLiked ? likes.data : shown;
  const selection = useBulkSelection(editing ? editableBooks.map(book => book.bookId) : []);
  function changeTab(nextTab) {
    if (nextTab === tab) return;
    selection.clear();
    setEditing(false);
    setTab(nextTab);
  }
  const [removing, setRemoving] = useState(null);
  const [confirming, setConfirming] = useState(null);
  async function remove(book) {
    if (removing !== null) return;
    setRemoving(book.bookId);
    try { await api.remove(book.bookId); notify('제거됨'); setConfirming(null); refresh(); }
    catch (e) { notify(e.message, true); }
    finally { setRemoving(null); }
  }
  return <section className="shelf-page" data-editing={editing}>
    <HelpHeading heading={<h1 className="page-title">내 책장</h1>} label="내 책장 안내">
      <p>책 검색에서 책을 담고, 책을 열어 읽은 쪽수를 저장할 수 있어요.</p>
      <p><strong>전체</strong>에서는 책장에 담은 모든 책을, <strong>읽기 전·읽는 중·완독</strong>에서는 상태별로 책을 볼 수 있어요.</p>
      <p><strong>읽고 싶은 책</strong>은 좋아요로 모은 목록이에요. 책장에 담으면 읽기 전 목록으로 옮겨져요.</p>
    </HelpHeading>
    <div className="page-desc">읽고 있는 책과 다음에 읽을 책을 모아보세요.</div>
    <div className="shelf-toolbar">
      {(editing || editableBooks.length > 0) && <button type="button" className="list-edit-button" data-active={editing} disabled={removing !== null}
        onClick={() => { selection.clear(); setEditing(!editing); }}>
        {editing ? '편집 완료' : '편집'}
      </button>}
      {searchBooks && <button type="button" className="btn-primary btn-sm" onClick={searchBooks}>+ 책 추가</button>}
    </div>
    <div className="shelf-tab-row">
      <div className="shelf-tabs" role="tablist" aria-label="독서 상태">{[['all', '전체'], ...Object.entries(READING_STATUS_LABELS), ['liked', '읽고 싶은 책']].map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} onClick={() => changeTab(key)}>{label} <span>{key === 'liked' ? likes.loading || likes.error ? '—' : likes.data.length : loading || error ? '—' : key === 'all' ? books.length : books.filter(book => statusOf(book) === key).length}</span></button>)}</div>
      {editing && editableBooks.length > 0 && <div className="shelf-tab-actions">
        <BulkSelectBar selectLast selection={selection} total={editableBooks.length}
          actionLabel={isLiked ? '빼기' : '제거'} doneLabel={isLiked ? '읽고 싶은 책에서 뺐어요.' : '책장에서 제거했어요.'}
          confirmTitle={count => isLiked ? `${count}권을 읽고 싶은 책에서 뺄까요?` : `${count}권을 책장에서 제거할까요?`}
          pendingLabel={isLiked ? '빼는 중…' : '제거 중…'}
          confirmMessage={isLiked ? '선택한 책의 하트가 취소됩니다. 내 책장에 담긴 책은 그대로 남아요.'
            : '선택한 책의 읽은 페이지가 초기화됩니다. 남긴 한줄평은 유지됩니다.'}
          remove={bookId => isLiked ? api.unlike(bookId) : api.remove(bookId)} notify={notify} refresh={refresh} />
      </div>}
    </div>
    {isLiked ? <LikedBooks likes={likes} selection={editing ? selection : undefined} api={api} refresh={refresh} notify={notify} openBook={openBook} /> : <div className="shelf-grid">{loading ? <Loading /> : error ? <Empty error onRetry={retry}>{error}</Empty> : !books.length ?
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
              </div> : <p className="shelf-progress-text">{total === null ? '전체 페이지 정보 없음' : '진행률 계산 불가 · 현재 페이지 정보 없음'}</p>}
            </div>
            {editing && <div className="shelf-actions">
              <SelectCheckbox selection={selection} id={book.bookId} label={book.title} />
              <button className="btn-danger btn-sm" disabled={removing !== null} onClick={e => { e.stopPropagation(); setConfirming(book); }}>제거</button>
            </div>}
          </div></article>);
      })}</div>}
    {tab !== 'liked' && likes.error && <Empty error onRetry={likes.retry}>읽고 싶은 책 권수를 확인하지 못했어요. {likes.error}</Empty>}
    {confirming && <RemoveConfirmation book={confirming} busy={removing !== null} cancel={() => setConfirming(null)} confirm={() => remove(confirming)} />}</section>;
}
