const base = process.env.SMOKE_BASE_URL || "http://localhost:3000";
for (const route of [
  "/",
  "/login",
  "/signup",
  "/restaurants",
  "/restaurants/R001",
]) {
  const response = await fetch(`${base}${route}`);
  const html = await response.text();
  if (response.status !== 200 || !html.includes("TWIGGY GENIE"))
    throw new Error(`${route}: unexpected response ${response.status}`);
  console.log(`PASS public ${route}`);
}
for (const route of ["/dashboard", "/cart", "/orders", "/profile", "/admin"]) {
  const response = await fetch(`${base}${route}`, { redirect: "manual" });
  if (
    ![303, 307].includes(response.status) ||
    !response.headers.get("location")?.includes("/login")
  )
    throw new Error(`${route}: missing authentication redirect`);
  console.log(`PASS protected ${route}`);
}
for (const path of [
  "cart",
  "orders",
  "me",
  "conversations",
  "preferences",
  "evaluations",
  "tool-logs",
  "admin",
]) {
  const response = await fetch(`${base}/api/${path}`);
  if (response.status !== 401)
    throw new Error(`${path}: expected 401, got ${response.status}`);
  console.log(`PASS unauthorized API /${path}`);
}
const missing = await fetch(`${base}/restaurants/unknown-kitchen`);
const missingHtml = await missing.text();
const streamedNotFound =
  missing.status === 200 &&
  missingHtml.includes("NEXT_HTTP_ERROR_FALLBACK;404") &&
  missingHtml.includes("This bite wandered off.");
if (missing.status !== 404 && !streamedNotFound)
  throw new Error("Unknown restaurant must return 404");
console.log("PASS unknown restaurant not-found boundary");
