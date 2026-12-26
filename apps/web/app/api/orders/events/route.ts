import { cookies } from "next/headers";
import { z } from "zod";
import {
  authenticate,
  sessionCookie,
  ApiError,
  orderSnapshot,
} from "@twiggy/server";
import { structuredError } from "@twiggy/server/mcp-errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: Request) {
  try {
    if (
      request.headers.get("origin") &&
      request.headers.get("origin") !== process.env.APP_ORIGIN
    )
      throw new ApiError(403, "Request origin is not allowed.");
    const params = new URL(request.url).searchParams;
    if (new Set(params.keys()).size !== [...params.keys()].length)
      throw new ApiError(400, "Duplicate parameters are not allowed.");
    const { orderId } = z
      .strictObject({ orderId: z.string().min(1).max(100).optional() })
      .parse(Object.fromEntries(params));
    const token = (await cookies()).get(sessionCookie)?.value;
    const user = await authenticate(token);
    if (!user) throw new ApiError(401, "Sign in to track your orders.");
    const first = await orderSnapshot(user.id, orderId);
    const encoder = new TextEncoder();
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    let heartbeat: ReturnType<typeof setInterval>;
    let rotation: ReturnType<typeof setTimeout>;
    let stop: () => void = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let sequence = 0;
        let previous = JSON.stringify(first);
        const write = (text: string) => {
          if (!closed) controller.enqueue(encoder.encode(text));
        };
        stop = () => {
          if (closed) return;
          closed = true;
          clearTimeout(timer);
          clearTimeout(rotation);
          clearInterval(heartbeat);
          request.signal.removeEventListener("abort", stop);
          controller.close();
        };
        const send = (snapshot: typeof first) =>
          write(
            `id: ${++sequence}\nevent: orders\ndata: ${JSON.stringify(snapshot)}\n\n`,
          );
        write("retry: 2000\n\n");
        send(first);
        async function tick() {
          if (closed) return;
          try {
            const current = await authenticate(token);
            if (!current || current.id !== user!.id) {
              write(
                `event: session_expired\ndata: {"message":"Session expired. Sign in again."}\n\n`,
              );
              stop();
              return;
            }
            const next = await orderSnapshot(current.id, orderId);
            const encoded = JSON.stringify(next);
            if (encoded !== previous) {
              previous = encoded;
              send(next);
            }
          } catch {
            write(
              `event: tracking_error\ndata: {"message":"Tracking is temporarily unavailable. Reconnecting."}\n\n`,
            );
            stop();
            return;
          }
          if (!closed) timer = setTimeout(() => void tick(), 1500);
        }
        timer = setTimeout(() => void tick(), 1500);
        heartbeat = setInterval(() => write(": keepalive\n\n"), 10000);
        rotation = setTimeout(stop, 50000);
        request.signal.addEventListener("abort", stop, { once: true });
        if (request.signal.aborted) stop();
      },
      cancel() {
        if (!closed) {
          closed = true;
          clearTimeout(timer);
          clearTimeout(rotation);
          clearInterval(heartbeat);
          request.signal.removeEventListener("abort", stop);
        }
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
