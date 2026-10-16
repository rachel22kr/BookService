import { useCallback, useEffect, useMemo, useState } from 'react';
import { createApi, readSession, saveSession } from './api.js';
import Auth from './pages/Auth.jsx';
import Shelf from './pages/Shelf.jsx';
import Search from './pages/Search.jsx';
import Reader from './pages/Reader.jsx';
import MyReviews from './pages/MyReviews.jsx';

export default function App() {
  const [session, setSession] = useState(readSession);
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
    saveSession(next); setSession(next); setPage('shelf'); setBook(null); setRevision(0); setMessage(null);
  }, []);
  const expired = useCallback(() => { changeSession(null); notify('로그인이 만료되었습니다. 다시 로그인해주세요.', true); }, [changeSession, notify]);
  const api = useMemo(() => createApi(session?.token, expired), [session?.token, expired]);
  const refresh = () => setRevision(value => value + 1);
  const shared = { api, revision, refresh, notify };
  return <>{!session ? <Auth api={api} onLogin={changeSession} /> :
    <div className="app show"><aside className="sidebar"><div className="brand">Sync</div>
      <div className="user-box"><div className="name">{session.user.name}</div><div className="email">{session.user.email}</div></div>
      <nav className="nav" aria-label="메인 메뉴">{[['shelf', '📚 내 책장'], ['search', '🔍 책 검색'], ['myreviews', '✍️ 내 감상평']].map(([key, label]) =>
        <button key={key} className={`nav-item ${(page === key || key === 'shelf' && page === 'reader') ? 'active' : ''}`}
          aria-current={(page === key || key === 'shelf' && page === 'reader') ? 'page' : undefined} onClick={() => setPage(key)}>{label}</button>)}
        <button className="nav-item logout" style={{ color: 'var(--danger)' }} onClick={() => changeSession(null)}>⤴ 로그아웃</button></nav></aside>
      <main className="main" key={session.user.id}>
        {page === 'shelf' && <Shelf {...shared} openBook={selected => { setBook(selected); setPage('reader'); }} />}
        {page === 'search' && <Search {...shared} />}
        {page === 'reader' && book && <Reader key={book.bookId} {...shared} book={book} setBook={setBook} back={() => setPage('shelf')} />}
        {page === 'myreviews' && <MyReviews {...shared} />}
      </main></div>}
    {message && <div className={`toast show ${message.error ? 'error' : ''}`} role={message.error ? 'alert' : 'status'}>{message.text}</div>}
  </>;
}
