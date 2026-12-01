import { useEffect, useId, useRef, useState } from 'react';
import { ScrollTextarea } from './ScrollThumb.jsx';
import { Empty, Loading } from './UI.jsx';
import { memoBookKey, memoStorageKey, readMemo, readSavedMemos } from '../privateBookMemos.js';
import { DeleteConfirmation } from './ConfirmationDialog.jsx';
import thinkingCharacter from '../assets/characters/thinking-cutout.png';

export default function PrivateBookMemo({ api, userId, isbn13, bookId }) {
  const bookKey = memoBookKey({isbn13,bookId});
  if (!userId || !bookKey) return null;
  const storageKey = memoStorageKey(userId,bookKey);
  return <MemoEditor key={storageKey} api={api} bookId={bookId} storageKey={storageKey} />;
}

function MemoEditor({ api, bookId, storageKey }) {
  const empty = { id: 'draft', content: '', page: '' };
  const [memo, setMemo] = useState(empty);
  const [state, setState] = useState({ version: 0, memos: [], draft: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const panelId = useId();
  const [removingId, setRemovingId] = useState(null);
  const [legacy, setLegacy] = useState(() => {
    try { return { memos: readSavedMemos(storageKey), draft: readMemo(storageKey + '.draft.v2', storageKey) }; }
    catch { return { memos: [], draft: null }; }
  });
  const active = useRef(true);
  const pending = useRef(null);
  const original = useRef(empty);
  const busyRef = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  function display(entry) { return entry ? { ...entry, page: entry.page == null ? '' : String(entry.page) } : empty; }
  async function load(signal) {
    setLoading(true); setError('');
    try {
      const result = await api.memos(bookId, signal);
      if (!active.current || signal?.aborted) return;
      original.current = display(result.draft);
      setState(result); setMemo(original.current); setDirty(false); setEditing(!!result.draft && /^\d+$/.test(result.draft.id)); pending.current = null;
    } catch (e) { if (active.current && !signal?.aborted) setError(e.message); }
    finally { if (active.current && !signal?.aborted) setLoading(false); }
  }
  useEffect(() => { const controller = new AbortController(); load(controller.signal); return () => controller.abort(); }, [api, bookId]);
  useEffect(() => {
    if (!message || error) return;
    const timer = setTimeout(() => setMessage(''), 3000);
    return () => clearTimeout(timer);
  }, [message, error]);
  useEffect(() => {
    const warn = event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    const guard = event => {
      if (dirty && !window.confirm('저장하지 않은 메모가 있어요. 저장하지 않고 이동할까요?')) event.preventDefault();
    };
    window.addEventListener('bookmarked:before-navigate', guard);
    return () => { window.removeEventListener('beforeunload', warn); window.removeEventListener('bookmarked:before-navigate', guard); };
  }, [dirty]);
  function change(key, value) {
    const next = { ...memo, [key]: value };
    setMemo(next); setDirty(next.content !== original.current.content || next.page !== original.current.page); setMessage(''); pending.current = null;
  }
  async function mutate(body, success) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMessage('');
    try {
      const result = await api.changeMemo(bookId, { ...body, version: state.version });
      if (!active.current) return false;
      setState(result); setError(''); setMessage(success); return result;
    } catch (e) {
      if (active.current) {
        setError(e.message);
        if (e.status === 409) {
          try { const latest = await api.memos(bookId); if (active.current) setState(latest); }
          catch { /* Keep the input and allow a later retry. */ }
        }
      }
      return false;
    }
    finally { busyRef.current = false; if (active.current) setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget.tagName === 'FORM' ? event.currentTarget : event.currentTarget.form;
    if (!form.reportValidity()) return;
    if (!memo.content.trim()) return;
    const id = editing ? memo.id : (pending.current ??= crypto.randomUUID());
    if (await mutate({ type: 'save', memo: { id, content: memo.content, page: memo.page === '' ? null : Number(memo.page) } },
      '저장했어요.')) {
      setDirty(false);
      original.current = empty; setMemo(empty); setEditing(false); pending.current = null;
    }
  }
  async function importLegacy() {
    const normalize = (entry, index) => ({ id: 'legacy-' + String(entry.id ?? index).replace(/[^\w-]/g, '-'), content: entry.content, page: entry.page === '' || entry.page == null ? null : Number(entry.page) });
    const imported = await mutate({ type: 'import', memos: legacy.memos.map(normalize), draft: legacy.draft ? normalize(legacy.draft, 'draft') : null }, '브라우저 메모를 계정으로 가져왔어요. 기존 브라우저 저장본도 보관했어요.');
    if (imported) {
      if (!dirty && !editing && imported.draft) { original.current = display(imported.draft); setMemo(original.current); }
      setLegacy({ memos: [], draft: null });
      // Keep the source intact; deterministic legacy IDs make repeated imports safe.
    }
  }
  if (loading) return <section className="section-card private-book-memo"><Loading>내 메모를 불러오는 중이에요…</Loading></section>;
  if (error && !state.memos.length && !memo.content && !state.version) return <section className="section-card private-book-memo"><Empty error onRetry={() => load()}>{error}</Empty></section>;
  const tooLong = Array.from(memo.content).length > 5000;
  return <form className="section-card private-book-memo" onSubmit={save}>
    <div className="memo-heading">
      <div><h2 className="memo-title">나만 보는 메모</h2>
        <p className="muted">내 계정에 저장되며 나만 볼 수 있어요.</p></div>
      <img src={thinkingCharacter} alt="" aria-hidden="true" width="58" height="68" loading="lazy" />
      <button type="button" className="memo-toggle" aria-controls={panelId} aria-expanded={expanded} aria-label={expanded ? '나만 보는 메모 접기' : '나만 보는 메모 펼치기'} onClick={() => setExpanded(v => !v)} />
    </div>
    <div id={panelId} className="memo-panel" data-collapsed={!expanded}>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <label className="sr-only" htmlFor="private-book-memo">나만 보는 메모</label>
      <ScrollTextarea rows={3} id="private-book-memo" placeholder="기억하고 싶은 문장이나 생각을 적어보세요." value={memo.content} onChange={event => change('content', event.target.value)} />
      {tooLong && <p role="alert">메모는 5,000자까지 저장할 수 있어요.</p>}
      <div className="memo-actions">
        <button type="submit" className="btn-primary btn-sm" disabled={!memo.content.trim() || tooLong}>{busy ? '저장 중…' : '저장'}</button>
      </div>
      {(legacy.memos.length > 0 || legacy.draft) && <details className="memo-legacy"><summary>이전 브라우저 메모 가져오기</summary>
        <p>이 브라우저에 예전 메모 {legacy.memos.length}개{legacy.draft ? '와 작성 중인 초안' : ''}가 있어요. 내용을 확인한 뒤 계정으로 가져올 수 있어요.</p>
        <details><summary>브라우저 메모 확인</summary>{legacy.memos.map((m, i) => <p key={i}>{m.content}</p>)}{legacy.draft && <p>초안: {legacy.draft.content}</p>}</details>
        <button type="button" className="btn-secondary btn-sm" onClick={importLegacy}>내 계정으로 가져오기</button>
      </details>}
      {!state.memos.length && <p className="memo-empty">기억하고 싶은 문장을 남겨보세요.</p>}
      {state.memos.length > 0 && <ol className="private-memo-list" aria-label="저장한 메모">
        {state.memos.map(entry => <li key={entry.id} className="private-memo-item">
          <p>{entry.content}</p>
          <div className="private-memo-item-actions">
            <button type="button" className="btn-danger btn-sm" onClick={() => setRemovingId(entry.id)}>삭제</button>
          </div>
        </li>)}
      </ol>}
    </fieldset>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    </div>
    {removingId !== null && <DeleteConfirmation title="메모를 삭제할까요?" cancel={() => setRemovingId(null)} confirm={async () => {
      const id = removingId; setRemovingId(null);
      await mutate({ type: 'delete', id }, '메모를 삭제했어요.');
    }}>삭제한 메모는 되돌릴 수 없어요.</DeleteConfirmation>}
  </form>;
}
