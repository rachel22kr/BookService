import { useEffect, useMemo, useRef, useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import ManualBookForm from '../components/ManualBookForm.jsx';
import { addShelfBook } from '../components/AddShelfButton.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';

export default function Search({ api, revision, notify, refresh, authenticated = true, requireLogin, openBook, cache }) {
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  // Match the server: trim only; do not remove hyphens or convert ISBN-10.
  const owned = useMemo(() => new Set(shelf.data.map(book => book.isbn13?.trim()).filter(Boolean)), [shelf.data]);
  const likes = useResource(signal => authenticated ? api.likes(signal) : Promise.resolve([]), [api, revision, authenticated]);
  // ISBN13 → bookId. 하트를 누른 결과는 서버 재조회 없이 이 화면에서 바로 반영한다.
  const [likeOverrides, setLikeOverrides] = useState({});
  const likedIds = useMemo(() => {
    const map = new Map(likes.data.map(book => [book.isbn13?.trim(), book.bookId]).filter(([isbn13]) => isbn13));
    for (const [isbn13, bookId] of Object.entries(likeOverrides)) bookId === null ? map.delete(isbn13) : map.set(isbn13, bookId);
    return map;
  }, [likes.data, likeOverrides]);
  const [liking, setLiking] = useState(null);
  const [keyword, setKeyword] = useState(cache?.keyword || '');
  const [state, setState] = useState(cache?.state || { data: [], loading: false, searched: false, error: '' });
  const [adding, setAdding] = useState(null);
  const [addResults, setAddResults] = useState({});
  const [validation, setValidation] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const addLock = useRef(false);
  const registered = useRef(new Set());
  const active = useRef(null);
  const submittedKeyword = useRef(cache?.submitted || '');
  useEffect(() => { if (cache) Object.assign(cache, { keyword, state: state.loading ? { data: [], loading: false, searched: false, error: '' } : state, submitted: submittedKeyword.current }); }, [cache, keyword, state]);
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
    if (!authenticated) return requireLogin?.();
    if (!isbn13 || addLock.current || shelf.loading || shelf.error || owned.has(isbn13) || registered.current.has(isbn13)) return;
    const controller = lifetime.current;
    addLock.current = true;
    setAdding(isbn13);
    setAddResults(results => ({ ...results, [isbn13]: null }));
    try {
      const added = await addShelfBook(api, isbn13);
      if (added.duplicate) throw new Error('이미 위시리스트에 등록된 책입니다.');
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
    if (!authenticated) return requireLogin?.();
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
  return <section className="search-page"><Heading title="책 검색">책 제목으로 다음에 읽을 책을 찾아보세요.</Heading>
    <form className="search-bar" role="search" onSubmit={search}>
      <div className="search-input">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4 4" /></svg>
        <input aria-label="책 제목" placeholder="책 제목을 입력하세요" value={keyword} onChange={e => { setKeyword(e.target.value); setValidation(''); }} required />
      </div>
      <button type="submit">검색</button>
    </form>
    {validation && <Empty error>{validation}</Empty>}
    {shelf.error && <Empty error onRetry={shelf.retry}>책장 보유 여부를 확인하지 못했어요. {shelf.error}</Empty>}
    {likes.error && <Empty error onRetry={likes.retry}>읽고 싶은 책 목록을 확인하지 못했어요. {likes.error}</Empty>}
    <div className="result-count">{state.searched && !state.loading && !state.error ? `검색 결과 ${state.data.length}권` : '도서 탐색'}</div>
    <div className="book-grid search-results">{state.loading ? <Loading>검색 중이에요…</Loading> : state.error ? <Empty error onRetry={() => runSearch(submittedKeyword.current)}>{state.error}</Empty> :
      !state.searched ? <Empty>책 제목을 입력해 검색해보세요.</Empty> : !state.data.length ? <Empty>결과 없음</Empty> : state.data.map((book, index) => {
        const isbn13 = book.isbn13?.trim();
        const result = addResults[isbn13];
        const isRegistered = owned.has(isbn13) || result?.registered;
        const liked = likedIds.has(isbn13);
        const shelfBook = isbn13 && shelf.data.find(item => item.isbn13?.trim() === isbn13);
        const showDetails = () => openBook?.(shelfBook || book);
        return (
        <article className="book-card" key={`${book.isbn13}-${index}`}><Cover className="book-cover" src={book.cover} title={book.title} />
          {isbn13 && <BookLikeButton className="search-like" title={book.title} pressed={liked}
            disabled={liking !== null || likes.loading || !!likes.error} onClick={() => toggleLike(isbn13)} />}
          <div className="book-info"><button className="book-title title-link" onClick={showDetails}>{book.title}</button><div className="book-author">{book.author}</div>
            <div className="book-pub">{book.publisher}</div><div className="book-actions">
              <p className="book-add-result book-add-feedback" role="status">{result && !result.error ? result.message : ''}</p>
              <div className="book-action-buttons">
                <button className={`btn-secondary btn-sm${isRegistered ? ' book-registered' : ''}`} disabled={adding !== null || !isbn13 || isRegistered || shelf.loading || !!shelf.error} onClick={() => add(isbn13)}>
                  {!authenticated ? '로그인하고 담기' : adding === isbn13 ? '추가 중…' : isRegistered ? '✓ 내 책장에 있음' : isbn13 && shelf.loading ? '책장 확인 중…' : isbn13 && shelf.error ? '보유 여부 확인 필요' : '+ 내 책장에 추가'}</button>
                {openBook && <button className="btn-secondary btn-sm" onClick={showDetails}>상세 보기</button>}
              </div>
              {!isbn13 && <p className="book-add-result">ISBN 정보가 없어 추가할 수 없어요.</p>}
              {result?.error && <p className="book-add-result book-add-error" role="alert">{result.message}</p>}
            </div></div></article>);
      })}</div>
    {authenticated && state.searched && !state.loading && (manualOpen
      ? <ManualBookForm api={api} notify={notify} refresh={refresh} onClose={() => setManualOpen(false)} />
      : <div className="manual-book-cta"><span>찾는 책이 없나요?</span>
        <button type="button" className="btn-secondary btn-sm" onClick={() => setManualOpen(true)}>도서 직접 등록</button></div>)}
  </section>;
}
