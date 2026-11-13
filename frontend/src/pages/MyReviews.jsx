import { Cover, Empty, Loading, Heading, formatDate, ReviewEditForm, ReviewOwnerActions } from '../components/UI.jsx';
import { useResource } from '../useResource.js';
import { useReviewEditing } from '../useReviewEditing.js';
import { dateParts, parseTimestamp, REVIEW_TIME_ZONE } from '../dates.js';

export default function MyReviews({ api, revision, refresh, notify }) {
  const { data, loading, error, retry } = useResource(signal => api.mine(signal), [api, revision]);
  const editing = useReviewEditing({ api, notify, onChanged: refresh });
  const entries = data.map(review => ({ review, timestamp: parseTimestamp(review.createdAt) })).sort((a, b) => {
    if (a.timestamp === null) return b.timestamp === null ? 0 : 1;
    if (b.timestamp === null) return -1;
    return b.timestamp - a.timestamp;
  });
  const books = new Map();
  const months = new Map();
  for (const entry of entries) {
    const { review, timestamp } = entry;
    const previous = books.get(review.bookId);
    books.set(review.bookId, { title: review.bookTitle, cover: review.cover, count: (previous?.count ?? 0) + 1 });
    const date = timestamp === null ? null : dateParts(timestamp, REVIEW_TIME_ZONE);
    const month = date ? `${date.year}년 ${Number(date.month)}월` : '날짜 정보 없음';
    if (!months.has(month)) months.set(month, []);
    months.get(month).push(entry);
  }
  return <section className="history-page"><div className="sr-only"><Heading title="감상 기록">내가 쓴 모든 한줄평을 모아봅니다.</Heading></div>
    {loading ? <Loading /> : error ? <Empty error onRetry={retry}>{error}</Empty> : !data.length ? <Empty>아직 작성한 감상평이 없어요.</Empty> :
      <div className="history-layout"><aside className="history-summary" aria-label="감상 기록 요약"><div className="history-total">전체 ({data.length})</div>
        <ul>{[...books].map(([id, book]) => <li key={id}><Cover className="history-cover" src={book.cover} title={book.title} /><span>{book.title} ({book.count})</span></li>)}</ul></aside>
      <div className="history-timeline"><p className="shelf-note">작성 시각은 한국 시간 기준이에요.</p>{[...months].map(([month, reviews]) => <section className="history-month" key={month}><h2>{month}</h2><div className="history-entries">{reviews.map(({ review, timestamp }) => <article className="my-review-card" key={review.id}><Cover className="review-cover" src={review.cover} title={review.bookTitle} />
        <div className="body"><div className="book-name">{review.bookTitle} · {review.page}p</div>
          {editing.editingId === review.id ? <ReviewEditForm review={review} editing={editing} /> : <>
          <div className="review-content">{review.content}</div><div className="review-meta">{timestamp === null ? '날짜 정보 없음' : <time dateTime={new Date(timestamp).toISOString()}>{formatDate(review.createdAt, { timeZone: REVIEW_TIME_ZONE, includeYear: true })}</time>}</div>
          <ReviewOwnerActions review={review} editing={editing} /></>}</div></article>)}</div></section>)}</div></div>}
  </section>;
}
