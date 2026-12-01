import React, { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
import { startGoogleLogin } from './oauth.js';
import Home, { Recommendations } from './pages/Home.jsx';
import Search from './pages/Search.jsx';
import MyReviews from './pages/MyReviews.jsx';
import Shelf from './pages/Shelf.jsx';
import BookPreview from './pages/BookPreview.jsx';
import Reader from './pages/Reader.jsx';
import PrivateBookMemo from './components/PrivateBookMemo.jsx';
import { createApi } from './api.js';

const book = { bookId: 9, isbn13: '9788936434120', title: '실제 응답 도서', author: '작가', totalPages: 100, cover: '', currentPage: 10, status: 'Reading' };
const suggestion = { ...book, currentPage: undefined, status: undefined, reasons: ['비슷한 독자가 읽은 책'], score: 0.7 };
const profile = { group: { genre: '소설', memberCount: 4 }, similarReaderCount: 3, preferredGenres: ['소설'], topGenres: [{ genre: '소설', share: 0.8 }] };
const reply = (data, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status });
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const callbacks = () => ({ notify: vi.fn(), refresh: vi.fn(), openBook: vi.fn(), requireLogin: vi.fn() });

it('requires saved progress and saves the cover rating independently of reviews', async () => {
  const api = {
    readingReviews: vi.fn().mockResolvedValue([]), spoilerPreviews: vi.fn().mockResolvedValue([]),
    memos: vi.fn().mockResolvedValue({version:0,memos:[],draft:null}),
    bookRating: vi.fn().mockResolvedValue({ averageRating: null, myRating: null }),
    submitReview: vi.fn(),
    saveBookRating: vi.fn().mockResolvedValue({ averageRating: 3.5, myRating: 3.5 }),
    removeBookRating: vi.fn().mockResolvedValue({ averageRating: null, myRating: null }),
    updatePage: vi.fn().mockResolvedValue({ ...book, currentPage: 10 }),
  };
  function ReaderScreen() {
    const [activeBook, setBook] = useState({ ...book, currentPage: 0 });
    return <Reader {...callbacks()} api={api} userId={1} book={activeBook} setBook={setBook} />;
  }
  const actor = userEvent.setup(); render(<ReaderScreen />);
  await actor.click(screen.getByRole('button', {name:'별점 남기기'}));
  const half = screen.getByRole('button', { name: '3.5점' });
  expect(half.disabled).toBe(true);
  await actor.clear(screen.getByLabelText('현재 읽고 있는 페이지'));
  await actor.type(screen.getByLabelText('현재 읽고 있는 페이지'), '10');
  await actor.click(screen.getByRole('button', { name: /진행도 저장/ }));
  await actor.click(half);
  expect(api.submitReview).not.toHaveBeenCalled();
  expect(api.saveBookRating).not.toHaveBeenCalled();
  await actor.click(screen.getByRole('button', { name: '별점 저장', exact: true }));
  expect(api.saveBookRating).toHaveBeenCalledWith(book.bookId, 7);
  expect(api.submitReview).not.toHaveBeenCalled();
  expect(await screen.findByText('내 별점 ★ 3.5')).toBeTruthy();
  await actor.click(screen.getByRole('button', {name:'별점 수정'}));
  await actor.click(screen.getByRole('button', { name: '내 별점 삭제' }));
  expect(api.removeBookRating).toHaveBeenCalledWith(book.bookId);
  await screen.findByText('내 별점 없음');
});

it('shows more than five reviews and sorts revealed spoilers alongside readable reviews', async () => {
  const entries = Array.from({ length: 6 }, (_, index) => ({
    id: index + 1, page: index + 1, writerId: 2, writerName: '참새독자', likeCount: 6 - index, content: `한줄평 ${index + 1}`,
  }));
  const spoiler = { id: 15, page: 80, writerId: 2, likeCount: 20, content: '가려진 한줄평' };
  const api = {
    readingReviews: vi.fn().mockResolvedValue(entries),
    spoilerPreviews: vi.fn().mockResolvedValue([{ id: spoiler.id, page: spoiler.page }]),
    revealReview: vi.fn().mockResolvedValue(spoiler),
  };
  localStorage.setItem('bookmarked.skipSpoilerWarning.1', 'true');
  const actor = userEvent.setup();
  render(<Reader {...callbacks()} book={book} userId={1} api={api} />);
  const region = screen.getByRole('region', { name: '한줄평 목록' });
  const ordered = () => [...region.querySelectorAll('.review-content')].map(node => node.textContent);
  await within(region).findByText('한줄평 6');
  expect(within(region).getAllByText(/참새독자 ·/)).toHaveLength(6);
  expect(ordered()).toEqual(entries.map(entry => entry.content).reverse());
  await actor.click(screen.getByRole('button', { name: '한줄평 정렬: 페이지 내림차순' }));
  await actor.click(within(screen.getByRole('group', { name: '한줄평 정렬' })).getByRole('button', { name: '좋아요순' }));
  expect(ordered()).toEqual(entries.map(entry => entry.content));
  await actor.click(await screen.findByRole('button', { name: '80페이지 스포일러 보기' }));
  await within(region).findByText(spoiler.content);
  expect(ordered()[0]).toBe(spoiler.content);
  await actor.click(screen.getByRole('button', { name: '80페이지 한줄평 다시 가리기' }));
  expect(ordered()).toEqual(entries.map(entry => entry.content));
});

