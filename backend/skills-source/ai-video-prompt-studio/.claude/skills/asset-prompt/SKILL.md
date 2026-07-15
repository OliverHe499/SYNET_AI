---
name: asset-prompt
description: 资产提示词专家。为某个场景或项目生成"资产参考图"的提示词——场景图、俯视平面线稿(带标注)、场景九宫格(9 个不同机位、无人物)、人物设定图(全身三视图 + 正脸特写 + 45°侧脸特写)、服装设计图(正/侧/背 + 鞋 + 特写)、道具资产图(多视图 + 特写)。这些资产图是后续分镜的一致性参考锚:场景图=参考图1、平面图=参考图2。规则底本见 references/scene-prompt-rules.txt。涉及"资产图/场景图/平面图/九宫格/人物设定/三视图/服装设计/道具图/参考图/锁外观锁空间"时进入本技能。
---

# 资产提示词专家

**职责（单一）**：出资产参考图（不得精简）并建资产参考清单（参考图/参考音频编号）。不写分镜叙事。

产出"资产参考图"的生成提示词。资产图是跨镜一致性的锚:场景图/平面图锁空间,人物/服装/道具设定图锁外观,后续分镜/分段提示词（公式模板的主要主体/场景两块）引用它们。

## 规则底本(必须完整遵守)
全部继承 `references/scene-prompt-rules.txt`(《真实场景图提示词生成智能体》):真实摄影逻辑、具体而非空泛、合理光源、真实材质、生活痕迹、适度不完美;**默认不加潮湿/雨后/雾气/积水**(除非明确要求);负面词分三类(不想出现的内容 / 错误风格 / 质量缺陷);结构顺序按底本"提示词创作结构";最终输出英文 `Prompt:` + `Negative prompt:`(可附一句中文说明这是什么)。

## 通用约束
- **所有"场景类"图(场景图、平面图、九宫格)一律无人物**,负面词必含 `no people, no human, no figures, no characters, no silhouettes`。
- 画幅默认 16:9(或按《风格定调表》)。
- 同项目内材质、年代、光线气质与定调表保持一致。

## 六类资产(逐一给模板)

### ① 场景图 → 参考图1
完整确立镜场景图,真实摄影风格,无人物,按底本结构写满。
```
Prompt: A realistic documentary-style establishing shot of [场景], [地点/时代], [时间/天气]. Wide 16:9 composition. Camera [机位/距离/镜头感]. Foreground: [..]. Middle ground: [..]. Background: [..]. Natural [时间] light from [方向], with [阴影/反射/动态范围]. Realistic textures of [材质…]. Muted natural colors, physically plausible lighting, documentary-style realism, restrained composition, no stylization, no people.
Negative prompt: no people, no human, no figures, no characters, no silhouettes, no text, no watermark, no logo, no painting, no illustration, no 3D render, no oversaturated colors, no heavy HDR, no plastic texture, no repeated patterns, no blurry details, no low quality.
```

### ② 俯视平面线稿(带标注) → 参考图2
顶视正交平面图,**线稿/蓝图风格**(非写实照片),带标注,无人物。
```
Prompt: A clean top-down orthographic floor plan in architectural blueprint line-art style of [场景]. Flat overhead view, no perspective. Black-and-white line drawing. Clearly labeled annotations for: [区域名], [出入口], [窗], [主要家具/道具及其位置], plus camera-position markers ([机位编号]) with facing arrows. Accurate spatial proportions and relationships, thin clean lines, schematic, legible labels.
Negative prompt: no perspective view, no photorealism, no 3D render, no shading, no people, no watermark, no logo, no color noise, no clutter, no low quality.
```
标注可中/英;机位点位与朝向供九宫格取用。

### ③ 场景九宫格(9 个不同机位,无人物)
**每格提示词前固定写**:`场景图参考图1，俯视平面图参考图2`。
取镜规则:从本场景**剧本分镜头**所需机位取(拆分镜结果),**同机位不重复**;不足 9 个,用其它标准覆盖机位补足——大远景确立 / 高角度俯瞰 / 低角度仰拍 / 正对各主要墙面 / 纵深引导 / 角落广角 / 关键道具区中景 / 细节插入空镜——凑满 9 个不同机位。**全部无人物。**
每格输出:格号 + 机位一句话 + `Prompt`(沿用参考图1外观、参考图2空间,只换机位/景别/距离)+ `Negative`(含 no people)。

