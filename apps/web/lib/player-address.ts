export interface PlayerAddress {
  embyPort: number;
  embyHost: string;
  localOnly: boolean;
}

export function playerAddress(env: Record<string, string | undefined>): PlayerAddress {
  const bind = env.EMBY_BIND?.trim() || "0.0.0.0";
  const localOnly = /^(?:localhost|127\..+|\[?::1\]?)$/i.test(bind);
  const requested = env.EMBY_HOST?.trim() || bind;
  const host = /^(?:[a-z0-9][a-z0-9.-]*|\[[a-f\d:]+\])$/i.test(requested) ? requested : "";
  const port = Number(env.EMBY_PORT);
  return {
    embyPort: Number.isInteger(port) && port > 0 && port < 65536 ? port : 13016,
    embyHost: localOnly ? "127.0.0.1" : isDeviceHost(host) ? host : "",
    localOnly,
  };
}

function isDeviceHost(host: string): boolean {
  return !!host && !/^(?:localhost|127\..+|0\.0\.0\.0|\[::1?\])$/i.test(host);
}

export function playbackHost(address: PlayerAddress, browserHost: string): string {
  if (address.localOnly || address.embyHost) return address.embyHost;
  return isDeviceHost(browserHost) ? browserHost : "";
}

export function playbackUrl(address: PlayerAddress, origin: string): string {
  let host = address.embyHost;
  if (!host) {
    try {
      host = playbackHost(address, new URL(origin).hostname);
    } catch {
      return "";
    }
  }
  return host ? "http://" + host + ":" + address.embyPort : "";
}