it('writes reviews without a privacy toggle and offers comment deletion only for its writer', async () => {
  const publicReview = { id: 12, page: 5, writerId: 2, content: '공개 한줄평' };
  const comments = [{ id: 1, writerId: 2, writerName: '다른 독자', content: '다른 독자 댓글' }];
  const api = {
    readingReviews: vi.fn().mockResolvedValue([publicReview]),
    spoilerPreviews: vi.fn().mockResolvedValue([]),
    submitReview: vi.fn().mockResolvedValue({rating:{averageRating:null,myRating:null}}),
    reviewComments: vi.fn(async () => [...comments]),
    addReviewComment: vi.fn(async (_id, content) => { comments.push({ id: 2, writerId: 1, writerName: '나', content }); }),
    deleteReviewComment: vi.fn(async () => { comments.pop(); }),
  };
  const actor = userEvent.setup();
  render(<Reader {...callbacks()} book={book} userId={1} api={api} />);
  await actor.type(screen.getByLabelText('페이지', { exact: true }), '5');
  await actor.type(screen.getByLabelText('내용'), '한줄평 작성');
  expect(screen.queryByRole('checkbox', { name: '나만 보기' })).toBeNull();
  await actor.click(screen.getByRole('button', { name: '등록', exact: true }));
  expect(api.submitReview).toHaveBeenCalledWith(expect.objectContaining({ bookId: book.bookId, page: 5, content: '한줄평 작성', halfStars: null }));
  await actor.click(await screen.findByRole('button', { name: '댓글', exact: true }));
  await screen.findByText('다른 독자 댓글');
  expect(screen.queryByRole('button', { name: /다른 독자 댓글 댓글 삭제/ })).toBeNull();
  await actor.type(screen.getByLabelText('댓글', { exact: true }), '내 댓글');
  await actor.click(screen.getByRole('button', { name: '댓글 등록' }));
  await actor.click(await screen.findByRole('button', { name: '내 댓글 댓글 삭제' }));
  await actor.click(within(screen.getByRole('dialog', { name: '댓글을 삭제할까요?' })).getByRole('button', { name: '삭제' }));
  expect(api.deleteReviewComment).toHaveBeenCalledWith(publicReview.id, 2);
  await waitFor(() => expect(screen.queryByText('내 댓글')).toBeNull());
});

it('keeps unsaved memo text when toggling the compact memo panel', async () => {
  render(<PrivateBookMemo api={{memos: async () => ({version:0,memos:[],draft:null})}} userId={1} isbn13={book.isbn13} bookId={book.bookId} totalPages={book.totalPages} />);
  const actor = userEvent.setup();
  const content = await screen.findByRole('textbox', { name: '나만 보는 메모' });
  expect(screen.queryByRole('spinbutton')).toBeNull();
  await actor.type(content, '아직 저장하지 않은 메모');

  const toggle = screen.getByRole('button', { name: '나만 보는 메모 접기' });
  const panel = document.getElementById(toggle.getAttribute('aria-controls'));
  await actor.click(toggle);
  expect(screen.getByRole('button', { name: '나만 보는 메모 펼치기' }).getAttribute('aria-expanded')).toBe('false');
  expect(panel.dataset.collapsed).toBe('true');

  await actor.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(panel.dataset.collapsed).toBe('false');
  expect(content.value).toBe('아직 저장하지 않은 메모');
});

it('saves and deletes account memos with a brief confirmation and empty guidance', async () => {
  let state = { version: 0, memos: [], draft: null };
  const api = {
    memos: vi.fn(async () => structuredClone(state)),
    changeMemo: vi.fn(async (_id, body) => {
      expect(body.version).toBe(state.version);
      if (body.type === 'save') state.memos = [body.memo, ...state.memos];
      if (body.type === 'delete') state.memos = state.memos.filter(m => m.id !== body.id);
      state.version++;
      return structuredClone(state);
    }),
  };
  const actor = userEvent.setup(); render(<PrivateBookMemo api={api} userId={1} bookId={9} />);
  const field = await screen.findByRole('textbox', { name:'나만 보는 메모' });
  expect(screen.getByText('기억하고 싶은 문장을 남겨보세요.')).toBeTruthy();
  expect(screen.queryByRole('button', {name:'임시저장'})).toBeNull();
  await actor.type(field, '기억할 문장');
  await actor.click(screen.getByRole('button', {name:'저장',exact:true}));
  expect(await screen.findByText('저장했어요.')).toBeTruthy();
  expect(field.value).toBe('');
  expect(screen.queryByRole('button', {name:'수정',exact:true})).toBeNull();
  await actor.click(within(screen.getByRole('list', {name:'저장한 메모'})).getByRole('button', {name:'삭제'}));
  await actor.click(within(screen.getByRole('dialog')).getByRole('button', {name:'삭제'}));
  await screen.findByText('기억하고 싶은 문장을 남겨보세요.');
  expect(state.memos).toHaveLength(0);
});

it('confirms navigation and tab close only while memo input is unsaved', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  const actor = userEvent.setup(); render(<PrivateBookMemo api={{memos:async()=>({version:0,memos:[],draft:null})}} userId={1} bookId={9} />);
  const field = await screen.findByRole('textbox', {name:'나만 보는 메모'});
  expect(window.dispatchEvent(new Event('bookmarked:before-navigate', {cancelable:true}))).toBe(true);
  await actor.type(field, '아직 저장 전');
  expect(window.dispatchEvent(new Event('bookmarked:before-navigate', {cancelable:true}))).toBe(false);
  const close = new Event('beforeunload', {cancelable:true}); window.dispatchEvent(close);
  expect(close.defaultPrevented).toBe(true);
  confirm.mockReturnValue(true);
  expect(window.dispatchEvent(new Event('bookmarked:before-navigate', {cancelable:true}))).toBe(true);
  await actor.clear(field);
  confirm.mockClear();
  expect(window.dispatchEvent(new Event('bookmarked:before-navigate', {cancelable:true}))).toBe(true);
  expect(confirm).not.toHaveBeenCalled();
});

it('retains memo input on a conflict and keeps the simplified interface', async () => {
  const api = { memos: vi.fn().mockResolvedValue({version:1,memos:[],draft:null}), changeMemo: vi.fn().mockRejectedValue(new Error('다른 화면에서 메모가 변경됐어요.')) };
  const actor = userEvent.setup(); render(<PrivateBookMemo api={api} userId={1} bookId={9} />);
  const field = await screen.findByRole('textbox', {name:'나만 보는 메모'});
  await actor.type(field, '보존할 입력');
  await actor.click(screen.getByRole('button', {name:'저장', exact:true}));
  expect(await screen.findByText('다른 화면에서 메모가 변경됐어요.')).toBeTruthy();
  expect(field.value).toBe('보존할 입력');
  expect(screen.queryByRole('button', {name:'최신 메모 불러오기'})).toBeNull();
});

