import type { NextRequest } from "next/server";
import { isRemoteRequest } from "./workflow-runtime";

// Compose requires a web login even on the LAN. Other installations retain
// the loopback-only restriction for local management and manual imports.
export function isManagementRequest(req: NextRequest, write = true): boolean {
  const host = req.headers.get("host");
  if (!host || isRemoteRequest(req.headers)) return false;
  const local = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i.test(host);
  if (!local && process.env.SCOUT_REQUIRE_LOGIN !== "1") return false;
  if (!write) return true;
  return req.headers.get("origin") === req.nextUrl.protocol + "//" + host &&
    req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() === "application/json";
}
