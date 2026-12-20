import { playerAddress } from "./player-address";
import {
  DEFAULT_ACCOUNT_ID,
  isVirtualEmbyEnabled,
  normalizeLlmBaseUrl,
  type ConnectedStorage,
} from "@media-track/workflow";
import {
  getAccountScopedSettings,
  getLlmConfig,
  getWorkflowRepository,
  resolveSessionAccountId,
} from "./workflow-runtime";

export const SETUP_STATUS_KEY = "setup_portal_completed";
export const DEFAULT_MODEL = "deepseek-flash";
export const DEFAULT_BASE_URL = "https://api.deepseek.com/v1";

export function modelEndpoint(raw: string): string | null {
  const value = normalizeLlmBaseUrl(raw);
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        url.search || url.hash || value.length > 1024) return null;
    return normalizeLlmBaseUrl(url.href);
  } catch {
    return null;
  }
}

export function driveStatus(drives: ConnectedStorage[]) {
  const candidates = drives.filter((d) => d.provider === "pan115");
  const active = candidates.filter((d) => {
    const cookie = (d.payload as { cookie?: unknown } | null)?.cookie;
    return d.status === "active" && typeof cookie === "string" && cookie.trim();
  });
  if (active.some((d) => d.moviesCid && d.tvCid)) return "ready";
  if (active.length) return "directories";
  return candidates.length ? "reauthorize" : "missing";
}

export async function setupAccess(cookie?: string) {
  const owner = await getWorkflowRepository().getAccountById(DEFAULT_ACCOUNT_ID);
  if (!owner?.passwordHash) return "new";
  return cookie && await resolveSessionAccountId(cookie) === DEFAULT_ACCOUNT_ID ? "owner" : "login";
}

export async function readSetupState() {
  const repo = getWorkflowRepository();
  const [owner, llm, embyEnabled, drives, status] = await Promise.all([
    repo.getAccountById(DEFAULT_ACCOUNT_ID),
    getLlmConfig(getAccountScopedSettings(DEFAULT_ACCOUNT_ID, repo)),
    isVirtualEmbyEnabled(repo),
    repo.listConnectedStorages(DEFAULT_ACCOUNT_ID),
    repo.getSetting(SETUP_STATUS_KEY),
  ]);
  const passwordSet = Boolean(owner?.passwordHash);
  const endpoint = modelEndpoint(llm.baseURL ?? DEFAULT_BASE_URL);
  const modelId = llm.modelId ?? DEFAULT_MODEL;
  const hasLlmKey = Boolean(llm.apiKey && endpoint);
  const drive = driveStatus(drives);
  const hasDrive = drive === "ready";
  const configured = passwordSet && hasLlmKey && embyEnabled && Boolean(llm.modelId && llm.baseURL);
  return {
    initialized: configured && hasDrive,
    configured,
    skipped: status === "skipped",
    passwordSet,
    username: passwordSet ? (owner?.username ?? "") : "",
    hasLlmKey,
    llmBaseUrl: endpoint ?? DEFAULT_BASE_URL,
    llmModelId: modelId,
    embyEnabled,
    hasDrive,
    drive,
    ...playerAddress(process.env),
  };
}

export type InitialSetupState = Awaited<ReturnType<typeof readSetupState>>;
