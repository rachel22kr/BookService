import { useEffect, useMemo, useRef, useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import GenreResetButton from '../components/GenreResetButton.jsx';
import { useResource } from '../useResource.js';
import ManualBookForm, { BOOK_GENRES } from '../components/ManualBookForm.jsx';
import { addShelfBook } from '../components/AddShelfButton.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';
import { AverageBookRating, compareRatings } from '../components/BookRating.jsx';
import { Recommendations, RECOMMENDATION_LOGIN_MESSAGE } from './Home.jsx';
import ScrollThumb from '../components/ScrollThumb.jsx';
import OptionMenu from '../components/OptionMenu.jsx';
import GenreBrowseMenu, { BROWSE_REGIONS } from '../components/GenreBrowseMenu.jsx';

const SEARCH_FIELDS = {
  title: { label: '제목', inputLabel: '책 제목', placeholder: '책 제목을 입력하세요' },
  author: { label: '저자', inputLabel: '저자 이름', placeholder: '저자 이름을 입력하세요' },
  publisher: { label: '출판사', inputLabel: '출판사 이름', placeholder: '출판사 이름을 입력하세요' },
};
const POPULARITY_ORDERS = [['shelfCount', '책장에 많이 담은 순'], ['likeCount', '하트 많은 순']];
const SEARCH_ORDERS = [['accuracy', '정확도순'], ['latest', '최신 출판순'], ...POPULARITY_ORDERS, ['rating', '별점순']];
const BROWSE_ORDERS = [['accuracy', '인기순'], ...POPULARITY_ORDERS, ['rating', '별점순']];

function fitGenrePanel(menu) {
  if (!menu?.open) return;
  const panel = menu.querySelector('.search-genre-panel');
  const options = menu.querySelector('.search-genre-options');
  const { top, bottom } = menu.getBoundingClientRect();
  const above = top - 14;
  const below = window.innerHeight - bottom - 14;
  const contentHeight = panel.offsetHeight - options.clientHeight + options.scrollHeight;
  const opensUp = below < contentHeight && above > below;
  menu.classList.toggle('opens-up', opensUp);
  panel.style.setProperty('--genre-space', `${Math.max(0, opensUp ? above : below)}px`);
}

export default function Search({ api, revision, notify, refresh, authenticated = true, requireLogin, openBook, cache }) {
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  // Match the server: trim only; do not remove hyphens or convert ISBN-10.
  const owned = useMemo(() => new Set(shelf.data.map(book => book.isbn13?.trim()).filter(Boolean)), [shelf.data]);
  const likes = useResource(signal => authenticated ? api.likes(signal) : Promise.resolve([]), [api, revision, authenticated]);
  // ISBN13 → bookId. 하트를 누른 결과는 서버 재조회 없이 이 화면에서 바로 반영한다.
  const [likeOverrides, setLikeOverrides] = useState({});
  useEffect(() => setLikeOverrides({}), [revision]);
  const likedIds = useMemo(() => {
    const map = new Map(likes.data.map(book => [book.isbn13?.trim(), book.bookId]).filter(([isbn13]) => isbn13));
    for (const [isbn13, bookId] of Object.entries(likeOverrides)) bookId === null ? map.delete(isbn13) : map.set(isbn13, bookId);
    return map;
  }, [likes.data, likeOverrides]);
  const [liking, setLiking] = useState(null);
  const [keyword, setKeyword] = useState(cache?.keyword || '');
  const [field, setField] = useState(cache?.field || 'title');
  const [genres, setGenres] = useState(cache?.genres || []);
  const [order, setOrder] = useState(cache?.order || 'accuracy');
  const [draftGenres, setDraftGenres] = useState(genres);
  const [state, setState] = useState(cache?.state || { data: [], loading: false, searched: false, error: '' });
  const averages = useResource(signal => {
    const isbns = [...new Set(state.data.map(book => book.isbn13?.trim()).filter(Boolean))];
    return isbns.length && api.ratingsByIsbn ? api.ratingsByIsbn(isbns, signal) : Promise.resolve({});
  }, [api, state.data, revision]);
  const ratingOf = book => averages.data?.[book.isbn13?.trim()];
  // 책장에 많이 담은 순·하트 많은 순: 우리 서비스 독자 수 기준. 같으면 원래 순서 유지
  const byPopularity = order === 'shelfCount' || order === 'likeCount';
  const popularity = useResource(signal => {
    const isbns = [...new Set(state.data.map(book => book.isbn13?.trim()).filter(Boolean))];
    return byPopularity && isbns.length && api.popularityByIsbn ? api.popularityByIsbn(isbns, signal) : Promise.resolve({});
  }, [api, state.data, revision, byPopularity]);
  const countOf = book => popularity.data?.[book.isbn13?.trim()]?.[order] ?? 0;
  const books = order === 'rating'
    ? [...state.data].sort((a, b) => compareRatings(ratingOf(a), ratingOf(b)))
    : byPopularity ? [...state.data].sort((a, b) => countOf(b) - countOf(a)) : state.data;
  const [adding, setAdding] = useState(null);
  const [addResults, setAddResults] = useState({});
  const [validation, setValidation] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const addLock = useRef(false);
  const registered = useRef(new Set());
  const active = useRef(null);
  const genreMenu = useRef(null);
  const genreOptions = useRef(null);
  const fieldMenu = useRef(null);
  const searchInput = useRef(null);
  const submitted = useRef({
    keyword: cache?.submitted || '',
    field: cache?.submittedField || 'title',
    genres,
    sort: order === 'latest' ? 'latest' : 'accuracy',
    browse: cache?.submittedBrowse || null,
  });
  const browsing = submitted.current.browse;
  useEffect(() => {
    if (cache) Object.assign(cache, {
      keyword, field, genres, order,
      state: state.loading ? { data: [], loading: false, searched: false, error: '' } : state,
      submitted: submitted.current.keyword,
      submittedField: submitted.current.field,
      submittedBrowse: submitted.current.browse,
    });
  }, [cache, keyword, field, genres, order, state]);
  useEffect(() => {
    function closeOutside(event) {
      for (const menu of [genreMenu.current, fieldMenu.current]) {
        if (menu?.open && !menu.contains(event.target)) menu.open = false;
      }
    }
    const fitPanel = () => fitGenrePanel(genreMenu.current);
    document.addEventListener('pointerdown', closeOutside);
    window.addEventListener('resize', fitPanel);
    window.addEventListener('scroll', fitPanel);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('resize', fitPanel);
      window.removeEventListener('scroll', fitPanel);
    };
  }, []);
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
    runSearch({ keyword: keyword.trim(), field, genres, sort: order === 'latest' ? 'latest' : 'accuracy', browse: null });
  }
  // 국내도서/해외도서 → 장르를 고르면 그 장르의 인기 도서를 보여준다 (검색어·장르 필터와 별개)
  function browse(selected) {
    if (order === 'latest') setOrder('accuracy');
    runSearch({ ...submitted.current, keyword: '', browse: selected });
  }
  async function runSearch(criteria) {
    submitted.current = criteria;
    setValidation('');
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState({ data: [], loading: true, searched: true, error: '' });
    try {
      const data = criteria.browse
        ? await api.browse(criteria.browse.region, criteria.browse.genre, controller.signal)
        : await api.search(criteria.keyword, controller.signal, {
          field: criteria.field, genres: criteria.genres, ...(criteria.sort === 'latest' && { sort: 'latest' }),
        });
      if (!controller.signal.aborted) setState({ data, loading: false, searched: true, error: '' });
    } catch (e) {
      if (!controller.signal.aborted) setState({ data: [], loading: false, searched: true, error: e?.message || '검색 결과를 불러오지 못했어요.' });
    }
  }
  function changeOrder(next) {
    setOrder(next);
    const sort = next === 'latest' ? 'latest' : 'accuracy';
    if (submitted.current.keyword && submitted.current.sort !== sort) runSearch({ ...submitted.current, sort });
  }
  function applyGenres(next) {
    genreMenu.current.open = false;
    genreMenu.current.querySelector('summary').focus();
    if (genres.length === next.length && next.every(genre => genres.includes(genre))) return;
    setGenres(next);
    runSearch({ ...submitted.current, genres: next });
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
  const input = SEARCH_FIELDS[field];
  return <section className="search-page"><Heading title="책 검색">제목, 저자, 출판사로 다음에 읽을 책을 찾아보세요.</Heading>
    <form className="search-bar" role="search" onSubmit={search}>
      <details className="search-field-menu" ref={fieldMenu} onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary').focus();
        }
      }}>
        <summary role="button" aria-label={`검색 기준: ${input.label}`}>
          {input.label}
        </summary>
        <div className="search-field-panel option-menu-list" role="group" aria-label="검색 기준 선택">
          {Object.entries(SEARCH_FIELDS).map(([value, entry]) => <button type="button" key={value} aria-pressed={field === value}
            onClick={() => {
              setField(value);
              setValidation('');
              fieldMenu.current.open = false;
              searchInput.current.focus();
            }}>{entry.label}</button>)}
        </div>
      </details>
      <div className="search-input">
        <input ref={searchInput} aria-label={input.inputLabel} placeholder={input.placeholder} value={keyword} onChange={e => { setKeyword(e.target.value); setValidation(''); }} required />
      </div>
      <button className="search-submit" type="submit" aria-label="검색" title="검색">
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4 4" />
        </svg>
      </button>
    </form>
    <GenreBrowseMenu selected={browsing} onSelect={browse} />
    {validation && <Empty error>{validation}</Empty>}
    {shelf.error && <Empty error onRetry={shelf.retry}>책장 보유 여부를 확인하지 못했어요. {shelf.error}</Empty>}
    {likes.error && <Empty error onRetry={likes.retry}>읽고 싶은 책 목록을 확인하지 못했어요. {likes.error}</Empty>}
    <div className="result-count">
      <span aria-live="polite">{state.searched && !state.loading && !state.error
        ? browsing ? `${BROWSE_REGIONS[browsing.region]} › ${browsing.genre} 인기 도서 ${state.data.length}권` : `검색 결과 ${state.data.length}권`
        : '도서 탐색'}</span>
      {state.searched && <div className="book-list-controls">
        <OptionMenu label="도서 검색 결과 정렬" groupLabel="검색 결과 정렬 방식"
          options={browsing ? BROWSE_ORDERS : SEARCH_ORDERS} value={order} onChange={changeOrder} widthLabel="책장에 많이 담은 순" />
        {!browsing && <details className="search-genre-menu" ref={genreMenu}
        onToggle={event => fitGenrePanel(event.currentTarget)}
        onKeyDown={event => {
          if (event.key === 'Escape' && event.currentTarget.open) {
            event.currentTarget.open = false;
            event.currentTarget.querySelector('summary').focus();
          }
        }}>
        <summary className="btn-secondary" onClick={event => { if (!event.currentTarget.parentElement.open) setDraftGenres(genres); }}>
          장르별 보기{genres.length > 0 && ` (${genres.length})`}
        </summary>
        <form className="search-genre-panel" aria-label="장르 필터" onSubmit={event => { event.preventDefault(); applyGenres(draftGenres); }}>
          <div className="search-genre-frame">
          <div ref={genreOptions} className="search-genre-options">{BOOK_GENRES.map(genre => <label key={genre}>
            <input type="checkbox" checked={draftGenres.includes(genre)} onChange={event => {
              const { checked } = event.target;
              setDraftGenres(values => checked ? [...values, genre] : values.filter(value => value !== genre));
            }} />{genre}
          </label>)}</div>
          <ScrollThumb scrollRef={genreOptions} />
          </div>
          <div className="search-genre-actions">
            <button className="btn-secondary btn-sm" type="button" onClick={() => setDraftGenres([...BOOK_GENRES])}>전체 선택</button>
            <GenreResetButton label="장르 선택 초기화" onClick={() => setDraftGenres([])} />
            <button className="btn-primary btn-sm" type="submit">적용</button>
          </div>
        </form>
      </details>}</div>}
    </div>
    {order === 'rating' && averages.error && <Empty error onRetry={averages.retry}>평균 별점을 불러오지 못했어요.</Empty>}
    {byPopularity && popularity.error && <Empty error onRetry={popularity.retry}>정렬에 필요한 정보를 불러오지 못했어요.</Empty>}
    <div className="book-grid search-results" role="region" aria-label="도서 검색 결과">{state.loading ? <Loading>검색 중이에요…</Loading> : state.error ? <Empty error onRetry={() => runSearch(submitted.current)}>{state.error}</Empty> :
      !state.searched ? <Empty>{input.inputLabel}을 입력해 검색해보세요.</Empty> : !books.length ? <Empty>{browsing ? '이 장르의 인기 도서를 찾지 못했어요.' : genres.length ? '선택한 장르에 맞는 결과가 없어요.' : '결과 없음'}</Empty> : books.map((book, index) => {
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
          <div className="book-info"><button className="book-title title-link" onClick={showDetails}>{book.title}</button>
            <div className="book-author book-byline">{[book.author, book.publisher].filter(Boolean).join(' | ')}</div>
            <AverageBookRating rating={ratingOf(book)} /><div className="book-actions">
              <p className={`book-add-result book-add-feedback${result?.error ? ' book-add-error' : ''}`}
                role={result?.error ? 'alert' : 'status'}>{result?.message}</p>
              <div className="book-action-buttons">
                <button className={`btn-secondary btn-sm${isRegistered ? ' book-registered' : ''}`} disabled={adding !== null || !isbn13 || isRegistered || shelf.loading || !!shelf.error} onClick={() => add(isbn13)}>
                  {!authenticated ? '로그인하고 담기' : adding === isbn13 ? '추가 중…' : isRegistered ? '✓ 내 책장에 있음' : isbn13 && shelf.loading ? '책장 확인 중…' : isbn13 && shelf.error ? '보유 여부 확인 필요' : '+ 내 책장에 추가'}</button>
                {openBook && <button className="btn-secondary btn-sm" onClick={showDetails}>상세 보기</button>}
              </div>
              {!isbn13 && <p className="book-add-result">ISBN 정보가 없어 추가할 수 없어요.</p>}
            </div></div></article>);
      })}</div>
    {authenticated && state.searched && !state.loading && (manualOpen
      ? <ManualBookForm api={api} notify={notify} refresh={refresh} onClose={() => setManualOpen(false)} />
      : <div className="manual-book-cta"><span>찾는 책이 없나요?</span>
        <button type="button" className="btn-secondary btn-sm" onClick={() => setManualOpen(true)}>도서 직접 등록</button></div>)}
    <section className="recommend browse-recommendations" aria-labelledby="browse-recommendations-title">
      {authenticated
        ? <Recommendations api={api} revision={revision} notify={notify} refresh={refresh} authenticated={authenticated}
            requireLogin={requireLogin} openBook={openBook} shelf={shelf} showProfile={false} headingId="browse-recommendations-title" />
        : <><div className="section-heading"><h2 id="browse-recommendations-title">추천 도서</h2></div>
          <Empty>{RECOMMENDATION_LOGIN_MESSAGE}</Empty></>}
    </section>
  </section>;
}
