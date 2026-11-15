import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Auth from './pages/Auth.jsx';
import { createApi } from './api.js';
import { completeGoogleLogin, startGoogleLogin } from './oauth.js';

beforeEach(() => { sessionStorage.clear(); window.history.replaceState(null, '', '/'); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup(overrides = {}) {
  const api = {
    sendCode: vi.fn().mockResolvedValue({ message: '인증코드를 발송했습니다.', expiresInSeconds: 300 }),
    verifyEmail: vi.fn().mockResolvedValue({ message: '이메일 인증이 완료되었습니다.' }),
    register: vi.fn().mockResolvedValue({ accessToken: 'fixture', user: { name: '독자' } }),
    login: vi.fn(), ...overrides,
  };
  const onLogin = vi.fn();
  render(<Auth api={api} onLogin={onLogin} />);
  return { api, onLogin, actor: userEvent.setup() };
}

it('shows send/verify server errors, retries and requires verification of the current email', async () => {
  const { actor, api } = setup({
    sendCode: vi.fn().mockRejectedValueOnce(new Error('60초 후에 다시 요청해주세요.')).mockResolvedValue({ message: '발송됨' }),
    verifyEmail: vi.fn().mockRejectedValueOnce(new Error('인증코드가 올바르지 않습니다.')).mockResolvedValue({ message: '인증됨' }),
  });
  await actor.click(screen.getByRole('button', { name: '회원가입', exact: true }));
  expect(screen.queryByRole('button', { name: '인증코드 발송' })).toBeNull();
  expect(screen.queryByLabelText('인증코드')).toBeNull();
  await actor.type(screen.getByLabelText('이메일'), '  Reader@Example.invalid  ');
  await actor.click(screen.getByRole('button', { name: '인증코드 발송' }));
  await screen.findByText('60초 후에 다시 요청해주세요.');
  expect(screen.queryByLabelText('인증코드')).toBeNull();
  await actor.click(screen.getByRole('button', { name: '인증코드 발송' }));
  await actor.type(await screen.findByLabelText('인증코드'), '123456');
  await actor.click(screen.getByRole('button', { name: '인증코드 확인' }));
  await screen.findByText('인증코드가 올바르지 않습니다.');
  await actor.click(screen.getByRole('button', { name: '인증코드 확인' }));
  await screen.findByText('인증됨');
  expect(screen.queryByRole('button', { name: '인증코드 재발송' })).toBeNull();
  expect(screen.queryByRole('timer')).toBeNull();
  expect(api.verifyEmail).toHaveBeenLastCalledWith('reader@example.invalid', '123456');
  await actor.clear(screen.getByLabelText('이메일'));
  await actor.type(screen.getByLabelText('이메일'), 'other@example.invalid');
  expect(screen.queryByRole('button', { name: '인증코드 재발송' })).toBeNull();
  expect(screen.queryByText('인증됨')).toBeNull();
  expect(screen.getByRole('button', { name: '인증코드 발송' })).toBeTruthy();
  expect(api.register).not.toHaveBeenCalled();
});

it('counts down from the server lifetime and resets after a successful resend', async () => {
  vi.useFakeTimers();
  const { api } = setup();
  fireEvent.click(screen.getByRole('button', { name: '회원가입', exact: true }));
  fireEvent.change(screen.getByLabelText('이메일'), { target: { value: 'reader@example.invalid' } });
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '인증코드 발송' })));
  expect(screen.getByRole('timer').textContent).toBe('유효 시간 05:00');
  fireEvent.change(screen.getByLabelText('인증코드'), { target: { value: '123456' } });
  act(() => vi.advanceTimersByTime(1_000));
  expect(screen.getByRole('timer').textContent).toBe('유효 시간 04:59');
  act(() => vi.advanceTimersByTime(299_000));
  expect(screen.getByRole('timer').textContent).toBe('유효 시간 00:00');
  const confirm = screen.getByRole('button', { name: '인증코드 확인' });
  expect(confirm.disabled).toBe(true);
  fireEvent.click(confirm);
  expect(api.verifyEmail).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '인증코드 재발송' })));
  expect(api.sendCode).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('timer').textContent).toBe('유효 시간 05:00');
  expect(screen.getByLabelText('인증코드').value).toBe('');
});

it('normalizes login email and keeps the password unchanged', async () => {
  const result = { accessToken: 'fixture', user: { name: '독자' } };
  const { actor, api, onLogin } = setup({ login: vi.fn().mockResolvedValue(result) });
  await actor.type(screen.getByLabelText('이메일'), 'Reader@Example.invalid');
  await actor.type(screen.getByLabelText('비밀번호'), 'CaseSensitive!');
  await actor.click(within(screen.getByLabelText('이메일').closest('form')).getByRole('button', { name: '로그인', exact: true }));
  await waitFor(() => expect(onLogin).toHaveBeenCalledWith({ token: result.accessToken, user: result.user }));
  expect(api.login).toHaveBeenCalledWith({ email: 'reader@example.invalid', password: 'CaseSensitive!' });
});

it('uses existing email/OAuth API contracts and displays 429/502/504 messages without logout', async () => {
  const expired = vi.fn();
  const api = createApi(undefined, expired);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
  await api.sendCode('reader@example.invalid');
  await api.verifyEmail('reader@example.invalid', '123456');
  await api.exchangeOAuth('one-time-fixture');
  expect(fetch.mock.calls.map(([path, init]) => [path, JSON.parse(init.body)])).toEqual([
    ['/api/auth/email/send-code', { email: 'reader@example.invalid' }],
    ['/api/auth/email/verify', { email: 'reader@example.invalid', code: '123456' }],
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
