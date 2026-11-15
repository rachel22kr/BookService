import { useEffect, useRef, useState } from 'react';
import { Field } from '../components/UI.jsx';
import { completeGoogleLogin, startGoogleLogin } from '../oauth.js';
import googleLogo from '../assets/google-signin/google-g.png';

export default function Auth({ api, onLogin }) {
  const [mode, setMode] = useState('login');
  const [values, setValues] = useState({ name: '', email: '', password: '', passwordConfirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [sentEmail, setSentEmail] = useState('');
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [notice, setNotice] = useState('');
  const oauth = useRef(null);
  const register = mode === 'register';
  const email = values.email.trim().toLowerCase();
  const verified = verifiedEmail === email && !!email;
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
  const input = key => ({ value: values[key], onChange: event => setValues({ ...values, [key]: event.target.value }), required: true });
  async function verifyEmail(send) {
    if (busy) return;
    if (!email) return setError('이메일을 입력해주세요.');
    if (!send && !/^\d{6}$/.test(code.trim())) return setError('6자리 인증코드를 입력해주세요.');
    setBusy(true); setError(''); setNotice('');
    try {
      if (send) {
        const result = await api.sendCode(email);
        setSentEmail(email); setVerifiedEmail(''); setCode(''); setNotice(result.message);
      } else {
        const result = await api.verifyEmail(email, code.trim());
        setVerifiedEmail(email); setNotice(result.message);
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
      <Field label="이메일" id="email" type="email" autoComplete="username" {...input('email')} />
      {register && <>
        <button type="button" className="btn-secondary btn-sm" disabled={busy || !email} onClick={() => verifyEmail(true)}>
          {sentEmail === email ? '인증코드 재발송' : '인증코드 받기'}</button>
        {sentEmail === email && !verified && <>
          <Field label="인증코드" id="email-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={event => setCode(event.target.value)} />
          <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => verifyEmail(false)}>인증코드 확인</button>
        </>}
        {notice && sentEmail === email && <p role="status">{notice}</p>}
      </>}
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
