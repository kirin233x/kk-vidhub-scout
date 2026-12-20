"use strict";

const http = require("node:http");

const LISTEN_HOST = process.env.LISTEN_HOST || "0.0.0.0";
const LISTEN_PORT = Number(process.env.PORT || 13016);
const UPSTREAM_HOST = process.env.UPSTREAM_HOST || "web";
const UPSTREAM_PORT = Number(process.env.UPSTREAM_PORT || 3000);

function route(url) {
  const pos = url.indexOf("?");
  const path = pos < 0 ? url : url.slice(0, pos);
  const query = pos < 0 ? "" : url.slice(pos);
  if (
    !/^\/(?:(?:emby|mediabrowser|jellyfin)\/){0,3}(?:items|sessions|users|genres|studios|persons|system|shows|videos|library|displaypreferences|search|branding|movies)(?:\/|$)/i.test(
      path,
    )
  ) {
    return null;
  }
  if (/[\\#]|%(?:2e|2f|5c|25|00|3f|23)|\/\.{1,2}(?:\/|$)|\/\//i.test(path)) {
    return null;
  }
  return "/emby" + path.replace(/^(?:\/(?:emby|mediabrowser|jellyfin)){1,3}\//i, "/") + query;
}

const server = http.createServer((req, res) => {
  if (req.url === "/healthz" && (req.method === "GET" || req.method === "HEAD")) {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("ok");
    return;
  }

  const targetPath = route(req.url || "/");
  if (!targetPath || !["GET", "POST", "HEAD", "OPTIONS", "DELETE"].includes(req.method || "")) {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Forbidden" }));
    return;
  }

  const headers = { ...req.headers, connection: "close" };
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase();
    if (
      lower.startsWith("x-forwarded") ||
      lower.startsWith("x-middleware") ||
      lower.startsWith("x-next") ||
      ["cookie", "forwarded", "upgrade", "proxy-authorization"].includes(lower)
    ) {
      delete headers[key];
    }
  }

  const upstream = http.request(
    {
      host: UPSTREAM_HOST,
      port: UPSTREAM_PORT,
      path: targetPath,
      method: req.method,
      headers,
    },
    (upstreamRes) => {
      const resHeaders = { ...upstreamRes.headers };
      delete resHeaders["set-cookie"];
      res.writeHead(upstreamRes.statusCode || 502, resHeaders);
      upstreamRes.on("error", () => res.destroy());
      upstreamRes.pipe(res);
    },
  );

  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Upstream unavailable" }));
    } else {
      res.end();
    }
  });

  // Close an in-flight stream when the player seeks or leaves playback.
  res.once("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  req.pipe(upstream);
});

server.listen(LISTEN_PORT, LISTEN_HOST, () => {
  console.log(`[emby-proxy] listening on ${LISTEN_HOST}:${LISTEN_PORT} -> ${UPSTREAM_HOST}:${UPSTREAM_PORT}`);
});
