import { useState } from 'react';
import { Field } from '../components/UI.jsx';

export default function Auth({ api, onLogin }) {
  const [mode, setMode] = useState('login');
  const [values, setValues] = useState({ name: '', email: '', password: '', passwordConfirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const register = mode === 'register';
  const input = key => ({ value: values[key], onChange: event => setValues({ ...values, [key]: event.target.value }), required: true });
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (register && !values.name.trim()) return setError('이름을 입력해주세요.');
    if (register && values.password !== values.passwordConfirm) return setError('비밀번호 확인이 일치하지 않습니다.');
    setBusy(true);
    try {
      const body = { email: values.email.trim(), password: values.password };
      const result = await api[mode](register ? { ...body, name: values.name.trim(), passwordConfirm: values.passwordConfirm } : body);
      onLogin({ token: result.accessToken, user: result.user });
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="auth-wrap"><div className="auth-card"><h1>Sync</h1><p className="sub">페이지 기반 한줄평 시스템</p>
    <div className="tabs">{[['login', '로그인'], ['register', '회원가입']].map(([key, label]) =>
      <button key={key} type="button" disabled={busy} className={`tab ${mode === key ? 'active' : ''}`} onClick={() => { setMode(key); setError(''); }}>{label}</button>)}</div>
    <form onSubmit={submit}>
      {register && <Field label="이름" id="name" autoComplete="name" {...input('name')} />}
      <Field label="이메일" id="email" type="email" autoComplete="username" {...input('email')} />
      <Field label="비밀번호" id="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} {...input('password')} />
      {register && <Field label="비밀번호 확인" id="passwordConfirm" type="password" autoComplete="new-password" {...input('passwordConfirm')} />}
      <button className="btn-primary" disabled={busy}>{busy ? '처리 중…' : register ? '가입하기' : '로그인'}</button>
      <div className="error" role="alert">{error}</div>
    </form></div></div>;
}
