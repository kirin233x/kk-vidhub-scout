import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async () => ({
  ...await vi.importActual<typeof import("next/server")>("next/server"),
  connection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../../lib/demo-mode", () => ({ isDemoMode: () => false }));

const origin = "http://localhost:15015";
const config = {
  username: "test-owner", password: "local-fixture", deepseekApiKey: "sample api key",
  llmBaseUrl: "https://model.example.org/v1/chat/completions/",
};

async function request(data?: Record<string, unknown>, cookie?: string) {
  const { GET, POST } = await import("./route");
  const headers = new Headers({ host: "localhost:15015", origin, "content-type": "application/json" });
  if (cookie) headers.set("cookie", cookie);
  const req = new NextRequest(origin + "/api/setup", {
    headers, ...(data ? { method: "POST", body: JSON.stringify(data) } : {}),
  });
  return data ? POST(req) : GET(req);
}

async function createOwner() {
  const result = await request(config);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({ configured: true, hasDrive: false, initialized: false });
  const cookie = result.cookies.get("mt_session")?.value;
  expect(cookie).toBeTruthy();
  return "mt_session=" + cookie;
}

describe("Docker setup portal", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("MEDIA_TRACK_SQLITE_PATH", ":memory:");
    vi.stubEnv("SCOUT_REQUIRE_LOGIN", "1");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("saves the owner model once and rejects changes even with an owner session", async () => {
    const cookie = await createOwner();
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    const repo = getWorkflowRepository();
    expect(await repo.getSetting("llm_api_key")).toBeNull();
    expect(await repo.getAccountSetting("acct_default", "llm_api_key")).toBe("sampleapikey");
    const state = await (await request(undefined, cookie)).json();
    expect(state.llmBaseUrl).toBe("https://model.example.org/v1");
    expect(JSON.stringify(state)).not.toContain("sampleapikey");
    expect((await request({ llmBaseUrl: "https://second.example.org/v1" }, cookie)).status).toBe(409);
  });

  it("allows only drive completion while pending and closes the completed wizard", async () => {
    expect((await request({ skip: true })).status).toBe(409);
    const cookie = await createOwner();
    expect((await request({ finish: true }, cookie)).status).toBe(409);
    expect((await request({ skip: true, ...config }, cookie)).status).toBe(409);
    expect((await request({ ...config, deepseekApiKey: "replacement" }, cookie)).status).toBe(409);
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    await getWorkflowRepository().upsertConnectedStorage({
      id: "test", accountId: "acct_default", provider: "pan115", providerUid: "test",
      payload: { cookie: "fixture" }, rootCid: "1", moviesCid: "2", tvCid: "3",
      animeCid: "4", createdAt: "2026-01-01T00:00:00Z",
    });
    expect(await (await request({ finish: true }, cookie)).json()).toMatchObject({ initialized: true, skipped: false });
    const closed = await request(undefined, cookie);
    expect(closed.status).toBe(409);
    expect(closed.headers.get("cache-control")).toContain("no-store");
    for (const body of [config, { skip: true }, { finish: true }, { deepseekApiKey: "replacement" }]) {
      expect((await request(body, cookie)).status).toBe(409);
    }
    const repo = getWorkflowRepository();
    expect(await repo.getSetting("setup_portal_completed")).toBe("1");
    expect(await repo.getAccountSetting("acct_default", "llm_api_key")).toBe("sampleapikey");
  });

  it("closes setup when the owner chooses to connect a drive later", async () => {
    const cookie = await createOwner();
    expect(await (await request({ skip: true }, cookie)).json()).toMatchObject({ skipped: true, initialized: false });
    expect((await request(undefined, cookie)).status).toBe(409);
    expect((await request(config, cookie)).status).toBe(409);
    expect((await request({ finish: true }, cookie)).status).toBe(409);
  });

  it.each(["drive", "key", "model", "emby", "completed", "skipped"])(
    "does not reclaim a passwordless legacy instance with %s", async (kind) => {
      vi.stubEnv("SCOUT_REQUIRE_LOGIN", "0");
      const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
      const repo = getWorkflowRepository();
      if (kind === "drive") await repo.upsertConnectedStorage({
        id: "drive", accountId: "acct_default", provider: "pan115", providerUid: "legacy",
        payload: {}, createdAt: "2026-01-01T00:00:00Z",
      });
      if (kind === "key") await repo.setAccountSetting("acct_default", "llm_api_key", "existing");
      if (kind === "model") await repo.setSetting("llm_model_id", "existing-model");
      if (kind === "emby") await (await import("@media-track/workflow")).setVirtualEmbyEnabled(repo, true);
      if (kind === "completed") await repo.setSetting("setup_portal_completed", "1");
      if (kind === "skipped") await repo.setSetting("setup_portal_completed", "skipped");
      const before = await repo.getAccountById("acct_default");
      const marker = await repo.getSetting("setup_portal_completed");
      for (const body of [undefined, config, { skip: true }, { finish: true }]) {
        expect((await request(body)).status).toBe(409);
      }
      expect(await repo.getAccountById("acct_default")).toEqual(before);
      expect(await repo.getAccountSetting("acct_default", "llm_api_key")).toBe(kind === "key" ? "existing" : null);
      expect(await repo.getSetting("setup_portal_completed")).toBe(marker);
    },
  );

  it("does not send a passwordless legacy installation back to the wizard from login", async () => {
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    const { GET } = await import("../auth/bootstrap/route");
    const req = new NextRequest(origin + "/api/auth/bootstrap", { headers: { host: "localhost:15015" } });
    expect(await (await GET(req)).json()).toMatchObject({ setupWizard: true });
    await getWorkflowRepository().setAccountSetting("acct_default", "llm_api_key", "existing");
    expect(await (await GET(req)).json()).toMatchObject({ setupWizard: false });
    expect((await request(config)).status).toBe(401);
  });

  it("requires a valid owner login after account creation, with no password changes in the wizard", async () => {
    const cookie = await createOwner();
    expect((await request()).status).toBe(401);
    expect((await request({ finish: true })).status).toBe(401);
    expect((await request({ password: "another-test-password" }, cookie)).status).toBe(409);
    expect((await request(undefined, cookie)).status).toBe(200);
  });

  it("creates only one administrator under simultaneous form submissions", async () => {
    const results = await Promise.all([request(config), request({ ...config, username: "second" })]);
    expect(results.filter((item) => item.ok)).toHaveLength(1);
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    expect(await getWorkflowRepository().listAccounts()).toHaveLength(1);
  });
});
