import { useId, useState } from 'react';
import { BulkSelectBar, SelectCheckbox, useBulkSelection } from '../components/BulkSelect.jsx';
import { DeleteConfirmation } from '../components/ConfirmationDialog.jsx';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import { memoBookKey, memoStorageKey, readMemoHistory, removeSavedMemo } from '../privateBookMemos.js';
import { useResource } from '../useResource.js';

const deleteError = '이 브라우저에서 메모를 삭제할 수 없어요.';
const selectionId = (bookKey, memoId) => JSON.stringify([bookKey, memoId]);

export default function MemoHistory({ api, revision, userId, openBook, notify }) {
  const [history, setHistory] = useState(() => {
    try { return { books: readMemoHistory(userId) }; }
    catch { return { books: [], error: true }; }
  });
  const [expandedBooks, setExpandedBooks] = useState(() => new Set());
  const [editMode, setEditMode] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const listId = useId();
  const hasMemos = history.books.length > 0;
  const shelf = useResource(signal => hasMemos && api.shelf ? api.shelf(signal) : Promise.resolve([]), [api, revision, hasMemos]);
  const visibleIds = editMode ? history.books.flatMap(({ bookKey, memos }) =>
    expandedBooks.has(bookKey) ? memos.map(({ id }) => selectionId(bookKey, id)) : []) : [];
  const selection = useBulkSelection(visibleIds);

  function toggleBook(bookKey) {
    setExpandedBooks(current => {
      const next = new Set(current);
      if (!next.delete(bookKey)) next.add(bookKey);
      return next;
    });
  }

  function toggleEditMode() {
    selection.clear();
    setEditMode(current => !current);
  }

  function remove(id) {
    const [bookKey, memoId] = JSON.parse(id);
    let memos;
    try {
      memos = removeSavedMemo(memoStorageKey(userId, bookKey), memoId);
    } catch {
      throw new Error(deleteError);
    }
    setHistory(current => ({
      books: current.books.flatMap(book => book.bookKey !== bookKey ? [book] : memos.length ? [{ bookKey, memos }] : []),
    }));
  }

  function confirmSingleRemoval() {
    try {
      remove(confirming);
      notify?.('메모를 삭제했어요.');
    } catch (error) {
      notify?.(error.message, true);
    } finally {
      setConfirming(null);
    }
  }

  if (history.error) return <Empty error>이 브라우저에서 메모를 불러올 수 없어요.</Empty>;
  if (!hasMemos) return <Empty>아직 저장한 개인 메모가 없어요.</Empty>;
  if (shelf.loading) return <Loading />;

  const booksByKey = new Map(shelf.data.flatMap(book => [
    [memoBookKey(book), book],
    [`book-${book.bookId}`, book],
  ]));

  return <div className="history-memos">
    <div className="history-memos-toolbar">
      {editMode && <BulkSelectBar selection={selection} total={visibleIds.length} actionLabel="삭제" doneLabel="삭제했어요."
        confirmTitle={count => `메모 ${count}개를 삭제할까요?`} pendingLabel="삭제 중…"
        confirmMessage="삭제한 메모는 되돌릴 수 없어요."
        remove={remove} notify={notify} />}
      <button type="button" className="list-edit-button" data-active={editMode} onClick={toggleEditMode}>
        {editMode ? '편집 완료' : '편집'}
      </button>
    </div>
    {history.books.map(({ bookKey, memos }) => {
      const book = booksByKey.get(bookKey);
      const title = book?.title || '도서 정보 없음';
      const expanded = expandedBooks.has(bookKey);
      const panelId = `${listId}-${encodeURIComponent(bookKey)}`;
      return <article key={bookKey} className="my-review-card">
        <Cover className="review-cover" src={book?.cover} title={title} />
        <div className="body">
          <div className="history-memo-heading">
            <h2 className="history-memo-title">{book && openBook
              ? <button type="button" className="book-name title-link" onClick={() => openBook(book)}>{title}</button>
              : title}</h2>
            <button type="button" className="history-memo-toggle" aria-controls={panelId} aria-expanded={expanded}
              aria-label={`${title} 메모 ${memos.length}개 ${expanded ? '접기' : '펼치기'}`} onClick={() => toggleBook(bookKey)}>
              {expanded ? '접기' : `펼치기 (${memos.length})`}
            </button>
          </div>
          {!book && <div className="review-meta">{bookKey.startsWith('book-')
            ? `도서 번호 ${bookKey.slice(5)}` : `ISBN ${bookKey}`}</div>}
          <div id={panelId} hidden={!expanded}>
            {expanded && <ol className="private-memo-list">
              {memos.map(({ id, content, page }, index) => {
                const memoSelectionId = selectionId(bookKey, id);
                const label = `${title} ${index + 1}번째 메모`;
                return <li key={id} className="private-memo-item">
                  <p className="review-content">{content}</p>
                  {Number.isSafeInteger(page) && <span className="private-memo-page">{page}p</span>}
                  {editMode && <div className="history-memo-controls">
                    <SelectCheckbox selection={selection} id={memoSelectionId} label={label} />
                    <button type="button" className="btn-danger btn-sm" aria-label={`${label} 삭제`}
                      onClick={() => setConfirming(memoSelectionId)}>삭제</button>
                  </div>}
                </li>;
              })}
            </ol>}
          </div>
        </div>
      </article>;
    })}
    {confirming !== null && <DeleteConfirmation title="메모를 삭제할까요?" cancel={() => setConfirming(null)} confirm={confirmSingleRemoval}>
      삭제한 메모는 되돌릴 수 없어요.
    </DeleteConfirmation>}
  </div>;
}
