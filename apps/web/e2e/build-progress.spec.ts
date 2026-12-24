import { expect, test, type Page } from "@playwright/test";

const STEPS = [
  "safety_guardrail", "context_clarifier", "external_research", "web_architect", "web_component_sourcing",
  "wiring_netlist", "validation_repair", "mechanical_fabrication", "assembly", "product_model",
  "cad_generation", "completeness_audit", "package_project", "image_generation",
];
const llm = { id: "anthropic:claude-opus-5", provider: "anthropic", model: "claude-opus-5", label: "Claude Opus 5" };
const runtime = {
  contract_version: 1, authority: "backend", forma_dev_mode: false,
  generation: { ready: true, available: true, reason: null, selected_llm: llm, llm_options: [llm] },
  images: { enabled: true, configured: true, request_capable: true, provider: "openai", model: "gpt-image", generate_by_default: true, reason: null },
  workflow: { default_id: "web_research", options: [
    { id: "default", label: "Catalog" }, { id: "web_research", label: "Web Research", uses_web_research: true, uses_external_sources: true },
  ] },
  provider_setup: { required: false, llm_required: false, image_required: false },
  deployment: { hosted_chat_enabled: true, authoring_mode_enabled: false },
  video: { generation: { configured: false, reason: null }, self_correction: { configured: false, reason: null } },
};

/** A pretend backend whose build stays running while the test hands out progress events. */
async function setup(page: Page, baseURL: string) {
  const state = { events: [] as unknown[], jobId: "", jobReads: 0, slowSteps: false };
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(baseURL).origin && !/^\/api(?:\/|$)/.test(url.pathname)) return route.continue();
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
    if (path === "/generate") {
      state.jobId = route.request().postDataJSON().client_job_id;
      return; // Still building.
    }
    if (path.startsWith("/a2a/jobs/")) {
      state.jobReads += 1;
      if (!state.jobId) return route.fulfill({ status: 404, json: { detail: "A2A job not found." } });
      return route.fulfill({ json: {
        job_id: state.jobId, action: "forma.generate_project", status: "running",
        started_at: new Date(Date.now() - 1000).toISOString(), progress_events: state.events,
      } });
    }
    if (path === "/pipeline/steps") {
      if (state.slowSteps) return; // The server is still waking up.
      return route.fulfill({ json: { steps: STEPS.map((id) => ({ id, label: id, agent: "Agent", description: id, duration_ms: 5000, optional: id === "image_generation" })) } });
    }
    if (path === "/runtime/config") return route.fulfill({ json: runtime });
    if (path === "/chats") return route.fulfill({ json: [] });
    if (["/projects", "/my/projects", "/community/projects"].includes(path)) return route.fulfill({ json: { items: [], total: 0, has_more: false } });
    if (path === "/admin/session") return route.fulfill({ json: { is_admin: false } });
    if (path.startsWith("/chats/")) return route.fulfill({ status: 404, json: { detail: "Not found" } });
    return route.fulfill({ json: { status: "ok" } });
  });
  const emit = (step_id: string, status: string) => state.events.push({ workflow: "web_research", step_id, status, observed_at: new Date().toISOString() });
  return { state, emit };
}

test.use({ serviceWorkers: "block" });

for (const slowSteps of [false, true]) {
  test(`each finished step ticks while the design is still being made${slowSteps ? " (step list never arrived)" : ""}`, async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    const { state, emit } = await setup(page, baseURL!);
    state.slowSteps = slowSteps;
    await page.goto("/app");
    await page.locator("textarea").first().fill("A small desk lamp with a touch dimmer and USB power");
    await page.waitForTimeout(2500);
    await page.keyboard.press("Enter");
    await expect.poll(() => state.jobId, { timeout: 20_000 }).not.toBe("");
    const chips = page.locator(".bb-chips");
    for (const [index, step] of STEPS.slice(0, 6).entries()) {
      emit(step, "started");
      await expect(chips.locator(".is-run")).toHaveCount(1);
      emit(step, "completed");
      await expect(chips.locator(".is-done")).toHaveCount(index + 1);
    }
    await expect(chips.locator(".bb-chip")).toHaveCount(14);
  });
}
