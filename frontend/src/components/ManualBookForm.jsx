import { useRef, useState } from 'react';
import OptionMenu from './OptionMenu.jsx';

// 서버 src/books/Genre.ts BOOK_GENRES와 같은 목록
export const BOOK_GENRES = ['총류', '철학·심리', '종교', '사회과학', '자연과학', '기술·공학', '예술', '언어', '문학', '역사·지리', '시', '희곡', '소설', '에세이', '경제·경영'];
const GENRE_OPTIONS = [['', '선택 안 함'], ...BOOK_GENRES.map(genre => [genre, genre])];
const EMPTY = { title: '', author: '', totalPages: '', isbn13: '', publisher: '', genre: '' };
const SOURCE_MESSAGE = {
  manual: '새 책으로 등록했어요.',
  external: '공식 도서 정보가 있는 ISBN이라 공식 정보로 등록했어요.',
  existing: '이미 등록된 책이에요.',
};

// 검색에 나오지 않는 책 직접 등록 → 성공하면 내 책장에 추가
// 입력 검증의 기준은 서버이고, 여기서는 빈 칸·숫자 형식만 먼저 안내한다.
export default function ManualBookForm({ api, notify, refresh, onClose }) {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const lock = useRef(false);

  function input(name) {
    return {
      id: `manual-${name}`, name, value: values[name],
      'aria-invalid': errors[name] ? true : undefined,
      'aria-describedby': errors[name] ? `manual-${name}-error` : undefined,
      onChange: e => { setValues(v => ({ ...v, [name]: e.target.value })); setErrors(v => ({ ...v, [name]: undefined })); },
    };
  }
  function field(label, name, props = {}) {
    return <div className="field"><label htmlFor={`manual-${name}`}>{label}</label><input {...input(name)} {...props} />
      {errors[name] && <p className="field-error" id={`manual-${name}-error`}>{errors[name]}</p>}</div>;
  }

  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    const local = {};
    if (!values.title.trim()) local.title = '제목을 입력해주세요.';
    if (!values.author.trim()) local.author = '저자를 입력해주세요.';
    if (!/^\d+$/.test(values.totalPages.trim()) || Number(values.totalPages) < 1) local.totalPages = '전체 페이지 수를 1 이상의 숫자로 입력해주세요.';
    if (!values.isbn13.trim()) local.isbn13 = 'ISBN13을 입력해주세요.';
    setErrors(local);
    if (Object.keys(local).length) return;

    lock.current = true; setBusy(true); setResult(null);
    const body = {
      title: values.title, author: values.author, totalPages: Number(values.totalPages), isbn13: values.isbn13,
      publisher: values.publisher.trim() ? values.publisher : null, genre: values.genre || null,
    };
    let book;
    try {
      book = await api.registerBook(body);
    } catch (e) {
      const fieldErrors = Object.fromEntries(Object.entries(e?.errors ?? {}).map(([key, list]) => [key, [].concat(list).join(' ')]));
      setErrors(fieldErrors);
      setResult({ error: true, message: e?.message || '책을 등록하지 못했어요.' });
      lock.current = false; setBusy(false);
      return;
    }
    const registered = SOURCE_MESSAGE[book.source] ?? '등록했어요.';
    try {
      await api.add(book.isbn13);
      setResult({ message: `${registered} 내 책장에 추가했어요.` });
      setValues(EMPTY);
      notify('책장에 추가됨'); refresh();
    } catch (e) {
      setResult({ error: true, message: `${registered} 다만 책장에는 추가하지 못했어요: ${e?.message || '다시 시도해주세요.'}` });
    } finally { lock.current = false; setBusy(false); }
  }

  return <form className="manual-book-form" onSubmit={submit} noValidate aria-label="도서 직접 등록">
    <h2>도서 직접 등록</h2>
    <p className="manual-book-desc">검색에 나오지 않는 책을 등록해요. 등록한 정보는 다른 사용자에게도 보여요.</p>
    {field('제목', 'title', { maxLength: 200, required: true })}
    {field('저자', 'author', { maxLength: 100, required: true })}
    {field('전체 페이지 수', 'totalPages', { inputMode: 'numeric', required: true })}
    {field('ISBN13', 'isbn13', { inputMode: 'numeric', placeholder: '978-89-000-0000-0', required: true })}
    {field('출판사 (선택)', 'publisher', { maxLength: 100 })}
    <div className="field"><span className="field-caption">장르 (선택)</span>
      <OptionMenu label="장르 (선택)" options={GENRE_OPTIONS} value={values.genre}
        onChange={genre => setValues(v => ({ ...v, genre }))} />
      {errors.genre && <p className="field-error">{errors.genre}</p>}</div>
    <div className="manual-book-actions">
      <button type="submit" className="btn-primary" disabled={busy}>{busy ? '등록 중…' : '등록하고 책장에 추가'}</button>
      <button type="button" className="btn-secondary btn-sm" onClick={onClose}>닫기</button>
    </div>
    {result && <p className={`book-add-result${result.error ? ' book-add-error' : ''}`} role={result.error ? 'alert' : 'status'}>{result.message}</p>}
  </form>;
}
