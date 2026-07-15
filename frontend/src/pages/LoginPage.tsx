import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../store/auth';
import { api } from '../api/client';
import BeianBar from '../components/BeianBar';

type Mode = 'login' | 'register' | 'forgot';

export default function LoginPage() {
  const navigate = useNavigate();
  const { login, register } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [captchaText, setCaptchaText] = useState('');
  const [captcha, setCaptcha] = useState<{ id: string; svg: string } | null>(null);
  const [emailVerify, setEmailVerify] = useState(true); // 是否启用邮箱验证码（取后端配置）
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const timer = useRef<number | null>(null);

  const loadCaptcha = () => api.get('/auth/captcha').then((c) => { setCaptcha(c); setCaptchaText(''); }).catch(() => {});
  useEffect(() => {
    loadCaptcha();
    api.get('/auth/config').then((c) => setEmailVerify(!!c.emailVerify)).catch(() => {});
    return () => { if (timer.current) window.clearInterval(timer.current); };
  }, []);

  const startCooldown = () => {
    setCooldown(60);
    if (timer.current) window.clearInterval(timer.current);
    timer.current = window.setInterval(() => {
      setCooldown((s) => { if (s <= 1) { window.clearInterval(timer.current!); return 0; } return s - 1; });
    }, 1000);
  };

  const switchMode = (m: Mode) => { setMode(m); setError(''); setNotice(''); setEmailCode(''); loadCaptcha(); };

  const sendCode = async () => {
    setError(''); setNotice('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setError('请先填写正确的邮箱'); return; }
    if (!captchaText.trim()) { setError('请先填写图形验证码'); return; }
    setBusy(true);
    try {
      await api.post('/auth/send-code', {
        email, purpose: mode === 'forgot' ? 'reset' : 'register',
        captchaId: captcha?.id, captchaText,
      });
      setNotice('验证码已发送，请查收邮箱（含垃圾箱）');
      startCooldown();
    } catch (err: any) {
      setError(err.message);
      loadCaptcha();
    } finally { setBusy(false); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setNotice('');
    setBusy(true);
    try {
      const cap = { id: captcha?.id || '', text: captchaText };
      if (mode === 'login') {
        await login(email, password, cap);
      } else if (mode === 'register') {
        if (emailVerify) await register(email, password, confirm, { emailCode });
        else await register(email, password, confirm, { captcha: cap });
      } else {
        // 忘记密码
        if (password !== confirm) throw new Error('两次输入的密码不一致');
        await api.post('/auth/reset-password', { email, emailCode, newPassword: password });
        setNotice('密码已重置，请用新密码登录');
        setMode('login'); setPassword(''); setConfirm(''); setEmailCode(''); loadCaptcha();
      }
    } catch (err: any) {
      setError(err.message);
      if (mode === 'login') loadCaptcha();
    } finally { setBusy(false); }
  };

  const title = mode === 'login' ? '欢迎回来' : mode === 'register' ? '创建你的账号' : '找回密码';
  const sub = mode === 'login' ? '登录后继续你的创作' : mode === 'register' ? '注册即送 10 积分，立即开拍' : '通过邮箱验证码重置密码';
  const showEmailCode = (mode === 'register' && emailVerify) || mode === 'forgot';

  return (
    <div className="auth-wrap">
      <div className="auth-glow" />
      <div className="auth-card">
        <div className="auth-brand" onClick={() => navigate('/')} title="返回首页">
          <img className="auth-logo" src="/logo-dark.png" alt="Synet" />
        </div>
        <h1>{title}</h1>
        <div className="sub">{sub}</div>
        <form onSubmit={submit}>
          <div className="field">
            <label>邮箱</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com" autoComplete="email" />
          </div>

          {mode !== 'forgot' && (
            <div className="field">
              <label>密码</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                placeholder="至少 8 位" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            </div>
          )}
          {mode === 'register' && (
            <div className="field">
              <label>确认密码</label>
              <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                placeholder="再次输入密码" autoComplete="new-password" />
            </div>
          )}
          {mode === 'forgot' && (
            <>
              <div className="field">
                <label>新密码</label>
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 8 位" autoComplete="new-password" />
              </div>
              <div className="field">
                <label>确认新密码</label>
                <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
                  placeholder="再次输入新密码" autoComplete="new-password" />
              </div>
            </>
          )}

          {/* 图形验证码：登录始终需要；注册/找回用于"发送邮箱验证码"防刷 */}
          {(mode === 'login' || showEmailCode || (mode === 'register' && !emailVerify)) && (
            <div className="field">
              <label>图形验证码</label>
              <div className="captcha-row">
                <input value={captchaText} onChange={(e) => setCaptchaText(e.target.value)}
                  placeholder="输入图中字符" maxLength={4} autoComplete="off" />
                <div className="captcha-img" title="看不清？点击刷新" onClick={loadCaptcha}
                  dangerouslySetInnerHTML={{ __html: captcha?.svg || '' }} />
              </div>
            </div>
          )}

          {showEmailCode && (
            <div className="field">
              <label>邮箱验证码</label>
              <div className="captcha-row">
                <input value={emailCode} onChange={(e) => setEmailCode(e.target.value)}
                  placeholder="6 位验证码" maxLength={6} inputMode="numeric" autoComplete="one-time-code" />
                <button type="button" className="btn sm" style={{ whiteSpace: 'nowrap', minWidth: 104 }}
                  disabled={busy || cooldown > 0} onClick={sendCode}>
                  {cooldown > 0 ? `${cooldown}s 后重发` : '发送验证码'}
                </button>
              </div>
            </div>
          )}

          {error && <div className="auth-error">{error}</div>}
          {notice && <div className="auth-notice">{notice}</div>}
          <button className="btn primary" style={{ width: '100%' }} disabled={busy}>
            {busy ? '处理中…' : mode === 'login' ? '登录' : mode === 'register' ? '注册' : '重置密码'}
          </button>
        </form>

        <div className="auth-switch">
          {mode === 'login' && (
            <>还没有账号？ <a onClick={() => switchMode('register')}>立即注册</a>
              {emailVerify && <span> · <a onClick={() => switchMode('forgot')}>忘记密码</a></span>}</>
          )}
          {mode === 'register' && (<>已有账号？ <a onClick={() => switchMode('login')}>去登录</a></>)}
          {mode === 'forgot' && (<>想起来了？ <a onClick={() => switchMode('login')}>去登录</a></>)}
        </div>
        <div className="auth-hint">新用户注册即送 <b>10 积分</b>，可直接体验 AI 影视制作工作室。</div>
        <a className="auth-back" onClick={() => navigate('/')}>← 返回首页</a>
      </div>
      <BeianBar />
    </div>
  );
}
