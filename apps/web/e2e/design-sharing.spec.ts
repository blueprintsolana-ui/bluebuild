import { expect, test, type Page } from "@playwright/test";

const projectId = "11111111-1111-4111-8111-111111111111";
const chatId = "22222222-2222-4222-8222-222222222222";
const projectIr = {
  overview: { title: "Desk fan", description: "A small USB desk fan with three speeds.", difficulty: "Beginner", category: "Home" },
  components: [
    { ref_des: "U1", part_number: "ESP32-C3", name: "Controller", quantity: 1, unit_cost: 4 },
    { ref_des: "M1", part_number: "DC-130", name: "Fan motor", quantity: 1, unit_cost: 3 },
  ],
  connections: [], nets: [], assembly: [], constraints: [],
  assembly_metadata: { project_id: projectId, chat_id: chatId, can_chat: true, visibility: "private" },
};
const runtime = {
  contract_version: 1, authority: "backend", forma_dev_mode: false,
  generation: { ready: true, available: true, reason: null, selected_llm: null, llm_options: [] },
  images: { enabled: false, configured: false, request_capable: false, provider: null, model: null, generate_by_default: false, reason: null },
  workflow: { default_id: "default", options: [{ id: "default", label: "Default" }] },
  provider_setup: { required: false, llm_required: false, image_required: false },
  deployment: { hosted_chat_enabled: true, authoring_mode_enabled: false },
  video: { generation: { configured: false, reason: null }, self_correction: { configured: false, reason: null } },
};

async function setup(page: Page, baseURL: string) {
  const state = {
    sharing: { visibility: "private", decided: false, consider_funding: false },
    saved: [] as unknown[], failSave: false, errors: [] as string[],
  };
  const chat = { chat_id: chatId, project_id: projectId, title: "Desk fan", created_at: "2026-12-20T11:00:00Z", updated_at: "2026-12-20T11:30:00Z", messages: [
    { id: "user-1", role: "user", content: "A small desk fan", status: "idle", timestamp: "2026-12-20T11:10:00Z", projectId },
    { id: "assistant-1", role: "assistant", content: "Your desk fan is drawn.", status: "success", timestamp: "2026-12-20T11:20:00Z", projectId },
  ] };
  page.on("pageerror", (error) => state.errors.push(error.message));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin && !/^\/api(?:\/|$)/.test(url.pathname)) return route.continue();
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
    if (path === `/bluebuild/sharing/${projectId}`) {
      if (route.request().method() === "PUT") {
        if (state.failSave) return route.fulfill({ status: 503, json: { detail: "Sharing settings aren't available right now. Please try again." } });
        const body = route.request().postDataJSON();
        state.saved.push(body);
        state.sharing = { ...body, decided: true };
      }
      return route.fulfill({ json: state.sharing });
    }
    if (path === "/runtime/config") return route.fulfill({ json: runtime });
    if (path === "/chats") return route.fulfill({ json: [chat] });
    if (path === `/chats/${chatId}`) return route.fulfill({ json: chat });
    if (path === `/projects/${projectId}`) return route.fulfill({ json: { project_id: projectId, chat_id: chatId, can_chat: true, project_ir: projectIr } });
    if (["/projects", "/my/projects", "/community/projects"].includes(path)) return route.fulfill({ json: { items: [], total: 0, has_more: false } });
    if (["/a2a/jobs", "/example-project-object-jobs"].includes(path)) return route.fulfill({ json: [] });
    if (path.startsWith("/launchpad/projects/")) return route.fulfill({ json: { can_launch: true, enabled: true, launch: null, max_initial_buy_sol: 1 } });
    if (path === "/admin/session") return route.fulfill({ json: { is_admin: false } });
    if (path === "/pipeline/steps") return route.fulfill({ json: { steps: [] } });
    return route.fulfill({ json: { status: "ok" } });
  });
  return state;
}

test.use({ serviceWorkers: "block" });

test("a finished design asks who can see it and saves a public choice", async ({ page, baseURL }) => {
  const state = await setup(page, baseURL!);
  await page.setViewportSize({ width: 1500, height: 950 });
  await page.goto(`/chat/${chatId}`);
  const question = page.getByRole("dialog", { name: "Who can see it?" });
  await expect(question).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/sharing-desktop.png" });
  state.failSave = true;
  await question.getByRole("button", { name: "Make it public" }).click();
  await expect(question.getByRole("alert")).toContainText("available right now");
  state.failSave = false;
  await question.getByLabel("Consider my design for Bluebuild funding").check();
  await question.getByRole("button", { name: "Make it public" }).click();
  await expect(question).toHaveCount(0);
  expect(state.saved).toEqual([{ visibility: "public", consider_funding: true }]);
  await expect(page.getByText("in Community, open to funding")).toBeVisible();
  await page.screenshot({ path: "test-results/sharing-after.png" });
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await question.getByRole("button", { name: "Make it private" }).click();
  await expect(page.getByText("only you can see this")).toBeVisible();
  expect(state.saved.at(-1)).toEqual({ visibility: "private", consider_funding: false });
  expect(state.errors).toEqual([]);
});

test("closing the question keeps the design private and doesn't ask again", async ({ page, baseURL }) => {
  const state = await setup(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/project/${projectId}`);
  const question = page.getByRole("dialog", { name: "Who can see it?" });
  await expect(question).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: "test-results/sharing-phone.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await question.getByRole("button", { name: "Close without changing" }).click();
  await expect(question).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("only you can see this")).toBeVisible({ timeout: 30_000 });
  await expect(question).toHaveCount(0);
  expect(state.saved).toEqual([]);
  await page.setViewportSize({ width: 1100, height: 1100 });
  await page.getByRole("button", { name: "Launch coin" }).first().click();
  await expect(page.getByText("This design is private, but its coin page won't be.")).toBeVisible({ timeout: 15_000 });
  await page.getByText("This design is private, but its coin page won't be.").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/launch-private.png" });
});