it('preserves review input and reuses the request key after a lost response', async () => {
  const api = {
    readingReviews: vi.fn().mockResolvedValue([]), spoilerPreviews: vi.fn().mockResolvedValue([]),
    memos: vi.fn().mockResolvedValue({version:0,memos:[],draft:null}),
    bookRating: vi.fn().mockResolvedValue({averageRating:4,myRating:4}),
    submitReview: vi.fn().mockRejectedValueOnce(new Error('연결 실패')).mockResolvedValue({rating:{averageRating:4.5,myRating:4.5}}),
  };
  const actor=userEvent.setup(), props=callbacks();
  render(<Reader {...props} book={book} userId={1} api={api} />);
  await actor.type(screen.getByLabelText('페이지', {exact:true}), '5');
  await actor.type(screen.getByLabelText('내용'), '함께 저장할 감상');
  await actor.click(screen.getByRole('button', {name:'등록',exact:true}));
  expect(screen.getByLabelText('내용').value).toBe('함께 저장할 감상');
  expect(props.notify).toHaveBeenCalledWith('연결 실패',true);
  await actor.click(screen.getByRole('button', {name:'등록',exact:true}));
  expect(api.submitReview.mock.calls[1][0]).toEqual(api.submitReview.mock.calls[0][0]);
  expect(api.submitReview.mock.calls[1][0].halfStars).toBeNull();
  expect(screen.getByLabelText('내용').value).toBe('');
});

it('renders a public home without requesting protected resources or displaying sample books', async () => {
  const api = { shelf: vi.fn(), taste: vi.fn(), recommendations: vi.fn() };
  const props = { ...callbacks(), api, authenticated: false, searchBooks: vi.fn(), openShelfTab: vi.fn() };
  const actor = userEvent.setup(); render(<Home {...props} />);
  expect(screen.getByRole('heading', { name: /책을 찾고/ })).toBeTruthy();
  await actor.click(screen.getByRole('button', { name: '책 둘러보기 →' }));
  expect(props.searchBooks).toHaveBeenCalledOnce();
  expect(api.shelf).not.toHaveBeenCalled(); expect(api.taste).not.toHaveBeenCalled(); expect(api.recommendations).not.toHaveBeenCalled();
  expect(screen.queryByText('휴남동 서점')).toBeNull();
  expect(screen.queryByRole('region', { name: '읽고 있는 책' })).toBeNull();
});

it('uses the same compact book list for home reading and recommendations', async () => {
  const api = { shelf: vi.fn().mockResolvedValue([book]), taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([suggestion]) };
  const openShelfTab = vi.fn();
  render(<Home {...callbacks()} api={api} revision={0} authenticated searchBooks={vi.fn()} openShelfTab={openShelfTab} />);
  const actor = userEvent.setup();
  await actor.click(await screen.findByRole('button', { name: '내 책장 바로가기' }));
  expect(openShelfTab).toHaveBeenCalledWith('Reading');
  await waitFor(() => expect(screen.queryByText("취향을 알아보는 중이에요…")).toBeNull());
  for (const label of ['읽고 있는 책', '추천 도서']) {
    const carousel = within(await screen.findByRole('group', { name: label }));
    expect(carousel.getByRole('button', { name: book.title })).toBeTruthy();
    expect(carousel.getByText(book.author)).toBeTruthy();
  }
  expect(screen.queryByText('비슷한 독자가 읽은 책')).toBeNull();
  const readingList = within(screen.getByRole('group', { name: '읽고 있는 책' }));
  expect(readingList.getByRole('button', { name: book.title, description: '읽은 페이지 10쪽, 진행률 10%' })).toBeTruthy();
  expect(readingList.getByText('10쪽')).toBeTruthy();
  expect(readingList.getByText('10%')).toBeTruthy();
  expect(readingList.queryByRole('button', { name: /다음 목록/ })).toBeNull();
  expect(within(screen.getByRole('group', { name: '추천 도서' })).queryByText('10%')).toBeNull();
  expect(screen.queryByRole('button', { name: '✓ 내 책장에 있음' })).toBeNull();
  const help = screen.getByRole('button', { name: '도서 추천 안내' });
  expect(help.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByRole('button', { name: '내 취향' })).toBeNull();
  expect(screen.queryByText('소설 취향 그룹')).toBeNull();
  await actor.click(help);
  expect(help.getAttribute('aria-expanded')).toBe('true');
  const panel = document.getElementById(help.getAttribute('aria-controls'));
  expect(within(panel).getByText(/마이페이지에서 선호 장르를 고르면/)).toBeTruthy();
  expect(within(panel).getByText('소설 취향 그룹')).toBeTruthy();
  expect(within(panel).getByText('비슷한 독자 3명')).toBeTruthy();
  await actor.keyboard('{Escape}');
  expect(help.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('소설 취향 그룹')).toBeNull();
  expect(screen.queryByText(/마이페이지에서 선호 장르를 고르면/)).toBeNull();
});

const readingWithoutTotal = { ...book, bookId: 10, isbn13: '9780000000010', title: '쪽수 미등록 독서', totalPages: 0 };
const unreadWithTotal = { ...book, bookId: 11, isbn13: '9780000000011', title: '쪽수가 있는 읽기 전 도서', currentPage: 0, status: 'NotStarted' };
const unreadWithoutTotal = { ...unreadWithTotal, bookId: 12, isbn13: '9780000000012', title: '쪽수 미등록 읽기 전 도서', totalPages: 0 };
const completedBook = { ...book, bookId: 13, isbn13: '9780000000013', title: '완독한 도서', currentPage: 100, status: 'Completed' };

const nearlyFinished = { ...book, bookId: 16, isbn13: '9780000000016', title: '곧 완독할 도서', totalPages: 150, currentPage: 138 };

it.each([
  [[book, readingWithoutTotal, nearlyFinished], nearlyFinished],
  [[completedBook, unreadWithoutTotal, unreadWithTotal, readingWithoutTotal, book], book],
  [[unreadWithoutTotal, unreadWithTotal, readingWithoutTotal], readingWithoutTotal],
])('prioritizes books in progress on the home page (%#)', async (books, expectedBook) => {
  const props = callbacks();
  const api = {
    shelf: vi.fn().mockResolvedValue(books),
    taste: vi.fn().mockResolvedValue(profile),
    recommendations: vi.fn().mockResolvedValue([]),
  };
  render(<Home {...props} api={api} authenticated />);
  const playlist = within(await screen.findByRole('group', { name: '읽고 있는 책' }));
  const first = playlist.getAllByRole('button')[0];
  expect(first.getAttribute('aria-label')).toBe(expectedBook.title);
  if (!expectedBook.totalPages) {
    expect(playlist.getByRole('button', { name: expectedBook.title, description: `읽은 페이지 ${expectedBook.currentPage}쪽` })).toBe(first);
    expect(playlist.queryByText(/%/)).toBeNull();
  }
  await userEvent.click(first);
  expect(props.openBook).toHaveBeenCalledWith(expectedBook);
});

