import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authenticate, sessionCookie } from "@twiggy/server";
export async function requireUser() {
  const user = await authenticate((await cookies()).get(sessionCookie)?.value);
  if (!user) redirect("/login");
  return user;
}
