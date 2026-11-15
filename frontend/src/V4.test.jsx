import React, { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
import Home, { Recommendations } from './pages/Home.jsx';
import MyReviews from './pages/MyReviews.jsx';
import Shelf from './pages/Shelf.jsx';
import BookPreview from './pages/BookPreview.jsx';
import { createApi } from './api.js';

const book = { bookId: 9, isbn13: '9788936434120', title: '실제 응답 도서', author: '작가', totalPages: 100, cover: '', currentPage: 10, status: 'Reading' };
const suggestion = { ...book, currentPage: undefined, status: undefined, reasons: ['비슷한 독자가 읽은 책'], score: 0.7 };
const profile = { group: { genre: '소설', memberCount: 4 }, similarReaderCount: 3, preferredGenres: [], topGenres: [{ genre: '소설', share: 0.8 }] };
const reply = (data, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status });
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, '', '/'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const callbacks = () => ({ notify: vi.fn(), refresh: vi.fn(), openBook: vi.fn(), requireLogin: vi.fn() });

it('renders a public home without requesting protected resources or displaying sample books', async () => {
  const api = { shelf: vi.fn(), taste: vi.fn(), recommendations: vi.fn() };
  const props = { ...callbacks(), api, authenticated: false, searchBooks: vi.fn(), showShelf: vi.fn() };
  const actor = userEvent.setup(); render(<Home {...props} />);
  expect(screen.getByRole('heading', { name: /책을 찾고/ })).toBeTruthy();
  await actor.click(screen.getByRole('button', { name: '책 둘러보기 →' }));
  expect(props.searchBooks).toHaveBeenCalledOnce();
  expect(api.shelf).not.toHaveBeenCalled(); expect(api.taste).not.toHaveBeenCalled(); expect(api.recommendations).not.toHaveBeenCalled();
  expect(screen.queryByText('휴남동 서점')).toBeNull();
});

it('loads real reading progress and taste group, reasons, and counts on home', async () => {
  const api = { shelf: vi.fn().mockResolvedValue([book]), taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([suggestion]) };
  render(<Home {...callbacks()} api={api} revision={0} authenticated searchBooks={vi.fn()} showShelf={vi.fn()} />);
  expect(await screen.findByText('소설 취향 그룹')).toBeTruthy();
  expect(screen.getByText('비슷한 독자 3명')).toBeTruthy();
  expect(await screen.findByText('비슷한 독자가 읽은 책')).toBeTruthy();
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('10');
  expect(screen.getByRole('button', { name: '✓ 내 책장에 있음' }).disabled).toBe(true);
});

it('distinguishes no taste, no recommendations, pending reads, errors and retry', async () => {
  let reject;
  const api = { taste: vi.fn().mockResolvedValue({ group: null, similarReaderCount: 0, topGenres: [] }), recommendations: vi.fn().mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; })).mockResolvedValueOnce([]) };
  const actor = userEvent.setup();
  render(<Recommendations {...callbacks()} api={api} shelf={{ data: [], loading: false, error: '' }} authenticated />);
  await screen.findByText(/아직 취향 정보가 없어요/);
  expect(screen.getByText('추천 도서를 찾는 중이에요…')).toBeTruthy();
  await act(async () => reject(new Error('추천 서버 오류')));
  expect(screen.getByRole('alert').textContent).toContain('추천 서버 오류');
  await actor.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText(/현재 추천할 도서가 없어요/);
  expect(api.recommendations).toHaveBeenCalledTimes(2);
});

it('retries the profile independently and ignores obsolete recommendation responses', async () => {
  let finish;
  const old = { taste: vi.fn().mockRejectedValueOnce(new Error('취향 오류')).mockResolvedValue(profile), recommendations: vi.fn(() => new Promise(resolve => { finish = resolve; })) };
  const props = { ...callbacks(), shelf: { data: [], loading: false, error: '' }, authenticated: true };
  const actor = userEvent.setup(); const view = render(<Recommendations {...props} api={old} />);
  await screen.findByText('취향 오류');
  await actor.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText('소설 취향 그룹');
  const next = { taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([]) };
  view.rerender(<Recommendations {...props} api={next} />);
  await screen.findByText(/현재 추천할 도서가 없어요/);
  await act(async () => finish([suggestion]));
  expect(old.recommendations.mock.calls[0][0].aborted).toBe(true);
  expect(screen.queryByText(suggestion.title)).toBeNull();
});

