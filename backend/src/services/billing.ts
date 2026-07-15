import { getSettingNumber, getModel, getAllModels } from '../db.js';

export interface TokenUsage {
  inputCachedTokens: number;
  inputUncachedTokens: number;
  outputTokens: number;
}

export interface BillingResult extends TokenUsage {
  costYuan: number;
  credits: number;
}

/** 向上取整到给定精度（如 0.01）。用整数运算规避浮点误差。 */
export function ceilTo(value: number, precision: number): number {
  if (precision <= 0) return value;
  const factor = Math.round(1 / precision);
  return Math.ceil(value * factor - 1e-9) / factor;
}

/**
 * 按 PRD 4.7 / 7.5 计算单次请求消耗（按所用模型单价）：
 *   成本(元) = 命中/1e6×命中价 + 未命中/1e6×未命中价 + 输出/1e6×输出价
 *   消耗积分 = ceil( 成本 × 每元积分, 精度 )
 * 单价取自该模型；换算比例与精度为全局设置（管理员可配）。
 */
export function computeBilling(usage: TokenUsage, modelId?: string): BillingResult {
  const m = modelId ? getModel(modelId) : undefined;
  const priceInCached = m ? m.price_input_cached : getSettingNumber('price_input_cached');
  const priceInUncached = m ? m.price_input_uncached : getSettingNumber('price_input_uncached');
  const priceOut = m ? m.price_output : getSettingNumber('price_output');
  const creditsPerYuan = getSettingNumber('credits_per_yuan');
  const precision = getSettingNumber('credit_precision') || 0.01;

  const costYuan =
    (usage.inputCachedTokens / 1_000_000) * priceInCached +
    (usage.inputUncachedTokens / 1_000_000) * priceInUncached +
    (usage.outputTokens / 1_000_000) * priceOut;

  const credits = ceilTo(costYuan * creditsPerYuan, precision);

  return { ...usage, costYuan, credits };
}

export function getPricingSnapshot() {
  return {
    creditsPerYuan: getSettingNumber('credits_per_yuan'),
    creditPrecision: getSettingNumber('credit_precision') || 0.01,
    models: getAllModels()
      .filter((m) => m.enabled)
      .map((m) => ({
        id: m.id,
        name: m.name,
        priceInputCached: m.price_input_cached,
        priceInputUncached: m.price_input_uncached,
        priceOutput: m.price_output,
      })),
  };
}
