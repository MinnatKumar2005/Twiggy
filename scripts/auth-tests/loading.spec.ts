import { test, expect } from "@playwright/test";

test("IPv4 development origin hydrates and loads the real session API", async ({
  page,
}) => {
  const session = page.waitForResponse((r) =>
    r.url().endsWith("/api/auth/session"),
  );
  await page.goto("http://127.0.0.1:3100/signup");
  expect((await session).status()).toBe(200);
  await expect(
    page.getByRole("button", { name: "Create account" }),
  ).toBeVisible();
  await expect(page.locator("form")).toHaveAttribute("method", "post");
  await page.getByLabel("Your name").fill("Ready to sign up");
  await expect(page.getByLabel("Your name")).toHaveValue("Ready to sign up");
});

test("signup stays usable while account initialization is pending", async ({
  page,
}) => {
  let release: () => void = () => {};
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/session", async (route) => {
    await pending;
    await route.fulfill({ json: { user: null } }).catch(() => {});
  });
  const session = page.waitForRequest("**/api/auth/session");
  try {
    await page.goto("/signup");
    await session;
    await expect(
      page.getByRole("button", { name: "Create account" }),
    ).toBeVisible();
    await page.getByLabel("Your name").fill("Keep this input");
    release();
    await expect(page.getByLabel("Your name")).toHaveValue("Keep this input");
  } finally {
    release();
  }
});
