import { useEffect, useRef, useState } from 'react';
import { Cover, Empty, Heading } from '../components/UI.jsx';

export default function Search({ api, notify, refresh }) {
  const [keyword, setKeyword] = useState('');
  const [state, setState] = useState({ data: [], loading: false, searched: false, error: '' });
  const [adding, setAdding] = useState(null);
  const active = useRef(null);
  useEffect(() => () => active.current?.abort(), []);
  async function search(event) {
    event.preventDefault();
    if (!keyword.trim()) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setState({ data: [], loading: true, searched: true, error: '' });
    try {
      const data = await api.search(keyword.trim(), controller.signal);
      if (!controller.signal.aborted) setState({ data, loading: false, searched: true, error: '' });
    } catch (e) {
      if (!controller.signal.aborted) setState({ data: [], loading: false, searched: true, error: e.message });
    }
  }
  async function add(isbn13) {
    if (adding !== null) return;
    setAdding(isbn13);
    try { await api.add(isbn13); notify('책장에 추가됨'); refresh(); }
    catch (e) { notify(e.message, true); }
    finally { setAdding(null); }
  }
  return <section><Heading title="책 검색">알라딘에서 검색해 책장에 추가하세요.</Heading>
    <form className="search-bar" onSubmit={search}><input aria-label="책 제목" placeholder="책 제목을 입력하세요" value={keyword} onChange={e => setKeyword(e.target.value)} required />
      <button>검색</button></form>
    <div className="book-grid">{state.loading ? <Empty>검색 중…</Empty> : state.error ? <Empty error>{state.error}</Empty> :
      state.searched && !state.data.length ? <Empty>결과 없음</Empty> : state.data.map((book, index) =>
        <article className="book-card" key={`${book.isbn13}-${index}`}><Cover className="book-cover" src={book.cover} title={book.title} />
          <div className="book-info"><div className="book-title">{book.title}</div><div className="book-author">{book.author}</div>
            <div className="book-pub">{book.publisher}</div><div className="book-actions">
              <button className="btn-secondary btn-sm" disabled={adding !== null} onClick={() => add(book.isbn13)}>
                {adding === book.isbn13 ? '추가 중…' : '+ 내 책장에 추가'}</button></div></div></article>)}</div>
  </section>;
}
