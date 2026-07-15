import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Modal from './Modal';
import type { ModelInfo, ModelParams } from '../types';
import { useAuth } from '../store/auth';
import { api } from '../api/client';
import { getThemeMode, setThemeMode, type ThemeMode } from '../lib/theme';
import LineIcon from './LineIcon';

interface Props {
  params: ModelParams;
  setParams: (p: ModelParams) => void;
  models: ModelInfo[];
  balance: number;
  onOpenCredits: () => void;
  onOpenRecharge: () => void;
}

export default function TopBar({ balance, onOpenCredits, onOpenRecharge }: Props) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [showMenu, setShowMenu] = useState(false);
  const [showPwd, setShowPwd] = useState(false);
  const [pwd, setPwd] = useState({ old: '', neu: '', confirm: '' });
  const [pwdMsg, setPwdMsg] = useState('');
  const [theme, setTheme] = useState<ThemeMode>(getThemeMode());

  const cycleTheme = () => {
    const next: ThemeMode = theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto';
    setTheme(next);
    setThemeMode(next);
  };
  const themeIcon = theme === 'dark' ? <LineIcon name="moon" size={16} /> : theme === 'light' ? <LineIcon name="sun" size={16} /> : <LineIcon name="monitor" size={16} />;
  const themeLabel = theme === 'dark' ? '暗色' : theme === 'light' ? '亮色' : '跟随系统';

  const changePwd = async () => {
    setPwdMsg('');
    if (pwd.neu.length < 8) return setPwdMsg('新密码至少 8 位');
    if (pwd.neu !== pwd.confirm) return setPwdMsg('两次输入的新密码不一致');
    try {
      await api.post('/auth/change-password', { oldPassword: pwd.old, newPassword: pwd.neu });
      setPwdMsg('✓ 修改成功');
      setPwd({ old: '', neu: '', confirm: '' });
      setTimeout(() => setShowPwd(false), 1000);
    } catch (e: any) {
      setPwdMsg(e.message);
    }
  };

  return (
    <div className="topbar">
      <span className="brand">
        <img className="brand-logo logo-light" src="/logo-light.png" alt="Synet" />
        <img className="brand-logo logo-dark" src="/logo-dark.png" alt="Synet" />
      </span>

      <span className="spacer" />

      <button className="btn ghost theme-btn" onClick={cycleTheme} title={`主题：${themeLabel}（点击切换）`}>
        {themeIcon}
      </button>
      <button className="credit-chip" onClick={onOpenCredits} title="查看计算方式与明细">
        <LineIcon name="gem" size={15} /> {balance.toFixed(2)} 积分
      </button>
      <button className="btn sm" onClick={onOpenRecharge}>充值</button>

      <div className="user-menu">
        <button className="btn ghost" onClick={() => setShowMenu((v) => !v)}>
          {user?.email} ▾
        </button>
        {showMenu && (
          <div className="dropdown" onMouseLeave={() => setShowMenu(false)}>
            <button onClick={onOpenCredits}>计算方式 / 积分明细</button>
            <button onClick={() => { setShowPwd(true); setShowMenu(false); setPwdMsg(''); }}>修改密码</button>
            {user?.role === 'admin' && <button onClick={() => navigate('/admin')}>管理员后台</button>}
            <button onClick={logout} style={{ color: 'var(--danger)' }}>退出登录</button>
          </div>
        )}
      </div>

      {showPwd && (
        <Modal title="修改密码" onClose={() => setShowPwd(false)} width={420}
          footer={<>
            <button className="btn" onClick={() => setShowPwd(false)}>取消</button>
            <button className="btn primary" onClick={changePwd}>保存</button>
          </>}>
          <div className="form-row"><label>原密码</label>
            <input type="password" value={pwd.old} onChange={(e) => setPwd({ ...pwd, old: e.target.value })} /></div>
          <div className="form-row"><label>新密码</label>
            <input type="password" value={pwd.neu} onChange={(e) => setPwd({ ...pwd, neu: e.target.value })} placeholder="至少 8 位" /></div>
          <div className="form-row"><label>确认新密码</label>
            <input type="password" value={pwd.confirm} onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })} /></div>
          {pwdMsg && <div style={{ fontSize: 13, color: pwdMsg.startsWith('✓') ? 'var(--ok)' : 'var(--danger)', marginTop: 4 }}>{pwdMsg}</div>}
        </Modal>
      )}
    </div>
  );
}
