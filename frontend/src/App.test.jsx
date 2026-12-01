// These DOM tests validate React interactions, separately from real API verification.
// They cannot verify visual layout or actual PostgreSQL/Aladin connectivity.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';
import { startGoogleLogin } from './oauth.js';

const user = { id: 1, name: '독자', email: 'reader@example.invalid' };
const book = { bookId: 12, title: '테스트 도서', author: '작가', cover: '', currentPage: 10, totalPages: 100 };
let calls;
let current;
let reviews;
let shelf;
let recommendedBooks;
let failShelf;
let delaySearch;

function session() {
  localStorage.setItem('token', 'test-token');
  localStorage.setItem('user', JSON.stringify(user));
}

beforeEach(() => {
  window.history.replaceState(null, '', '/#shelf');
  sessionStorage.clear();
  localStorage.clear();
  current = { ...book }; reviews = []; shelf = [current]; recommendedBooks = []; calls = []; failShelf = false; delaySearch = null;
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, options, body });
    const method = options.method || 'GET';
    const reply = (data, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status });
    if (path === '/api/auth/oauth/exchange') return reply({ accessToken: 'test-token', user });
    if (path === '/api/mybooks' && method === 'GET') return failShelf ? reply(null, 401) : reply(shelf);
    if (path.startsWith('/api/memos/')) return reply({version:0,memos:[],draft:null});
    if (path === '/api/likes' && method === 'GET') return reply([]);
    if (path === '/api/taste/me') return reply({ preferredGenres: [] });
    if (path.startsWith('/api/taste/recommendations?')) {
      return reply(path.includes('sort=averageRating')
        ? recommendedBooks.toSorted((a, b) => b.averageRating - a.averageRating)
        : recommendedBooks);
    }
    if (path.startsWith('/api/library/lookup?isbn=')) {
      return reply(recommendedBooks.find(book => path.endsWith(book.isbn13)) ?? null);
    }
    if (path.startsWith('/api/library/search')) {
      if (delaySearch) return delaySearch;
      return reply([{ title: '검색 도서', author: '검색 작가', isbn13: '9780000000000' }]);
    }
    if (path === '/api/mybooks' && method === 'POST') { shelf = [current]; return reply(current); }
    if (path === '/api/mybooks/12' && method === 'DELETE') { shelf = []; return reply(null, 204); }
    if (path.endsWith('/page')) { current = { ...current, currentPage: body.currentPage }; shelf = [current]; return reply(current); }
    if (path.startsWith('/api/review/spoilers')) return reply([]);
    if (path.startsWith('/api/review/timeline')) {
      const page = Number(new URL(path, 'http://localhost').searchParams.get('currentPage'));
      return reply(reviews.filter(review => review.page <= page));
    }
    if (path === '/api/review-submissions' && method === 'POST') {
      const review = { ...body, id: 30, writerId: 1, createdAt: '2026-10-16T01:00:00Z' };
      reviews.push(review); return reply({review,rating:{averageRating:null,myRating:null}});
    }
    if (path === '/api/review/mine') return reply(reviews.map(review => ({ ...review, bookTitle: book.title })));
    const reviewMatch = path.match(/^\/api\/review\/(\d+)$/);
    if (reviewMatch && method === 'PATCH') {
      const index = reviews.findIndex(review => review.id === Number(reviewMatch[1]));
      reviews[index] = { ...reviews[index], ...body }; return reply(reviews[index]);
    }
    if (reviewMatch && method === 'DELETE') {
      reviews = reviews.filter(review => review.id !== Number(reviewMatch[1])); return reply(null, 204);
    }
    throw new Error(`Unexpected endpoint: ${method} ${path}`);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('React migration', () => {
  it.each(['home', 'search'])('restores recommendation options after returning from book details on %s', async page => {
    recommendedBooks = [
      { title: '셋 중 첫 책', isbn13: '9780000000001', averageRating: 3, reasons: [] },
      { title: '별점이 높은 책', isbn13: '9780000000002', averageRating: 5, reasons: [] },
      { title: '셋 중 마지막 책', isbn13: '9780000000003', averageRating: 2, reasons: [] },
    ];
    window.history.replaceState(null, '', `/#${page}`);
    session(); const actor = userEvent.setup(); const view = render(<App />);
    const area = within(view.container.querySelector('.recommend'));
    await actor.click(await area.findByRole('button', { name: '추천 도서 정렬: 인기순' }));
    await actor.click(within(area.getByRole('group', { name: '추천 도서 정렬' })).getByRole('button', { name: '별점순' }));
    await actor.click(area.getByText('필터'));
    await actor.type(area.getByLabelText('평균 별점 (최소)'), '4');
    await actor.click(await area.findByRole('button', { name: '별점이 높은 책' }));
    await actor.click(await screen.findByRole('button', { name: '← 이전 화면으로' }));

    const returned = within(view.container.querySelector('.recommend'));
    expect(returned.getByRole('button', { name: '추천 도서 정렬: 별점순' })).toBeTruthy();
    expect(returned.getByText('필터 (1)')).toBeTruthy();
    await returned.findByRole('button', { name: '별점이 높은 책' });
    expect(returned.queryByRole('button', { name: '셋 중 첫 책' })).toBeNull();
    expect(calls.filter(call => call.path.startsWith('/api/taste/recommendations?')).at(-1).path)
      .toContain('sort=averageRating');
  });

  it('fetches current ownership on search reentry and a full app remount', async () => {
    session(); const actor = userEvent.setup();
    const view = render(<App />);
    await screen.findByText(book.title);
    await actor.click(screen.getByRole('button', { name: '책 검색' }));
    await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '검색{Enter}');
    expect((await screen.findByRole('button', { name: '+ 내 책장에 추가' })).disabled).toBe(false);
    await actor.click(screen.getByRole('button', { name: '내 책장', exact: true }));
    await screen.findByText(book.title);
    // Simulate a completed addition elsewhere while the search screen is absent.
    shelf = [{ ...current, isbn13: '9780000000000' }];
    await actor.click(screen.getByRole('button', { name: '책 검색' }));
    await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '검색{Enter}');
    expect((await screen.findByRole('button', { name: '✓ 내 책장에 있음' })).disabled).toBe(true);
    view.unmount();
    window.history.replaceState(null, '', '/#shelf');
    render(<App />);
    await screen.findByText(book.title);
    await actor.click(screen.getByRole('button', { name: '책 검색' }));
    await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '검색{Enter}');
    expect((await screen.findByRole('button', { name: '✓ 내 책장에 있음' })).disabled).toBe(true);
    expect(calls.filter(call => call.path === '/api/mybooks' && !call.options.method)).toHaveLength(6);
    expect(calls.some(call => call.options.method === 'POST')).toBe(false);
  });

  it('keeps the existing session expiry handling for the search ownership request', async () => {
    session(); const actor = userEvent.setup(); render(<App />);
    await screen.findByText(book.title);
    failShelf = true;
    await actor.click(screen.getByRole('button', { name: '책 검색' }));
    await screen.findByRole('button', { name: 'Google로 로그인' });
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByText('로그인이 만료되었습니다. 다시 로그인해주세요.')).toBeTruthy();
  });

  it('stores the Google session, restores the requested page, and logs out', async () => {
    sessionStorage.setItem('bookmarked.returnTo', 'shelf');
    const start = new URL(startGoogleLogin(), window.location.origin);
    const callback = new URLSearchParams({ code: 'fixture-code', state: start.searchParams.get('state') });
    window.history.replaceState(null, '', '/?' + callback);
    const actor = userEvent.setup();
    const view = render(<App />);
    await screen.findByText(book.title);
    expect(localStorage.getItem('token')).toBe('test-token');
    expect(calls.find(call => call.path === '/api/auth/oauth/exchange').body).toEqual({ code: 'fixture-code' });
    expect(window.location.search).toBe('');
    view.unmount(); render(<App />);
    await screen.findByText(book.title);
    expect(calls.find(call => call.path === '/api/mybooks').options.headers.Authorization).toBe('Bearer test-token');
    await actor.click(screen.getByRole('button', { name: /로그아웃/ }));
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByRole('button', { name: 'Google로 로그인' })).toBeTruthy();
  });

  it('searches with Enter, adds a book, opens the shelf, and confirms removal', async () => {
    shelf = [];
    session(); const actor = userEvent.setup(); render(<App />);
    await screen.findByText(/아직 등록한 책이 없어요/);
    await actor.click(screen.getByRole('button', { name: '+ 책 추가' }));
    await actor.type(screen.getByRole('textbox', { name: '책 제목' }), '한글 & 제목{Enter}');
    await screen.findByText('검색 도서');
    expect(calls.some(call => call.path === '/api/library/search?keyword=' + encodeURIComponent('한글 & 제목'))).toBe(true);
    await actor.click(screen.getByRole('button', { name: /내 책장에 추가/ }));
    await screen.findByText('책장에 추가됨');
    expect(calls.find(call => call.options.method === 'POST').body).toEqual({ isbn13: '9780000000000' });
    await actor.click(screen.getByRole('button', { name: '내 책장', exact: true }));
    await screen.findByText(book.title);
    await actor.click(await screen.findByRole('button', { name: '편집' }));
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await actor.click(screen.getByRole('button', { name: '취소' }));
    expect(calls.some(call => call.options.method === 'DELETE')).toBe(false);
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await actor.click(screen.getByRole('button', { name: '책장에서 제거' }));
    await screen.findByText(/아직 등록한 책이 없어요/);
  });

  it('uses saved progress for spoiler limits and refreshes nearby reviews, shelf, and my reviews', async () => {
    session(); const actor = userEvent.setup(); render(<App />);
    await screen.findByText(book.title);
    await actor.click(screen.getByRole('button', { name: '감상 기록' }));
    await screen.findByText('아직 작성한 감상평이 없어요.');
    await actor.click(screen.getByRole('button', { name: '내 책장', exact: true }));
    await actor.click(await screen.findByRole('button', { name: /테스트 도서/ }));
    await screen.findByText('현재 페이지 이하 한줄평이 없어요.');
    await actor.type(screen.getByLabelText('페이지', { exact: true }), '11');
    const content = screen.getByLabelText('내용');
    const register = screen.getByRole('button', { name: '등록', exact: true });
    fireEvent.change(content, { target: { value: '책'.repeat(51) } });
    expect(screen.getByRole('alert').textContent).toContain('50자 이내');
    expect(content.getAttribute('aria-invalid')).toBe('true');
    expect(register.disabled).toBe(true);
    expect(calls.some(call => call.path === '/api/review-submissions')).toBe(false);
    fireEvent.change(content, { target: { value: '책'.repeat(50) } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(register.disabled).toBe(false);
    fireEvent.change(content, { target: { value: '페이지의 감상' } });
    await actor.click(register);
    await screen.findByText(/현재 페이지\(10\)보다 뒤/);
    expect(calls.some(call => call.path === '/api/review-submissions')).toBe(false);
    await actor.clear(screen.getByLabelText('현재 읽고 있는 페이지'));
    await actor.type(screen.getByLabelText('현재 읽고 있는 페이지'), '20');
    await actor.click(screen.getByRole('button', { name: /진행도 저장/ }));
    await waitFor(() => expect(calls.some(call => call.path.includes('currentPage=20'))).toBe(true));
    await actor.click(screen.getByRole('button', { name: '등록', exact: true }));
    await screen.findByText('페이지의 감상', { selector: '.review-content' });
    expect(screen.getByLabelText('내용').value).toBe('');
    await actor.click(screen.getByRole('button', { name: '← 책장으로' }));
    await screen.findByText('20 / 100 p');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('20');
    await actor.click(screen.getByRole('button', { name: '감상 기록' }));
    await screen.findByText('테스트 도서 · 11p');
    expect(screen.getByText('페이지의 감상')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '2026년 10월' })).toBeTruthy();
    const mineRequests = calls.filter(call => call.path === '/api/review/mine');
    expect(mineRequests).toHaveLength(2);
    expect(mineRequests[1].options.headers.Authorization).toBe('Bearer test-token');
  });

  it('mouse wheel over a focused page input releases focus so the browser cannot change the saved page', async () => {
    session(); const actor = userEvent.setup(); render(<App />);
    await actor.click(await screen.findByRole('button', { name: /테스트 도서/ }));
    for (const input of [screen.getByLabelText('현재 읽고 있는 페이지'), screen.getByLabelText('페이지', { exact: true })]) {
      input.focus();
      expect(document.activeElement).toBe(input);
      fireEvent.wheel(input, { deltaY: 100 });
      expect(document.activeElement).not.toBe(input);
    }
    expect(screen.getByLabelText('현재 읽고 있는 페이지').value).toBe('10');
  });

  it('shows edit/delete only on my reviews, then edits and deletes after confirmation', async () => {
    reviews = [
      { id: 40, bookId: 12, writerId: 1, page: 5, content: '내 감상', createdAt: '2026-10-16T01:00:00Z' },
      { id: 41, bookId: 12, writerId: 2, page: 3, content: '남의 감상', createdAt: '2026-10-15T01:00:00Z' },
    ];
    session(); const actor = userEvent.setup(); render(<App />);
    await actor.click(await screen.findByRole('button', { name: /테스트 도서/ }));
    await screen.findByText('내 감상');
    // Only the writer sees owner actions.
    expect(screen.getAllByRole('button', { name: /한줄평 수정/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: '5페이지 한줄평 수정' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '3페이지 한줄평 수정' })).toBeNull();

    await actor.click(screen.getByRole('button', { name: '5페이지 한줄평 수정' }));
    const form = screen.getByRole('form', { name: '한줄평 수정' });
    const content = form.querySelector('textarea');
    fireEvent.change(content, { target: { value: '책'.repeat(51) } });
    expect(form.querySelector('[role="alert"]').textContent).toContain('50자 이내');
    expect(within(screen.getByRole('form', { name: '한줄평 수정' })).getByRole('button', { name: '저장' }).disabled).toBe(true);
    await actor.clear(content); await actor.type(content, '  고친 감상  ');
    await actor.click(within(screen.getByRole('form', { name: '한줄평 수정' })).getByRole('button', { name: '저장' }));
    await screen.findByText('고친 감상', { selector: '.review-content' });
    const patch = calls.find(call => call.options.method === 'PATCH' && call.path === '/api/review/40');
    expect(patch.body).toEqual({ page: 5, content: '고친 감상' });
    expect(screen.getByText('한줄평 수정됨')).toBeTruthy();

    await actor.click(screen.getByRole('button', { name: '5페이지 한줄평 삭제' }));
    await actor.click(within(screen.getByRole('dialog', { name: '한줄평을 삭제할까요?' })).getByRole('button', { name: '취소' }));
    expect(calls.some(call => call.options.method === 'DELETE' && call.path === '/api/review/40')).toBe(false);
    await actor.click(screen.getByRole('button', { name: '5페이지 한줄평 삭제' }));
    await actor.click(within(screen.getByRole('dialog', { name: '한줄평을 삭제할까요?' })).getByRole('button', { name: '삭제' }));
    await waitFor(() => expect(screen.queryByText('고친 감상')).toBeNull());
    expect(screen.getByText('남의 감상')).toBeTruthy();
  });

  it('edits and deletes from the my-reviews page', async () => {
    reviews = [{ id: 40, bookId: 12, writerId: 1, page: 5, content: '내 감상', createdAt: '2026-10-16T01:00:00Z' }];
    session(); const actor = userEvent.setup(); render(<App />);
    await screen.findByText(book.title);
    await actor.click(screen.getByRole('button', { name: '감상 기록' }));
    const editMode = await screen.findByRole('button', { name: '편집' });
    expect(screen.queryByRole('button', { name: '5페이지 한줄평 수정' })).toBeNull();
    expect(screen.queryByRole('button', { name: '5페이지 한줄평 삭제' })).toBeNull();
    await actor.click(editMode);
    await actor.click(screen.getByRole('button', { name: '5페이지 한줄평 수정' }));
    const form = screen.getByRole('form', { name: '한줄평 수정' });
    const pageInput = form.querySelector('input');
    await actor.clear(pageInput); await actor.type(pageInput, '7');
    await actor.click(within(screen.getByRole('form', { name: '한줄평 수정' })).getByRole('button', { name: '저장' }));
    await screen.findByText('테스트 도서 · 7p');
    await actor.click(screen.getByRole('button', { name: '7페이지 한줄평 삭제' }));
    await actor.click(within(screen.getByRole('dialog', { name: '한줄평을 삭제할까요?' })).getByRole('button', { name: '삭제' }));
    await screen.findByText('아직 작성한 감상평이 없어요.');
  });

  it('keeps the edit form open and shows the server error when saving fails', async () => {
    reviews = [{ id: 40, bookId: 12, writerId: 1, page: 5, content: '내 감상', createdAt: '2026-10-16T01:00:00Z' }];
    session(); const actor = userEvent.setup(); render(<App />);
    await actor.click(await screen.findByRole('button', { name: /테스트 도서/ }));
    await actor.click(await screen.findByRole('button', { name: '5페이지 한줄평 수정' }));
    const native = fetch.getMockImplementation();
    fetch.mockImplementation(async (path, options = {}) => options.method === 'PATCH'
      ? new Response(JSON.stringify({ message: '현재 페이지(10)보다 뒤의 페이지에는 작성할 수 없습니다. 먼저 진행도를 갱신해주세요.' }), { status: 400 })
      : native(path, options));
    const pageInput = screen.getByRole('form', { name: '한줄평 수정' }).querySelector('input');
    await actor.clear(pageInput); await actor.type(pageInput, '50');
    await actor.click(within(screen.getByRole('form', { name: '한줄평 수정' })).getByRole('button', { name: '저장' }));
    await screen.findByText(/현재 페이지\(10\)보다 뒤/);
    expect(screen.getByRole('form', { name: '한줄평 수정' })).toBeTruthy();
  });

  it('recovers from corrupt persisted data and expires a rejected token', async () => {
    window.history.replaceState(null, '', '/#auth');
    localStorage.setItem('user', '{invalid'); localStorage.setItem('token', 'old');
    const view = render(<App />);
    expect(screen.getByRole('button', { name: 'Google로 로그인' })).toBeTruthy();
    view.unmount(); session(); failShelf = true; window.history.replaceState(null, '', '/#shelf'); render(<App />);
    await screen.findByRole('button', { name: 'Google로 로그인' });
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByText('로그인이 만료되었습니다. 다시 로그인해주세요.')).toBeTruthy();
  });
});


it('keeps an unsaved memo on cancelled menu and browser-back navigation', async () => {
  session(); const actor = userEvent.setup(); render(<App />);
  await actor.click(await screen.findByRole('button', {name:/테스트 도서/}));
  const memo = await screen.findByRole('textbox', {name:'나만 보는 메모'});
  await actor.type(memo, '저장하지 않은 기록');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await actor.click(screen.getByRole('button', {name:'홈',exact:true}));
  expect(screen.getByRole('textbox', {name:'나만 보는 메모'}).value).toBe('저장하지 않은 기록');
  act(() => window.history.back());
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(location.hash).toBe('#reader'));
  expect(screen.getByRole('textbox', {name:'나만 보는 메모'}).value).toBe('저장하지 않은 기록');
  confirm.mockReturnValue(true);
  await actor.click(screen.getByRole('button', {name:'홈',exact:true}));
  expect(await screen.findByRole('heading', {name:/책을 찾고/})).toBeTruthy();
});
