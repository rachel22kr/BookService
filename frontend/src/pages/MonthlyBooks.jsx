import { useMemo, useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { addShelfBook } from '../components/AddShelfButton.jsx';
import ConfirmationDialog from '../components/ConfirmationDialog.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';

function monthLabel(month) {
  const [year, value] = (month || '').split('-');
  return year && value ? `${year}년 ${Number(value)}월` : '';
}

// 월간 도서: 지난달 전국 도서관 대출 순위 (도서관 정보나루)
export default function MonthlyBooks({ api, revision, refresh, notify, authenticated, userId, requireLogin, openBook }) {
  const monthly = useResource(signal => api.monthlyBooks(signal), [api]);
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const likes = useResource(signal => authenticated ? api.likes(signal) : Promise.resolve([]), [api, revision, authenticated]);
  // 이 화면에서 바로 담고 뺀 책·누른 하트는 서버 재조회 없이 반영 (ISBN13 → bookId, 뺐으면 null)
  const [shelfOverrides, setShelfOverrides] = useState({});
  const [shelving, setShelving] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);
  // 책장에서 뺄 때 확인 창: "다시 표시하지 않음"에 체크하고 뺀 경우에만 다음부터 묻지 않음 (사용자별, 이 브라우저에 저장)
  const skipRemoveKey = `bookmarked.skipShelfRemoveConfirm.${userId}`;
  const [skipRemoveConfirm, setSkipRemoveConfirm] = useState(() => {
    try { return localStorage.getItem(skipRemoveKey) === 'true'; } catch { return false; }
  });
  const [skipNextTime, setSkipNextTime] = useState(false);
  const [likeOverrides, setLikeOverrides] = useState({});
  const [liking, setLiking] = useState(null);
  const shelfBooks = useMemo(() => {
    const map = new Map(shelf.data.map(book => [book.isbn13?.trim(), book]).filter(([isbn13]) => isbn13));
    for (const [isbn13, bookId] of Object.entries(shelfOverrides))
      bookId === null ? map.delete(isbn13) : map.set(isbn13, { ...map.get(isbn13), bookId });
    return map;
  }, [shelf.data, shelfOverrides]);
  // 하트처럼 한 번 더 누르면 책장에서 뺀다. "다시 표시하지 않음"을 고르기 전까지는 매번 확인
  async function toggleShelf(book, confirmed = false) {
    if (!authenticated) return requireLogin?.();
    const isbn13 = book.isbn13;
    if (!isbn13 || shelving !== null || shelf.loading || shelf.error) return;
    const entry = shelfBooks.get(isbn13);
    if (entry && !confirmed && !skipRemoveConfirm) { setSkipNextTime(false); return setConfirmRemove(book); }
    if (entry && confirmed && skipNextTime) {
      setSkipRemoveConfirm(true);
      try { localStorage.setItem(skipRemoveKey, 'true'); } catch { /* 저장소를 못 쓰면 이 화면에서만 기억 */ }
    }
    setShelving(isbn13);
    try {
      if (entry) {
        await api.remove(entry.bookId);
        setShelfOverrides(values => ({ ...values, [isbn13]: null }));
        notify?.('내 책장에서 뺐어요');
      } else {
        const result = await addShelfBook(api, isbn13);
        if (result.book) setShelfOverrides(values => ({ ...values, [isbn13]: result.book.bookId }));
        notify?.(result.duplicate ? '이미 내 책장에 있는 책이에요.' : '책장에 추가됨');
      }
      refresh?.();
    } catch (e) {
      notify?.(e?.message || '내 책장을 바꾸지 못했어요. 다시 시도해주세요.', true);
    } finally { setShelving(null); setConfirmRemove(null); }
  }
  const likedIds = useMemo(() => {
    const map = new Map(likes.data.map(book => [book.isbn13?.trim(), book.bookId]).filter(([isbn13]) => isbn13));
    for (const [isbn13, bookId] of Object.entries(likeOverrides)) bookId === null ? map.delete(isbn13) : map.set(isbn13, bookId);
    return map;
  }, [likes.data, likeOverrides]);
  async function toggleLike(isbn13) {
    if (!authenticated) return requireLogin?.();
    if (!isbn13 || liking !== null || likes.loading || likes.error) return;
    const likedId = likedIds.get(isbn13);
    setLiking(isbn13);
    try {
      if (likedId !== undefined) {
        await api.unlike(likedId);
        setLikeOverrides(values => ({ ...values, [isbn13]: null }));
        notify?.('좋아요를 취소했어요');
      } else {
        const liked = await api.like(isbn13);
        setLikeOverrides(values => ({ ...values, [isbn13]: liked.bookId }));
        notify?.('읽고 싶은 책에 담았어요');
      }
    } catch (e) {
      notify?.(e?.message || '좋아요를 처리하지 못했어요. 다시 시도해주세요.', true);
    } finally { setLiking(null); }
  }
  const { month, books = [] } = monthly.data || {};
  return <section className="monthly-page">
    <Heading title="월간 도서">
      {month ? `${monthLabel(month)} 전국 도서관에서 가장 많이 빌린 책이에요.` : '지난달 전국 도서관에서 가장 많이 빌린 책이에요.'}
    </Heading>
    {monthly.loading ? <Loading>월간 인기 도서를 불러오는 중이에요…</Loading>
      : monthly.error ? <Empty error onRetry={monthly.retry}>{monthly.error}</Empty>
      : !books.length ? <Empty>아직 월간 인기 도서가 없어요.</Empty>
      : <ol className="monthly-list" aria-label={`${monthLabel(month)} 인기 도서 순위`}>
        {books.map(book => <li key={book.rank} className="monthly-item">
          <span className={`monthly-rank${book.rank <= 3 ? ' monthly-rank-top' : ''}`} aria-label={`${book.rank}위`}>{book.rank}</span>
          <Cover className="monthly-cover" src={book.cover} title={book.title} />
          <div className="monthly-info">
            <button type="button" className="book-title title-link" onClick={() => openBook?.(book)}>{book.title}</button>
            <div className="book-author book-byline">{[book.author, book.publisher].filter(Boolean).join(' | ')}</div>
            <div className="monthly-meta">{[book.genre, book.loanCount > 0 && `대출 ${book.loanCount.toLocaleString()}회`].filter(Boolean).join(' · ')}</div>
          </div>
          <div className="monthly-actions">
            {(() => {
              const inShelf = shelfBooks.has(book.isbn13);
              return <button type="button" className={`btn-secondary btn-sm monthly-shelf${inShelf ? ' is-owned' : ''}`}
                aria-pressed={authenticated ? inShelf : undefined} title={inShelf ? '다시 누르면 내 책장에서 빠져요' : undefined}
                disabled={authenticated && (shelving !== null || shelf.loading || !!shelf.error)} onClick={() => toggleShelf(book)}>
                {!authenticated ? '로그인하고 담기' : shelving === book.isbn13 ? (inShelf ? '빼는 중…' : '추가 중…')
                  : shelf.loading ? '책장 확인 중…' : shelf.error ? '책장 확인 필요' : inShelf ? '✓ 내 책장에 있음' : '+ 내 책장에 추가'}
              </button>;
            })()}
            <BookLikeButton title={book.title} pressed={likedIds.has(book.isbn13)}
              disabled={authenticated && (liking !== null || likes.loading || !!likes.error)} onClick={() => toggleLike(book.isbn13)} />
          </div>
        </li>)}
      </ol>}
    {confirmRemove && <ConfirmationDialog title="내 책장에서 뺄까요?" confirmLabel="빼기" confirmClass="btn-danger"
      busy={shelving !== null} pendingLabel="빼는 중…"
      cancel={() => setConfirmRemove(null)} confirm={() => toggleShelf(confirmRemove, true)}
      option={<label className="spoiler-warning-option">
        <input type="checkbox" checked={skipNextTime} onChange={event => setSkipNextTime(event.target.checked)} />
        다시 표시하지 않음
      </label>}>
      {shelfBooks.get(confirmRemove.isbn13)?.currentPage > 0
        ? `「${confirmRemove.title}」의 읽은 쪽수와 독서 상태 기록이 사라져요.`
        : `「${confirmRemove.title}」을(를) 내 책장에서 뺄게요.`}
    </ConfirmationDialog>}
    <p className="monthly-source">자료: 도서관 정보나루 인기대출도서 (어린이 도서 제외)</p>
  </section>;
}