it.each([
  { books: [] },
  { books: [unreadWithTotal, unreadWithoutTotal] },
  { books: [completedBook] },
])('shows recommendations without a reading section when no book is in progress (%#)', async ({ books }) => {
  const api = {
    shelf: vi.fn().mockResolvedValue(books),
    likes: vi.fn().mockResolvedValue([suggestion]),
    taste: vi.fn().mockResolvedValue(profile),
    recommendations: vi.fn().mockResolvedValue([suggestion]),
  };
  render(<Home {...callbacks()} api={api} authenticated />);
  const recommendations = within(await screen.findByRole('group', { name: '추천 도서' }));
  expect(recommendations.getByRole('button', { name: suggestion.title })).toBeTruthy();
  expect(screen.queryByRole('region', { name: '읽고 있는 책' })).toBeNull();
  expect(screen.queryByRole('button', { name: '내 책장 바로가기' })).toBeNull();
  expect(api.likes).not.toHaveBeenCalled();
});

it('distinguishes no taste, no recommendations, pending reads, errors and retry', async () => {
  let reject;
  const api = { taste: vi.fn().mockResolvedValue({ group: null, similarReaderCount: 0, preferredGenres: [], topGenres: [] }), recommendations: vi.fn().mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; })).mockResolvedValueOnce([]) };
  const actor = userEvent.setup();
  render(<Recommendations {...callbacks()} api={api} shelf={{ data: [], loading: false, error: '' }} authenticated />);
  await waitFor(() => expect(screen.queryByText('취향을 알아보는 중이에요…')).toBeNull());
  expect(screen.queryByText(/취향 그룹|비슷한 독자 0명/)).toBeNull();
  expect(screen.getByText('추천 도서를 찾는 중이에요…')).toBeTruthy();
  await act(async () => reject(new Error('추천 서버 오류')));
  expect(screen.getByRole('alert').textContent).toContain('추천 서버 오류');
  await actor.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText('추천할 도서가 아직 없어요.');
  expect(api.recommendations).toHaveBeenCalledTimes(2);
});

it('retries the profile independently and ignores obsolete recommendation responses', async () => {
  let finish;
  const old = { taste: vi.fn().mockRejectedValueOnce(new Error('취향 오류')).mockResolvedValue(profile), recommendations: vi.fn(() => new Promise(resolve => { finish = resolve; })) };
  const props = { ...callbacks(), shelf: { data: [], loading: false, error: '' }, authenticated: true };
  const actor = userEvent.setup(); const view = render(<Recommendations {...props} api={old} />);
  await screen.findByText('취향 오류');
  await actor.click(screen.getByRole('button', { name: '다시 시도' }));
  await actor.click(await screen.findByRole('button', { name: '도서 추천 안내' }));
  await screen.findByText('소설 취향 그룹');
  const next = { taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([]) };
  view.rerender(<Recommendations {...props} api={next} />);
  await screen.findByText('추천할 도서가 아직 없어요.');
  await act(async () => finish([suggestion]));
  expect(old.recommendations.mock.calls[0][0].aborted).toBe(true);
  expect(screen.queryByText(suggestion.title)).toBeNull();
});

it('adds recommendations using the ISBN contract and reloads ownership from the server', async () => {
  const api = { likes: vi.fn().mockResolvedValue([]), recommendations: vi.fn().mockResolvedValue([suggestion]), shelf: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([book]), add: vi.fn().mockResolvedValue(book) };
  const notify = vi.fn();
  function Connected() { const [revision, setRevision] = useState(0); return <Search {...callbacks()} api={api} authenticated revision={revision} notify={notify} refresh={() => setRevision(value => value + 1)} />; }
  const actor = userEvent.setup(); render(<Connected />);
  await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
  await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
  expect(api.add).toHaveBeenCalledExactlyOnceWith(book.isbn13);
  expect(api.shelf).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledWith('책장에 추가됨');
});

it('keeps a failed recommendation add retryable and does not invent ownership', async () => {
  const api = { taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([suggestion]), add: vi.fn().mockRejectedValue(new Error('서버에 연결할 수 없습니다.')) };
  const props = callbacks(); const actor = userEvent.setup();
  render(<Recommendations {...props} api={api} authenticated shelf={{ data: [], loading: false, error: '' }} />);
  await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
  expect(props.notify).toHaveBeenCalledWith('서버에 연결할 수 없습니다.', true);
  expect(props.refresh).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '+ 내 책장에 추가' }).disabled).toBe(false);
});

it('opens all seven Best tabs and preserves the chosen genre when returning from a book', async () => {
  const requests = [];
  vi.stubGlobal('fetch', vi.fn(async input => {
    const url = new URL(input, 'http://localhost');
    if (url.pathname === '/api/best') {
      requests.push(Object.fromEntries(url.searchParams));
      return reply({ period: '테스트 대출 순위', books: [{ ...suggestion, rank: 1, loanCount: 10 }] });
    }
    if (url.pathname === '/api/library/lookup') return reply(suggestion);
    return reply([]);
  }));
  render(<App />);
  const actor = userEvent.setup();
  await actor.click(screen.getByRole('button', { name: '책 검색' }));
  expect(screen.queryByRole('navigation', { name: '장르로 찾기' })).toBeNull();
  await actor.click(screen.getByRole('button', { name: '베스트' }));
  expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['일간', '월간', '연간', '스테디셀러', '국내', '해외', '장르별']);
  await waitFor(() => expect(requests.at(-1)).toEqual({ tab: 'monthly' }));
  for (const [label, tab] of [['일간', 'daily'], ['연간', 'yearly'], ['스테디셀러', 'steady'], ['국내', 'domestic'], ['해외', 'foreign']]) {
    await actor.click(screen.getByRole('tab', { name: label }));
    await waitFor(() => expect(requests.at(-1)).toEqual({ tab }));
  }
  const genreTab = screen.getByRole('tab', { name: '장르별' });
  const priorRequests = requests.length;
  await actor.click(genreTab);
  expect(genreTab.getAttribute('aria-expanded')).toBe('true');
  expect(genreTab.getAttribute('aria-selected')).toBe('false');
  expect(requests).toHaveLength(priorRequests);
  expect(within(screen.getByRole('group', { name: '베스트 장르' })).getAllByRole('button')).toHaveLength(15);
  await actor.keyboard('{Escape}');
  expect(screen.queryByRole('group', { name: '베스트 장르' })).toBeNull();
  expect(document.activeElement).toBe(genreTab);
  await actor.keyboard('{Enter}');
  await actor.click(within(screen.getByRole('group', { name: '베스트 장르' })).getByRole('button', { name: '소설' }));
  await waitFor(() => expect(requests.at(-1)).toEqual({ tab: 'genre', genre: '소설' }));
  await actor.click(await screen.findByRole('button', { name: book.title }));
  await actor.click(await screen.findByRole('button', { name: '← 이전 화면으로' }));
  expect(screen.getByRole('tab', { name: '장르별', selected: true })).toBeTruthy();
  expect(await screen.findByText('테스트 대출 순위 · 소설')).toBeTruthy();
  expect(screen.queryByRole('group', { name: '베스트 장르' })).toBeNull();
});

