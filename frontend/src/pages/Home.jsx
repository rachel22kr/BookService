import { useEffect, useMemo, useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import { AverageBookRating } from '../components/BookRating.jsx';
import OptionMenu from '../components/OptionMenu.jsx';
import { BOOK_GENRES } from '../components/ManualBookForm.jsx';
import HelpHeading from '../components/HelpHeading.jsx';
import AddShelfButton from '../components/AddShelfButton.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';
import RecommendationTitle from '../components/RecommendationTitle.jsx';
import TasteSummary from '../components/TasteSummary.jsx';
import readingCharacter from '../assets/characters/reading-on-book-cutout.png';
import HomeBookCarousel from '../components/HomeBookCarousel.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf } from '../readingProgress.js';

const NO_RECOMMENDATIONS = '추천할 도서가 아직 없어요.';
export const RECOMMENDATION_LOGIN_MESSAGE = '로그인하면 인기 도서와 선호 장르 추천을 볼 수 있어요.';

function remainingPages(book) {
  const { current, total } = progressOf(book);
  return current === null || total === null ? Infinity : Math.max(0, total - current);
}

export default function Home(props) {
  const { api, revision, authenticated, searchBooks, openShelfTab, openBook } = props;
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const readingBooks = shelf.data.filter(book => statusOf(book) === 'Reading').sort((a, b) => remainingPages(a) - remainingPages(b));
  return <div className="home-page"><section className="hero hero-with-character"><div className="hero-copy"><p className="overline">나의 다음 페이지를 만나는 곳</p><h1>책을 찾고,<br />읽고, 기록하세요.</h1><p>다음에 읽을 책부터 오늘의 한 줄 감상까지.</p><button className="btn-primary" onClick={searchBooks}>책 둘러보기 →</button></div><div className="hero-character"><img src={readingCharacter} alt="펼친 책 위에서 독서하는 Bookmarked 캐릭터" width="1174" height="1066" fetchPriority="high" /></div></section>
    {readingBooks.length > 0 && <section className="now-reading" aria-label="읽고 있는 책">
      <div className="section-heading">
        <h2>읽고 있는 책</h2>
        <button type="button" className="home-shelf-link"
          aria-label="내 책장 바로가기" onClick={() => openShelfTab('Reading')}>내 책장</button>
      </div>
      <HomeBookCarousel books={readingBooks} openBook={openBook} label="읽고 있는 책" showProgress />
    </section>}
    <section className="recommend">
      {authenticated ? <Recommendations {...props} shelf={shelf} compact />
        : <><div className="section-heading"><h2>추천 도서</h2></div>
          <Empty>{RECOMMENDATION_LOGIN_MESSAGE}</Empty></>}
    </section>
  </div>;
}

const genreOptions = [['', '전체 장르'], ...BOOK_GENRES.map(genre => [genre, genre])];
const emptyFilters = { genre: '', shelfCount: '', likeCount: '', averageRating: '' };
const RECOMMENDATION_ORDERS = [
  ['popular', '인기순'], ['shelfCount', '책장에 많이 담은 순'], ['likeCount', '하트 많은 순'], ['averageRating', '별점순'],
];

export function Recommendations({ api, revision, shelf, openBook, cache, showProfile = true, headingId, compact = false, ...props }) {
  const profile = useResource(signal => showProfile ? api.taste(signal) : Promise.resolve(null), [api, revision, showProfile]);
  const [sort, setSort] = useState(cache?.sort ?? 'popular');
  const [filters, setFilters] = useState(cache?.filters ?? emptyFilters);
  useEffect(() => { if (cache) Object.assign(cache, { sort, filters }); }, [cache, sort, filters]);
  const { genre, shelfCount, likeCount, averageRating } = filters;
  const recommendations = useResource(signal => api.recommendations(signal, sort, genre), [api, revision, sort, genre]);
  // 읽고 싶은 책(하트): 누른 결과는 서버 재조회 없이 바로 반영 (ISBN13 → bookId, 취소했으면 null)
  // 추천 도서가 있을 때만 하트 상태를 위해 목록을 가져온다
  const hasRecommendations = !compact && recommendations.data.length > 0;
  const likes = useResource(signal => hasRecommendations && api.likes ? api.likes(signal) : Promise.resolve([]),
    [api, revision, hasRecommendations]);
  const [likeOverrides, setLikeOverrides] = useState({});
  useEffect(() => setLikeOverrides({}), [revision]);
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
  const activeCount = [genre, shelfCount, likeCount, averageRating].filter(Boolean).length;
  const shown = recommendations.data.filter(book =>
    (!shelfCount || book.shelfCount >= Number(shelfCount)) &&
    (!likeCount || book.likeCount >= Number(likeCount)) &&
    (!averageRating || (Number.isFinite(book.averageRating) && book.averageRating >= Number(averageRating))));
  function openRecommendation(book) {
    openBook?.(shelf.data.find(item => (book.bookId != null && item.bookId === book.bookId) ||
      item.isbn13?.trim() === book.isbn13) || book);
  }
  function changeFilter(event) {
    const { name, value, validity } = event.target;
    if (validity.valid) setFilters(current => ({ ...current, [name]: value }));
  }
  const controls = <div className="book-list-controls recommendation-controls">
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
        <p>마이페이지에서 선호 장르를 고르면 해당 장르의 책을 선택한 기준으로 정렬해요. 장르의 인기순은 도서관 대출 순위부터 보여줘요.</p>
        <p>선호 장르를 고르지 않으면 인기순과 별점순은 월간 인기 도서 50권을 기준으로 보여줘요. 하트순과 책장순은 전체 도서의 사용자 통계를 기준으로 정렬해요.</p>
        {hasTaste && <div className="taste-profile"><TasteSummary profile={profile.data} /></div>}
      </HelpHeading>
      {controls}
    </div> : headingId && <div className="section-heading recommendation-section-heading">
      <h2 id={headingId}>추천 도서</h2>
      {controls}
    </div>}
    {showProfile && (profile.loading ? <Loading>취향을 알아보는 중이에요…</Loading>
      : profile.error && <Empty error onRetry={profile.retry}>{profile.error}</Empty>)}
    {recommendations.loading ? <Loading>추천 도서를 찾는 중이에요…</Loading>
      : recommendations.error ? <Empty error onRetry={recommendations.retry}>{recommendations.error}</Empty>
      : !recommendations.data.length ? <Empty>{NO_RECOMMENDATIONS}</Empty>
      : <>
        {shown.length === 0 ? <Empty>필터 조건에 맞는 추천 도서가 없어요.</Empty>
          : compact ? <HomeBookCarousel books={shown.slice(0, 20)} openBook={openRecommendation} label="추천 도서" />
          : <div className="recommendation-grid">{shown.map(book => {
            const showDetails = () => openRecommendation(book);
            return <article className="recommendation-card" key={book.isbn13}>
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
