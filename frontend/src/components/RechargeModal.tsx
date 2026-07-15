import { useState } from 'react';
import Modal from './Modal';
import { api } from '../api/client';

const TIERS = [10, 50, 100, 200];

export default function RechargeModal({ onClose }: { onClose: () => void }) {
  const [amount, setAmount] = useState(50);
  const [msg, setMsg] = useState('');

  const recharge = async () => {
    try {
      const r = await api.post('/credits/recharge', { amount });
      setMsg(r.message || '已创建充值订单');
    } catch (e: any) {
      setMsg(e.message);
    }
  };

  return (
    <Modal title="充值" onClose={onClose}
      footer={<>
        <button className="btn" onClick={onClose}>取消</button>
        <button className="btn primary" onClick={recharge}>创建充值订单</button>
      </>}>
      <div style={{ background: '#fff7e6', border: '1px solid #ffe0a3', borderRadius: 8, padding: 12, fontSize: 13, marginBottom: 16 }}>
        ⚠ 第三方支付通道暂未接入，本充值窗口为<b>预留流程框架</b>。当前请联系管理员分配积分。
      </div>
      <div className="field">
        <label>选择金额（元）</label>
        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          {TIERS.map((t) => (
            <button key={t} className={`btn${amount === t ? ' primary' : ''}`} onClick={() => setAmount(t)}>
              ¥{t}
            </button>
          ))}
        </div>
        <input type="number" value={amount} min={1} onChange={(e) => setAmount(Number(e.target.value))}
          style={{ width: '100%', padding: 10, border: '1px solid var(--border)', borderRadius: 8 }} />
        <div style={{ marginTop: 8, color: 'var(--text-dim)', fontSize: 13 }}>
          预计到账：<b>{amount * 10}</b> 积分（10 积分 = 1 元）
        </div>
      </div>
      {msg && <div style={{ marginTop: 12, color: 'var(--primary)', fontSize: 13 }}>{msg}</div>}
    </Modal>
  );
}
