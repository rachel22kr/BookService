const STATE_KEY = 'sync.oauth.pending';

export function startGoogleLogin() {
  const state = crypto.randomUUID();
  const redirectUri = new URL(window.location.pathname, window.location.origin).href;
  sessionStorage.setItem(STATE_KEY, JSON.stringify({ state, createdAt: Date.now() }));
  const params = new URLSearchParams({ redirect_uri: redirectUri, state });
  return `/api/auth/oauth/google/start?${params}`;
}

export function completeGoogleLogin(api) {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code') && !url.searchParams.has('error')) return null;
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error');
  // Remove the one-time code before any asynchronous request or rendering.
  for (const key of ['code', 'state', 'error']) url.searchParams.delete(key);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  let pending;
  try { pending = JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null'); }
  catch { /* A malformed saved state is rejected below. */ }
  sessionStorage.removeItem(STATE_KEY);
  if (!state || state !== pending?.state || !Number.isFinite(pending?.createdAt) ||
      Date.now() - pending.createdAt > 10 * 60 * 1000 || pending.createdAt > Date.now()) {
    return Promise.reject(new Error('로그인 요청이 만료되었거나 올바르지 않습니다. 다시 시도해주세요.'));
  }
  if (error) return Promise.reject(new Error(error === 'access_denied'
    ? 'Google 로그인이 취소되었습니다.' : 'Google 로그인에 실패했습니다. 다시 시도해주세요.'));
  if (!code) return Promise.reject(new Error('로그인 코드가 없습니다. 다시 시도해주세요.'));
  return api.exchangeOAuth(code);
}
