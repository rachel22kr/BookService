import { useState } from 'react';
import { Cover, Empty, Field, Heading, Review } from '../components/UI.jsx';
import { useResource } from '../useResource.js';

export default function Reader({ api, book, setBook, refresh, notify, back }) {
  const [currentPage, setCurrentPage] = useState(String(book.currentPage));
  const [page, setPage] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const reviews = useResource(signal => api.nearby(book, signal), [api, book.bookId, book.currentPage, revision]);
  async function saveProgress(event) {
    event.preventDefault();
    const value = Number(currentPage);
    if (currentPage.trim() === '' || !Number.isInteger(value) || value < 0) return notify('0 이상의 정수 페이지를 입력해주세요.', true);
    if (book.totalPages > 0 && value > book.totalPages) return notify(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`, true);
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.updatePage(book.bookId, value);
      setBook(updated); setCurrentPage(String(updated.currentPage));
      setRevision(value => value + 1); refresh(); notify('진행도 저장됨');
    } catch (e) { notify(e.message, true); }
    finally { setBusy(false); }
  }
  async function createReview(event) {
    event.preventDefault();
    const value = Number(page);
    if (!Number.isInteger(value) || value < 1 || !content.trim()) return notify('페이지와 내용을 입력해주세요.', true);
    if (value > book.currentPage) return notify(`현재 페이지(${book.currentPage})보다 뒤의 페이지에는 작성할 수 없습니다. 먼저 진행도를 갱신해주세요.`, true);
    if (book.totalPages > 0 && value > book.totalPages) return notify(`페이지는 총 페이지 수(${book.totalPages})를 넘을 수 없습니다.`, true);
    if (busy) return;
    setBusy(true);
    try {
      await api.review({ bookId: book.bookId, page: value, content: content.trim() });
      setPage(''); setContent(''); setRevision(value => value + 1); refresh(); notify('한줄평 등록됨');
    } catch (e) { notify(e.message, true); }
    finally { setBusy(false); }
  }
  return <section><Heading title={book.title}><button className="back-button" onClick={back}>← 책장으로</button></Heading>
    <div className="reader"><div className="reader-cover-block"><Cover src={book.cover} title={book.title} />
      <div className="reader-title">{book.title}</div><div className="reader-author">{book.author}</div>
      <form className="page-control" onSubmit={saveProgress}><label htmlFor="current-page">현재 읽고 있는 페이지</label>
        <div className="page-input-row"><input id="current-page" type="number" min="0" step="1" max={book.totalPages || undefined} required value={currentPage} onChange={e => setCurrentPage(e.target.value)} />
          <span>/ {book.totalPages || '?'}</span></div>
        <button className="btn-secondary btn-sm" style={{ marginTop: 8, width: '100%' }} disabled={busy}>진행도 저장 + 한줄평 새로고침</button></form></div>
      <div className="reader-main"><div className="section-card"><h2 className="section-title">📖 가까운 한줄평 <span className="badge">최대 5개, 내 페이지 이하만</span></h2>
        {reviews.loading ? <Empty>로딩 중…</Empty> : reviews.error ? <Empty error>{reviews.error}</Empty> : !reviews.data.length ?
          <Empty>현재 페이지 이하 한줄평이 없어요.</Empty> : reviews.data.map(review => <Review key={review.id} review={review} />)}</div>
        <form className="section-card" onSubmit={createReview}><h2 className="section-title">✏️ 한줄평 작성</h2>
          <Field label="페이지" id="review-page" type="number" min="1" step="1" placeholder="작성 페이지" required value={page} onChange={e => setPage(e.target.value)} />
          <div className="field"><label htmlFor="review-content">내용</label><textarea id="review-content" placeholder="이 페이지에서의 한 줄 감상…" required value={content} onChange={e => setContent(e.target.value)} /></div>
          <button className="btn-primary" style={{ width: 'auto', padding: '10px 20px' }} disabled={busy}>등록</button>
        </form></div></div></section>;
}
