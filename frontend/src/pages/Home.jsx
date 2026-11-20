import { useId, useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import { AverageBookRating, compareRatings } from '../components/BookRating.jsx';
import OptionMenu from '../components/OptionMenu.jsx';
import AddShelfButton from '../components/AddShelfButton.jsx';
import TasteSummary from '../components/TasteSummary.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf } from '../readingProgress.js';

const NO_RECOMMENDATIONS = '추천할 도서가 아직 없어요.';

export default function Home(props) {
  const { api, revision, authenticated, requireLogin, searchBooks, showShelf, openBook } = props;
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const recommendationHeading = <div className="recommendation-heading"
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setHelpOpen(false);
    }}>
    <h2>추천 도서</h2>
    {authenticated && <button type="button" className="recommendation-help-button"
      aria-label="도서 추천 안내" aria-expanded={helpOpen} aria-controls={helpOpen ? helpId : undefined}
      onClick={() => setHelpOpen(open => !open)} onKeyDown={event => {
        if (event.key === 'Escape') setHelpOpen(false);
      }}>?</button>}
    {helpOpen && <div id={helpId} className="recommendation-help">
      <p>마이페이지에서 고른 선호 장르의 인기 도서를 먼저 보여드려요.</p>
      <p>선호 장르에 추천할 책이 없으면 전체 인기 도서를 보여드려요.</p>
    </div>}
  </div>;
  return <div className="home-page"><section className="hero"><div className="hero-copy"><p className="overline">나의 다음 페이지를 만나는 곳</p><h1>책을 찾고,<br />읽고, 기록하세요.</h1><p>다음에 읽을 책부터 오늘의 한 줄 감상까지.</p><button className="btn-primary" onClick={searchBooks}>책 둘러보기 →</button></div><div className="hero-photo" role="img" aria-label="청록색 책갈피가 꽂힌 펼친 책과 노트 일러스트" /></section>
    <section className="now-reading" aria-label="읽고 있는 책"><h2>읽고 있는 책</h2>{!authenticated ? <><p>로그인하고 독서를 이어가세요.</p><button className="btn-secondary" onClick={requireLogin}>로그인</button></> : shelf.loading ? <Loading /> : shelf.error ? <Empty error onRetry={shelf.retry}>{shelf.error}</Empty> : !shelf.data.some(book => statusOf(book) === 'Reading') ? <p>읽는 중인 책이 없어요. 내 책장에서 독서를 시작해보세요.</p> : <div className="reading-list">{shelf.data.filter(book => statusOf(book) === 'Reading').map(book => {
      const progress = progressOf(book);
      return <div className="reading-row" key={book.bookId}><button className="title-link" onClick={() => openBook(book)}>{book.title}</button><span>{progress.current ?? '?'} / {progress.total ?? '?'}쪽</span>{progress.percent !== null && <div className="progress" role="progressbar" aria-label={`${book.title} 독서 진행률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}><div className="progress-bar" style={{ width: `${progress.percent}%` }} /></div>}</div>;
    })}</div>}{authenticated && <button className="text-link" onClick={showShelf}>내 책장에서 보기 →</button>}</section>
    <section className="recommend">
      {authenticated ? <Recommendations {...props} shelf={shelf} heading={recommendationHeading} />
        : <><div className="section-heading">{recommendationHeading}</div>
          <Empty>로그인하면 인기 도서와 선호 장르 추천을 볼 수 있어요.</Empty></>}
    </section>
  </div>;
}

const emptyFilters = { genre: '', shelfCount: '', reactionCount: '', averageRating: '' };
const RECOMMENDATION_ORDERS = [
  ['', '인기순'], ['shelfCount', '책장에 많이 담은 순'], ['reactionCount', '반응 많은 순'], ['averageRating', '별점순'],
];

export function Recommendations({ api, revision, shelf, openBook, heading, showProfile = true, ...props }) {
  const profile = useResource(signal => showProfile ? api.taste(signal) : Promise.resolve(null), [api, revision, showProfile]);
  const recommendations = useResource(signal => api.recommendations(signal), [api, revision]);
  const [filters, setFilters] = useState(emptyFilters);
  const [sort, setSort] = useState('');
  const { genre, shelfCount, reactionCount, averageRating } = filters;
  const activeCount = [genre, shelfCount, reactionCount, averageRating].filter(Boolean).length;
  const genres = [...new Set(recommendations.data.map(book => book.genre).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ko'));
  const genreOptions = [['', '전체 장르'], ...(genre && !genres.includes(genre) ? [[genre, genre]] : []),
    ...genres.map(option => [option, option])];
  const shown = recommendations.data.filter(book =>
    (!genre || book.genre === genre) &&
    (!shelfCount || book.shelfCount >= Number(shelfCount)) &&
    (!reactionCount || book.reactionCount >= Number(reactionCount)) &&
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
        <label>반응 수 (최소)
          <input type="number" min="0" name="reactionCount" value={reactionCount} onChange={changeFilter} placeholder="제한 없음" />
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
    {heading ? <div className="section-heading recommendation-section-heading">{heading}{controls}</div> : controls}
    {showProfile && (profile.loading ? <Loading>취향을 알아보는 중이에요…</Loading>
      : profile.error ? <Empty error onRetry={profile.retry}>{profile.error}</Empty>
        : profile.data.preferredGenres?.length > 0 && <div className="taste-profile">
          <TasteSummary profile={profile.data} />
        </div>)}
    {recommendations.loading ? <Loading>추천 도서를 찾는 중이에요…</Loading>
      : recommendations.error ? <Empty error onRetry={recommendations.retry}>{recommendations.error}</Empty>
      : !recommendations.data.length ? <Empty>{NO_RECOMMENDATIONS}</Empty>
      : <>
        {shown.length === 0 ? <Empty>필터 조건에 맞는 추천 도서가 없어요.</Empty> :
          <div className="recommendation-grid">{shown.map(book => {
            const showDetails = () => openBook(shelf.data.find(item => item.bookId === book.bookId) || book);
            return <article className="recommendation-card" key={book.bookId}>
              <button className="cover-link" onClick={showDetails}><Cover src={book.cover} title={book.title} className="recommendation-cover" /></button>
              <button className="title-link" onClick={showDetails}>{book.title}</button>
              <p className="muted book-byline">{[book.author, book.publisher].filter(Boolean).join(' | ')}</p>
              <AverageBookRating rating={book.averageRating} />
              {book.reasons.length > 0 && <ul className="recommendation-reasons">{book.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
              <AddShelfButton {...props} api={api} book={book}
                owned={shelf.data.some(item => item.isbn13?.trim() === book.isbn13?.trim())}
                blocked={shelf.loading || !!shelf.error} />
            </article>;
          })}</div>}
      </>}
  </>;
}
