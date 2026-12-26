import { setTimeout as delay } from "node:timers/promises";
import type { AgentModel } from "../../apps/server/src/agent/model";
export function requestGate(spacingMs: number) {
  let last = 0;
  return async (signal: AbortSignal) => {
    const wait = Math.max(0, last + spacingMs - Date.now());
    if (wait) await delay(wait, undefined, { signal });
    last = Date.now();
  };
}
export function pacedModel(
  model: AgentModel,
  gate: (signal: AbortSignal) => Promise<void>,
  retries: number,
): AgentModel {
  const retryable = (error: unknown) =>
    [429, 500, 502, 503, 504].includes(
      Number((error as { status?: unknown })?.status),
    );
  return {
    async understand(context, signal) {
      for (let attempt = 0; ; attempt++) {
        await gate(signal);
        try {
          return await model.understand(context, signal);
        } catch (error) {
          if (attempt >= retries || !retryable(error)) throw error;
          await delay(15000 * (attempt + 1), undefined, { signal });
        }
      }
    },
    async *stream(contents, functions, instruction, signal) {
      for (let attempt = 0; ; attempt++) {
        await gate(signal);
        let yielded = false;
        try {
          for await (const parts of model.stream(
            contents,
            functions,
            instruction,
            signal,
          )) {
            yielded = true;
            yield parts;
          }
          return;
        } catch (error) {
          if (yielded || attempt >= retries || !retryable(error)) throw error;
          await delay(15000 * (attempt + 1), undefined, { signal });
        }
      }
    },
  };
}
