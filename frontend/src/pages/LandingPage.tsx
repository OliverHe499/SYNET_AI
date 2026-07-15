import { useNavigate } from 'react-router-dom';
import { useAuth } from '../store/auth';
import AgentIcon from '../components/AgentIcon';
import LineIcon from '../components/LineIcon';
import StarField from '../components/StarField';
import BeianBar from '../components/BeianBar';
import type { LineIconName } from '../components/LineIcon';

export default function LandingPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const go = () => navigate(user ? '/app' : '/login');

  return (
    <div className="landing">
      {/* 顶部导航 */}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <img className="lp-logo" src="/logo-dark.png" alt="Synet" />
          <nav className="lp-links">
            <a href="#film">影视工作室</a>
            <a href="/shulu-film">枢鹿影元</a>
            <a href="#features">能力</a>
            <a href="#agents">Agent</a>
          </nav>
          <button className="lp-btn primary" onClick={go}>{user ? '进入应用' : '开始使用'}</button>
        </div>
      </header>

      {/* Hero */}
      <section className="lp-hero">
        <StarField />
        <div className="lp-hero-glow" />
        <h1 className="lp-h1">把一句创意<br /><span className="lp-grad">拍成一部电影</span></h1>
        <p className="lp-sub">
          枢元 Synet —— 多 Agent AI 对话平台。内置专业级 <b>AI 影视制作工作室</b>：
          从风格定调、分镜，到可直接投喂视频生成模型的「15 秒四段式」提示词
        </p>
        <div className="lp-cta-row">
          <button className="lp-btn primary lg" onClick={go}>免费开始创作 →</button>
          <a className="lp-btn ghost lg" href="#film">看它能做什么</a>
        </div>

        {/* 分镜预览视觉 */}
        <div className="lp-board">
          {[
            { t: '镜1 · 雨夜外景', d: '冷青夜色，霓虹倒影在湿地面' },
            { t: '镜2 · 推门特写', d: '门缝透出暖光，手扶门把停顿' },
            { t: '镜3 · 反转', d: '硬光切入，声音骤停' },
          ].map((s, i) => (
            <div className="lp-shot" key={i}>
              <div className="lp-shot-head"><span className="lp-shot-title"><LineIcon name="film" size={15} /> {s.t}</span><span>15s</span></div>
              <div className="lp-shot-segs">
                {['建立', '发展', '转折', '收束'].map((l, j) => <span key={j} className="lp-seg">{l}</span>)}
              </div>
              <div className="lp-shot-desc">{s.d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 影视工作室 spotlight */}
      <section className="lp-section" id="film">
        <div className="lp-tag">招牌能力</div>
        <h2 className="lp-h2">AI 影视制作工作室</h2>
        <p className="lp-section-sub">一个 AI 一人分饰整支团队：导演定调、分镜师、视觉/表演专家、制片审片。把剧本变成可拍的分镜与提示词。</p>
        <div className="lp-flow">
          {[
            { n: '01', t: '风格定调', d: '问答式锁定影调/色彩/节奏/构图/运镜/光影，产出《风格定调表》。' },
            { n: '02', t: '拆分镜', d: '剧本拆成一镜一画，逐镜确认，生成专业分镜表。' },
            { n: '03', t: '四段式提示词', d: '每镜输出 15 秒四段式提示词，一键复制喂给视频模型。' },
            { n: '04', t: '制片审片', d: '对照定调表全片打分、挑刺、给可执行修改意见。' },
          ].map((s) => (
            <div className="lp-flow-card" key={s.n}>
              <div className="lp-flow-n">{s.n}</div>
              <div className="lp-flow-t">{s.t}</div>
              <div className="lp-flow-d">{s.d}</div>
            </div>
          ))}
        </div>
        <div className="lp-film-cta">
          <button className="lp-btn primary" onClick={go}>用影视工作室开始 →</button>
        </div>
      </section>

      {/* 能力 features */}
      <section className="lp-section" id="features">
        <h2 className="lp-h2">不止影视</h2>
        <p className="lp-section-sub">一个平台，多种专业 Agent 与底层能力。</p>
        <div className="lp-grid">
          {([
            { i: 'users', t: '多 Agent 协作', d: '影视、文案、翻译等多个专业 Agent，按需切换，每个都有独立人格与主题。' },
            { i: 'bolt', t: '多模型可选', d: 'DeepSeek V4 Flash / Pro 自由切换，思考模式与强度可调，流式实时输出。' },
            { i: 'file', t: '文件理解', d: '上传图片/文档/表格/压缩包（含 zip/rar/7z），自动解析为对话上下文。' },
            { i: 'gem', t: '透明计费', d: '按真实 token 用量折算积分，单价与换算规则全公开，消耗一目了然。' },
            { i: 'folder', t: '项目与会话', d: '项目分组、拖拽整理、批量操作、历史搜索、编辑重写，井井有条。' },
            { i: 'moon', t: '深色 · 移动端', d: '深色高级界面、跟随系统、手机端自适应，随时随地创作。' },
          ] as { i: LineIconName; t: string; d: string }[]).map((f) => (
            <div className="lp-feature" key={f.t}>
              <div className="lp-feature-i"><LineIcon name={f.i} size={24} /></div>
              <div className="lp-feature-t">{f.t}</div>
              <div className="lp-feature-d">{f.d}</div>
            </div>
          ))}
        </div>
      </section>

      {/* 其他 Agent */}
      <section className="lp-section" id="agents">
        <h2 className="lp-h2">遇见你的 Agent</h2>
        <div className="lp-agents">
          {[
            { t: 'AI 影视制作工作室', d: '剧本 → 分镜 → 四段式提示词', ac: '#7da4ff' },
            { t: '文案润色', d: '中文写作润色与改写', ac: '#e26d5c' },
            { t: '翻译', d: '中英互译与多语种翻译', ac: '#0ea5e9' },
            { t: '通用助手', d: '日常问答与写作', ac: '#a855f7' },
          ].map((a) => (
            <div className="lp-agent" key={a.t} style={{ ['--ac' as any]: a.ac }}>
              <div className="lp-agent-i" style={{ color: a.ac }}><AgentIcon agent={{ name: a.t }} size={22} /></div>
              <div>
                <div className="lp-agent-t">{a.t}</div>
                <div className="lp-agent-d">{a.d}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* CTA band */}
      <section className="lp-cta-band">
        <h2 className="lp-h2">现在就把创意拍出来</h2>
        <p className="lp-section-sub">注册即送 10 积分，立即体验 AI 影视制作工作室。</p>
        <button className="lp-btn primary lg" onClick={go}>{user ? '进入应用' : '免费开始'} →</button>
      </section>

      <footer className="lp-footer">
        <img className="lp-logo sm" src="/logo-dark.png" alt="Synet" />
        <span>© {new Date().getFullYear()} 枢元 Synet · AI 影视制作与多 Agent 对话平台</span>
        <BeianBar />
      </footer>
    </div>
  );
}
