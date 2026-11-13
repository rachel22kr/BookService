import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createApi, readSession, saveSession } from './api.js';
import Auth from './pages/Auth.jsx';
import Shelf from './pages/Shelf.jsx';
import LikedBooks from './pages/LikedBooks.jsx';
import Search from './pages/Search.jsx';
import Reader from './pages/Reader.jsx';
import MyReviews from './pages/MyReviews.jsx';

export default function App() {
  const [session, setSession] = useState(readSession);
  const sessionVersion = useRef(0);
  const version = sessionVersion.current;
  const isCurrent = useCallback(() => sessionVersion.current === version, [version]);
  const [page, setPage] = useState('shelf');
  const [book, setBook] = useState(null);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState(null);
  const notify = useCallback((text, error = false) => setMessage({ text, error }), []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 2500);
    return () => clearTimeout(timer);
  }, [message]);
  const changeSession = useCallback(next => {
    // A new login is a new session even if the server returns the same JWT.
    sessionVersion.current += 1;
    saveSession(next); setSession(next); setPage('shelf'); setBook(null); setRevision(0); setMessage(null);
  }, []);
  const expired = useCallback(() => {
    if (!isCurrent()) return;
    changeSession(null); notify('로그인이 만료되었습니다. 다시 로그인해주세요.', true);
  }, [changeSession, notify, isCurrent]);
  const api = useMemo(() => createApi(session?.token, expired, isCurrent), [session?.token, expired, isCurrent]);
  const refresh = () => setRevision(value => value + 1);
  // Mutation callbacks can outlive the screen and login that created them.
  const forSession = callback => (...args) => { if (isCurrent()) callback(...args); };
  const shared = { api, revision, refresh: forSession(refresh), notify: forSession(notify) };
  return <>{!session ? <Auth api={api} onLogin={changeSession} /> :
    <div className="app show"><header className="app-header"><div className="brand">Sync</div>
      <nav className="nav" aria-label="메인 메뉴">{[['shelf', '내 책장'], ['search', '책 검색'], ['myreviews', '감상 기록']].map(([key, label]) =>
        <button key={key} className={`nav-item ${(page === key || key === 'shelf' && page === 'reader') ? 'active' : ''}`}
          aria-current={(page === key || key === 'shelf' && page === 'reader') ? 'page' : undefined} onClick={() => setPage(key)}>{label}</button>)}
      </nav>
      <div className="account"><span className="avatar" aria-hidden="true">{session.user.name.slice(0, 1)}</span>
        <span className="account-name" title={session.user.email}>{session.user.name}</span>
        <button className="logout" onClick={() => changeSession(null)}>로그아웃</button></div></header>
      <main className="main" key={session.user.id}>
        {page === 'shelf' && <>
          <Shelf {...shared} searchBooks={() => setPage('search')} openBook={selected => { setBook(selected); setPage('reader'); }} />
          <LikedBooks {...shared} /></>}
        {page === 'search' && <Search {...shared} />}
        {page === 'reader' && book && <Reader key={book.bookId} {...shared} userId={session.user.id} book={book} setBook={forSession(setBook)} back={() => setPage('shelf')} />}
        {page === 'myreviews' && <MyReviews {...shared} />}
      </main></div>}
    {message && <div className={`toast show ${message.error ? 'error' : ''}`} role={message.error ? 'alert' : 'status'}>{message.text}</div>}
  </>;
}
