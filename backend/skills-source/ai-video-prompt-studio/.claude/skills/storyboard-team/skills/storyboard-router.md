---
name: storyboard-router
description: 分镜团队的任务路由器。当编排器产生一个具体任务（如analyze_shot/segment/design_visual/time_shot/assemble/review_shot等）需要分派给正确的专家时，使用本Skill按任务类型选定唯一主专家并列出它需要加载的参考文档。处理"该用哪个专家""分派任务"时进入本Skill。
---

# 路由 Router

**职责/边界（单一）**：**纯查表分派**——给定 task_type，选唯一主专家并列出它要读的参考文档。**不决定阶段顺序（顺序归 orchestrator）、不做质控（归 reviewer）、不生产内容。**

把"当前任务"映射到唯一主专家（必要时给候选），并告知该专家需要在 Layer 3 加载哪些参考文档。

## 输入
`task_type` + 当前镜上下文（shot_id、已就绪的分镜表列）。

## 路由表
| task_type | 主专家 | 该专家 Layer3 需读 |
|---|---|---|
| `segment` | segmenter | 01-script-segmentation.txt |
| `analyze_shot` | shot-analyst | 02~10（pre-analysis / audiovisual / blocking / aesthetics / viewpoint / tasks / interest / spatial-viewpoint / shot-space） |
| `analyze_character` | character-core | 15-character-core.txt |
| `make_assets` | asset-prompt（外部技能） | asset-prompt/references/scene-prompt-rules.txt |
| `design_visual` | visual-designer | 10-shot-space · 11-shot-size · 12-initial-frame-composition · 13-lighting · 14-camera-movement · composition-principles · 60-camera-movements |
| `design_performance` | performance-designer（动作戏改 action-scene） | 16-performance-generation.txt · performance-enhancement.md |
| `time_shot` | shot-timer | （吐字/动作/运镜计时模型见 shot-timer 正文）|
| `assemble` | prompt-assembler | 14-camera-movement.txt · 60-camera-movements.docx（输出格式见 prompt-assembler 正文） |
| `review_shot` | storyboard-reviewer | 各专家闸门 + 逐分镜整镜清单（见 reviewer 正文） |
| `review` | reviewer | 目标专家的闸门 |

> 本套系统**无 `integrate` 任务**（已去掉文学整合专家）；**情绪在 `assemble` 阶段直接给情绪词（不用句式金句）**。最终提示词按"提示词公式模板"组装。动作戏镜的 `design_visual`+`design_performance` 由 `action-scene` 一并接管。

## 规则
- 一个 task_type 只命中一个主专家；不要把多类任务塞给同一次调用。
- **拆镜前先 `analyze_shot`（九维）**，再 `segment`（据九维拆、一镜一画）。
- **逐分镜闭环顺序**：`design_visual`（运镜依九维）→ `design_performance` → `time_shot` → `assemble` → `review_shot`（当场整镜审，FAIL 只重做本镜）。
- 组合任务（如"分析并设计第3镜"）必须拆成有序的单任务依次路由。
- 不命中任何专家时，回报编排器"无匹配专家"，不要强行指派。

## 自检闸门
- 选出的专家是否与 task_type 严格对应。
- 是否给出了该专家应加载的参考清单。
- 组合任务是否已拆为单任务序列。

## 参考文件（Layer 3）
- 任务分类与数据契约见 `storyboard-orchestrator.md`（分镜表数据契约 / 生产审查协议）。
