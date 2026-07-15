import type { Skill, SkillContext } from './types.js';
import { assetPrompt, assetSheets, resolveStyleLock, styleToText, hashStr } from './film-experts.js';

/**
 * asset_prompt（独立可见步骤）：风格确认后、出分镜前调一次。
 *  ① 解析/锁定结构化《风格定调表》（供资产图与后续分镜共用）；
 *  ② 建资产参考清单（参考图编号）；
 *  ③ 出"资产参考图"的生成提示词（完整六类：场景→场景图、主体→设定图，写满 Prompt/Negative）。
 * 结果作为终稿直接呈现给用户；asset_list 工件存好后，storyboard_pipeline 自动复用、不重复出资产。
 */
export const assetPromptSkill: Skill = {
  name: 'asset_prompt',
  kind: 'code',
  description:
    '出"资产参考图"的生成提示词（**4 类**：场景→场景图(无人物)/场景俯视图，人物→人物资产图(灰底·3脸特写+服装/发型/鞋各正侧背)，道具载具→资产图，写满 Prompt/Negative、不精简）并建立资产参考清单（参考图编号）。前置：已确认《风格定调表》。在风格确认后、出分镜前调一次；分镜流水线会自动复用。（九宫格/分镜图/分镜线稿图不在这步，出片后用 storyboard_images 再出。）',
  parameters: {
    type: 'object',
    properties: {
      script: { type: 'string', description: '剧本正文（若上文已给可省略，系统会用已保存的原始剧本）' },
      style_hint: { type: 'string', description: '已选风格方案名/倾向（可空，优先用已锁定的《风格定调表》）' },
    },
    required: [],
  },
  async run(args, ctx: SkillContext) {
    const setupArt: any = ctx.getArtifact('setup');
    const argScript = String(args?.script ?? '');
    const savedScript = setupArt && typeof setupArt.script === 'string' ? setupArt.script : '';
    const script = savedScript && savedScript.length >= argScript.length ? savedScript : argScript || savedScript;

    // ① 锁定结构化《风格定调表》（资产图与分镜共用同一基准；用户改了风格→这里重锁）
    const style = await resolveStyleLock(ctx, script, String(args?.style_hint ?? ''));
    const styleText = styleToText(style);
    const scriptSig = hashStr(script);
    const styleSig = hashStr(styleText);

    // ② 资产参考清单：剧本一致就复用，否则重建
    let assets: any = ctx.getArtifact('asset_list');
    const listFresh =
      assets && Array.isArray(assets.subjects) &&
      (assets.subjects.length || (assets.scenes || []).length) &&
      assets._scriptSig === scriptSig;
    if (!listFresh) {
      ctx.progress({ type: 'tool_call', name: 'asset_list', phase: 'start' });
      assets = await assetPrompt(ctx, script, styleText);
      assets._scriptSig = scriptSig;
      ctx.progress({ type: 'tool_call', name: 'asset_list', phase: 'done' });
    }

    // ③ 资产参考图提示词：剧本+风格都没变、且上次已完整生成才复用；否则（含上次中断未完成）重出
    const sheetsFresh =
      listFresh && Array.isArray(assets.sheets) && assets.sheets.length &&
      assets._sheetsDone && assets._styleSig === styleSig;
    let sheets: any[];
    if (sheetsFresh) {
      sheets = assets.sheets;
    } else {
      ctx.progress({ type: 'tool_call', name: 'asset_sheets', phase: 'start' });
      sheets = await assetSheets(ctx, assets, styleText, script);
      assets.sheets = sheets;
      assets._styleSig = styleSig;
      assets._sheetsDone = !ctx.signal?.aborted; // 中断未完成则不算完成，下次会重出
      ctx.progress({ type: 'tool_call', name: 'asset_sheets', phase: 'done', summary: `出 ${sheets.length} 张资产图提示词` });
    }
    ctx.setArtifact('asset_list', assets);

    // 渲染：资产参考清单 + 每张资产图的生成提示词
    const listLines = [
      ...(assets.subjects || []).map(
        (s: any) => `${s.ref}：${s.name}${s.dialogue ? '（有台词 → 另配 音色语气 参考音频）' : ''}`
      ),
      ...(assets.scenes || []).map((s: any) => `${s.ref}：${s.name}（场景）`),
    ].join('\n');

    const sheetBlocks = sheets.length
      ? sheets.map((sh) => `### ${sh.ref} · ${sh.name}　[${sh.note}]\n${sh.prompt}`).join('\n\n')
      : '（未解析出可出图的资产，请补充更具体的人物/场景）';

    // 资产是终稿（直接呈现，省 token），所以下一步"出片模式"按钮要在这里确定性渲染，
    // 否则编排器没机会再问（终稿会结束本轮）。
    const OUTPUT_MODE_BLOCK =
      '```film-options\n' +
      JSON.stringify({
        question: '资产已就绪，选出片模式？',
        dimension: '出片模式',
        options: [
          { key: 'A', label: '直接出（超60镜自动分批）', recommended: true },
          { key: 'B', label: '逐批出（自定每批数量）' },
          { key: 'C', label: '逐环确认（先确认拆镜再逐镜出）' },
        ],
        exits: [],
        allowDescribe: false,
      }) +
      '\n```';

    const result =
      `## 资产参考清单\n${listLines || '（未解析出资产）'}\n\n` +
      `## 资产参考图生成提示词（场景图 / 场景俯视图 / 人物【脸部·发型·服饰】图 / 道具图，**每张含中英双版本**）\n拿这些提示词去图像模型出参考图，作为后续分镜跨镜一致性的锚（锁外观 / 锁空间）。九宫格、分镜图、分镜线稿图会在分段提示词全部出完后再问你要不要出。\n\n${sheetBlocks}\n\n` +
      `──────────\n资产已就绪 ✅ 选出片模式即可开拍——分镜的「主体 / 场景」两块会直接引用上面的参考图编号。\n\n${OUTPUT_MODE_BLOCK}`;

    return { result, summary: `资产清单 + ${sheets.length} 张资产图提示词`, final: true };
  },
};
