import { cookies } from "next/headers";
import {
  authenticate,
  sessionCookie,
  ApiError,
  orderHistory,
} from "@twiggy/server";
import { structuredError } from "@twiggy/server/mcp-errors";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const user = await authenticate(
      (await cookies()).get(sessionCookie)?.value,
    );
    if (!user) throw new ApiError(401, "Sign in to view your orders.");
    return Response.json(
      await orderHistory(user.id, new URL(request.url).searchParams),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const detail = structuredError(error);
    return Response.json({ error: detail }, { status: detail.status });
  }
}
