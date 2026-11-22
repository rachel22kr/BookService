import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import { useResource } from '../useResource.js';

function monthLabel(month) {
  const [year, value] = (month || '').split('-');
  return year && value ? `${year}년 ${Number(value)}월` : '';
}

// 월간 도서: 지난달 전국 도서관 대출 순위 (도서관 정보나루)
export default function MonthlyBooks({ api, openBook }) {
  const monthly = useResource(signal => api.monthlyBooks(signal), [api]);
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
          <button type="button" className="btn-secondary btn-sm monthly-detail" onClick={() => openBook?.(book)}>상세 보기</button>
        </li>)}
      </ol>}
    <p className="monthly-source">자료: 도서관 정보나루 인기대출도서 (어린이 도서 제외)</p>
  </section>;
}
