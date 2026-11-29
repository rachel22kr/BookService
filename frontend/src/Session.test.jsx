import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from './App.jsx';
import { startGoogleLogin } from './oauth.js';

const first = { token: 'token-A', user: { id: 1, name: 'Reader A', email: 'a@example.invalid' } };
const second = { token: 'token-B', user: { id: 2, name: 'Reader B', email: 'b@example.invalid' } };
const book = { bookId: 12, title: 'Session book', author: 'Writer', currentPage: 10, totalPages: 100 };
const reply = (data, status = 200) => new Response(data === null ? null : JSON.stringify(data), { status });
let release, reject, nextSession, loggedIn, calls;

beforeEach(() => {
  window.history.replaceState(null, '', '/#shelf');
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem('token', first.token);
  localStorage.setItem('user', JSON.stringify(first.user));
  loggedIn = false; nextSession = second; calls = []; release = undefined; reject = undefined;
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal('fetch', vi.fn(async (path, options = {}) => {
    const method = options.method || 'GET';
    calls.push({ path, method });
    if (path === '/api/auth/oauth/exchange') {
      loggedIn = true;
      return reply({ accessToken: nextSession.token, user: nextSession.user });
    }
    if (path === '/api/mybooks' && method === 'GET') return reply([{ ...book, currentPage: loggedIn ? 30 : 10 }]);
    if (path === '/api/likes' && method === 'GET') return reply([]);
    if (path.startsWith('/api/library/search')) return reply([{ title: 'Search book', isbn13: '9780000000000' }]);
    if (path.startsWith('/api/review/timeline') || path.startsWith('/api/review/spoilers')) return reply([]);
    return new Promise((resolve, fail) => { release = resolve; reject = fail; });
  }));
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function beginMutation(actor, kind = 'add') {
  await screen.findByText(book.title);
  if (kind === 'add') {
    await actor.click(screen.getByRole('button', { name: '책 검색' }));
    await actor.type(screen.getByRole('textbox', { name: '책 제목' }), 'Search{Enter}');
    await actor.click(await screen.findByRole('button', { name: /내 책장에 추가/ }));
  } else if (kind === 'remove') {
    await actor.click(await screen.findByRole('button', { name: '편집' }));
    await actor.click(screen.getByRole('button', { name: '제거' }));
    await actor.click(screen.getByRole('button', { name: '책장에서 제거' }));
  } else {
    await actor.click(screen.getByRole('button', { name: /Session book/ }));
    await screen.findByText('현재 페이지 이하 한줄평이 없어요.');
    if (kind === 'progress') {
      await actor.clear(screen.getByLabelText('현재 읽고 있는 페이지'));
      await actor.type(screen.getByLabelText('현재 읽고 있는 페이지'), '20');
      await actor.click(screen.getByRole('button', { name: /진행도 저장/ }));
    } else {
      await actor.type(screen.getByLabelText('페이지', { exact: true }), '5');
      await actor.type(screen.getByLabelText('내용'), 'Old session review');
      await actor.click(screen.getByRole('button', { name: '등록', exact: true }));
    }
  }
  expect(release).toBeTypeOf('function');
}

async function loginAgain(actor) {
  await actor.click(screen.getByRole('button', { name: '로그아웃' }));
  await actor.click(screen.getByRole('button', { name: '홈', exact: true }));
  const start = new URL(startGoogleLogin(), window.location.origin);
  const callback = new URLSearchParams({ code: 'fixture-code', state: start.searchParams.get('state') });
  window.history.replaceState(null, '', '/?' + callback);
  act(() => window.dispatchEvent(new PopStateEvent('popstate')));
  await screen.findByText('30 / 100 p');
}

for (const sameLogin of [false, true]) {
  for (const outcome of ['401', '400', 'success', 'network']) {
    it(`keeps the new session after an old add response: ${outcome}, same token=${sameLogin}`, async () => {
      if (sameLogin) nextSession = first;
      const actor = userEvent.setup(); render(<App />);
      await beginMutation(actor);
      await loginAgain(actor);
      const count = calls.length;
      await act(async () => {
        if (outcome === 'network') reject(new TypeError('Old network error'));
        else release(reply(outcome === 'success' ? book : { message: 'Old failure' }, outcome === '401' ? 401 : outcome === '400' ? 400 : 200));
      });
      expect(localStorage.getItem('token')).toBe(nextSession.token);
      expect(screen.getByText('30 / 100 p')).toBeTruthy();
      expect(screen.queryByText('Old failure')).toBeNull();
      expect(screen.queryByText('책장에 추가됨')).toBeNull();
      expect(screen.queryByText(/서버에 연결할 수 없습니다/)).toBeNull();
      expect(calls).toHaveLength(count);
    });
  }
}

it('still logs out on a 401 belonging to the current session', async () => {
  const actor = userEvent.setup(); render(<App />);
  await beginMutation(actor);
  await act(async () => { release(reply(null, 401)); });
  await screen.findByRole('button', { name: 'Google로 로그인' });
  expect(localStorage.getItem('token')).toBeNull();
  expect(screen.getByText('로그인이 만료되었습니다. 다시 로그인해주세요.')).toBeTruthy();
});

for (const sameLogin of [false, true]) {
  it(`does not overwrite the new reader with an old progress response, same token=${sameLogin}`, async () => {
    if (sameLogin) nextSession = first;
    const actor = userEvent.setup(); render(<App />);
    await beginMutation(actor, 'progress');
    await loginAgain(actor);
    await actor.click(screen.getByRole('button', { name: /Session book/ }));
    await screen.findByText('현재 페이지 이하 한줄평이 없어요.');
    const count = calls.length;
    await act(async () => { release(reply({ ...book, currentPage: 20 })); });
    expect(screen.getByLabelText('현재 읽고 있는 페이지').value).toBe('30');
    expect(screen.getByText('30 / 100 페이지')).toBeTruthy();
    expect(screen.queryByText('진행도 저장됨')).toBeNull();
    expect(calls).toHaveLength(count);
  });
}

for (const kind of ['remove', 'review']) {
  it(`ignores old ${kind} success notifications and refreshes after a new login`, async () => {
    const actor = userEvent.setup(); render(<App />);
    await beginMutation(actor, kind);
    await loginAgain(actor);
    const count = calls.length;
    await act(async () => { release(kind === 'remove' ? reply(null, 204) : reply({ id: 1 })); });
    expect(screen.getByText('30 / 100 p')).toBeTruthy();
    expect(screen.queryByText(kind === 'remove' ? '제거됨' : '한줄평 등록됨')).toBeNull();
    expect(calls).toHaveLength(count);
  });
}
