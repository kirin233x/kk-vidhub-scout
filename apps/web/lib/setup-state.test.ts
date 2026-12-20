import { describe, expect, it } from "vitest";
import type { ConnectedStorage } from "@media-track/workflow";
import { driveStatus, modelEndpoint } from "./setup-state";
import { playbackUrl, playerAddress } from "./player-address";

const active: ConnectedStorage = {
  id: "demo", provider: "pan115", accountId: "acct_default", providerUid: "test",
  label: null, payload: { cookie: "fixture" }, rootCid: "1", moviesCid: "2",
  tvCid: "3", animeCid: "4", status: "active", frozenReason: null,
  frozenAt: null, createdAt: "2026-01-01T00:00:00Z",
};

describe("first-run 115 status", () => {
  it("requires an active 115 drive with credentials and both media directories", () => {
    expect(driveStatus([])).toBe("missing");
    expect(driveStatus([{ ...active, provider: "quark" }])).toBe("missing");
    expect(driveStatus([{ ...active, status: "frozen" }])).toBe("reauthorize");
    expect(driveStatus([{ ...active, payload: null }])).toBe("reauthorize");
    expect(driveStatus([{ ...active, payload: { cookie: "  " } }])).toBe("reauthorize");
    expect(driveStatus([{ ...active, moviesCid: null }])).toBe("directories");
    expect(driveStatus([{ ...active, tvCid: null }])).toBe("directories");
    expect(driveStatus([{ ...active, status: "frozen" }, active])).toBe("ready");
  });

  it("uses one canonical model URL and rejects credentials in its display value", () => {
    expect(modelEndpoint("https://example.org/v1/chat/completions/")).toBe("https://example.org/v1");
    expect(modelEndpoint("http://127.0.0.1:9000/")).toBe("http://127.0.0.1:9000");
    expect(modelEndpoint("https://example.org/v1?key=example")).toBeNull();
    expect(modelEndpoint("https://user@example.org/v1")).toBeNull();
    expect(modelEndpoint("broken-url")).toBeNull();
  });
});

describe("player settings and first-run address", () => {
  it("does not copy the management port or the phone's loopback address", () => {
    const address = playerAddress({});
    expect(playbackUrl(address, "http://127.0.0.1:13015")).toBe("");
    expect(playbackUrl(address, "http://localhost:13015")).toBe("");
    expect(playbackUrl(address, "http://[::1]:13015")).toBe("");
    expect(playbackUrl(address, "http://192.168.1.20:13015")).toBe("http://192.168.1.20:13016");
  });
  it("respects configured ports and explicit hosts", () => {
    const address = playerAddress({ EMBY_PORT: "4567", EMBY_HOST: "nas.local" });
    expect(playbackUrl(address, "http://127.0.0.1:8080")).toBe("http://nas.local:4567");
    const bound = playerAddress({ EMBY_BIND: "192.168.1.23" });
    expect(playbackUrl(bound, "http://localhost:3000")).toBe("http://192.168.1.23:13016");
  });
  it("uses the loopback-only warning even when a LAN hint is supplied", () => {
    const address = playerAddress({ EMBY_BIND: "127.0.0.1", EMBY_HOST: "nas.local" });
    expect(address.localOnly).toBe(true);
    expect(playbackUrl(address, "http://pc.local:13015")).toBe("http://127.0.0.1:13016");
  });
});
