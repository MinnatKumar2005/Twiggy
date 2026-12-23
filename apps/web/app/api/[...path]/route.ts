import { NextRequest, NextResponse } from "next/server";
import {
  authenticate,
  signup,
  login,
  logout,
  createSession,
  sessionCookie,
  SESSION_SECONDS,
  ApiError,
  publicUser,
  userOperation,
  searchRestaurants,
  searchDishes,
  getMenu,
} from "@twiggy/server";
import { ZodError } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const options = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};
async function handle(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const { path } = await params;
    const method = request.method;
    const token = request.cookies.get(sessionCookie)?.value;
    const publicCatalog =
      method === "GET" &&
      ["catalog", "restaurants", "dishes"].includes(path[0]);
    if (!publicCatalog && request.nextUrl.searchParams.size)
      throw new ApiError(400, "Query parameters are not supported.");
    let input: unknown;
    if (!["GET", "HEAD"].includes(method)) {
      const allowedOrigin = process.env.APP_ORIGIN;
      if (!allowedOrigin)
        throw new ApiError(503, "Application origin is not configured.");
      if (
        request.headers.get("origin") !== allowedOrigin ||
        request.headers.get("sec-fetch-site") === "cross-site"
      )
        throw new ApiError(403, "Request origin is not allowed.");
      if (!request.headers.get("content-type")?.startsWith("application/json"))
        throw new ApiError(415, "JSON content is required.");
      if (Number(request.headers.get("content-length") ?? 0) > 16384)
        throw new ApiError(413, "Request is too large.");
      const reader = request.body?.getReader();
      let size = 0;
      const chunks: Uint8Array[] = [];
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 16384) {
            await reader.cancel();
            throw new ApiError(413, "Request is too large.");
          }
          chunks.push(value);
        }
      }
      try {
        input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        throw new ApiError(400, "Invalid JSON.");
      }
    }
    if (publicCatalog) {
      if (path.length === 1 && path[0] === "catalog") {
        const params = new URLSearchParams(request.nextUrl.searchParams);
        if (!params.has("limit")) params.set("limit", "120");
        return json((await searchRestaurants(params)).items);
      }
      if (path.length === 1 && path[0] === "restaurants")
        return json(await searchRestaurants(request.nextUrl.searchParams));
      if (path.length === 1 && path[0] === "dishes")
        return json(await searchDishes(request.nextUrl.searchParams));
      if (
        path[0] === "restaurants" &&
        (path.length === 2 || (path.length === 3 && path[2] === "menu"))
      )
        return json(await getMenu(path[1], request.nextUrl.searchParams));
      throw new ApiError(404, "Endpoint not found.");
    }
    if (path.length === 2 && path[0] === "auth") {
      if (method === "POST" && ["signup", "login"].includes(path[1])) {
        const user =
          path[1] === "signup" ? await signup(input) : await login(input);
        const session = await createSession(user.id, token);
        const response = json({ ok: true }, path[1] === "signup" ? 201 : 200);
        response.cookies.set(sessionCookie, session.token, {
          ...options,
          maxAge: SESSION_SECONDS,
          expires: session.expiresAt,
        });
        return response;
      }
      if (path[1] === "logout" && method === "POST") {
        await logout(token);
        const response = json({ ok: true });
        response.cookies.set(sessionCookie, "", { ...options, maxAge: 0 });
        return response;
      }
      if (path[1] === "session" && method === "GET") {
        const user = await authenticate(token);
        return json({ user: user ? publicUser(user) : null });
      }
    }
    const user = await authenticate(token);
    if (!user) throw new ApiError(401, "Please log in to continue.");
    return json(await userOperation(user, method, path, input));
  } catch (error) {
    if (error instanceof ZodError)
      return json(
        {
          error: "Please check your input.",
          fields: error.issues.map((i) => ({
            path: i.path.join("."),
            message: i.message,
          })),
        },
        400,
      );
    if (error instanceof ApiError)
      return json({ error: error.message }, error.status);
    // Do not expose database errors, credentials or request payloads.
    console.error(
      "API operation failed:",
      error instanceof Error ? error.name : "UnknownError",
    );
    return json(
      { error: "Unable to complete the request. Please try again." },
      500,
    );
  }
}
function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export {
  handle as GET,
  handle as POST,
  handle as PUT,
  handle as PATCH,
  handle as DELETE,
};