it('returns to public search after login and restores query/results after detail and browser Back', async () => {
  const calls = [];
  let owned = false;
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    calls.push(path);
    if (path.startsWith('/api/library/search')) return reply([suggestion]);
    if (path.startsWith('/api/library/lookup')) return reply(suggestion);
    if (path === '/api/auth/oauth/exchange') return reply({ accessToken: 'token', user: { id: 1, name: '독자', email: 'reader@example.invalid' } });
    if (path === '/api/mybooks' && options.method === 'POST') { owned = true; return reply(book); }
    if (path === '/api/mybooks') return reply(owned ? [book] : []);
    if (path === '/api/likes' || path.startsWith('/api/review/timeline') || path.startsWith('/api/review/spoilers')) return reply([]);
    throw new Error(`Unexpected ${path}`);
  }));
  const actor = userEvent.setup(); const view = render(<App />);
  await actor.click(screen.getByRole('button', { name: '책 검색' }));
  await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '찾는 책{Enter}');
  await screen.findByText(book.title);
  expect(calls.filter(path => path === '/api/mybooks' || path === '/api/likes')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: '상세 보기' })).toBeNull();
  await actor.click(screen.getByRole('button', { name: book.title, exact: true }));
  await screen.findByText(book.isbn13);
  await actor.click(screen.getByRole('button', { name: '로그인하고 담기' }));
  await screen.findByRole('button', { name: 'Google로 로그인' });
  const start = new URL(startGoogleLogin(), window.location.origin);
  const callback = new URLSearchParams({ code: 'fixture-code', state: start.searchParams.get('state') });
  window.history.replaceState(null, '', '/?' + callback);
  view.unmount();
  render(<App />);
  await screen.findByText(book.isbn13);
  await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
  await screen.findByLabelText('현재 읽고 있는 페이지');
  await actor.click(screen.getByRole('button', { name: '← 검색 결과로' }));
  expect(screen.getByRole('textbox', { name: '책 제목' }).value).toBe('찾는 책');
  await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
  expect(calls.filter(path => path.startsWith('/api/library/search'))).toHaveLength(1);
  await actor.click(screen.getByRole('button', { name: book.title, exact: true }));
  await screen.findByLabelText('현재 읽고 있는 페이지');
  act(() => window.history.back());
  await screen.findByRole('textbox', { name: '책 제목' });
  expect(screen.getByRole('textbox', { name: '책 제목' }).value).toBe('찾는 책');
});

it('filters monthly records by book ID and includes newly created records in the selected filter', async () => {
  const first = { id: 1, bookId: 1, bookTitle: '첫 책', content: '이전 감상', page: 2, createdAt: '2026-10-31T14:59:00Z' };
  const other = { ...first, id: 2, bookId: 2, bookTitle: '두 번째', content: '다른 감상' };
  const recent = { ...first, id: 3, content: '새 감상', createdAt: '2026-10-31T15:00:00Z' };
  const api = { mine: vi.fn().mockResolvedValueOnce([first, other]).mockResolvedValue([first, other, recent]) };
  const openBook = vi.fn(); const actor = userEvent.setup();
  const view = render(<MyReviews api={api} revision={0} openBook={openBook} />);
  await actor.click(await screen.findByRole('button', { name: '첫 책 (1)' }));
  expect(screen.queryByText('다른 감상')).toBeNull();
  view.rerender(<MyReviews api={api} revision={1} openBook={openBook} />);
  await screen.findByText('새 감상');
  expect(screen.getByRole('heading', { name: '2026년 11월' })).toBeTruthy();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  await actor.click(screen.getAllByRole('button', { name: '첫 책 · 2p' })[0]);
  expect(openBook.mock.calls[0][0].bookId).toBe(1);
  await actor.click(screen.getByRole('button', { name: '전체 (3)' }));
  await actor.click(screen.getByRole('button', { name: '이전 달' }));
  expect(screen.getByRole('heading', { name: '2026년 10월' })).toBeTruthy();
  expect(screen.getAllByRole('article')).toHaveLength(2);
});

it('separates liked books from reading states and refreshes tab counts from changed server data', async () => {
  const api = { shelf: vi.fn().mockResolvedValueOnce([book]).mockResolvedValue([{ ...book, currentPage: 100, status: 'Completed' }]), likes: vi.fn().mockResolvedValue([{ ...suggestion, inShelf: false }]) };
  const actor = userEvent.setup(); const view = render(<Shelf {...callbacks()} api={api} revision={0} />);
  await screen.findByRole('tab', { name: '읽는 중 1' });
  await actor.click(screen.getByRole('tab', { name: '읽고 싶은 책 1' }));
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.getByRole('tab', { name: '전체 1' })).toBeTruthy();
  await actor.click(screen.getByRole('tab', { name: '완독 0' }));
  await screen.findByText('이 상태에 해당하는 책이 없어요.');
  view.rerender(<Shelf {...callbacks()} api={api} revision={1} />);
  await screen.findByRole('tab', { name: '완독 1' });
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100');
  expect(screen.getByRole('tab', { name: '읽는 중 0' })).toBeTruthy();
});

it('keeps a removed review book read-only when the existing catalog DTO has no ISBN', async () => {
  const api = { shelf: vi.fn().mockResolvedValue([]), catalog: vi.fn().mockResolvedValue([{ id: 9, title: book.title, author: book.author, totalPages: 100 }]) };
  const reader = vi.fn();
  render(<BookPreview {...callbacks()} authenticated api={api} book={{ bookId: 9, bookTitle: book.title }} reader={reader} back={vi.fn()} />);
  await screen.findByText(/도서 식별 정보가 부족해/);
  expect(screen.getByRole('button', { name: '+ 내 책장에 추가' }).disabled).toBe(true);
  expect(reader).not.toHaveBeenCalled();
});

