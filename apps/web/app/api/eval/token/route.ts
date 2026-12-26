import { issueEvaluationToken } from "@twiggy/server/evaluation";
import { structuredError } from "@twiggy/server/mcp-errors";
import { ApiError } from "@twiggy/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public evaluation contract creates a new isolated account; it never uses a browser session.
export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  try {
    if (
      request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      throw new ApiError(415, "Content-Type must be application/json.");
    if (Number(request.headers.get("content-length") ?? 0) > 16384)
      throw new ApiError(413, "Request body is too large.");
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 16384) {
          await reader.cancel();
          throw new ApiError(413, "Request body is too large.");
        }
        chunks.push(value);
      }
    }
    let input: unknown;
    try {
      input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw new ApiError(400, "Malformed JSON.");
    }
    return Response.json(await issueEvaluationToken(input), { headers });
  } catch (error) {
    const detail = structuredError(error);
    return Response.json({ error: detail }, { status: detail.status, headers });
  }
}
