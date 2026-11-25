import { useId, useState } from 'react';
import { ScrollTextarea } from './ScrollThumb.jsx';
import { Field } from './UI.jsx';
import { DeleteConfirmation } from './ConfirmationDialog.jsx';
import { memoBookKey, memoStorageKey, readMemo, readSavedMemos, removeSavedMemo, writeSavedMemos } from '../privateBookMemos.js';

export default function PrivateBookMemo({ userId, isbn13, bookId, totalPages }) {
  const bookKey = memoBookKey({ isbn13, bookId });
  if (!userId || !bookKey) return null;
  const storageKey = memoStorageKey(userId, bookKey);
  return <MemoEditor key={storageKey} storageKey={storageKey} totalPages={totalPages} />;
}

function MemoEditor({ storageKey, totalPages }) {
  const draftKey = `${storageKey}.draft.v2`;
  const empty = { content: '', page: '' };
  const [memo, setMemo] = useState(() => {
    try { return readMemo(draftKey, storageKey) ?? empty; }
    catch { return empty; }
  });
  const [savedMemos, setSavedMemos] = useState(() => {
    try { return readSavedMemos(storageKey); }
    catch { return []; }
  });
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const [message, setMessage] = useState('');
  const [removingId, setRemovingId] = useState(null);
  const maxPage = totalPages > 0 ? totalPages : Number.MAX_SAFE_INTEGER;
  const entry = { content: memo.content, page: memo.page === '' ? null : Number(memo.page) };
  const canSave = memo.content.trim().length > 0;
  function change(key, value) {
    setMemo(previous => ({ ...previous, [key]: value }));
    setMessage('');
  }
  function save(event) {
    event.preventDefault();
    if (!canSave) return;
    try {
      const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      const updated = [...readSavedMemos(storageKey), { ...entry, id }];
      writeSavedMemos(storageKey, updated);
      setSavedMemos(updated);
      localStorage.removeItem(draftKey);
      localStorage.removeItem(storageKey);
      setMemo(empty);
      setMessage('');
    } catch { setMessage('이 브라우저에 메모를 저장할 수 없어요.'); }
  }
  function removeMemo(id) {
    try {
      setSavedMemos(removeSavedMemo(storageKey, id));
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
    <div className="memo-heading">
      <h2 className="memo-title">나만 보는 메모</h2>
      <button type="button" className="memo-toggle" aria-controls={panelId} aria-expanded={expanded}
        aria-label={expanded ? '나만 보는 메모 접기' : '나만 보는 메모 펼치기'}
        onClick={() => setExpanded(value => !value)} />
    </div>
    <div id={panelId} className="memo-panel" data-collapsed={!expanded}>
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
    </div>
    {removingId !== null && <DeleteConfirmation title="메모를 삭제할까요?" cancel={() => setRemovingId(null)} confirm={() => {
      setRemovingId(null);
      removeMemo(removingId);
    }}>삭제한 메모는 되돌릴 수 없어요.</DeleteConfirmation>}
  </form>;
}
