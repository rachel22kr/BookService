import { useEffect, useRef, useState } from 'react';
import { ScrollTextarea } from './ScrollThumb.jsx';
import { Field } from './UI.jsx';
import { Empty, Loading } from './UI.jsx';
import { DeleteConfirmation } from './ConfirmationDialog.jsx';
import thinkingCharacter from '../assets/characters/thinking.png';

export default function PrivateBookMemo({ api, userId, isbn13, bookId, totalPages }) {
  const bookKey = isbn13?.trim() || (bookId && `book-${bookId}`);
  if (!userId || !bookKey) return null;
  const storageKey = `bookmarked.privateMemo.${userId}.${bookKey}`;
  return <MemoEditor key={storageKey} api={api} bookId={bookId} storageKey={storageKey} totalPages={totalPages} />;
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

function MemoEditor({ api, bookId, storageKey, totalPages }) {
  const empty = { id: 'draft', content: '', page: '' };
  const [memo, setMemo] = useState(empty);
  const [state, setState] = useState({ version: 0, memos: [], draft: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState(false);
  const [removingId, setRemovingId] = useState(null);
  const [legacy, setLegacy] = useState(() => {
    try { return { memos: readSavedMemos(storageKey + '.saved.v3', storageKey), draft: readMemo(storageKey + '.draft.v2', storageKey) }; }
    catch { return { memos: [], draft: null }; }
  });
  const active = useRef(true);
  const pending = useRef(null);
  const busyRef = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  function display(entry) { return entry ? { ...entry, page: entry.page == null ? '' : String(entry.page) } : empty; }
  async function load(signal) {
    setLoading(true); setError('');
    try {
      const result = await api.memos(bookId, signal);
      if (!active.current || signal?.aborted) return;
      setState(result); setMemo(display(result.draft)); setDirty(false); setEditing(!!result.draft && result.draft.id !== 'draft' && !result.draft.id.startsWith('legacy-')); pending.current = null;
    } catch (e) { if (active.current && !signal?.aborted) setError(e.message); }
    finally { if (active.current && !signal?.aborted) setLoading(false); }
  }
  useEffect(() => { const controller = new AbortController(); load(controller.signal); return () => controller.abort(); }, [api, bookId]);
  useEffect(() => {
    const warn = event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    // Protect app navigation as well as tab close. Saving first avoids this prompt.
    const guard = event => {
      if (!dirty) return;
      const target = event.target.closest('.back-button, nav button, nav a, .brand, .account-profile, .logout');
      if (target && !target.closest('.private-book-memo') && !window.confirm('저장하지 않은 메모가 있어요. 저장하지 않고 이동할까요?')) {
        event.preventDefault(); event.stopPropagation();
      }
    };
    document.addEventListener('click', guard, true);
    return () => { window.removeEventListener('beforeunload', warn); document.removeEventListener('click', guard, true); };
  }, [dirty]);
  function change(key, value) {
    setMemo(previous => ({ ...previous, [key]: value })); setDirty(true); setMessage(''); pending.current = null;
  }
  async function mutate(body, success) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setMessage('');
    try {
      const result = await api.changeMemo(bookId, { ...body, version: state.version });
      if (!active.current) return false;
      setState(result); setMessage(success); return true;
    } catch (e) { if (active.current) setMessage(e.message); return false; }
    finally { busyRef.current = false; if (active.current) setBusy(false); }
  }
  async function save(event, draft = false) {
    event.preventDefault();
    const form = event.currentTarget.tagName === 'FORM' ? event.currentTarget : event.currentTarget.form;
    if (!form.reportValidity()) return;
    if (!draft && !memo.content.trim()) return;
    const id = editing ? memo.id : draft ? 'draft' : (pending.current ??= crypto.randomUUID());
    if (await mutate({ type: draft ? 'draft' : 'save', memo: { id, content: memo.content, page: memo.page === '' ? null : Number(memo.page) } },
      draft ? '작성 중인 메모를 계정에 임시저장했어요.' : '메모를 계정에 저장했어요.')) {
      setDirty(false);
      if (!draft) { setMemo(empty); setEditing(false); pending.current = null; }
    }
  }
  async function importLegacy() {
    const normalize = (entry, index) => ({ id: 'legacy-' + String(entry.id ?? index).replace(/[^\w-]/g, '-'), content: entry.content, page: entry.page === '' || entry.page == null ? null : Number(entry.page) });
    if (await mutate({ type: 'import', memos: legacy.memos.map(normalize), draft: legacy.draft ? normalize(legacy.draft, 'draft') : null }, '브라우저 메모를 계정으로 가져왔어요. 기존 브라우저 저장본도 보관했어요.')) {
      setLegacy({ memos: [], draft: null });
      // Keep the source intact; deterministic legacy IDs make repeated imports safe.
    }
  }
  if (loading) return <section className="section-card private-book-memo"><Loading>내 메모를 불러오는 중이에요…</Loading></section>;
  if (error) return <section className="section-card private-book-memo"><Empty error onRetry={() => load()}>{error}</Empty></section>;
  const tooLong = Array.from(memo.content).length > 5000;
  return <form className="section-card private-book-memo" onSubmit={save}>
    <div className="memo-heading">
      <div><h2 className="memo-title">나만 보는 메모</h2>
        <p className="muted">내 계정에 저장되며 나만 볼 수 있어요.</p></div>
      <img src={thinkingCharacter} alt="" aria-hidden="true" width="58" height="68" loading="lazy" />
    </div>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <Field id="private-book-memo-page" label="페이지 (선택)" type="number" min="1" max={totalPages > 0 ? totalPages : undefined} step="1"
        placeholder="쪽수(선택)" value={memo.page} onChange={event => change('page', event.target.value)} />
      <label className="sr-only" htmlFor="private-book-memo">나만 보는 메모</label>
      <ScrollTextarea id="private-book-memo" placeholder="기억하고 싶은 문장이나 생각을 적어보세요." value={memo.content} onChange={event => change('content', event.target.value)} />
      <p className="muted" role={tooLong ? 'alert' : undefined}>{Array.from(memo.content).length} / 5,000자{dirty ? ' · 저장하지 않은 변경사항' : ''}</p>
      <div className="memo-actions">
        <button type="button" className="btn-secondary btn-sm" disabled={tooLong} onClick={event => save(event, true)}>임시저장</button>
        <button type="submit" className="btn-primary btn-sm" disabled={!memo.content.trim() || tooLong}>{busy ? '저장 중…' : editing ? '수정 저장' : '저장'}</button>
      </div>
      {(legacy.memos.length > 0 || legacy.draft) && <div>
        <p>이 브라우저에 예전 메모 {legacy.memos.length}개{legacy.draft ? '와 작성 중인 초안' : ''}가 있어요. 내용을 확인한 뒤 계정으로 가져올 수 있어요.</p>
        <details><summary>브라우저 메모 확인</summary>{legacy.memos.map((m, i) => <p key={i}>{m.content}</p>)}{legacy.draft && <p>초안: {legacy.draft.content}</p>}</details>
        <button type="button" className="btn-secondary btn-sm" onClick={importLegacy}>내 계정으로 가져오기</button>
      </div>}
      {state.memos.length > 0 && <ol className="private-memo-list" aria-label="저장한 메모">
        {state.memos.map(entry => <li key={entry.id} className="private-memo-item">
          <p>{entry.content}</p>
          <div className="private-memo-item-actions">
            {entry.page !== null && <span className="private-memo-page">{entry.page}p</span>}
            <button type="button" className="btn-secondary btn-sm" onClick={() => {
              if (dirty && !window.confirm('작성 중인 내용을 버리고 이 메모를 수정할까요?')) return;
              setMemo(display(entry)); setEditing(true); setDirty(false); pending.current = null;
            }}>수정</button>
            <button type="button" className="btn-danger btn-sm" onClick={() => setRemovingId(entry.id)}>삭제</button>
          </div>
        </li>)}
      </ol>}
    </fieldset>
    {message && <p role="status">{message}</p>}
    <button type="button" className="text-link" disabled={busy} onClick={() => {
      if (!dirty || window.confirm('입력한 내용은 먼저 복사해주세요. 최신 메모를 불러올까요?')) load();
    }}>최신 메모 불러오기</button>
    {removingId !== null && <DeleteConfirmation title="메모를 삭제할까요?" cancel={() => setRemovingId(null)} confirm={async () => {
      const id = removingId; setRemovingId(null);
      await mutate({ type: 'delete', id }, '메모를 삭제했어요.');
    }}>삭제한 메모는 되돌릴 수 없어요.</DeleteConfirmation>}
  </form>;
}
