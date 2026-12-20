import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { validateRuntimeConfig } from "../src/index.js";

describe("validateRuntimeConfig", () => {
  it("accepts the live trio (pansou + 115 + vercel-ai)", () => {
    expect(() =>
      validateRuntimeConfig({
        MEDIA_TRACK_WORKFLOW_ADAPTER: "pansou",
        MEDIA_TRACK_STORAGE_ADAPTER: "115",
        MEDIA_TRACK_AGENT_ADAPTER: "vercel-ai",
      }),
    ).not.toThrow();
  });

  it("rejects an invalid agent adapter value like 'real'", () => {
    expect(() => validateRuntimeConfig({ MEDIA_TRACK_AGENT_ADAPTER: "real" })).toThrow(
      /MEDIA_TRACK_AGENT_ADAPTER_INVALID/,
    );
  });

  it("rejects live workflow/storage without the vercel-ai agent", () => {
    expect(() =>
      validateRuntimeConfig({
        MEDIA_TRACK_WORKFLOW_ADAPTER: "pansou",
        MEDIA_TRACK_STORAGE_ADAPTER: "115",
        MEDIA_TRACK_AGENT_ADAPTER: "fake",
      }),
    ).toThrow(/MEDIA_TRACK_AGENT_ADAPTER_REQUIRED_FOR_LIVE_WORKFLOW/);
  });

  it("accepts the fake agent adapter (no live provider/storage)", () => {
    expect(() => validateRuntimeConfig({ MEDIA_TRACK_AGENT_ADAPTER: "fake" })).not.toThrow();
  });

  it("accepts an unset agent adapter", () => {
    expect(() => validateRuntimeConfig({})).not.toThrow();
  });
});

describe("docker-compose.yml web service config", () => {
  it("ships a valid runtime config (regression guard for the MEDIA_TRACK_AGENT_ADAPTER=real outage)", () => {
    // Resolve relative to THIS test file so it works regardless of the vitest
    // working directory (process.cwd() would require running from the repo root).
    const composePath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docker-compose.yml");
    const compose = parse(readFileSync(composePath, "utf8")) as {
      services: { web: { environment: Record<string, string> } };
    };
    const webEnv = compose.services.web.environment;
    expect(webEnv).toBeTruthy();
    expect(webEnv.MEDIA_TRACK_AGENT_ADAPTER).toBeDefined();
    expect(() => validateRuntimeConfig(webEnv)).not.toThrow();
  });

  it("isolates the four shareable services and keeps Docker control on the host", () => {
    const composePath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docker-compose.yml");
    const { services } = parse(readFileSync(composePath, "utf8"));
    expect(Object.keys(services).sort()).toEqual(["emby-proxy", "pansou", "postgres", "web"]);
    for (const service of Object.values(services) as { privileged?: boolean; volumes?: string[] }[]) {
      expect(service.privileged).not.toBe(true);
      expect(service.volumes ?? []).not.toEqual(expect.arrayContaining([expect.stringContaining("docker.sock")]));
    }
    expect(services.web.ports).toEqual(["${WEB_BIND:-127.0.0.1:13015}:3000"]);
    expect(services.web.environment.SCOUT_REQUIRE_LOGIN).toBe("1");
    expect(services.postgres.ports).toBeUndefined();
    expect(services.pansou.ports).toBeUndefined();
    expect(services["emby-proxy"].depends_on.web.condition).toBe("service_healthy");
  });

  it("starts the updater with an exec-form node ENTRYPOINT", () => {
    // docker:*-cli's own entrypoint prepends `docker` to a CMD that is a docker
    // subcommand, and `node` is one: `CMD ["node", ...]` runs `docker node ...`.
    const dockerfile = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../../updater/Dockerfile"), "utf8");
    const lines = dockerfile.split("\n").map((line) => line.trim());
    expect(lines).toContain('ENTRYPOINT ["node", "server.mjs"]');
    expect(lines.some((line) => /^CMD\b/.test(line))).toBe(false);
  });

  it("keeps database dumps out of the image build context and out of git", () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
    const entries = (file: string) =>
      readFileSync(resolve(root, file), "utf8")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"));
    expect(entries(".dockerignore")).toContain("backups");
    expect(entries(".gitignore")).toContain("/backups/");
  });
});
