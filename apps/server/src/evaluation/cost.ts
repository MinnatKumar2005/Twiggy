import type { ModelMeasurement } from "../agent/model";
export interface Pricing {
  inputPerMillion: number;
  outputPerMillion: number;
  cachedInputPerMillion: number;
  source: string;
  label: string;
}
export function estimateCost(
  calls: ModelMeasurement[],
  pricing: Pricing | null,
) {
  if (!calls.length) return { amount: 0, complete: true };
  if (!pricing) return { amount: null, complete: false };
  let amount = 0;
  let complete = true;
  for (const call of calls) {
    if (call.promptTokens === null || call.candidateTokens === null) {
      complete = false;
      continue;
    }
    const cached = Math.min(call.promptTokens, call.cachedTokens ?? 0);
    amount +=
      ((call.promptTokens - cached) * pricing.inputPerMillion +
        cached * pricing.cachedInputPerMillion +
        (call.candidateTokens + (call.thoughtTokens ?? 0)) *
          pricing.outputPerMillion) /
      1000000;
  }
  return { amount: complete || amount > 0 ? amount : null, complete };
}
