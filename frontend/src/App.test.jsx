// These DOM tests validate React interactions, separately from real API verification.
// They cannot verify visual layout or actual PostgreSQL/Aladin connectivity.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';

const user = { id: 1, name: '독자', email: 'reader@example.invalid' };
const book = { bookId: 12, title: '테스트 도서', author: '작가', cover: '', currentPage: 10, totalPages: 100 };
let calls;
let current;
let reviews;
let shelf;
let failShelf;
let delaySearch;

function session() {
  localStorage.setItem('token', 'test-token');
  localStorage.setItem('user', JSON.stringify(user));
}

beforeEach(() => {
  localStorage.clear();
  current = { ...book }; reviews = []; shelf = [current]; calls = []; failShelf = false; delaySearch = null;
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, options, body });
    const method = options.method || 'GET';
    const reply = (data, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status });
    if (path === '/api/auth/login' || path === '/api/auth/register') return reply({ accessToken: 'test-token', user });
    if (path === '/api/auth/email/send-code') return reply({ message: '인증코드를 발송했습니다.', expiresInSeconds: 600 });
    if (path === '/api/auth/email/verify') return reply({ message: '이메일 인증이 완료되었습니다.' });
    if (path === '/api/mybooks' && method === 'GET') return failShelf ? reply(null, 401) : reply(shelf);
    if (path === '/api/likes' && method === 'GET') return reply([]);
    if (path.startsWith('/api/library/search')) {
      if (delaySearch) return delaySearch;
      return reply([{ title: '검색 도서', author: '검색 작가', isbn13: '9780000000000' }]);
    }
    if (path === '/api/mybooks' && method === 'POST') { shelf = [current]; return reply(current); }
    if (path === '/api/mybooks/12' && method === 'DELETE') { shelf = []; return reply(null, 204); }
    if (path.endsWith('/page')) { current = { ...current, currentPage: body.currentPage }; shelf = [current]; return reply(current); }
    if (path.startsWith('/api/review/near')) {
      const page = Number(new URL(path, 'http://localhost').searchParams.get('currentPage'));
      return reply(reviews.filter(review => review.page <= page));
    }
    if (path === '/api/review' && method === 'POST') {
      const review = { ...body, id: 30, writerId: 1, createdAt: '2026-10-16T01:00:00Z' };
      reviews.push(review); return reply(review);
    }
    if (path === '/api/review/mine') return reply(reviews.map(review => ({ ...review, bookTitle: book.title })));
    throw new Error(`Unexpected endpoint: ${method} ${path}`);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('React migration', () => {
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
    await screen.findByLabelText('이메일');
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByText('로그인이 만료되었습니다. 다시 로그인해주세요.')).toBeTruthy();
  });

  it('validates signup, stores the existing auth contract, restores login, and logs out', async () => {
    const actor = userEvent.setup();
    const view = render(<App />);
    await actor.click(screen.getByRole('button', { name: '회원가입' }));
    await actor.type(screen.getByLabelText('이름'), '독자');
    await actor.type(screen.getByLabelText('이메일'), user.email);
    await actor.type(screen.getByLabelText('비밀번호', { exact: true }), 'password');
    await actor.type(screen.getByLabelText('비밀번호 확인'), 'other');
    await actor.click(screen.getByRole('button', { name: '가입하기' }));
    expect(screen.getByRole('alert').textContent).toContain('일치하지');
    expect(calls).toHaveLength(0);
    await actor.clear(screen.getByLabelText('비밀번호 확인'));
    await actor.type(screen.getByLabelText('비밀번호 확인'), 'password');
    await actor.click(screen.getByRole('button', { name: '가입하기' }));
    expect(screen.getByRole('alert').textContent).toContain('이메일 인증');
    expect(calls).toHaveLength(0);
    await actor.click(screen.getByRole('button', { name: '인증코드 받기' }));
    await actor.type(await screen.findByLabelText('인증코드'), '123456');
    await actor.click(screen.getByRole('button', { name: '인증코드 확인' }));
    await screen.findByText('이메일 인증이 완료되었습니다.');
    await actor.click(screen.getByRole('button', { name: '가입하기' }));
    await screen.findByText(book.title);
    expect(localStorage.getItem('token')).toBe('test-token');
    expect(calls.find(call => call.path === '/api/auth/email/send-code').body).toEqual({ email: user.email });
    expect(calls.find(call => call.path === '/api/auth/email/verify').body).toEqual({ email: user.email, code: '123456' });
    expect(calls.find(call => call.path === '/api/auth/register').body).toEqual({ name: '독자', email: user.email, password: 'password', passwordConfirm: 'password' });
    view.unmount(); render(<App />);
    await screen.findByText(book.title);
    expect(calls.find(call => call.path === '/api/mybooks').options.headers.Authorization).toBe('Bearer test-token');
    await actor.click(screen.getByRole('button', { name: /로그아웃/ }));
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByLabelText('이메일')).toBeTruthy();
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
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await actor.click(screen.getByRole('button', { name: '제거' }));
    expect(calls.some(call => call.options.method === 'DELETE')).toBe(false);
    confirm.mockReturnValue(true);
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await screen.findByText(/아직 등록한 책이 없어요/);
    confirm.mockRestore();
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
    await actor.type(screen.getByLabelText('내용'), '페이지의 감상');
    await actor.click(screen.getByRole('button', { name: '등록', exact: true }));
    await screen.findByText(/현재 페이지\(10\)보다 뒤/);
    expect(calls.some(call => call.path === '/api/review')).toBe(false);
    await actor.clear(screen.getByLabelText('현재 읽고 있는 페이지'));
    await actor.type(screen.getByLabelText('현재 읽고 있는 페이지'), '20');
    await actor.click(screen.getByRole('button', { name: /진행도 저장/ }));
    await waitFor(() => expect(calls.some(call => call.path.includes('currentPage=20&take=5'))).toBe(true));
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

  it('recovers from corrupt persisted data and expires a rejected token', async () => {
    localStorage.setItem('user', '{invalid'); localStorage.setItem('token', 'old');
    const view = render(<App />);
    expect(screen.getByLabelText('이메일')).toBeTruthy();
    view.unmount(); session(); failShelf = true; render(<App />);
    await screen.findByLabelText('이메일');
    expect(localStorage.getItem('token')).toBeNull();
    expect(screen.getByText('로그인이 만료되었습니다. 다시 로그인해주세요.')).toBeTruthy();
  });
});
