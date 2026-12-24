import { expect, test, type Page } from "@playwright/test";

const shots = process.env.SUPPORT_SHOTS;

async function mockApi(page: Page, baseURL: string) {
  const state = { sent: [] as Record<string, string>[], moved: [] as unknown[], failMove: false };
  const items = [
    { id: "m1", category: "coin", message: "My coin has no picture.\nIt launched an hour ago.", contact: "@maker on X", link: "", owner_user_id: "user_1", status: "open", created_at: "2026-12-24T10:00:00Z" },
    { id: "m2", category: "privacy", message: "Please delete my data.", contact: "me@example.com", link: "", owner_user_id: null, status: "open", created_at: "2026-12-23T10:00:00Z" },
  ];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin && !/^\/api(?:\/|$)/.test(url.pathname)) return route.continue();
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "");
    const method = route.request().method();
    if (path === "/bluebuild/support" && method === "POST") {
      state.sent.push(route.request().postDataJSON());
      return route.fulfill({ json: { sent: true } });
    }
    if (path === "/bluebuild/support") return route.fulfill({ json: { items } });
    if (path.startsWith("/bluebuild/support/")) {
      if (state.failMove) return route.fulfill({ status: 503, json: { detail: "Try again in a few minutes." } });
      state.moved.push([path.split("/").pop(), route.request().postDataJSON()]);
      return route.fulfill({ json: {} });
    }
    if (path === "/bluebuild/funding") return route.fulfill({ json: { items: [] } });
    return route.fulfill({ json: {} });
  });
  return state;
}

test("a visitor sends a privacy request from the policy page", async ({ page, baseURL }) => {
  const state = await mockApi(page, baseURL!);
  await page.goto("/legal/privacy-policy");
  await expect(page.getByText("YOUR CONTACT EMAIL")).toHaveCount(0);
  await page.getByRole("link", { name: "our support form" }).click();
  await expect(page.getByLabel("What is it about?")).toHaveValue("privacy");
  await page.getByLabel("Your message").fill("Please delete my account.");
  await page.getByRole("button", { name: "Send message" }).click();
  expect(state.sent).toHaveLength(0);
  await page.getByLabel("How can we reach you?").fill("me@example.com");
  if (shots) await page.screenshot({ path: `${shots}/s-form.png`, fullPage: true });
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("status")).toContainText("Thanks");
  expect(state.sent).toEqual([{ category: "privacy", message: "Please delete my account.", contact: "me@example.com", link: "", website: "" }]);
});

test("the admin inbox filters by topic and marks messages done", async ({ page, baseURL }) => {
  const state = await mockApi(page, baseURL!);
  await page.goto("/admin");
  await expect(page.getByRole("listitem")).toHaveCount(2);
  if (shots) await page.screenshot({ path: `${shots}/s-admin.png`, fullPage: true });
  await page.getByRole("button", { name: "Coins and wallets (1)" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByRole("button", { name: "Done (1)" })).toBeVisible();
  expect(state.moved).toEqual([["m1", { status: "done" }]]);
  state.failMove = true;
  await page.getByRole("button", { name: "All topics" }).click();
  await page.getByRole("button", { name: "Mark as done" }).click();
  await expect(page.getByText("Try again in a few minutes.")).toBeVisible();
  await expect(page.getByRole("button", { name: "To do (1)" })).toBeVisible();
  await page.goto("/funding");
  await expect(page.getByText("No one has asked yet.")).toBeVisible();
});

test("both pages fit a phone", async ({ page, baseURL }) => {
  await mockApi(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, name] of [["/support", "form"], ["/admin", "admin"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: `${shots}/s-${name}-phone.png` });
  }
});
