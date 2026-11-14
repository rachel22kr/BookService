import { useState } from 'react';
import { Cover, Empty, Loading, Heading } from '../components/UI.jsx';
import AddShelfButton from '../components/AddShelfButton.jsx';
import { useResource } from '../useResource.js';

// Reader's progress/review contract requires a real MyBookDto. Public search results never get fabricated progress.
export default function BookPreview({ book, reader, ...props }) {
  if (props.authenticated && Number.isFinite(book.currentPage) && book.bookId) return reader(book);
  return <Preview key={book.bookId || book.isbn13 || book.bookTitle} book={book} reader={reader} {...props} />;
}
function Preview({ book, reader, api, authenticated, revision, back, ...props }) {
  const [added, setAdded] = useState(null);
  const shelf = useResource(signal => authenticated ? api.shelf(signal) : Promise.resolve([]), [api, revision, authenticated]);
  const details = useResource(async signal => {
    if (book.isbn13) return api.lookup(book.isbn13, signal);
    if (book.title) return book;
    // Reviews retain a book ID even after shelf removal. The public DB list supports only keyword search.
    const catalog = await api.catalog(book.bookTitle, signal);
    const match = catalog.find(item => item.id === book.bookId);
    return match ? { ...match, title: match.title, bookId: match.id } : { title: book.bookTitle };
  }, [api, book.bookId, book.isbn13, book.bookTitle]);
  const owned = added || shelf.data.find(item => book.bookId ? item.bookId === book.bookId : item.isbn13?.trim() === book.isbn13?.trim());
  if (owned) return reader(owned);
  const info = details.data;
  return <section className="book-preview"><button className="back-button" onClick={back}>← 이전 화면으로</button>{details.loading ? <Loading /> : details.error ? <><Heading title={book.title || book.bookTitle} /><Empty error onRetry={details.retry}>{details.error}</Empty></> : <><Heading title={info.title} /><div className="preview-information"><Cover className="reader-cover" src={info.cover || book.cover} title={info.title} /><div><p>{info.author || '저자 정보 없음'}</p><p>{info.publisher || '출판사 정보 없음'}</p><p>{info.totalPages > 0 ? `${info.totalPages}쪽` : '전체 페이지 정보 없음'}</p><p>{info.genre || ''}</p><p>ISBN {info.isbn13 || book.isbn13 || '정보 없음'}</p><AddShelfButton {...props} api={api} authenticated={authenticated} book={{ ...info, isbn13: info.isbn13 || book.isbn13 }} owned={false} blocked={shelf.loading || !!shelf.error} onAdded={setAdded} /><p className="shelf-note">책장에 담으면 진행률과 기존 한줄평 화면을 이용할 수 있어요.</p></div></div></>}
    {shelf.error && <Empty error onRetry={shelf.retry}>{shelf.error}</Empty>}
    {!details.loading && !details.error && !info.isbn13 && !book.isbn13 && <Empty>도서 식별 정보가 부족해 여기서 담을 수 없어요. 책 검색에서 찾아 담아주세요.</Empty>}
  </section>;
}
