import { useState } from 'react';
import { Cover, Empty, Heading } from '../components/UI.jsx';
import AddShelfButton from '../components/AddShelfButton.jsx';
import BookLikeButton from '../components/BookLikeButton.jsx';
import BookRating, { AverageBookRating, useBookRating } from '../components/BookRating.jsx';
import { useResource } from '../useResource.js';

// Reader's progress/review contract requires a real MyBookDto. Public search results never get fabricated progress.
export default function BookPreview({ book, reader, ...props }) {
  if (props.authenticated && Number.isFinite(book.currentPage) && book.bookId) return reader(book);
  return <Preview key={book.bookId || book.isbn13 || book.bookTitle} book={book} reader={reader} {...props} />;
}
function Preview({ book, reader, api, authenticated, revision, back, ...props }) {
  const [added, setAdded] = useState(null);
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const isbn = book.isbn13?.trim();
  const details = useResource(async signal => {
    if (isbn) return api.lookup(isbn, signal);
    if (book.title) return book;
    // Reviews retain a book ID even after shelf removal. The public DB list supports only keyword search.
    const catalog = await api.catalog(book.bookTitle, signal);
    const match = catalog.find(item => item.id === book.bookId);
    return match ? { ...match, title: match.title, bookId: match.id } : { title: book.bookTitle };
  }, [api, book.bookId, isbn, book.bookTitle]);
  const owned = added || shelf.data.find(item => book.bookId ? item.bookId === book.bookId : isbn && item.isbn13?.trim() === isbn);
  const info = details.loading || details.error ? book : details.data;
  const title = info.title || book.title || book.bookTitle || '책 정보';
  const pages = info.totalPages > 0 ? info.totalPages : book.totalPages;
  const unknownDetail = details.loading ? '—' : '정보 없음';
  const description = info.description || book.description;
  const genre = info.genre || book.genre;
  const detailIsbn = info.isbn13?.trim() || isbn;
  const ratingBookId = info.bookId || book.bookId;
  const rating = useBookRating(api, owned ? null : ratingBookId, owned ? null : detailIsbn);
  // 읽고 싶은 책(하트): 누른 결과는 서버 재조회 없이 바로 반영 (undefined = 서버 값, null = 취소함, 숫자 = 담은 bookId)
  const likes = useResource(signal => authenticated && api.likes ? api.likes(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const [likeOverride, setLikeOverride] = useState(undefined);
  const [liking, setLiking] = useState(false);
  const serverLikedId = likes.data.find(item => item.isbn13?.trim() === detailIsbn)?.bookId;
  const likedId = likeOverride === undefined ? serverLikedId : likeOverride ?? undefined;
  async function toggleLike() {
    if (!authenticated) return props.requireLogin?.();
    if (!detailIsbn || liking || likes.loading || likes.error) return;
    setLiking(true);
    try {
      if (likedId !== undefined) {
        await api.unlike(likedId);
        setLikeOverride(null);
        props.notify?.('좋아요를 취소했어요');
      } else {
        const liked = await api.like(detailIsbn);
        setLikeOverride(liked.bookId);
        props.notify?.('읽고 싶은 책에 담았어요');
      }
    } catch (e) {
      props.notify?.(e?.message || '좋아요를 처리하지 못했어요. 다시 시도해주세요.', true);
    } finally { setLiking(false); }
  }
  if (owned) return reader(owned);
  return <section className="book-preview">
    <button className="back-button" onClick={back}>← 이전 화면으로</button>
    <div className="preview-heading">
      <Heading title={title} />
      <div className="reader-author">{info.author || book.author || unknownDetail}</div>
      <div className="reader-average-rating">
        <AverageBookRating rating={rating.averageRating}
          fallback={<span className="preview-rating-hint">책을 읽고 별점을 남겨보세요.</span>} />
      </div>
    </div>
    <div className="preview-information">
      <div className="reader-cover-stack">
        <Cover className="reader-cover" src={info.cover || book.cover} title={title} />
        <BookRating api={api} bookId={authenticated ? ratingBookId : undefined} rating={rating}
          notify={props.notify} refresh={props.refresh} />
      </div>
      <div className="preview-details">
        <dl className="preview-metadata">
          <div><dt>출판사</dt><dd>{info.publisher || book.publisher || unknownDetail}</dd></div>
          <div><dt>전체 페이지</dt><dd>{pages > 0 ? `${pages}쪽` : unknownDetail}</dd></div>
          {genre && <div><dt>장르</dt><dd>{genre}</dd></div>}
          <div><dt>ISBN</dt><dd>{detailIsbn || unknownDetail}</dd></div>
        </dl>
        <div className="preview-actions">
          <AddShelfButton {...props} api={api} authenticated={authenticated} book={{ isbn13: detailIsbn }}
            owned={false} blocked={shelf.loading || !!shelf.error} onAdded={setAdded} />
          {detailIsbn && (!authenticated || (!shelf.loading && !shelf.error)) && <BookLikeButton title={title} pressed={likedId !== undefined}
            disabled={authenticated && (liking || likes.loading || !!likes.error)} onClick={toggleLike} />}
        </div>
        {detailIsbn && <p className="shelf-note">책장에 담으면 진행률과 기존 한줄평 화면을 이용할 수 있어요.</p>}
      </div>
      <section className="preview-description" aria-labelledby="preview-description-title">
        <h2 id="preview-description-title">책 소개</h2>
        {description && <p>{description}</p>}
        {details.loading && !description && <p className="preview-loading" role="status">
          <span className="state-spinner" aria-hidden="true" />책 소개를 불러오는 중이에요…
        </p>}
        {!details.loading && !details.error && !description && <p>등록된 책 소개가 없어요.</p>}
        {details.error && <div className="preview-lookup-error" role="alert">
          <p>추가 책 정보를 불러오지 못했어요. {details.error}</p>
          <button type="button" className="btn-secondary btn-sm" onClick={details.retry}>다시 시도</button>
        </div>}
      </section>
    </div>
    {shelf.error && <Empty error onRetry={shelf.retry}>{shelf.error}</Empty>}
    {!details.loading && !detailIsbn && <Empty>도서 식별 정보가 부족해 여기서 담을 수 없어요. 책 검색에서 찾아 담아주세요.</Empty>}
  </section>;
}
