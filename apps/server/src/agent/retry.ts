import { setTimeout as delay } from "node:timers/promises";
import type { AgentModel } from "./model";
// Retry only a rejected provider request, before any model content or function
// call has been emitted. A partial response must never replay tool mutations.
export function retryModel(
  model: AgentModel,
  retries = 2,
  backoffMs = 1000,
): AgentModel {
  const transient = (error: unknown) => {
    const status = Number((error as { status?: unknown })?.status);
    const daily =
      status === 429 &&
      /per day|RequestsPerDay|requests_per_day/i.test(
        error instanceof Error ? error.message : "",
      );
    return !daily && [429, 500, 502, 503, 504].includes(status);
  };
  return {
    async understand(context, signal) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await model.understand(context, signal);
        } catch (error) {
          if (attempt >= retries || !transient(error)) throw error;
          await delay(backoffMs * (attempt + 1), undefined, { signal });
        }
      }
    },
    async *stream(contents, functions, instruction, signal) {
      for (let attempt = 0; ; attempt++) {
        let emitted = false;
        try {
          for await (const parts of model.stream(
            contents,
            functions,
            instruction,
            signal,
          )) {
            emitted = true;
            yield parts;
          }
          return;
        } catch (error) {
          if (emitted || attempt >= retries || !transient(error)) throw error;
          await delay(backoffMs * (attempt + 1), undefined, { signal });
        }
      }
    },
  };
}