it('uses the existing Bearer client, encoded lookup and protected recommendation endpoints', async () => {
  const fetch = vi.fn().mockImplementation(async () => reply([])); vi.stubGlobal('fetch', fetch);
  const api = createApi('token', vi.fn());
  await api.taste(); await api.recommendations(); await api.lookup('978 &');
  expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/taste/me', '/api/taste/recommendations', '/api/library/lookup?isbn=978%20%26']);
  expect(fetch.mock.calls.every(([, options]) => options.headers.Authorization === 'Bearer token')).toBe(true);
});

it.each([null, 4.5])('shows the preview rating or an invitation when the average is %s', async averageRating => {
  const api = {
    lookup: vi.fn().mockResolvedValue(book),
    bookRating: vi.fn().mockResolvedValue({ averageRating, myRating: null }),
  };
  render(<BookPreview {...callbacks()} api={api} authenticated={false}
    book={book} back={vi.fn()} reader={vi.fn()} />);

  const hint = '책을 읽고 별점을 남겨보세요.';
  await waitFor(() => expect(api.bookRating).toHaveBeenCalled());
  if (averageRating === null) {
    expect(await screen.findByText(hint)).toBeTruthy();
  } else {
    expect(await screen.findByText(/4\.5/)).toBeTruthy();
    expect(screen.queryByText(hint)).toBeNull();
  }
});

it('keeps search metadata visible when ISBN lookup fails and restores enriched detail after retry', async () => {
  const api = {
    lookup: vi.fn().mockRejectedValueOnce(new Error('도서 서비스에 연결할 수 없습니다.'))
      .mockResolvedValue({ ...suggestion, totalPages: 180, genre: '소설' }),
  };
  const actor = userEvent.setup();
  render(<BookPreview {...callbacks()} api={api} authenticated={false}
    book={{ ...suggestion, totalPages: 0 }} back={vi.fn()} reader={vi.fn()} />);
  expect(screen.getByRole('heading', { name: book.title })).toBeTruthy();
  const description = within(screen.getByRole('region', { name: '책 소개' }));
  expect(description.getByRole('status').textContent).toContain('책 소개를 불러오는 중이에요');
  expect(screen.queryByText(/추가 책 정보를 불러오는 중/)).toBeNull();
  await description.findByText(/추가 책 정보를 불러오지 못했어요/);
  expect(screen.getByText(book.author)).toBeTruthy();
  expect(screen.getByText(book.isbn13)).toBeTruthy();
  await actor.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText('180쪽');
  expect(screen.getByText('소설')).toBeTruthy();
});

it('opens the signed-in profile, limits preferred genres, and persists the saved selection', async () => {
  localStorage.setItem('token', 'token');
  localStorage.setItem('user', JSON.stringify({ id: 1, name: '독자', email: 'reader@example.invalid' }));
  window.history.replaceState(null, '', '/#shelf');
  const names = [
    '총류', '철학·심리', '종교', '사회과학', '자연과학', '기술·공학', '예술', '언어', '문학', '역사·지리',
    '시', '희곡', '소설', '에세이', '경제·경영',
  ];
  let stored = names.slice(0, 5);
  const saves = [];
  vi.stubGlobal('fetch', vi.fn(async (path, options) => {
    if (path === '/api/taste/genres') return reply(names.map(genre => ({ genre, bookCount: genre === '사회과학' ? 1 : 0 })));
    if (path === '/api/taste/me') return reply({ ...profile, preferredGenres: stored });
    if (path === '/api/taste/me/genres') {
      expect(options.headers.Authorization).toBe('Bearer token');
      expect(options.method).toBe('PUT');
      stored = JSON.parse(options.body).genres;
      saves.push(stored);
      return reply({ ...profile, preferredGenres: stored, group: { genre: '예술', memberCount: 1 } });
    }
    return reply([]);
  }));

  const actor = userEvent.setup();
  render(<App />);
  const openProfile = () => actor.click(screen.getByRole('button', { name: '마이페이지' }));
  await openProfile();
  const art = await screen.findByRole('button', { name: '예술' });
  const preferences = screen.getByRole('form', { name: '선호 장르' });
  expect(within(preferences).getAllByRole('button', { pressed: false })).toHaveLength(10);
  expect(art.disabled).toBe(true);
  await actor.click(screen.getByRole('button', { name: '자연과학' }));
  await actor.click(art);
  await actor.click(screen.getByRole('button', { name: '선호 장르 저장' }));
  await screen.findByText('예술 취향 그룹');
  expect(saves).toEqual([['총류', '철학·심리', '종교', '사회과학', '예술']]);
  await actor.click(screen.getByRole('button', { name: '읽고 싶은 책' }));
  expect((await screen.findByRole('tab', { name: /읽고 싶은 책/ })).getAttribute('aria-selected')).toBe('true');
  await openProfile();
  expect((await screen.findByRole('button', { name: '예술' })).getAttribute('aria-pressed')).toBe('true');
});

it('clears the saved taste card on home even when reading activity still produces a group', async () => {
  localStorage.setItem('token', 'token');
  localStorage.setItem('user', JSON.stringify({ id: 1, name: '독자', email: 'reader@example.invalid' }));
  let preferredGenres = [];
  const fetch = vi.fn(async (path, options) => {
    if (path === '/api/taste/genres') return reply([{ genre: '철학·심리' }]);
    if (path.startsWith('/api/taste/recommendations')) return reply([suggestion]);
    if (path === '/api/taste/me/genres') preferredGenres = JSON.parse(options.body).genres;
    if (path.startsWith('/api/taste/me')) return reply({
      ...profile,
      preferredGenres,
      group: { genre: '철학·심리', memberCount: 1 },
      similarReaderCount: 0,
      topGenres: [{ genre: '철학·심리', share: 1 }],
    });
    return reply([]);
  });
  vi.stubGlobal('fetch', fetch);
  const actor = userEvent.setup();
  render(<App />);

  const openProfile = () => actor.click(screen.getByRole('button', { name: '마이페이지' }));
  const openHome = () => actor.click(screen.getByRole('button', { name: '홈', exact: true }));
  await openProfile();
  await actor.click(await screen.findByRole('button', { name: '철학·심리' }));
  await actor.click(screen.getByRole('button', { name: '선호 장르 저장' }));
  await screen.findByText('선호 장르를 저장했어요.');
  await openHome();
  await actor.click(await screen.findByRole('button', { name: '도서 추천 안내' }));
  await screen.findByText('철학·심리 취향 그룹');
  expect(screen.getByText('철학·심리 100%')).toBeTruthy();

  await openProfile();
  await actor.click(await screen.findByRole('button', { name: '선호 장르 모두 해제' }));
  await screen.findByText('선호 장르를 해제했어요.');
  expect(preferredGenres).toEqual([]);
  await openHome();
  await screen.findByRole('button', { name: suggestion.title, exact: true });
  await waitFor(() => expect(screen.queryByText('취향을 알아보는 중이에요…')).toBeNull());
  expect(screen.queryByRole('button', { name: '내 취향' })).toBeNull();
  await actor.click(screen.getByRole('button', { name: '도서 추천 안내' }));
  expect(screen.queryByText('철학·심리 취향 그룹')).toBeNull();
  expect(screen.queryByText('철학·심리 100%')).toBeNull();
  expect(screen.queryByText('비슷한 독자 0명')).toBeNull();

  await openProfile();
  expect((await screen.findByRole('button', { name: '철학·심리' })).getAttribute('aria-pressed')).toBe('false');
});

