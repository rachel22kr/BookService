import { useEffect, useRef, useState } from 'react';
import { completeGoogleLogin, startGoogleLogin } from '../oauth.js';
import googleLogo from '../assets/google-signin/google-g.png';
import BrandWordmark from '../components/BrandWordmark.jsx';

export default function Auth({ api, onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const oauth = useRef(null);

  useEffect(() => {
    // Reuse the same exchange during React StrictMode's effect replay.
    oauth.current ??= completeGoogleLogin(api);
    if (!oauth.current) return;
    let active = true;
    setBusy(true);
    oauth.current.then(result => {
      if (active) onLogin({ token: result.accessToken, user: result.user });
    }).catch(error => {
      if (active) setError(error.message);
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [api, onLogin]);

  function signIn() {
    setError('');
    try { window.location.assign(startGoogleLogin()); }
    catch { setError('Google 로그인을 시작할 수 없습니다. 브라우저 저장소 설정을 확인해주세요.'); }
  }

  return <div className="auth-wrap">
    <div className="auth-card">
      <h1 className="brand auth-brand"><BrandWordmark /></h1>
      <p className="sub">책을 찾고, 읽고, 기록하는 곳</p>
      <button type="button" className="google-signin" disabled={busy} onClick={signIn}>
        <img src={googleLogo} width="20" height="20" alt="" />
        <span>{busy ? 'Google 로그인 중…' : 'Google로 로그인'}</span>
      </button>
      <p className="auth-signup-note">처음이신가요? <span>Google로 로그인하면 계정이 자동으로 만들어져요.</span></p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  </div>;
}
