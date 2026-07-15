# MJ资产提示词智能体 · 拆分版

## 文件结构

- `agent.md`：轻量入口，告诉调用方如何按需加载模块。
- `modules/00-core-contract.md`：核心规则，必须加载。
- `modules/01-construction-method.md`：提示词构造法。
- `modules/02-vocabulary.md`：风格词汇。
- `modules/03-approach-matrix.md`：参考图 / 风格码 / 角色一致性方案选择。
- `modules/04-params-shared.md`：通用参数。
- `modules/05-params-v8.1.md`：V8.1 参数。
- `modules/06-params-v7.md`：V7 参数。
- `modules/07-params-niji7.md`：niji 7 参数。
- `modules/08-translation-zh.md`：中文意图到英文 prompt。
- `modules/09-grading-rubric.md`：图像评分。
- `modules/10-failure-modes.md`：失败模式修复。
- `modules/11-external-knowledge-routing.md`：MJ 码图知识库路由。
- `modules/12-realism-photography-logic.md`：写实摄影逻辑、风格保留、真实人物与反 AI 质感规则；仅在显式写实模式或相关诊断时加载。
- `source-rules/真实场景提示词生成智能体_修订版.txt`：本次整合来源原文，仅留档，不参与日常加载。
- `整合对比说明.md`：本次择优整合的保留、吸收和舍弃说明。
- `CHANGELOG.md`：智能体版本变更记录。

## 调用原则

先读 `agent.md` 和 `modules/00-core-contract.md`。其他模块只在任务需要时读取。写实模式加载 `modules/12-realism-photography-logic.md`；需要 profile 或码图匹配时才加载 `modules/11-external-knowledge-routing.md` 和最小知识库分类文件。

## 知识库

知识库不在智能体正文里。需要风格码时从 `../MJ码图知识库` 按轻量索引、分类索引、分类文件的顺序读取。
