import { connection, NextResponse, type NextRequest } from "next/server";
import {
  DEFAULT_ACCOUNT_ID,
  sanitizeLlmApiKey,
  setVirtualEmbyEnabled,
} from "@media-track/workflow";
import { isDemoMode } from "../../../lib/demo-mode";
import { isManagementRequest } from "../../../lib/management-origin";
import {
  modelEndpoint,
  readSetupState,
  setupAccess,
  SETUP_STATUS_KEY,
} from "../../../lib/setup-state";
import {
  ensureStorageDirectories,
  getWorkflowRepository,
  isCookieSecure,
  LLM_API_KEY_SETTING_KEY,
  LLM_BASE_URL_SETTING_KEY,
  LLM_MODEL_ID_SETTING_KEY,
  registerAccount,
  SESSION_COOKIE_NAME,
} from "../../../lib/workflow-runtime";

const reply = (data: object, status = 200) => NextResponse.json(data, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});
const fail = (error: string, status = 400) => reply({ error }, status);

async function authorize(request: NextRequest) {
  await connection();
  if (isDemoMode() || !isManagementRequest(request, request.method !== "GET")) {
    return fail("请从本机或可信局域网的管理页面操作。", 403);
  }
  const access = await setupAccess(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  return access === "login" ? fail("请先使用管理员密码登录。", 401) : access;
}

export async function GET(request: NextRequest) {
  const access = await authorize(request);
  if (typeof access !== "string") return access;
  const state = await readSetupState();
  if (access === "new" && state.passwordSet) return fail("请重新登录。", 401);
  return reply(state);
}

export async function POST(request: NextRequest) {
  const access = await authorize(request);
  if (typeof access !== "string") return access;
  if (Number(request.headers.get("content-length")) > 16384) return fail("配置内容过长。", 413);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("无效的请求参数。");

  const repo = getWorkflowRepository();
  const current = await readSetupState();
  if (access === "new" && current.passwordSet) return fail("管理员已创建，请重新登录。", 401);
  if (body.skip === true || body.finish === true) {
    if (!current.configured) return fail("请先完成账号和模型配置。", 409);
    if (body.skip === true && !current.hasDrive) {
      await repo.setSetting(SETUP_STATUS_KEY, "skipped");
      return reply({ ok: true, ...current, skipped: true });
    }
    if (current.drive === "directories") {
      const drives = await repo.listConnectedStorages(DEFAULT_ACCOUNT_ID);
      const drive = drives.find((d) => d.provider === "pan115" && d.status === "active" && (!d.moviesCid || !d.tvCid));
      if (drive) await ensureStorageDirectories(DEFAULT_ACCOUNT_ID, drive.id);
    }
    const state = await readSetupState();
    if (!state.initialized) {
      const reason = state.drive === "directories" ? "已授权，但电影或剧集目录尚未建好。请检查网盘权限并重试。"
        : state.drive === "reauthorize" ? "115 登录失效，请重新扫码。" : "尚未连接 115，请先扫码授权。";
      return reply({ ...state, error: reason }, 409);
    }
    await repo.setSetting(SETUP_STATUS_KEY, "1");
    return reply({ ok: true, ...state, skipped: false });
  }

  const field = (name: string) => typeof body[name] === "string" ? body[name] : "";
  const username = field("username").trim();
  const password = field("password");
  if (!current.passwordSet) {
    if (username.length < 2 || username.length > 32) return fail("Emby 用户名需为 2–32 位。");
    if (password.length < 6 || password.length > 256 || !password.trim()) return fail("密码需为 6–256 位，不能全为空格。");
  } else if (password || (username && username !== current.username)) {
    return fail("账号已创建，如需改密请进入设置。");
  }

  const apiKey = sanitizeLlmApiKey(field("deepseekApiKey"));
  const baseUrl = modelEndpoint(field("llmBaseUrl").trim() || current.llmBaseUrl);
  const modelId = field("llmModelId").trim() || current.llmModelId;
  if (!baseUrl) return fail("请输入 HTTP 或 HTTPS 接口地址，地址中不能包含账号、密码或查询参数。");
  if (apiKey.length > 4096 || modelId.length > 256) return fail("密钥或模型名过长。");
  if (!apiKey && !current.hasLlmKey) return fail("请填写模型 API Key。");
  if (!apiKey && baseUrl !== current.llmBaseUrl) return fail("更换接口地址时，请填写新接口的 API Key。");

  let signedCookie: string | undefined;
  if (!current.passwordSet) {
    const registered = await registerAccount(username, password, true);
    if (!registered.ok) return fail(registered.error);
    signedCookie = registered.signedCookie;
  }

  await repo.setSetting(SETUP_STATUS_KEY, "pending");
  if (apiKey) await repo.setAccountSetting(DEFAULT_ACCOUNT_ID, LLM_API_KEY_SETTING_KEY, apiKey);
  await repo.setAccountSetting(DEFAULT_ACCOUNT_ID, LLM_BASE_URL_SETTING_KEY, baseUrl);
  await repo.setAccountSetting(DEFAULT_ACCOUNT_ID, LLM_MODEL_ID_SETTING_KEY, modelId);
  await setVirtualEmbyEnabled(repo, true);

  const state = await readSetupState();
  if (state.initialized) await repo.setSetting(SETUP_STATUS_KEY, "1");
  const response = reply({ ok: true, ...state });
  if (signedCookie) {
    response.cookies.set(SESSION_COOKIE_NAME, signedCookie, {
      httpOnly: true, sameSite: "lax", secure: isCookieSecure(request), path: "/", maxAge: 30 * 86400,
    });
  }
  return response;
}