it('adds recommendations using the ISBN contract and reloads ownership from the server', async () => {
  const api = { taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([suggestion]), shelf: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([book]), add: vi.fn().mockResolvedValue(book) };
  const notify = vi.fn();
  function Connected() { const [revision, setRevision] = useState(0); return <Home {...callbacks()} api={api} authenticated revision={revision} notify={notify} refresh={() => setRevision(value => value + 1)} />; }
  const actor = userEvent.setup(); render(<Connected />);
  await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
  await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
  expect(api.add).toHaveBeenCalledExactlyOnceWith(book.isbn13);
  expect(api.shelf).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledWith('책장에 추가됨');
});

it('keeps a failed recommendation add retryable and does not invent ownership', async () => {
  const api = { taste: vi.fn().mockResolvedValue(profile), recommendations: vi.fn().mockResolvedValue([suggestion]), add: vi.fn().mockRejectedValue(new Error('최대 3권')) };
  const props = callbacks(); const actor = userEvent.setup();
  render(<Recommendations {...props} api={api} authenticated shelf={{ data: [], loading: false, error: '' }} />);
  await actor.click(await screen.findByRole('button', { name: '+ 내 책장에 추가' }));
  expect(props.notify).toHaveBeenCalledWith('최대 3권', true);
  expect(props.refresh).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: '+ 내 책장에 추가' }).disabled).toBe(false);
});

it('returns to public search after login and restores query/results after detail and browser Back', async () => {
  const calls = [];
  let owned = false;
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    calls.push(path);
    if (path.startsWith('/api/library/search')) return reply([suggestion]);
    if (path.startsWith('/api/library/lookup')) return reply(suggestion);
    if (path === '/api/auth/login') return reply({ accessToken: 'token', user: { id: 1, name: '독자', email: 'reader@example.invalid' } });
    if (path === '/api/mybooks' && options.method === 'POST') { owned = true; return reply(book); }
    if (path === '/api/mybooks') return reply(owned ? [book] : []);
    if (path === '/api/likes' || path.startsWith('/api/review/near')) return reply([]);
    throw new Error(`Unexpected ${path}`);
  }));
  const actor = userEvent.setup(); render(<App />);
  await actor.click(screen.getByRole('button', { name: '책 검색' }));
  await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '찾는 책{Enter}');
  await screen.findByText(book.title);
  expect(calls.filter(path => path === '/api/mybooks' || path === '/api/likes')).toHaveLength(0);
  await actor.click(screen.getByRole('button', { name: '상세 보기' }));
  await screen.findByText('ISBN ' + book.isbn13);
  await actor.click(screen.getByRole('button', { name: '로그인하고 담기' }));
  await actor.type(screen.getByLabelText('이메일'), 'reader@example.invalid');
  await actor.type(screen.getByLabelText('비밀번호'), 'password');
  await actor.click(within(screen.getByLabelText('이메일').closest('form')).getByRole('button', { name: '로그인', exact: true }));
  await screen.findByText('ISBN ' + book.isbn13);
  await actor.click(screen.getByRole('button', { name: '+ 내 책장에 추가' }));
  await screen.findByLabelText('현재 읽고 있는 페이지');
  await actor.click(screen.getByRole('button', { name: '← 검색 결과로' }));
  expect(screen.getByRole('textbox', { name: '책 제목' }).value).toBe('찾는 책');
  await screen.findByRole('button', { name: '✓ 내 책장에 있음' });
  expect(calls.filter(path => path.startsWith('/api/library/search'))).toHaveLength(1);
  await actor.click(screen.getByRole('button', { name: '상세 보기' }));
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
  expect(screen.getAllByRole('heading', { level: 2 }).map(item => item.textContent)).toEqual(['2026년 11월', '2026년 10월']);
  expect(screen.getAllByRole('article')).toHaveLength(2);
  await actor.click(screen.getAllByRole('button', { name: '첫 책 · 2p' })[0]);
  expect(openBook.mock.calls[0][0].bookId).toBe(1);
  await actor.click(screen.getByRole('button', { name: '전체 (3)' }));
  expect(screen.getAllByRole('article')).toHaveLength(3);
});

it('separates liked books from reading states and refreshes tab counts from changed server data', async () => {
  const api = { shelf: vi.fn().mockResolvedValueOnce([book]).mockResolvedValue([{ ...book, currentPage: 100, status: 'Completed' }]), likes: vi.fn().mockResolvedValue([{ ...suggestion, inShelf: true }]) };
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
    if (path === '/api/likes' || path.startsWith('/api/review/near')) return reply([]);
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
