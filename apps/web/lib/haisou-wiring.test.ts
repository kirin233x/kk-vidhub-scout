import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The provider factory is the only place haisou gets mounted, and it had NO test.
// That gap is exactly how the original haisou PanSou plugin died unnoticed (it was
// configured for months and never loaded). These tests pin the mounting rule:
// present when a key exists, absent when it doesn't, and per-brand type filtering.
const ORIGINAL_ADAPTER = process.env.MEDIA_TRACK_WORKFLOW_ADAPTER;

vi.mock("./demo-mode", () => ({ isDemoMode: () => false }));

function settingsWith(entries: Record<string, string>) {
  return {
    getSetting: async (key: string) => entries[key] ?? null,
  };
}

describe("getWorkerResourceProvider — haisou mounting", () => {
  beforeEach(() => {
    process.env.MEDIA_TRACK_WORKFLOW_ADAPTER = "pansou";
    // Keep the test offline: the providers must not reach the network here.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ code: 0, data: { total: 0 } }), { status: 200 })),
    );
  });

  afterEach(() => {
    if (ORIGINAL_ADAPTER === undefined) delete process.env.MEDIA_TRACK_WORKFLOW_ADAPTER;
    else process.env.MEDIA_TRACK_WORKFLOW_ADAPTER = ORIGINAL_ADAPTER;
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  // Exercise the actual factory, including the automatic 115 wrapper. Looking
  // at the outer constructor name hides whether the inner sources were called.
  async function requests(key?: string, drive = "pan115") {
    const { getWorkerResourceProvider } = await import("./workflow-runtime");
    const settings = settingsWith(key === undefined ? {} : { haisou_api_key: key });
    const provider = await getWorkerResourceProvider(settings, drive);
    await provider.search({ keyword: "星海旅行者" });
    return vi.mocked(fetch).mock.calls.map(([url, options]) => ({
      url: new URL(String(url)), body: options?.body ? JSON.parse(String(options.body)) : {},
    }));
  }

  it("queries both PanSou and haisou when a key is configured", async () => {
    const calls = await requests("idr_test");
    const haisou = calls.find(({ url }) => url.pathname === "/api/b9d1/search");
    expect(haisou?.url.searchParams.get("apikey")).toBe("idr_test");
    expect(haisou?.body.platforms).toContain("115");
    expect(calls.some(({ url }) => url.pathname === "/api/search")).toBe(true);
  });

  it.each([undefined, "  "])("skips haisou for a missing or blank key (%s)", async (key) => {
    const calls = await requests(key);
    expect(calls.some(({ url }) => url.pathname === "/api/b9d1/search")).toBe(false);
    expect(calls.some(({ url }) => url.pathname === "/api/search")).toBe(true);
  });

  it("limits haisou queries to compatible drive brands", async () => {
    const calls = await requests("idr_test", "quark");
    const haisou = calls.find(({ url }) => url.pathname === "/api/b9d1/search");
    expect(haisou?.body.platforms).toContain("quark");
    expect(haisou?.body.platforms).not.toContain("115");
  });
});