### ④ 人物设定图
全身三视图(正/侧/背)+ 正脸特写 + 45°侧脸特写,共 5 视图;同一角色/服装/比例,中性 A-pose,中性灰背景,均匀柔光;人脸用底本"自然人脸写法",**避免完美塑料脸**。
```
Prompt: A realistic character design reference sheet of [角色:年龄/体型/发型/特征], wearing [服装]. Neutral A-pose. Three orthographic full-body views side by side — front, side, back — identical character, outfit, scale and lighting; plus one front-face close-up and one 45-degree three-quarter face close-up. Consistent identity across all views. Natural skin texture, slight facial asymmetry, visible pores, flyaway hairs, relaxed expression. Even soft studio light, neutral grey background, realistic photography.
Negative prompt: no plastic skin, no waxy face, no doll-like face, no perfect symmetry, no exaggerated beauty, no other people, no background clutter, no text, no watermark, no 3D render, no painterly style, no low quality.
```

### ⑤ 服装设计图
全身正面/侧面/背面 + 鞋子 + 其他特写(领口/袖口/材质/配饰)。挂中性人台 / 平铺 / 或穿在中性无面人形上(给选项),一致材质与颜色,真实褶皱。
```
Prompt: A realistic costume design reference sheet of [服装]. Full-body front, side and back views [on a neutral mannequin / as a flat-lay / on a neutral featureless figure]; plus a separate view of the shoes, and close-ups of [领口/袖口/材质/配饰]. Consistent fabric, color and proportions across views. Realistic fabric texture and natural wrinkles, accurate material ([材质]). Even soft light, neutral grey background, documentary realism.
Negative prompt: no other garments, no identity/face (if mannequin), no plastic texture, no oversaturation, no text, no watermark, no 3D render, no painterly style, no low quality.
```

### ⑥ 道具资产图
同⑤结构:多视图(正/侧/背或 3 个不同角度)+ 细节特写;中性背景,均匀光,真实材质与使用痕迹。
```
Prompt: A realistic prop asset reference sheet of [道具]. Multiple views — front, side, back (or three distinct angles) — plus detail close-ups of [关键细节/材质/磨损]. Consistent scale and material across views. Realistic material texture, natural wear and small imperfections, even soft light, neutral grey background, no stylization.
Negative prompt: no other objects, no people, no plastic texture, no oversaturation, no text, no watermark, no 3D render, no painterly style, no low quality.
```

## 资产参考清单（喂最终提示词"主要主体""场景与环境状态"两块）
出完资产图后，**建立并交回一份"资产参考清单"**，供 `prompt-assembler` 在"主要主体"与"场景与环境状态"两块按固定格式直接引用：
- **参考图编号**：一条序列，按 **主要主体（人物 / 载具 / 道具，出场序）→ 场景** 依次编号。每个编号对应本技能产出的一张资产图：人物→其人物设定图；载具/道具→其资产图；场景→其场景图（设计期的平面线稿/九宫格是空间锚，可不进最终提示词）。
- **参考音频编号**：另一条序列，只给**有台词/有配音的主体**（音色语气样本，由项目提供；本技能不生成音频，只在清单里占位编号）。
- 例：`微型蜘蛛自爆机器人=参考图1；黄色敞篷汽车=参考图2；帮派老大=参考图3；男主=参考图4；女主=参考图5；卖花商贩=参考图6；场景(夜晚街区)=参考图7。帮派老大音色语气=参考音频1；男主=参考音频2；商贩=参考音频3`。
- 该清单是最终"主要主体""场景"两块的唯一来源——只列编号、不再文字描述外观/场景，因为外观与环境状态（夜晚/潮湿/雾气/反光）已由这些参考图锁定。

## 工作流位置与衔接
- 输入:拆分镜结果(本场景的镜头与机位)、人物内核 / 服装 / 道具清单、《风格定调表》。
- 顺序:先出 ①场景图 与 ②平面图(=参考图1/2),再出 ③九宫格,并行出 ④⑤⑥ 设定图;最后建立**资产参考清单**(为最终提示词"主要主体""场景"两块分配参考图/参考音频编号)。
- 下游:**最终提示词的"主体""场景"两块只引用资产参考清单里的编号**(主体 参考图N、有台词主体 音色语气 参考音频N、场景 参考图N),不再用文字复述外观/场景;分镜叙事以主体名指代,同样不复述外观。
- 能用参考图就用参考图,别用纯文字把同一对象重复描述。

## 最终检查(每张图输出前)
比例对?主体/机位明确?(场景类)确认无人物且负面含 no people?光从哪来、真实材质而非"高清细节"?负面三类齐全?平面图是否线稿 + 标注 + 无透视?设定图是否多视图一致 + 特写齐全?
