import { Cover, Empty, Heading, formatDate } from '../components/UI.jsx';
import { useResource } from '../useResource.js';

export default function MyReviews({ api, revision }) {
  const { data, loading, error } = useResource(signal => api.mine(signal), [api, revision]);
  return <section><Heading title="내 감상평">내가 쓴 모든 한줄평을 모아봅니다.</Heading>
    {loading ? <Empty>로딩 중…</Empty> : error ? <Empty error>{error}</Empty> : !data.length ? <Empty>아직 작성한 감상평이 없어요.</Empty> :
      data.map(review => <article className="my-review-card" key={review.id}><Cover className="review-cover" src={review.cover} title={review.bookTitle} />
        <div className="body"><div className="book-name">{review.bookTitle} · {review.page}p</div>
          <div className="review-content">{review.content}</div><div className="review-meta">{formatDate(review.createdAt)}</div></div></article>)}
  </section>;
}
