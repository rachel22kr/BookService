import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import Auth from './pages/Auth.jsx';
import { createApi } from './api.js';
import { completeGoogleLogin, startGoogleLogin } from './oauth.js';

beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', '/'); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup(api = {}) {
  const onLogin = vi.fn();
  render(<Auth api={api} onLogin={onLogin} />);
  return { onLogin };
}

it('offers Google as the only sign-in option', () => {
  setup();
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'Google로 로그인' })]);
  expect(screen.queryByLabelText('이메일')).toBeNull();
  expect(screen.queryByLabelText('비밀번호')).toBeNull();
  expect(screen.queryByText('회원가입')).toBeNull();
});

it('uses the existing OAuth API contract and displays 429/502/504 messages without logout', async () => {
  const expired = vi.fn();
  const api = createApi(undefined, expired);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  await api.exchangeOAuth('one-time-fixture');
  expect(fetch.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual([
    ['/api/auth/oauth/exchange', { code: 'one-time-fixture' }],
  ]);
  for (const status of [429, 502, 504]) {
    fetch.mockResolvedValueOnce(new Response(JSON.stringify({ message: `fixture ${status}` }), { status }));
    await expect(api.search('도서')).rejects.toThrow(`fixture ${status}`);
  }
  expect(expired).not.toHaveBeenCalled();
});

function callback(params = {}) {
  const start = new URL(startGoogleLogin(), window.location.origin);
  const state = start.searchParams.get('state');
  expect(start.searchParams.get('redirect_uri')).toBe(window.location.origin + '/');
  window.history.replaceState(null, '', '/?' + new URLSearchParams({ code: 'one-time-fixture', state, ...params }));
  return state;
}

it('exchanges a valid Google callback exactly once under React StrictMode and clears URL/state', async () => {
  callback();
  const api = { exchangeOAuth: vi.fn().mockResolvedValue({ accessToken: 'fixture', user: { name: '독자' } }) };
  const onLogin = vi.fn();
  render(<React.StrictMode><Auth api={api} onLogin={onLogin} /></React.StrictMode>);
  await waitFor(() => expect(onLogin).toHaveBeenCalledTimes(1));
  expect(api.exchangeOAuth).toHaveBeenCalledExactlyOnceWith('one-time-fixture');
  expect(window.location.search).toBe('');
  expect(sessionStorage.getItem('sync.oauth.pending')).toBeNull();
});

it.each(['wrong-state', 'missing-state', 'expired', 'cancelled', 'missing-code', 'malformed-storage'])(
  'rejects Google callback %s without exchanging a code', async kind => {
    callback();
    const url = new URL(window.location.href);
    if (kind === 'wrong-state') url.searchParams.set('state', 'wrong');
    if (kind === 'missing-state') url.searchParams.delete('state');
    if (kind === 'missing-code') url.searchParams.set('code', '');
    if (kind === 'cancelled') url.searchParams.set('error', 'access_denied');
    if (kind === 'malformed-storage') sessionStorage.setItem('sync.oauth.pending', '{');
    if (kind === 'expired') {
      const pending = JSON.parse(sessionStorage.getItem('sync.oauth.pending'));
      sessionStorage.setItem('sync.oauth.pending', JSON.stringify({ ...pending, createdAt: Date.now() - 601000 }));
    }
    window.history.replaceState(null, '', url.pathname + url.search);
    const api = { exchangeOAuth: vi.fn() };
    await expect(completeGoogleLogin(api)).rejects.toThrow();
    expect(api.exchangeOAuth).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  }
);

it('shows a rejected/expired exchange without saving a session', async () => {
  callback();
  const { onLogin } = setup({ exchangeOAuth: vi.fn().mockRejectedValue(new Error('로그인 코드가 만료되었습니다.')) });
  await screen.findByText('로그인 코드가 만료되었습니다.');
  expect(onLogin).not.toHaveBeenCalled();
});
