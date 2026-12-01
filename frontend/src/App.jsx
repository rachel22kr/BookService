import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApi, readSession, saveSession } from './api.js';
import Auth from './pages/Auth.jsx';
import BrandWordmark from './components/BrandWordmark.jsx';
import Shelf from './pages/Shelf.jsx';
import Search from './pages/Search.jsx';
import Reader from './pages/Reader.jsx';
import MyReviews from './pages/MyReviews.jsx';
import Home from './pages/Home.jsx';
import BookPreview from './pages/BookPreview.jsx';
import Profile from './pages/Profile.jsx';
import BestBooks from './pages/BestBooks.jsx';
import StoryBackdrop from './components/StoryBackdrop.jsx';

const privatePages = { shelf: '내 책장', myreviews: '감상 기록', profile: '마이페이지' };
const pages = ['home', 'search', 'best', 'auth', ...Object.keys(privatePages)];
function Brand({ onClick }) {
  return <button type="button" className="brand" onClick={onClick} aria-label="BookMarked 홈">
    <BrandWordmark />
  </button>;
}
function savedNavigation() {
  try { return JSON.parse(sessionStorage.getItem('bookmarked.navigation') || 'null'); } catch { return null; }
}
function publicBook(book) {
  if (!book) return null;
  const { bookId, isbn13, title, author, cover, totalPages, publisher, genre, bookTitle } = book;
  return { bookId, isbn13, title, author, cover, totalPages, publisher, genre, bookTitle };
}
function initialPage() {
  if (/[?&](code|error)=/.test(location.search)) return 'auth';
  const value = location.hash.slice(1);
  if (value === 'reader' && window.history.state?.book) return 'reader';
  return value === 'monthly' ? 'best' : pages.includes(value) ? value : 'home';
}
export default function App() {
  const [session, setSession] = useState(readSession);
  const sessionVersion = useRef(0);
  const version = sessionVersion.current;
  const isCurrent = useCallback(() => sessionVersion.current === version, [version]);
  const [page, setPage] = useState(initialPage);
  const pageRef = useRef(page); pageRef.current = page;
  const origin = useRef(window.history.state?.origin || savedNavigation()?.origin || 'home');
  const returnTo = useRef(sessionStorage.getItem('bookmarked.returnTo') || 'home');
  const searchCache = useRef(savedNavigation()?.search || {});
  const screenCache = useRef({ home: {}, searchRecommendations: {}, shelf: {}, reviews: {}, best: {} });
  const [book, setBook] = useState(window.history.state?.book || savedNavigation()?.book || null);
  const bookRef = useRef(book); bookRef.current = book;
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState(null);
  const notify = useCallback((text, error = false) => setMessage({ text, error }), []);
  const navigationEntry = useRef({ url: location.href, state: window.history.state, index: window.history.state?.bookmarkedIndex ?? 0 });
  const restoringNavigation = useRef(false);
  const navigate = useCallback((next, selected, from, checked = false) => {
    if (!checked && !window.dispatchEvent(new Event('bookmarked:before-navigate', { cancelable: true }))) return;
    const destination = next === 'monthly' ? 'best' : next;
    setPage(destination);
    const index = navigationEntry.current.index + 1;
    const state = { ...(destination === 'reader' ? { book: publicBook(selected), origin: from } : {}), bookmarkedIndex: index };
    window.history.pushState(state, '', `#${destination}`);
    navigationEntry.current = { url: location.href, state, index };
  }, []);
  useEffect(() => {
    window.history.replaceState({ ...window.history.state, bookmarkedIndex: navigationEntry.current.index }, '', location.href);
    navigationEntry.current.state = window.history.state;
    const sync = event => {
      if (event.type === 'hashchange' && (restoringNavigation.current || location.href === navigationEntry.current.url)) return;
      if (restoringNavigation.current) { restoringNavigation.current = false; return; }
      if (!window.dispatchEvent(new Event('bookmarked:before-navigate', { cancelable: true }))) {
        const delta = navigationEntry.current.index - (window.history.state?.bookmarkedIndex ?? navigationEntry.current.index);
        if (delta) { restoringNavigation.current = true; window.history.go(delta); }
        else window.history.pushState(navigationEntry.current.state, '', navigationEntry.current.url);
        return;
      }
      navigationEntry.current = { url: location.href, state: window.history.state, index: window.history.state?.bookmarkedIndex ?? navigationEntry.current.index };
      if (window.history.state?.book) {
        setBook(window.history.state.book);
        origin.current = window.history.state.origin || 'home';
      }
      setPage(initialPage());
    };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 2500);
    return () => clearTimeout(timer);
  }, [message]);
  const requireLogin = useCallback(() => {
    returnTo.current = pageRef.current === 'auth' ? 'home' : pageRef.current;
    sessionStorage.setItem('bookmarked.returnTo', returnTo.current);
    sessionStorage.setItem('bookmarked.navigation', JSON.stringify({ book: publicBook(bookRef.current), origin: origin.current, search: searchCache.current }));
    navigate('auth');
  }, [navigate]);
  const changeSession = useCallback(next => {
    if (!window.dispatchEvent(new Event('bookmarked:before-navigate', { cancelable: true }))) return;
    sessionVersion.current += 1;
    saveSession(next); setSession(next); setRevision(0); setMessage(null);
    if (next) {
      const target = returnTo.current === 'monthly' ? 'best' : returnTo.current;
      const selected = bookRef.current;
      sessionStorage.removeItem('bookmarked.returnTo');
      sessionStorage.removeItem('bookmarked.navigation');
      if (target === 'reader' && selected) {
        setBook(publicBook(selected));
        navigate('reader', selected, origin.current, true);
      } else navigate(pages.includes(target) && target !== 'auth' ? target : 'home', undefined, undefined, true);
    } else {
      setBook(null); searchCache.current = {};
      screenCache.current = { home: {}, searchRecommendations: {}, shelf: {}, reviews: {}, best: {} };
      returnTo.current = 'shelf';
      sessionStorage.removeItem('bookmarked.returnTo');
      sessionStorage.removeItem('bookmarked.navigation');
      navigate('auth', undefined, undefined, true);
    }
  }, [navigate]);
  const expired = useCallback(() => {
    if (!isCurrent()) return;
    const target = pageRef.current === 'reader' ? origin.current : pageRef.current;
    const cached = searchCache.current;
    changeSession(null);
    searchCache.current = cached;
    returnTo.current = target;
    sessionStorage.setItem('bookmarked.returnTo', target);
    notify('로그인이 만료되었습니다. 다시 로그인해주세요.', true);
  }, [changeSession, notify, isCurrent]);
  const api = useMemo(() => createApi(session?.token, expired, isCurrent), [session?.token, expired, isCurrent]);
  const forSession = callback => (...args) => { if (isCurrent()) callback(...args); };
  const openBook = selected => { origin.current = page; setBook(selected); navigate('reader', selected, page); };
  const openShelfTab = tab => {
    screenCache.current.shelf.tab = tab;
    navigate('shelf');
  };
  const shared = { api, revision, refresh: forSession(() => setRevision(value => value + 1)), notify: forSession(notify), authenticated: !!session, userId: session?.user.id, requireLogin, openBook };
  const privateTitle = privatePages[page];
  return <><div className="app show v4"><StoryBackdrop /><header className="app-header"><Brand onClick={() => navigate('home')} />
    <nav className="nav" aria-label="메인 메뉴">{[['home', '홈'], ['search', '책 검색'], ['shelf', '내 책장'], ['myreviews', '감상 기록'], ['best', '베스트']].map(([key, label]) =>
      <button key={key} className={`nav-item ${page === key ? 'active' : ''}`} aria-current={page === key ? 'page' : undefined} onClick={() => navigate(key)}>{label}</button>)}</nav>
    <div className="account">{session ? <><span className="avatar" aria-hidden="true">{session.user.name.slice(0, 1)}</span><span className="account-name" title={session.user.email}>{session.user.name} 님</span><button className="account-profile" aria-current={page === 'profile' ? 'page' : undefined} onClick={() => navigate('profile')}>마이페이지</button><button className="logout" onClick={() => changeSession(null)}>로그아웃</button></> : <a href="#auth" onClick={event => { event.preventDefault(); requireLogin(); }}>로그인</a>}</div></header>
    <main className="main" key={session ? `${session.user.id}-${version}` : 'guest'}>
      {page === 'auth' ? <Auth api={api} onLogin={changeSession} /> : privateTitle && !session ? <div className="login-prompt"><h1>{privateTitle}</h1><p>로그인하고 나만의 독서를 이어가세요.</p><button className="btn-primary" onClick={requireLogin}>로그인</button></div> : <>
        {page === 'home' && <Home {...shared} cache={screenCache.current.home} searchBooks={() => navigate('search')} openShelfTab={openShelfTab} />}
        {page === 'shelf' && <Shelf {...shared} cache={screenCache.current.shelf} searchBooks={() => navigate('search')} />}
        {page === 'search' && <Search {...shared} cache={searchCache.current} recommendationCache={screenCache.current.searchRecommendations} />}
        {page === 'reader' && book && <BookPreview {...shared} book={book} back={() => navigate(origin.current)} reader={owned => <Reader key={owned.bookId} {...shared} book={owned} userId={session?.user.id} setBook={forSession(setBook)} backLabel={{ search: '← 검색 결과로', home: '← 홈으로', myreviews: '← 감상 기록으로', best: '← 베스트로', monthly: '← 베스트로' }[origin.current]} back={() => navigate(origin.current)} />} />}
        {page === 'best' && <BestBooks {...shared} cache={screenCache.current.best} />}
        {page === 'myreviews' && <MyReviews {...shared} cache={screenCache.current.reviews} />}
        {page === 'profile' && <Profile {...shared} user={session.user} openShelfTab={openShelfTab}
          showReviews={() => navigate('myreviews')} />}
      </>}
    </main><footer className="site-footer"><Brand onClick={() => navigate('home')} /><span>책을 찾고, 읽고, 기록하는 곳</span></footer></div>
    {message && <div className={`toast show ${message.error ? 'error' : ''}`} role={message.error ? 'alert' : 'status'}>{message.text}</div>}
  </>;
}
