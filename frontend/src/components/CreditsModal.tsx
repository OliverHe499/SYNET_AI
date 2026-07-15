import { useEffect, useState } from 'react';
import Modal from './Modal';
import { api } from '../api/client';

interface PricingModel {
  id: string;
  name: string;
  priceInputCached: number;
  priceInputUncached: number;
  priceOutput: number;
}
interface Pricing {
  creditsPerYuan: number;
  creditPrecision: number;
  models: PricingModel[];
}
interface UsageRow {
  id: number;
  input_cached_tokens: number;
  input_uncached_tokens: number;
  output_tokens: number;
  cost_yuan: number;
  credits: number;
  created_at: string;
  model?: string;
}

export default function CreditsModal({ balance, onClose }: { balance: number; onClose: () => void }) {
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [usage, setUsage] = useState<UsageRow[]>([]);

  useEffect(() => {
    api.get('/credits/pricing').then(setPricing);
    api.get('/credits/usage').then((r) => setUsage(r.usage));
  }, []);

  return (
    <Modal title="积分与计算方式" onClose={onClose} width={640}
      footer={<button className="btn" onClick={onClose}>关闭</button>}>
      <div className="kv" style={{ marginBottom: 18 }}>
        <div className="k">当前积分余额</div>
        <div><b style={{ fontSize: 18, color: 'var(--primary)' }}>{balance.toFixed(2)}</b> 积分</div>
      </div>

      {pricing && (
        <>
          <h3 style={{ margin: '8px 0' }}>各模型 token 单价（元 / 百万 tokens）</h3>
          <table className="tbl">
            <thead>
              <tr><th>模型</th><th>输入·命中</th><th>输入·未命中</th><th>输出</th></tr>
            </thead>
            <tbody>
              {pricing.models.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{m.priceInputCached}</td>
                  <td>{m.priceInputUncached}</td>
                  <td>{m.priceOutput}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3 style={{ margin: '18px 0 8px' }}>换算规则</h3>
          <div style={{ background: 'var(--panel-2)', padding: 12, borderRadius: 8, fontSize: 13, lineHeight: 1.8 }}>
            <div>· 兑换比例：<b>{pricing.creditsPerYuan} 积分 = 1 元</b></div>
            <div>· 计费精度：<b>{pricing.creditPrecision}</b>（向上取整）</div>
            <div style={{ marginTop: 6, color: 'var(--text-dim)' }}>
              成本(元) = 命中÷1e6×命中价 + 未命中÷1e6×未命中价 + 输出÷1e6×输出价（按所选模型）<br />
              消耗积分 = 向上取整( 成本 × {pricing.creditsPerYuan}，精度 {pricing.creditPrecision} )
            </div>
          </div>
        </>
      )}

      <h3 style={{ margin: '18px 0 8px' }}>最近消耗明细</h3>
      {usage.length === 0 ? (
        <div style={{ color: 'var(--text-dim)' }}>暂无消耗记录</div>
      ) : (
        <table className="tbl">
          <thead>
            <tr><th>时间</th><th>模型</th><th>输入(命中/未命中)</th><th>输出</th><th>成本(元)</th><th>积分</th></tr>
          </thead>
          <tbody>
            {usage.slice(0, 20).map((u) => (
              <tr key={u.id}>
                <td>{u.created_at}</td>
                <td>{u.model ? u.model.replace('deepseek-v4-', '') : '-'}</td>
                <td>{u.input_cached_tokens} / {u.input_uncached_tokens}</td>
                <td>{u.output_tokens}</td>
                <td>{u.cost_yuan.toFixed(6)}</td>
                <td>{u.credits}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
