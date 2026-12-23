import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
await mkdir("artifacts", { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
if (process.env.SCREENSHOT_EMAIL && process.env.SCREENSHOT_PASSWORD) {
  const response = await page.request.post(
    "http://localhost:3000/api/auth/login",
    {
      headers: { Origin: "http://localhost:3000" },
      data: {
        email: process.env.SCREENSHOT_EMAIL,
        password: process.env.SCREENSHOT_PASSWORD,
      },
    },
  );
  if (!response.ok()) throw new Error("Screenshot account login failed.");
}
for (const [route, name] of [
  ["/", "landing"],
  ["/dashboard", "dashboard"],
]) {
  await page.goto(`http://localhost:3000${route}`);
  if (route === "/dashboard" && new URL(page.url()).pathname === "/login") {
    console.log(
      "Skipping private screenshots. Set SCREENSHOT_EMAIL and SCREENSHOT_PASSWORD for your local account.",
    );
    continue;
  }
  await page.waitForLoadState("networkidle");
  await page.screenshot({
    path: `artifacts/${name}-desktop.png`,
    fullPage: true,
  });
}
await page.setViewportSize({ width: 390, height: 844 });
await page.goto("http://localhost:3000/dashboard");
if (new URL(page.url()).pathname === "/dashboard")
  await page.screenshot({
    path: "artifacts/dashboard-mobile.png",
    fullPage: true,
  });
await browser.close();