it('toggles review reactions with server counts, keeps state on failure, and shows own counts without controls', async () => {
  const fetch = vi.fn(async (path, options) => {
    if (path.startsWith('/api/review/spoilers')) return reply([]);
    if (path.startsWith('/api/review/timeline')) return reply([
      { id: 11, writerId: 2, page: 5, content: '다른 독자의 감상', likeCount: 2, empathyCount: 4, myReactions: ['empathy'] },
      { id: 12, writerId: 1, page: 6, content: '내 감상', likeCount: 3, empathyCount: 1 },
    ]);
    if (path === '/api/review/11/reactions/like') {
      return options.method === 'PUT' ? reply({ likeCount: 3, empathyCount: 4, myReactions: ['like', 'empathy'] })
        : reply({ likeCount: 2, empathyCount: 4, myReactions: ['empathy'] });
    }
    return reply({ message: '반응 저장 실패' }, 400);
  });
  vi.stubGlobal('fetch', fetch);
  const api = createApi('token', vi.fn());
  const props = callbacks();
  render(<Reader book={book} userId={1} api={api} {...props} />);
  const actor = userEvent.setup();
  const group = within(await screen.findByRole('group', { name: '한줄평 반응' }));
  expect(group.getByRole('button', { name: '공감 4' }).getAttribute('aria-pressed')).toBe('true');
  await actor.click(group.getByRole('button', { name: '좋아요 2' }));
  const liked = await group.findByRole('button', { name: '좋아요 3' });
  expect(liked.getAttribute('aria-pressed')).toBe('true');
  await actor.click(liked);
  expect((await group.findByRole('button', { name: '좋아요 2' })).getAttribute('aria-pressed')).toBe('false');
  await actor.click(group.getByRole('button', { name: '공감 4' }));
  await waitFor(() => expect(props.notify).toHaveBeenCalledWith('반응 저장 실패', true));
  expect(group.getByRole('button', { name: '공감 4' }).getAttribute('aria-pressed')).toBe('true');
  const own = within(screen.getByRole('group', { name: '받은 반응' }));
  expect(own.getByText('좋아요 3')).toBeTruthy();
  expect(own.queryByRole('button')).toBeNull();
  expect(fetch.mock.calls.filter(([path]) => path.includes('/reactions/')).map(([, options]) => options.method)).toEqual(['PUT', 'DELETE', 'DELETE']);
});

it('protects later reviews again after saving progress on a manually completed book of unknown length', async () => {
  const initial = { ...book, currentPage: 10, totalPages: 0, status: 'Completed', completedManually: true };
  const spoiler = { id: 15, page: 80, writerId: 2, content: '아직 읽지 않은 감상' };
  const api = {
    readingReviews: vi.fn(async activeBook => activeBook.status === 'Completed' ? [spoiler] : []),
    spoilerPreviews: vi.fn().mockResolvedValue([{ id: spoiler.id, page: spoiler.page }]),
    updatePage: vi.fn().mockResolvedValue({ ...initial, completedManually: false, status: 'Reading' }),
  };
  function Connected() {
    const [owned, setOwned] = useState(initial);
    return <Reader {...callbacks()} api={api} userId={1} book={owned} setBook={setOwned} />;
  }
  const actor = userEvent.setup();
  render(<Connected />);
  await screen.findByText(spoiler.content);
  await actor.click(screen.getByRole('button', { name: '진행도 저장' }));
  await screen.findByRole('button', { name: '80페이지 스포일러 보기' });
  expect(screen.queryByText(spoiler.content)).toBeNull();
  expect(screen.getByText('읽는 중')).toBeTruthy();
});

it('selects all three reading states for an unknown-page book without changing progress', async () => {
  const initial = { ...book, totalPages: 0, currentPage: 34 };
  const api = {
    readingReviews: vi.fn().mockResolvedValue([]),
    spoilerPreviews: vi.fn().mockResolvedValue([]),
    setReadingStatus: vi.fn(async (id, status) => ({ ...initial, bookId: id, status })),
    likes: vi.fn().mockResolvedValue([]), like: vi.fn(),
  };
  const props = callbacks();
  function Connected() {
    const [owned, setOwned] = useState(initial);
    return <Reader {...props} api={api} userId={1} book={owned} setBook={setOwned} />;
  }
  const actor = userEvent.setup();
  render(<Connected />);
  const toggle = screen.getByRole('button', { name: '독서 상태 변경' });
  await actor.click(toggle);
  const group = screen.getByRole('group', { name: '독서 상태 선택' });
  expect(within(group).getByRole('button', { name: '읽는 중', pressed: true })).toBeTruthy();
  await actor.keyboard('{Escape}');
  expect(screen.queryByRole('group', { name: '독서 상태 선택' })).toBeNull();
  expect(document.activeElement).toBe(toggle);

  for (const [label, status] of [['읽기 전', 'NotStarted'], ['완독', 'Completed'], ['읽는 중', 'Reading']]) {
    await actor.click(toggle);
    await actor.click(within(screen.getByRole('group', { name: '독서 상태 선택' })).getByRole('button', { name: label }));
    await screen.findByText(label);
    expect(api.setReadingStatus).toHaveBeenLastCalledWith(book.bookId, status);
    expect(screen.queryByRole('button', { name: `${book.title} 읽고 싶은 책에 담기` })).toBeNull();
  }
  expect(screen.getByLabelText('현재 읽고 있는 페이지').value).toBe('34');
  expect(props.refresh).toHaveBeenCalledTimes(3);
  expect(api.likes).not.toHaveBeenCalled();
  await actor.click(toggle);
  await actor.click(screen.getByLabelText('현재 읽고 있는 페이지'));
  expect(screen.queryByRole('group', { name: '독서 상태 선택' })).toBeNull();
});

