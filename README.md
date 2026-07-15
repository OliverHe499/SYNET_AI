# 枢鹿影元网页代码

来源：D:\agent网页
复制时间：2026-07-07

包含：

- `frontend`：枢鹿影元页面与前端应用源码
- `backend`：后端 API、智能体配置、DeepSeek 流式调用、剧本智能体规则

未包含：

- `node_modules`
- `dist` 构建产物
- `backend/data` 数据库
- `backend/uploads` 上传文件
- 本机 `.env` 密钥文件

## 当前接入方式

`AI 生剧本` 和 `剧本生提示词` 已接入 `D:\影视创作平台\Film-Production-Toolkit-main`：

- 前端只调用本项目 Node 后端，不直接接触 Python 或大模型密钥。
- Node 后端写入 `film_jobs` 任务表，并按并发配置启动 Python worker 子进程。
- Python worker 调用 `Film-Production-Toolkit-main\film_toolkit_cli.py`。
- 大纲/剧本走 Film Toolkit creator 流程。
- 分镜提示词优先走 Film Toolkit CrewAI 分镜流程；如果当前 Python 环境缺 `crewai`，会自动退到同仓库内置的简易 Seedance 四段式分镜备用方案。

风格表、资产库、分集视频页没有改。

## 本地开发

后端：

```powershell
cd D:\影视创作平台\枢鹿影元网页代码\backend
npm install
Copy-Item .env.example .env
# 编辑 .env，至少配置 DEEPSEEK_API_KEY，真实生成才会调用大模型。
npm run dev
```

前端：

```powershell
cd D:\影视创作平台\枢鹿影元网页代码\frontend
npm install
$env:VITE_API_PROXY_TARGET='http://localhost:8787'
npm run dev
```

如果 `8787` 已被旧后端占用，可以让当前后端跑到 `8788`：

```powershell
cd D:\影视创作平台\枢鹿影元网页代码\backend
$env:PORT='8788'
npm run dev
```

然后前端这样启动：

```powershell
cd D:\影视创作平台\枢鹿影元网页代码\frontend
$env:VITE_API_PROXY_TARGET='http://localhost:8788'
npm run dev
```

## 客户部署

客户环境不要开放 Vite，也不需要给 Film Toolkit 单独开公网端口。

```powershell
cd D:\影视创作平台\枢鹿影元网页代码\frontend
npm install
npm run build

cd D:\影视创作平台\枢鹿影元网页代码\backend
npm install
npm start
```

后端会自动托管 `frontend/dist`，客户只访问 Node/Nginx 暴露出来的一个 HTTPS 域名：

```text
公网入口：Nginx / HTTPS
  ↓
Node 后端：登录、项目、积分、任务创建、结果读取、前端静态文件
  ↓
SQLite/数据库：film_jobs 任务队列、任务状态、结果缓存
  ↓
Python Worker 池：调用 Film-Production-Toolkit-main
  ↓
大模型 API：DeepSeek / Qwen / OpenAI 等
```

## 关键环境变量

后端 `.env`：

```dotenv
PORT=8787
JWT_SECRET=请换成随机长字符串
DEEPSEEK_API_KEY=你的服务端模型密钥
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash

FILM_TOOLKIT_ROOT=D:\影视创作平台\Film-Production-Toolkit-main
FILM_TOOLKIT_PYTHON=python
FILM_SCRIPT_CONCURRENCY=2
FILM_STORYBOARD_CONCURRENCY=1
FILM_TOOLKIT_TIMEOUT_MS=2700000
```

上线压测后再把并发调大。单机建议先保守：剧本并发 2-5，分镜并发 1-2。要做到 20-50 / 10-30，需要把 worker 拆成独立进程池或多机，并把任务队列迁到 Redis/PostgreSQL。

## 健康检查

```text
GET /api/health
```

会返回当前模型、是否配置真实模型 key、Film Toolkit 路径和 CLI 是否可用。

## AI 生剧本 V2

“枢鹿影元 → 剧本大纲 → AI 生剧本 V2”现包含三条独立工作流：

- 创意生成：创意策划 → Showrunner → 大纲医生，结果写回世界观、结构预检、大纲、规则、人物、道具与看点。
- 剧本改编：原稿诊断 → 改编策划 → 执行编剧 → 连贯性医生，严格按页面集数生成并在校验通过后覆盖分集剧本。
- 剧本分析：格式识别 → 情绪/结构/电影专项审片 → 首席剧本医生，可一键把医生建议带入改编流程。

当前增强能力：

- 改编任务会按原稿集/段切分，建立原稿到目标集的映射，每块携带全局摘要、连续性规则和上一块结尾；合并后自动检测并补写缺集，再交给连贯性医生复核。
- 确认大纲后的正文生成改走 `script_generate` 后台任务，启用 Film Toolkit Writer/Doctor 逐集审核、Harness 结构化记忆、JIT 上下文检索、场景时间线和节拍追踪。
- 分析任务先运行完整代码预扫描：人物、场景、写作红线、台词长度、逐集情绪强度、冲突动作和结尾钩子；再调用原版情绪/结构/电影工业分析轨道。
- Python Worker 通过 `FILM_PROGRESS` 事件把分块、逐集、预扫描和审片阶段实时写回 `film_jobs.progress/message`，继续支持页面停止任务。

V2 继续使用现有鉴权、项目归属、`film_jobs` 队列、任务取消、模型选择和项目草稿接口。第一版 JSX 保留，通过 `SCRIPT_STUDIO_V1_VISIBLE = false` 隐藏，便于必要时回退。

创意生成的格式判断优先级为：用户在创意中明确填写的类型（如“悬疑电影”“都市竖屏微短剧”）→ 创意策划智能体识别 → 页面单集分钟数兜底。其中单集分钟数不超过 3 分钟时，兜底归类为竖屏微短剧。识别结果会显示在最近一次工作流结果中，并传递给 Showrunner 和大纲医生。

```text
POST /api/shulu-film/script/v2/creative
POST /api/shulu-film/script/v2/rewrite
POST /api/shulu-film/script/v2/analysis
GET  /api/jobs/:id
POST /api/jobs/:id/cancel
```
