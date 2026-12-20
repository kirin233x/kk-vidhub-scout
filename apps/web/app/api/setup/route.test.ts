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

  it("persists the owner's model only, and requires a new key for a different endpoint", async () => {
    const cookie = await createOwner();
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    const repo = getWorkflowRepository();
    expect(await repo.getSetting("llm_api_key")).toBeNull();
    expect(await repo.getAccountSetting("acct_default", "llm_api_key")).toBe("sampleapikey");
    const state = await (await request(undefined, cookie)).json();
    expect(state.llmBaseUrl).toBe("https://model.example.org/v1");
    expect(JSON.stringify(state)).not.toContain("sampleapikey");
    expect((await request({ llmBaseUrl: "https://second.example.org/v1" }, cookie)).status).toBe(400);
  });

  it("keeps pending and skipped workflows separate from completion", async () => {
    expect((await request({ skip: true })).status).toBe(409);
    const cookie = await createOwner();
    expect((await request({ finish: true }, cookie)).status).toBe(409);
    expect(await (await request({ skip: true }, cookie)).json()).toMatchObject({ skipped: true, initialized: false });
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    await getWorkflowRepository().upsertConnectedStorage({
      id: "test", accountId: "acct_default", provider: "pan115", providerUid: "test",
      payload: { cookie: "fixture" }, rootCid: "1", moviesCid: "2", tvCid: "3",
      animeCid: "4", createdAt: "2026-01-01T00:00:00Z",
    });
    expect(await (await request({ finish: true }, cookie)).json()).toMatchObject({ initialized: true, skipped: false });
    expect((await request(undefined, cookie)).headers.get("cache-control")).toContain("no-store");
  });

  it("requires a valid owner login after account creation, with no password changes in the wizard", async () => {
    const cookie = await createOwner();
    expect((await request()).status).toBe(401);
    expect((await request({ finish: true })).status).toBe(401);
    expect((await request({ password: "another-test-password" }, cookie)).status).toBe(400);
    expect((await request(undefined, cookie)).status).toBe(200);
  });

  it("creates only one administrator under simultaneous form submissions", async () => {
    const results = await Promise.all([request(config), request({ ...config, username: "second" })]);
    expect(results.filter((item) => item.ok)).toHaveLength(1);
    const { getWorkflowRepository } = await import("../../../lib/workflow-runtime");
    expect(await getWorkflowRepository().listAccounts()).toHaveLength(1);
  });
});