it.each([1, 2])('confirms, reveals, and hides a spoiler by writer %i', async writerId => {
  const revealPath = '/api/review/15/reveal';
  const fetch = vi.fn(async path => {
    if (path.startsWith('/api/review/timeline')) return reply([{ id: 14, writerId: 2, page: 5, content: '읽은 부분 감상' }]);
    if (path.startsWith('/api/review/spoilers')) return reply([{ id: 15, page: 80 }]);
    if (path === revealPath) return reply({ id: 15, writerId, page: 80, content: '스포일러 본문' });
    throw new Error(`Unexpected ${path}`);
  });
  vi.stubGlobal('fetch', fetch);
  const actor = userEvent.setup();
  render(<Reader {...callbacks()} book={book} userId={1} api={createApi('token', vi.fn())} />);

  const open = await screen.findByRole('button', { name: '80페이지 스포일러 보기' });
  expect(screen.getByText('읽은 부분 감상')).toBeTruthy();
  expect(screen.queryByText('스포일러 본문')).toBeNull();
  await actor.click(open);
  const dialog = screen.getByRole('dialog', { name: '스포일러를 볼까요?' });
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }));
  await actor.click(within(dialog).getByRole('checkbox', { name: '다시 보지 않기' }));
  await actor.keyboard('{Escape}');
  expect(document.activeElement).toBe(open);
  expect(fetch.mock.calls.some(([path]) => path === revealPath)).toBe(false);

  await actor.click(open);
  expect(screen.getByRole('checkbox', { name: '다시 보지 않기' }).checked).toBe(false);
  await actor.click(within(screen.getByRole('dialog')).getByRole('button', { name: '보기', exact: true }));
  await screen.findByText('스포일러 본문');
  const [, request] = fetch.mock.calls.find(([path]) => path === revealPath);
  expect(request.method).toBe('POST');
  expect(JSON.parse(request.body)).toEqual({ confirmed: true });
  const hide = screen.getByRole('button', { name: '80페이지 한줄평 다시 가리기' });
  const actions = within(hide.parentElement);
  expect(actions.queryByRole('button', { name: '80페이지 한줄평 수정' }) !== null).toBe(writerId === 1);
  expect(actions.queryByRole('button', { name: '80페이지 한줄평 삭제' }) !== null).toBe(writerId === 1);
  expect(document.activeElement).toBe(hide);
  await actor.click(hide);
  expect(screen.queryByText('스포일러 본문')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '80페이지 스포일러 보기' }));
});

it('remembers a confirmed spoiler warning preference across reader visits for the same account', async () => {
  const api = {
    readingReviews: vi.fn().mockResolvedValue([]),
    spoilerPreviews: vi.fn().mockResolvedValue([{ id: 15, page: 80 }]),
    revealReview: vi.fn().mockResolvedValue({ id: 15, page: 80, writerId: 1, content: '스포일러 본문' }),
  };
  const actor = userEvent.setup();
  const renderReader = userId => render(<Reader {...callbacks()} book={book} userId={userId} api={api} />);
  const openSpoiler = async () => actor.click(await screen.findByRole('button', { name: '80페이지 스포일러 보기' }));

  const firstVisit = renderReader(1);
  await openSpoiler();
  await actor.click(screen.getByRole('checkbox', { name: '다시 보지 않기' }));
  await actor.click(within(screen.getByRole('dialog')).getByRole('button', { name: '보기', exact: true }));
  await screen.findByText('스포일러 본문');
  firstVisit.unmount();

  const nextVisit = renderReader(1);
  expect(screen.queryByText('스포일러 본문')).toBeNull();
  await openSpoiler();
  await screen.findByText('스포일러 본문');
  expect(screen.queryByRole('dialog')).toBeNull();
  nextVisit.unmount();

  renderReader(2);
  await openSpoiler();
  expect(screen.getByRole('checkbox', { name: '다시 보지 않기' }).checked).toBe(false);
  expect(api.revealReview).toHaveBeenCalledTimes(2);
});

it('completes search → add → shelf → existing reader → progress save → refreshed shelf counts', async () => {
  localStorage.setItem('token', 'token');
  localStorage.setItem('user', JSON.stringify({ id: 1, name: '독자', email: 'reader@example.invalid' }));
  window.history.replaceState(null, '', '/#search');
  let shelf = [];
  const requests = [];
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    requests.push({ path, options });
    if (path.startsWith('/api/library/search')) return reply([suggestion]);
    if (path === '/api/mybooks' && options.method === 'POST') { shelf = [{ ...book, currentPage: 0, status: 'NotStarted' }]; return reply(shelf[0]); }
    if (path === '/api/mybooks') return reply(shelf);
    if (path.endsWith('/page')) { shelf = [{ ...book, currentPage: JSON.parse(options.body).currentPage, status: 'Completed' }]; return reply(shelf[0]); }
    if (path === '/api/likes' || path.startsWith('/api/review/timeline') || path.startsWith('/api/review/spoilers')) return reply([]);
    throw new Error(`Unexpected ${path}`);
  }));
  const actor = userEvent.setup(); render(<App />);
  await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '찾을 책{Enter}');
  await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
  await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
  await actor.click(screen.getByRole('button', { name: '내 책장', exact: true }));
  await screen.findByRole('tab', { name: '읽기 전 1' });
  await actor.click(screen.getByRole('button', { name: /실제 응답 도서/ }));
  await actor.clear(screen.getByLabelText('현재 읽고 있는 페이지'));
  await actor.type(screen.getByLabelText('현재 읽고 있는 페이지'), '100');
  await actor.click(screen.getByRole('button', { name: /진행도 저장/ }));
  await waitFor(() => expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100'));
  await actor.click(screen.getByRole('button', { name: '← 책장으로' }));
  await screen.findByRole('tab', { name: '완독 1' });
  expect(screen.getByRole('tab', { name: '읽기 전 0' })).toBeTruthy();
  expect(screen.getByText('100 / 100 p')).toBeTruthy();
  expect(requests.find(item => item.options.method === 'POST').options.body).toBe(JSON.stringify({ isbn13: book.isbn13 }));
  expect(requests.find(item => item.options.method === 'PATCH').options.body).toBe(JSON.stringify({ currentPage: 100 }));
});
