import React, { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
import Home, { Recommendations } from './pages/Home.jsx';
import MyReviews from './pages/MyReviews.jsx';
import Shelf from './pages/Shelf.jsx';
import BookPreview from './pages/BookPreview.jsx';
import Reader from './pages/Reader.jsx';
import { createApi } from './api.js';

const book = { bookId: 9, isbn13: '9788936434120', title: '실제 응답 도서', author: '작가', totalPages: 100, cover: '', currentPage: 10, status: 'Reading' };
const suggestion = { ...book, currentPage: undefined, status: undefined, reasons: ['비슷한 독자가 읽은 책'], score: 0.7 };
const profile = { group: { genre: '소설', memberCount: 4 }, similarReaderCount: 3, preferredGenres: ['소설'], topGenres: [{ genre: '소설', share: 0.8 }] };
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
  const actor = userEvent.setup();
  const help = screen.getByRole('button', { name: '도서 추천 안내' });
  expect(help.getAttribute('aria-expanded')).toBe('false');
  await actor.click(help);
  expect(help.getAttribute('aria-expanded')).toBe('true');
  expect(screen.getByText(/선호 장르를 고르거나 책장에 책을 두 권 이상/)).toBeTruthy();
  await actor.keyboard('{Escape}');
  expect(help.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText(/선호 장르를 고르거나 책장에 책을 두 권 이상/)).toBeNull();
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
  await screen.findByText('마이페이지에서 선호 장르를 고르거나 책장에 책을 두 권 이상 담아보세요.');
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
  await screen.findByText('마이페이지에서 선호 장르를 고르거나 책장에 책을 두 권 이상 담아보세요.');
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
    if (path === '/api/likes' || path.startsWith('/api/review/near') || path.startsWith('/api/review/spoilers')) return reply([]);
    throw new Error(`Unexpected ${path}`);
  }));
  const actor = userEvent.setup(); render(<App />);
  await actor.click(screen.getByRole('button', { name: '책 검색' }));
  await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '찾는 책{Enter}');
  await screen.findByText(book.title);
  expect(calls.filter(path => path === '/api/mybooks' || path === '/api/likes')).toHaveLength(0);
  await actor.click(screen.getByRole('button', { name: '상세 보기' }));
  await screen.findByText(book.isbn13);
  await actor.click(screen.getByRole('button', { name: '로그인하고 담기' }));
  await actor.type(screen.getByLabelText('이메일'), 'reader@example.invalid');
  await actor.type(screen.getByLabelText('비밀번호'), 'password');
  await actor.click(within(screen.getByLabelText('이메일').closest('form')).getByRole('button', { name: '로그인', exact: true }));
  await screen.findByText(book.isbn13);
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

it('keeps search metadata visible when ISBN lookup fails and restores enriched detail after retry', async () => {
  const api = {
    lookup: vi.fn().mockRejectedValueOnce(new Error('도서 서비스에 연결할 수 없습니다.'))
      .mockResolvedValue({ ...suggestion, totalPages: 180, genre: '소설' }),
  };
  const actor = userEvent.setup();
  render(<BookPreview {...callbacks()} api={api} authenticated={false}
    book={{ ...suggestion, totalPages: 0 }} back={vi.fn()} reader={vi.fn()} />);
  expect(screen.getByRole('heading', { name: book.title })).toBeTruthy();
  await screen.findByText(/추가 책 정보를 불러오지 못했어요/);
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
    if (path === '/api/taste/recommendations') return reply([suggestion]);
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
  await screen.findByText('철학·심리 취향 그룹');
  expect(screen.getByText('철학·심리 100%')).toBeTruthy();

  await openProfile();
  await actor.click(await screen.findByRole('button', { name: '선호 장르 모두 해제' }));
  await screen.findByText('선호 장르를 해제했어요.');
  expect(preferredGenres).toEqual([]);
  await openHome();
  await screen.findByRole('button', { name: suggestion.title, exact: true });
  await waitFor(() => expect(screen.queryByText('취향을 알아보는 중이에요…')).toBeNull());
  expect(screen.queryByText('철학·심리 취향 그룹')).toBeNull();
  expect(screen.queryByText('철학·심리 100%')).toBeNull();
  expect(screen.queryByText('비슷한 독자 0명')).toBeNull();

  await openProfile();
  expect((await screen.findByRole('button', { name: '철학·심리' })).getAttribute('aria-pressed')).toBe('false');
});

it('toggles review reactions with server counts, keeps state on failure, and shows own counts without controls', async () => {
  const fetch = vi.fn(async (path, options) => {
    if (path.startsWith('/api/review/spoilers')) return reply([]);
    if (path.startsWith('/api/review/near')) return reply([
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

it('selects all three reading states for an unknown-page book without changing progress', async () => {
  const initial = { ...book, totalPages: 0, currentPage: 34 };
  const api = {
    nearby: vi.fn().mockResolvedValue([]),
    spoilerPreviews: vi.fn().mockResolvedValue([]),
    setReadingStatus: vi.fn(async (id, status) => ({ ...initial, bookId: id, status })),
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
  }
  expect(screen.getByLabelText('현재 읽고 있는 페이지').value).toBe('34');
  expect(props.refresh).toHaveBeenCalledTimes(3);
  await actor.click(toggle);
  await actor.click(screen.getByLabelText('현재 읽고 있는 페이지'));
  expect(screen.queryByRole('group', { name: '독서 상태 선택' })).toBeNull();
});

it.each([1, 2])('confirms, reveals, and hides a spoiler by writer %i', async writerId => {
  const revealPath = '/api/review/15/reveal';
  const fetch = vi.fn(async path => {
    if (path.startsWith('/api/review/near')) return reply([{ id: 14, writerId: 2, page: 5, content: '읽은 부분 감상' }]);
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
    nearby: vi.fn().mockResolvedValue([]),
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
    if (path === '/api/likes' || path.startsWith('/api/review/near') || path.startsWith('/api/review/spoilers')) return reply([]);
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
