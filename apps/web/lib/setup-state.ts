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
  LLM_API_KEY_SETTING_KEY,
  LLM_BASE_URL_SETTING_KEY,
  LLM_MODEL_ID_SETTING_KEY,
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

// Only a pristine installation may accept credentials. Older installations
// can have a real library and model without a password or a wizard marker.
// Losing a drive or clearing a password must not reopen completed setup.
export async function setupLifecycle() {
  const repo = getWorkflowRepository();
  const [owner, status, drives] = await Promise.all([
    repo.getAccountById(DEFAULT_ACCOUNT_ID),
    repo.getSetting(SETUP_STATUS_KEY),
    repo.listConnectedStorages(DEFAULT_ACCOUNT_ID),
  ]);
  const passwordSet = Boolean(owner?.passwordHash);
  const ready = driveStatus(drives) === "ready";
  const pending = status === "pending" && passwordSet;
  let fresh = status === null && !passwordSet && !drives.length;
  if (fresh) {
    const settings = getAccountScopedSettings(DEFAULT_ACCOUNT_ID, repo);
    const saved = await Promise.all([
      settings.getSetting(LLM_API_KEY_SETTING_KEY),
      settings.getSetting(LLM_BASE_URL_SETTING_KEY),
      settings.getSetting(LLM_MODEL_ID_SETTING_KEY),
      isVirtualEmbyEnabled(repo),
    ]);
    fresh = !saved.some(Boolean);
  }
  return { fresh, pending, ready, passwordSet };
}

export async function setupAccess(cookie?: string) {
  const { fresh, pending, ready, passwordSet } = await setupLifecycle();
  if (fresh) return "new";
  if ((passwordSet || process.env.SCOUT_REQUIRE_LOGIN === "1") &&
      (!cookie || await resolveSessionAccountId(cookie) !== DEFAULT_ACCOUNT_ID)) return "login";
  if (!pending) return "closed";
  return ready ? "finish" : "drive";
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
