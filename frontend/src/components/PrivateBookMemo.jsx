import { useState } from 'react';
import { ScrollTextarea } from './ScrollThumb.jsx';
import { Field } from './UI.jsx';
import { DeleteConfirmation } from './ConfirmationDialog.jsx';

export default function PrivateBookMemo({ userId, isbn13, bookId, totalPages }) {
  const bookKey = isbn13?.trim() || (bookId && `book-${bookId}`);
  if (!userId || !bookKey) return null;
  const storageKey = `bookmarked.privateMemo.${userId}.${bookKey}`;
  return <MemoEditor key={storageKey} storageKey={storageKey} totalPages={totalPages} />;
}

function readMemo(key, legacyKey) {
  const stored = localStorage.getItem(key);
  if (stored !== null) {
    try {
      const { content, page } = JSON.parse(stored) ?? {};
      if (typeof content === 'string') return { content, page: Number.isSafeInteger(page) ? String(page) : '' };
    } catch { /* Try the older text-only memo. */ }
  }
  const content = localStorage.getItem(legacyKey);
  return content === null ? null : { content, page: '' };
}

function readSavedMemos(listKey, storageKey) {
  const stored = localStorage.getItem(listKey);
  if (stored !== null) {
    try {
      const entries = JSON.parse(stored);
      if (Array.isArray(entries)) {
        return entries.filter(entry => typeof entry?.content === 'string')
          .map((entry, index) => ({ ...entry, id: entry.id ?? `legacy-${index}` }));
      }
    } catch { /* Try the older single saved memo. */ }
  }
  const previous = readMemo(`${storageKey}.saved.v2`, `${storageKey}.saved`);
  return previous?.content.trim()
    ? [{ id: 'legacy-0', content: previous.content, page: previous.page ? Number(previous.page) : null }]
    : [];
}

function MemoEditor({ storageKey, totalPages }) {
  const draftKey = `${storageKey}.draft.v2`;
  const listKey = `${storageKey}.saved.v3`;
  const empty = { content: '', page: '' };
  const [memo, setMemo] = useState(() => {
    try { return readMemo(draftKey, storageKey) ?? empty; }
    catch { return empty; }
  });
  const [savedMemos, setSavedMemos] = useState(() => {
    try { return readSavedMemos(listKey, storageKey); }
    catch { return []; }
  });
  const [message, setMessage] = useState('');
  const [removingId, setRemovingId] = useState(null);
  const maxPage = totalPages > 0 ? totalPages : Number.MAX_SAFE_INTEGER;
  const entry = { content: memo.content, page: memo.page === '' ? null : Number(memo.page) };
  const canSave = memo.content.trim().length > 0;
  function change(key, value) {
    setMemo(previous => ({ ...previous, [key]: value }));
    setMessage('');
  }
  function writeSavedMemos(updated) {
    localStorage.setItem(listKey, JSON.stringify(updated));
    localStorage.removeItem(`${storageKey}.saved.v2`);
    localStorage.removeItem(`${storageKey}.saved`);
    setSavedMemos(updated);
  }
  function save(event) {
    event.preventDefault();
    if (!canSave) return;
    try {
      const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      writeSavedMemos([...readSavedMemos(listKey, storageKey), { ...entry, id }]);
      localStorage.removeItem(draftKey);
      localStorage.removeItem(storageKey);
      setMemo(empty);
      setMessage('');
    } catch { setMessage('이 브라우저에 메모를 저장할 수 없어요.'); }
  }
  function removeMemo(id) {
    try {
      writeSavedMemos(readSavedMemos(listKey, storageKey).filter(entry => entry.id !== id));
      setMessage('');
    } catch { setMessage('이 브라우저에서 메모를 삭제할 수 없어요.'); }
  }
  function saveDraft(event) {
    if (!event.currentTarget.form.reportValidity()) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify(entry));
      localStorage.removeItem(storageKey);
      setMessage('메모를 임시저장했어요.');
    } catch { setMessage('이 브라우저에 메모를 임시저장할 수 없어요.'); }
  }
  return <form className="section-card private-book-memo" onSubmit={save}>
    <h2 className="memo-title">나만 보는 메모</h2>
    <label className="sr-only" htmlFor="private-book-memo">나만 보는 메모</label>
    <Field id="private-book-memo-page" label="페이지 (선택)" hideLabel type="number" min="1" max={maxPage} step="1"
      placeholder="쪽수(선택)" value={memo.page} onChange={event => change('page', event.target.value)} />
    <ScrollTextarea id="private-book-memo" placeholder="기억하고 싶은 문장이나 생각을 적어보세요." value={memo.content} onChange={event => change('content', event.target.value)} />
    <div className="memo-actions">
      <button type="button" className="btn-secondary btn-sm" onClick={saveDraft}>임시저장</button>
      <button type="submit" className="btn-primary btn-sm" disabled={!canSave}>저장</button>
    </div>
    {message && <p role="status">{message}</p>}
    {savedMemos.length > 0 && <ol className="private-memo-list" aria-label="저장한 메모">
      {savedMemos.map(({ id, content, page }) => <li key={id} className="private-memo-item">
        <p>{content}</p>
        <div className="private-memo-item-actions">
          {Number.isSafeInteger(page) && <span className="private-memo-page">{page}p</span>}
          <button type="button" className="btn-danger btn-sm" onClick={() => setRemovingId(id)}>삭제</button>
        </div>
      </li>)}
    </ol>}
    {removingId !== null && <DeleteConfirmation title="메모를 삭제할까요?" cancel={() => setRemovingId(null)} confirm={() => {
      setRemovingId(null);
      removeMemo(removingId);
    }}>삭제한 메모는 되돌릴 수 없어요.</DeleteConfirmation>}
  </form>;
}
