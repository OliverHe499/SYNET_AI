import { useEffect, useState } from 'react';
import { api } from '../api/client';
import LineIcon from './LineIcon';

interface Ticket {
  id: number;
  content: string;
  status: 'open' | 'replied' | 'closed';
  reply: string | null;
  created_at: string;
  replied_at: string | null;
}

const STATUS_LABEL: Record<string, string> = { open: '待处理', replied: '已回复', closed: '已关闭' };

export default function FeedbackWidget() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = () => api.get('/feedback').then((r) => setTickets(r.tickets)).catch(() => {});
  useEffect(() => { if (open) load(); }, [open]);

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setMsg('');
    try {
      await api.post('/feedback', { content: text.trim() });
      setText('');
      setMsg('已提交，感谢反馈！管理员回复后可在下方查看。');
      load();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };

  const repliedCount = tickets.filter((t) => t.status === 'replied').length;

  return (
    <>
      <button className="feedback-fab" onClick={() => setOpen((o) => !o)} title="意见反馈">
        <span className="fab-ico">{open ? '✕' : <LineIcon name="message" size={17} />}</span>
        {!open && <span className="fab-text">意见反馈</span>}
        {!open && repliedCount > 0 && <span className="fab-badge">{repliedCount}</span>}
      </button>

      {open && (
        <div className="feedback-panel">
          <div className="fb-head">
            <span>意见反馈 / 工单</span>
            <button className="close-x" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="fb-body">
            <textarea
              rows={3}
              value={text}
              placeholder="说说你遇到的问题或建议…（提交后形成工单，管理员会回复）"
              onChange={(e) => setText(e.target.value)}
            />
            <div className="fb-submit-row">
              {msg && <span className="fb-msg">{msg}</span>}
              <button className="btn primary sm" disabled={busy || !text.trim()} onClick={submit}>
                {busy ? '提交中…' : '提交工单'}
              </button>
            </div>

            <div className="fb-list-title">我的工单（{tickets.length}）</div>
            <div className="fb-list">
              {tickets.length === 0 ? (
                <div className="fb-empty">还没有提交过反馈</div>
              ) : (
                tickets.map((t) => (
                  <div className="fb-ticket" key={t.id}>
                    <div className="fb-ticket-top">
                      <span className={`fb-status ${t.status}`}>{STATUS_LABEL[t.status]}</span>
                      <span className="fb-time">{t.created_at}</span>
                    </div>
                    <div className="fb-content">{t.content}</div>
                    {t.reply && (
                      <div className="fb-reply">
                        <b>管理员回复：</b>{t.reply}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
