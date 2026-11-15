import { useEffect, useRef, useState } from 'react';
import { Field } from '../components/UI.jsx';
import { completeGoogleLogin, startGoogleLogin } from '../oauth.js';
import googleLogo from '../assets/google-signin/google-g.png';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_CODE_TTL_SECONDS = 300;

export default function Auth({ api, onLogin }) {
  const [mode, setMode] = useState('login');
  const [values, setValues] = useState({ name: '', email: '', password: '', passwordConfirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [verification, setVerification] = useState(null);
  const [now, setNow] = useState(Date.now);
  const oauth = useRef(null);
  const register = mode === 'register';
  const email = values.email.trim().toLowerCase();
  const verified = verification?.verified === true;
  const expiresAt = verification?.expiresAt ?? 0;
  const secondsLeft = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const counting = register && !!verification && !verified && secondsLeft > 0;
  const countdown = `${String(Math.floor(secondsLeft / 60)).padStart(2, '0')}:${String(secondsLeft % 60).padStart(2, '0')}`;
  useEffect(() => {
    if (!counting) return;
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [counting, expiresAt]);
  useEffect(() => {
    // Reuse the same exchange during React StrictMode's effect replay.
    oauth.current ??= completeGoogleLogin(api);
    if (!oauth.current) return;
    let active = true;
    setBusy(true);
    oauth.current.then(result => {
      if (active) onLogin({ token: result.accessToken, user: result.user });
    }).catch(e => { if (active) setError(e.message); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [api, onLogin]);
  const input = key => ({
    value: values[key],
    onChange: event => {
      const value = event.target.value;
      setValues(current => ({ ...current, [key]: value }));
      if (key === 'email' && value.trim().toLowerCase() !== email) {
        setVerification(null);
        setCode('');
        setError('');
      }
    },
    required: true,
  });
  async function verifyEmail(send) {
    if (busy) return;
    if (!EMAIL_PATTERN.test(email)) return setError('올바른 이메일 형식이 아닙니다.');
    if (!send && (verified || Date.now() >= expiresAt)) return;
    if (!send && !/^\d{6}$/.test(code)) return setError('6자리 인증코드를 입력해주세요.');
    setBusy(true);
    setError('');
    try {
      if (send) {
        const result = await api.sendCode(email);
        const sentAt = Date.now();
        const ttl = result.expiresInSeconds ?? DEFAULT_CODE_TTL_SECONDS;
        setNow(sentAt);
        setVerification({ expiresAt: sentAt + ttl * 1000, verified: false, message: result.message });
        setCode('');
      } else {
        const result = await api.verifyEmail(email, code);
        setVerification({ verified: true, message: result.message });
      }
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (register && !values.name.trim()) return setError('이름을 입력해주세요.');
    if (register && values.password !== values.passwordConfirm) return setError('비밀번호 확인이 일치하지 않습니다.');
    if (register && !verified) return setError('이메일 인증을 완료해주세요.');
    setBusy(true);
    try {
      const body = { email, password: values.password };
      const result = await api[mode](register ? { ...body, name: values.name.trim(), passwordConfirm: values.passwordConfirm } : body);
      onLogin({ token: result.accessToken, user: result.user });
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="auth-wrap"><div className="auth-card"><h1>BookMarked</h1><p className="sub">책을 찾고, 읽고, 기록하는 곳</p>
    <div className="tabs">{[['login', '로그인'], ['register', '회원가입']].map(([key, label]) =>
      <button key={key} type="button" disabled={busy} className={`tab ${mode === key ? 'active' : ''}`} onClick={() => { setMode(key); setError(''); }}>{label}</button>)}</div>
    <form onSubmit={submit}>
      {register && <Field label="이름" id="name" autoComplete="name" {...input('name')} />}
      <Field label="이메일" id="email" type="email" autoComplete="username" readOnly={register && busy} {...input('email')} />
      {register && email && <div className="email-verification">
        {!verification ? <button type="button" className="email-send" disabled={busy} onClick={() => verifyEmail(true)}>
          {busy ? '발송 중…' : '인증코드 발송'}</button> : verified ?
          <p className="email-verified" role="status">{verification.message}</p> :
          <div className="email-code">
            <div className="field email-code-field">
              <div className="email-code-heading">
                <label htmlFor="email-code">인증코드</label>
                <span id="email-code-timer" className="email-code-timer" role="timer">유효 시간 {countdown}</span>
              </div>
              <input id="email-code" inputMode="numeric" autoComplete="one-time-code" placeholder="6자리 숫자"
                aria-describedby="email-code-timer" value={code} disabled={!secondsLeft}
                onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} />
            </div>
            <div className="email-code-actions">
              <button type="button" disabled={busy} onClick={() => verifyEmail(true)}>인증코드 재발송</button>
              <button type="button" className="email-confirm" disabled={busy || !secondsLeft || code.length !== 6}
                onClick={() => verifyEmail(false)}>인증코드 확인</button>
            </div>
            <p className="email-code-notice" role="status">{secondsLeft ? verification.message : '인증코드가 만료됐어요. 다시 발송해 주세요.'}</p>
          </div>}
      </div>}
      <Field label="비밀번호" id="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} {...input('password')} />
      {register && <Field label="비밀번호 확인" id="passwordConfirm" type="password" autoComplete="new-password" {...input('passwordConfirm')} />}
      <button className="btn-primary" disabled={busy}>{busy ? '처리 중…' : register ? '가입하기' : '로그인'}</button>
      <div className="error" role="alert">{error}</div>
    </form>
    <button type="button" className="google-signin" disabled={busy} onClick={() => {
      try { window.location.assign(startGoogleLogin()); }
      catch { setError('Google 로그인을 시작할 수 없습니다. 브라우저 저장소 설정을 확인해주세요.'); }
    }}><img src={googleLogo} width="20" height="20" alt="" aria-hidden="true" /><span>Google로 로그인</span></button>
    </div></div>;
}
