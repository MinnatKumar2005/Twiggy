import { cookies } from "next/headers";
import { authenticate, sessionCookie, ApiError } from "@twiggy/server";
import {
  beginAgentTurn,
  runAgentTurn,
  geminiModel,
  retryModel,
  type AgentEvent,
} from "@twiggy/server/agent";
import { structuredError } from "@twiggy/server/mcp-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
export async function POST(request: Request) {
  try {
    if (
      !process.env.APP_ORIGIN ||
      request.headers.get("origin") !== process.env.APP_ORIGIN
    )
      throw new ApiError(403, "Request origin is not allowed.");
    const user = await authenticate(
      (await cookies()).get(sessionCookie)?.value,
    );
    if (!user) throw new ApiError(401, "Sign in to talk to Genie.");
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      throw new ApiError(415, "Expected application/json.");
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader)
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16384) {
          await reader.cancel();
          throw new ApiError(413, "Message is too large.");
        }
        chunks.push(value);
      }
    let input: unknown;
    try {
      input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new ApiError(400, "Malformed JSON.");
    }
    const model = retryModel(geminiModel());
    const turn = await beginAgentTurn(user, input);
    const abort = new AbortController();
    if (request.signal.aborted) abort.abort();
    const stop = () => abort.abort();
    request.signal.addEventListener("abort", stop, { once: true });
    const timeout = setTimeout(stop, 150000);
    const encoder = new TextEncoder();
    let closed = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const emit = (event: AgentEvent) => {
          if (!closed)
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
            );
        };
        const heartbeat = setInterval(() => {
          if (!closed) controller.enqueue(encoder.encode(": keepalive\n\n"));
        }, 10000);
        void runAgentTurn(user, turn, model, emit, abort.signal)
          .catch(() => {
            emit({
              type: "error",
              code: "INTERNAL_ERROR",
              message:
                "Genie could not finish. Refresh your cart before retrying.",
            });
          })
          .finally(() => {
            clearTimeout(timeout);
            clearInterval(heartbeat);
            request.signal.removeEventListener("abort", stop);
            if (!closed) {
              closed = true;
              controller.close();
            }
          });
      },
      cancel() {
        closed = true;
        abort.abort();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store, no-transform",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const detail = structuredError(error);
    return Response.json(
      { error: detail },
      { status: detail.status, headers: { "Cache-Control": "no-store" } },
    );
  }
}
