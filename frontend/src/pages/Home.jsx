import { useId, useState } from 'react';
import { Cover, Empty, Loading } from '../components/UI.jsx';
import AddShelfButton from '../components/AddShelfButton.jsx';
import TasteSummary from '../components/TasteSummary.jsx';
import { useResource } from '../useResource.js';
import { progressOf, statusOf } from '../readingProgress.js';

const RECOMMENDATION_GUIDANCE = '마이페이지에서 선호 장르를 고르거나 책장에 책을 두 권 이상 담아보세요.';

export default function Home(props) {
  const { api, revision, authenticated, requireLogin, searchBooks, showShelf, openBook } = props;
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  return <div className="home-page"><section className="hero"><div className="hero-copy"><p className="overline">나의 다음 페이지를 만나는 곳</p><h1>책을 찾고,<br />읽고, 기록하세요.</h1><p>다음에 읽을 책부터 오늘의 한 줄 감상까지.</p><button className="btn-primary" onClick={searchBooks}>책 둘러보기 →</button></div><div className="hero-photo" role="img" aria-label="청록색 책갈피가 꽂힌 펼친 책과 노트 일러스트" /></section>
    <section className="now-reading" aria-label="읽고 있는 책"><h2>읽고 있는 책</h2>{!authenticated ? <><p>로그인하고 독서를 이어가세요.</p><button className="btn-secondary" onClick={requireLogin}>로그인</button></> : shelf.loading ? <Loading /> : shelf.error ? <Empty error onRetry={shelf.retry}>{shelf.error}</Empty> : !shelf.data.some(book => statusOf(book) === 'Reading') ? <p>읽는 중인 책이 없어요. 내 책장에서 독서를 시작해보세요.</p> : <div className="reading-list">{shelf.data.filter(book => statusOf(book) === 'Reading').map(book => {
      const progress = progressOf(book);
      return <div className="reading-row" key={book.bookId}><button className="title-link" onClick={() => openBook(book)}>{book.title}</button><span>{progress.current ?? '?'} / {progress.total ?? '?'}쪽</span>{progress.percent !== null && <div className="progress" role="progressbar" aria-label={`${book.title} 독서 진행률`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percent}><div className="progress-bar" style={{ width: `${progress.percent}%` }} /></div>}</div>;
    })}</div>}{authenticated && <button className="text-link" onClick={showShelf}>내 책장에서 보기 →</button>}</section>
    <section className="recommend">
      <div className="section-heading">
        <div className="recommendation-heading"
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setHelpOpen(false);
          }}>
          <h2>나를 위한 도서 추천</h2>
          {authenticated && <button type="button" className="recommendation-help-button"
            aria-label="도서 추천 안내" aria-expanded={helpOpen} aria-controls={helpOpen ? helpId : undefined}
            onClick={() => setHelpOpen(open => !open)} onKeyDown={event => {
              if (event.key === 'Escape') setHelpOpen(false);
            }}>?</button>}
          {helpOpen && <div id={helpId} className="recommendation-help">
            <p>{RECOMMENDATION_GUIDANCE}</p>
            <p>독서 기록이 없으면 다른 독자에게 인기 있는 책이 추천될 수 있어요.</p>
          </div>}
        </div>
        <button className="text-link" onClick={searchBooks}>책 검색 →</button>
      </div>
      {authenticated ? <Recommendations {...props} shelf={shelf} />
        : <Empty>로그인하면 취향이 비슷한 독자와 추천 도서를 만날 수 있어요.</Empty>}
    </section>
  </div>;
}

export function Recommendations({ api, revision, shelf, openBook, ...props }) {
  const profile = useResource(signal => api.taste(signal), [api, revision]);
  const recommendations = useResource(signal => api.recommendations(signal), [api, revision]);
  return <>
    {profile.loading ? <Loading>취향을 알아보는 중이에요…</Loading>
      : profile.error ? <Empty error onRetry={profile.retry}>{profile.error}</Empty>
        : profile.data.preferredGenres?.length > 0 && <div className="taste-profile">
          <TasteSummary profile={profile.data} />
        </div>}
    {recommendations.loading ? <Loading>추천 도서를 찾는 중이에요…</Loading> : recommendations.error ? <Empty error onRetry={recommendations.retry}>{recommendations.error}</Empty> : !recommendations.data.length ? <Empty>{RECOMMENDATION_GUIDANCE}</Empty> : <div className="recommendation-grid">{recommendations.data.map(book => <article className="recommendation-card" key={book.bookId}><button className="cover-link" onClick={() => openBook(shelf.data.find(item => item.bookId === book.bookId) || book)}><Cover src={book.cover} title={book.title} className="recommendation-cover" /></button><button className="title-link" onClick={() => openBook(shelf.data.find(item => item.bookId === book.bookId) || book)}>{book.title}</button><p className="muted">{book.author}</p><ul className="recommendation-reasons">{book.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul><AddShelfButton {...props} api={api} book={book} owned={shelf.data.some(item => item.isbn13?.trim() === book.isbn13?.trim())} blocked={shelf.loading || !!shelf.error} /></article>)}</div>}
  </>;
}
