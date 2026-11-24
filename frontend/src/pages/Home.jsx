import { useMemo, useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import { AverageBookRating, compareRatings } from '../components/BookRating.jsx';
import OptionMenu from '../components/OptionMenu.jsx';
import HelpHeading from '../components/HelpHeading.jsx';
import AddShelfButton from '../components/AddShelfButton.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';
import RecommendationTitle from '../components/RecommendationTitle.jsx';
import TasteSummary from '../components/TasteSummary.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf } from '../readingProgress.js';
import readingCharacter from '../assets/characters/reading-on-book.png';

const NO_RECOMMENDATIONS = '추천할 도서가 아직 없어요.';
export const RECOMMENDATION_LOGIN_MESSAGE = '로그인하면 인기 도서와 선호 장르 추천을 볼 수 있어요.';

export default function Home(props) {
  const { api, revision, authenticated, requireLogin, searchBooks, showShelf, openShelfTab, openBook } = props;
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const readingBooks = shelf.data.filter(book => statusOf(book) === 'Reading');
  const unreadBooks = shelf.data.filter(book => statusOf(book) === 'NotStarted');
  let reading = readingBooks[0];
  let remainingPages = Infinity;
  for (const book of readingBooks) {
    const { current, total } = progressOf(book);
    if (current === null || total === null) continue;
    const remaining = Math.max(0, total - current);
    if (remaining < remainingPages) {
      reading = book;
      remainingPages = remaining;
    }
  }
  const unread = unreadBooks.find(book => progressOf(book).total !== null) ?? unreadBooks[0];
  const shelfBook = reading ?? unread;
  const needsWishlist = authenticated && !shelf.loading && !shelf.error && !shelfBook;
  const wishlist = useResource(signal => needsWishlist && api.likes ? api.likes(signal) : Promise.resolve([]),
    [api, revision, needsWishlist]);
  // The likes endpoint returns the most recently added book first.
  const wishlistBook = needsWishlist ? wishlist.data[0] : null;
  const featuredBook = shelfBook ?? wishlistBook;
  let featuredAction = '책장에 담기';
  if (reading) {
    featuredAction = Number.isFinite(remainingPages) ? `완독까지 ${remainingPages}p` : '이어서 읽기';
  } else if (unread) {
    featuredAction = '읽으러 가기';
  }
  return <div className="home-page"><section className="hero hero-with-character"><div className="hero-copy"><p className="overline">나의 다음 페이지를 만나는 곳</p><h1>책을 찾고,<br />읽고, 기록하세요.</h1><p>다음에 읽을 책부터 오늘의 한 줄 감상까지.</p><button className="btn-primary" onClick={searchBooks}>책 둘러보기 →</button></div><div className="hero-character"><img src={readingCharacter} alt="펼친 책 위에서 독서하는 Bookmarked 캐릭터" width="320" height="290" fetchPriority="high" /></div></section>
    <section className="now-reading" aria-label="읽고 있는 책">
      <div className="now-reading-main">
        <div className="now-reading-heading">
          <h2>읽고 있는 책</h2>
          {authenticated && <button type="button" className="text-link" onClick={showShelf}>내 책장 →</button>}
        </div>
        {!authenticated ? <div className="now-reading-signin">
          <p>로그인하고 독서를 이어가세요.</p>
          <button type="button" className="btn-secondary" onClick={requireLogin}>로그인</button>
        </div> : shelf.loading ? <Loading />
          : shelf.error ? <Empty error onRetry={shelf.retry}>{shelf.error}</Empty>
          : readingBooks.length === 0 ? <p>읽는 중인 책이 없어요. 내 책장에서 독서를 시작해보세요.</p>
          : <ul className="reading-list">{readingBooks.map(book => {
            const { current, total, percent } = progressOf(book);
            return <li className="reading-row" key={book.bookId}>
              <span className="reading-page-count">{current ?? '?'} / {total ?? '?'}쪽</span>
              {percent !== null && <div className="progress" role="progressbar"
                aria-label={`${book.title} 독서 진행률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <div className={current > 0 ? 'progress-bar has-progress' : 'progress-bar'} style={{ width: `${percent}%` }} />
              </div>}
              <button type="button" className="title-link" onClick={() => openBook(book)}>{book.title}</button>
            </li>;
          })}</ul>}
      </div>
      {featuredBook && <aside className="now-reading-feature" aria-label="다음에 읽을 책">
        <Cover className="book-cover" src={featuredBook.cover} title={featuredBook.title} />
        <div className="now-reading-feature-info">
          <p className="now-reading-feature-title">{featuredBook.title}</p>
          {featuredBook.author && <p className="now-reading-feature-author">{featuredBook.author}</p>}
          <button type="button" className="text-link now-reading-feature-action"
            onClick={() => shelfBook ? openBook(shelfBook) : openShelfTab('liked')}>
            {featuredAction} <span aria-hidden="true">→</span>
          </button>
        </div>
      </aside>}
    </section>
    <section className="recommend">
      {authenticated ? <Recommendations {...props} shelf={shelf} />
        : <><div className="section-heading"><h2>추천 도서</h2></div>
          <Empty>{RECOMMENDATION_LOGIN_MESSAGE}</Empty></>}
    </section>
  </div>;
}

const emptyFilters = { genre: '', shelfCount: '', likeCount: '', averageRating: '' };
const RECOMMENDATION_ORDERS = [
  ['', '인기순'], ['shelfCount', '책장에 많이 담은 순'], ['likeCount', '하트 많은 순'], ['averageRating', '별점순'],
];

export function Recommendations({ api, revision, shelf, openBook, showProfile = true, ...props }) {
  const profile = useResource(signal => api.taste ? api.taste(signal) : Promise.resolve(null), [api, revision]);
  const recommendations = useResource(signal => api.recommendations(signal), [api, revision]);
  // 읽고 싶은 책(하트): 누른 결과는 서버 재조회 없이 바로 반영 (ISBN13 → bookId, 취소했으면 null)
  // 추천 도서가 있을 때만 하트 상태를 위해 목록을 가져온다
  const hasRecommendations = recommendations.data.length > 0;
  const likes = useResource(signal => hasRecommendations && api.likes ? api.likes(signal) : Promise.resolve([]),
    [api, revision, hasRecommendations]);
  const [likeOverrides, setLikeOverrides] = useState({});
  const [liking, setLiking] = useState(null);
  const likedIds = useMemo(() => {
    const map = new Map((likes.data || []).map(book => [book.isbn13?.trim(), book.bookId]).filter(([isbn13]) => isbn13));
    for (const [isbn13, bookId] of Object.entries(likeOverrides)) bookId === null ? map.delete(isbn13) : map.set(isbn13, bookId);
    return map;
  }, [likes.data, likeOverrides]);
  async function toggleLike(isbn13) {
    if (!isbn13 || liking !== null || likes.loading || likes.error) return;
    const likedId = likedIds.get(isbn13);
    setLiking(isbn13);
    try {
      if (likedId !== undefined) {
        await api.unlike(likedId);
        setLikeOverrides(values => ({ ...values, [isbn13]: null }));
        props.notify?.('좋아요를 취소했어요');
      } else {
        const liked = await api.like(isbn13);
        setLikeOverrides(values => ({ ...values, [isbn13]: liked.bookId }));
        props.notify?.('읽고 싶은 책에 담았어요');
      }
    } catch (e) {
      props.notify?.(e?.message || '좋아요를 처리하지 못했어요. 다시 시도해주세요.', true);
    } finally { setLiking(null); }
  }
  const hasTaste = showProfile && !profile.loading && !profile.error && profile.data.preferredGenres?.length > 0;
  const [filters, setFilters] = useState(emptyFilters);
  const [sort, setSort] = useState('');
  const { genre, shelfCount, likeCount, averageRating } = filters;
  const activeCount = [genre, shelfCount, likeCount, averageRating].filter(Boolean).length;
  const genres = [...new Set(recommendations.data.map(book => book.genre).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ko'));
  const genreOptions = [['', '전체 장르'], ...(genre && !genres.includes(genre) ? [[genre, genre]] : []),
    ...genres.map(option => [option, option])];
  const shown = recommendations.data.filter(book =>
    (!genre || book.genre === genre) &&
    (!shelfCount || book.shelfCount >= Number(shelfCount)) &&
    (!likeCount || book.likeCount >= Number(likeCount)) &&
    (!averageRating || (Number.isFinite(book.averageRating) && book.averageRating >= Number(averageRating))));
  if (sort === 'averageRating') shown.sort((a, b) => compareRatings(a.averageRating, b.averageRating));
  else if (sort) shown.sort((a, b) => (b[sort] ?? 0) - (a[sort] ?? 0));
  function changeFilter(event) {
    const { name, value, validity } = event.target;
    if (validity.valid) setFilters(current => ({ ...current, [name]: value }));
  }
  const controls = !recommendations.loading && !recommendations.error && recommendations.data.length > 0 && <div className="book-list-controls recommendation-controls">
    <OptionMenu label="추천 도서 정렬" options={RECOMMENDATION_ORDERS} value={sort} onChange={setSort} />
    <details className="recommendation-filter">
      <summary>필터{activeCount > 0 && ` (${activeCount})`}</summary>
      <div className="recommendation-filter-fields">
        <div className="recommendation-genre-choice">장르
          <OptionMenu label="추천 도서 장르" options={genreOptions} value={genre}
            onChange={value => setFilters(current => ({ ...current, genre: value }))} />
        </div>
        <label>담은 독자 수 (최소)
          <input type="number" min="0" name="shelfCount" value={shelfCount} onChange={changeFilter} placeholder="제한 없음" />
        </label>
        <label>하트 수 (최소)
          <input type="number" min="0" name="likeCount" value={likeCount} onChange={changeFilter} placeholder="제한 없음" />
        </label>
        <label>평균 별점 (최소)
          <input type="number" min="0" max="5" step="0.1" name="averageRating" value={averageRating}
            onChange={changeFilter} placeholder="제한 없음" />
        </label>
        <button type="button" className="btn-secondary btn-sm" disabled={!activeCount} onClick={() => setFilters(emptyFilters)}>초기화</button>
      </div>
    </details>
  </div>;
  return <>
    {showProfile ? <div className="section-heading recommendation-section-heading">
      <HelpHeading heading={<h2>추천 도서</h2>} label="도서 추천 안내">
        <p>마이페이지에서 고른 선호 장르의 인기 도서를 먼저 보여드려요.</p>
        <p>선호 장르에 추천할 책이 없으면 전체 인기 도서를 보여드려요.</p>
        {hasTaste && <div className="taste-profile"><TasteSummary profile={profile.data} /></div>}
      </HelpHeading>
      {controls}
    </div> : controls}
    {showProfile && (profile.loading ? <Loading>취향을 알아보는 중이에요…</Loading>
      : profile.error && <Empty error onRetry={profile.retry}>{profile.error}</Empty>)}
    {!recommendations.loading && !recommendations.error && <p className="muted recommendation-context">
      {profile.loading ? '추천 기준을 불러오는 중이에요…' : profile.error ? '선호 장르 정보를 불러오지 못했어요.'
        : !profile.data?.preferredGenres?.length ? '선호 장르가 없어 전체 인기 도서를 보여드려요.'
        : recommendations.data.length > 0 && !recommendations.data.some(book => profile.data.preferredGenres.includes(book.genre))
          ? '선택한 장르의 추천 도서가 없어 전체 인기 도서를 보여드려요.'
          : '저장한 선호 장르의 인기 도서를 보여드려요.'}
      {' '}인기순은 책장 담기 수와 도서 좋아요 수의 합을 기준으로 해요. 정렬과 필터는 현재 추천 목록에 적용돼요.
    </p>}
    {recommendations.loading ? <Loading>추천 도서를 찾는 중이에요…</Loading>
      : recommendations.error ? <Empty error onRetry={recommendations.retry}>{recommendations.error}</Empty>
      : !recommendations.data.length ? <Empty>{NO_RECOMMENDATIONS}</Empty>
      : <>
        {shown.length === 0 ? <Empty>필터 조건에 맞는 추천 도서가 없어요.</Empty> :
          <div className="recommendation-grid">{shown.map(book => {
            const showDetails = () => openBook(shelf.data.find(item => item.bookId === book.bookId) || book);
            return <article className="recommendation-card" key={book.bookId}>
              <button className="cover-link" onClick={showDetails}><Cover src={book.cover} title={book.title} className="recommendation-cover" /></button>
              <RecommendationTitle title={book.title} onClick={showDetails} />
              <p className="muted book-byline">{[book.author, book.publisher].filter(Boolean).join(' | ')}</p>
              <AverageBookRating rating={book.averageRating} />
              {book.reasons.length > 0 && <ul className="recommendation-reasons">{book.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
              <div className="recommendation-actions">
                <AddShelfButton {...props} api={api} book={book}
                  owned={shelf.data.some(item => item.isbn13?.trim() === book.isbn13?.trim())}
                  blocked={shelf.loading || !!shelf.error} />
                {book.isbn13?.trim() && api.like && <BookLikeButton title={book.title} pressed={likedIds.has(book.isbn13.trim())}
                  disabled={liking !== null || likes.loading || !!likes.error} onClick={() => toggleLike(book.isbn13.trim())} />}
              </div>
            </article>;
          })}</div>}
      </>}
  </>;
}
