import { useEffect, useMemo, useRef, useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import ManualBookForm from '../components/ManualBookForm.jsx';

export default function Search({ api, revision, notify, refresh }) {
  const shelf = useResource(signal => api.shelf(signal), [api, revision]);
  // Match the server: trim only; do not remove hyphens or convert ISBN-10.
  const owned = useMemo(() => new Set(shelf.data.map(book => book.isbn13?.trim()).filter(Boolean)), [shelf.data]);
  const likes = useResource(signal => api.likes(signal), [api, revision]);
  // ISBN13 → bookId. 하트를 누른 결과는 서버 재조회 없이 이 화면에서 바로 반영한다.
  const [likeOverrides, setLikeOverrides] = useState({});
  const likedIds = useMemo(() => {
    const map = new Map(likes.data.map(book => [book.isbn13?.trim(), book.bookId]).filter(([isbn13]) => isbn13));
    for (const [isbn13, bookId] of Object.entries(likeOverrides)) bookId === null ? map.delete(isbn13) : map.set(isbn13, bookId);
    return map;
  }, [likes.data, likeOverrides]);
  const [liking, setLiking] = useState(null);
  const [keyword, setKeyword] = useState('');
  const [state, setState] = useState({ data: [], loading: false, searched: false, error: '' });
  const [adding, setAdding] = useState(null);
  const [addResults, setAddResults] = useState({});
  const [validation, setValidation] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const addLock = useRef(false);
  const registered = useRef(new Set());
  const active = useRef(null);
  const submittedKeyword = useRef('');
  const lifetime = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    registered.current = new Set();
    setAddResults({});
    setAdding(null);
    setLikeOverrides({});
    setLiking(null);
    addLock.current = false;
    return () => { controller.abort(); active.current?.abort(); };
  }, [api]);
  function search(event) {
    event.preventDefault();
    if (!keyword.trim()) { setValidation('검색어를 입력해주세요.'); return; }
    setValidation('');
    submittedKeyword.current = keyword.trim();
    runSearch(submittedKeyword.current);
  }
  async function runSearch(query) {
    setValidation('');
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState({ data: [], loading: true, searched: true, error: '' });
    try {
      const data = await api.search(query, controller.signal);
      if (!controller.signal.aborted) setState({ data, loading: false, searched: true, error: '' });
    } catch (e) {
      if (!controller.signal.aborted) setState({ data: [], loading: false, searched: true, error: e?.message || '검색 결과를 불러오지 못했어요.' });
    }
  }
  async function add(isbn13) {
    if (!isbn13 || addLock.current || shelf.loading || shelf.error || owned.has(isbn13) || registered.current.has(isbn13)) return;
    const controller = lifetime.current;
    addLock.current = true;
    setAdding(isbn13);
    setAddResults(results => ({ ...results, [isbn13]: null }));
    try {
      await api.add(isbn13);
      if (!controller.signal.aborted) {
        registered.current.add(isbn13);
        setAddResults(results => ({ ...results, [isbn13]: { registered: true, message: '내 책장에 추가했어요.' } }));
      }
      notify('책장에 추가됨'); refresh();
    } catch (e) {
      const message = e?.message || '책장에 추가하지 못했어요. 다시 시도해주세요.';
      // Only this actual server response confirms ownership; limits/network failures do not.
      const duplicate = message === '이미 위시리스트에 등록된 책입니다.';
      if (!controller.signal.aborted) {
        if (duplicate) registered.current.add(isbn13);
        setAddResults(results => ({ ...results, [isbn13]: { registered: duplicate, error: true, message } }));
      }
      notify(message, true);
    }
    finally { if (!controller.signal.aborted) { addLock.current = false; setAdding(null); } }
  }
  async function toggleLike(isbn13) {
    if (!isbn13 || liking !== null || likes.loading || likes.error) return;
    const controller = lifetime.current;
    const likedId = likedIds.get(isbn13);
    setLiking(isbn13);
    try {
      if (likedId !== undefined) {
        await api.unlike(likedId);
        if (!controller.signal.aborted) setLikeOverrides(values => ({ ...values, [isbn13]: null }));
        notify('좋아요를 취소했어요');
      } else {
        const liked = await api.like(isbn13);
        if (!controller.signal.aborted) setLikeOverrides(values => ({ ...values, [isbn13]: liked.bookId }));
        notify('읽고 싶은 책에 담았어요');
      }
    } catch (e) {
      notify(e?.message || '좋아요를 처리하지 못했어요. 다시 시도해주세요.', true);
    } finally { if (!controller.signal.aborted) setLiking(null); }
  }
  return <section className="search-page"><div className="sr-only"><Heading title="책 검색">책을 검색해 책장에 추가하세요.</Heading></div>
    <form className="search-bar" onSubmit={search}><div className="search-input"><span aria-hidden="true">⌕</span><input aria-label="책 제목" placeholder="책 제목을 입력하세요" value={keyword} onChange={e => { setKeyword(e.target.value); setValidation(''); }} required /></div>
      <button>검색</button></form>
    {validation && <Empty error>{validation}</Empty>}
    {shelf.error && <Empty error onRetry={shelf.retry}>책장 보유 여부를 확인하지 못했어요. {shelf.error}</Empty>}
    {likes.error && <Empty error onRetry={likes.retry}>읽고 싶은 책 목록을 확인하지 못했어요. {likes.error}</Empty>}
    <div className="book-grid">{state.loading ? <Loading>검색 중이에요…</Loading> : state.error ? <Empty error onRetry={() => runSearch(submittedKeyword.current)}>{state.error}</Empty> :
      !state.searched ? <Empty>책 제목을 입력해 검색해보세요.</Empty> : !state.data.length ? <Empty>결과 없음</Empty> : state.data.map((book, index) => {
        const isbn13 = book.isbn13?.trim();
        const result = addResults[isbn13];
        const isRegistered = owned.has(isbn13) || result?.registered;
        const liked = likedIds.has(isbn13);
        return (
        <article className="book-card" key={`${book.isbn13}-${index}`}><Cover className="book-cover" src={book.cover} title={book.title} />
          {isbn13 && <button type="button" className={`like-toggle search-like${liked ? ' liked' : ''}`} aria-pressed={liked}
            aria-label={liked ? `${book.title} 좋아요 취소` : `${book.title} 읽고 싶은 책에 담기`}
            disabled={liking !== null || likes.loading || !!likes.error} onClick={() => toggleLike(isbn13)}>{liked ? '♥' : '♡'}</button>}
          <div className="book-info"><div className="book-title">{book.title}</div><div className="book-author">{book.author}</div>
            <div className="book-pub">{book.publisher}</div><div className="book-actions">
              <button className={`btn-secondary btn-sm${isRegistered ? ' book-registered' : ''}`} disabled={adding !== null || !isbn13 || isRegistered || shelf.loading || !!shelf.error} onClick={() => add(isbn13)}>
                {adding === isbn13 ? '추가 중…' : isRegistered ? '✓ 내 책장에 있음' : isbn13 && shelf.loading ? '책장 확인 중…' : isbn13 && shelf.error ? '보유 여부 확인 필요' : '+ 내 책장에 추가'}</button>
              {!isbn13 && <p className="book-add-result">ISBN 정보가 없어 추가할 수 없어요.</p>}
              {result && <p className={`book-add-result${result.error ? ' book-add-error' : ''}`} role={result.error ? 'alert' : 'status'}>{result.message}</p>}
            </div></div></article>);
      })}</div>
    {state.searched && !state.loading && (manualOpen
      ? <ManualBookForm api={api} notify={notify} refresh={refresh} onClose={() => setManualOpen(false)} />
      : <div className="manual-book-cta"><span>찾는 책이 없나요?</span>
        <button type="button" className="btn-secondary btn-sm" onClick={() => setManualOpen(true)}>도서 직접 등록</button></div>)}
  </section>;
}
