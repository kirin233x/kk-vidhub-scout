import { Suspense } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SetupPortal } from "../../components/setup-portal";
import { isDemoMode } from "../../lib/demo-mode";
import { readSetupState, setupAccess } from "../../lib/setup-state";
import { isRemoteRequest, SESSION_COOKIE_NAME } from "../../lib/workflow-runtime";

export default function SetupPage() {
  return (
    <Suspense fallback={<main aria-busy="true">正在读取配置…</main>}>
      <SetupPageLoader />
    </Suspense>
  );
}

async function SetupPageLoader() {
  if (isDemoMode()) redirect("/");
  if (isRemoteRequest(await headers())) return <main>请直接访问本机管理地址进行配置。</main>;
  const session = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (await setupAccess(session) === "login") redirect("/login");
  return <SetupPortal initial={await readSetupState()} />;
}
