import Link from "next/link";
import { WatchHistory } from "../../components/record-controls";
import { Suspense } from "react";
import { AppSidebar } from "../../components/app-sidebar";
import { ActivityFeed } from "../../components/activity-feed";
import { GitHubNameplate } from "../../components/github-nameplate";
import { resolveGlobalWorkspace } from "../../lib/workflow-runtime";

// `searchParams` (the active drive `?w`) is a dynamic input + a DB read. Reading it
// inside a Suspense boundary lets the static app shell prerender instead of the
// whole route blocking on it (cacheComponents "blocking-route"). Mirrors page.tsx.
export default function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ w?: string; view?:string }>;
}) {
  return (
    <Suspense fallback={<ActivityShell />}>
      <ActivitySurface searchParams={searchParams} />
    </Suspense>
  );
}

function ActivityShell() {
  return (
    <div className="app-shell">
      <AppSidebar active="activity" />
      <main className="main product-main" aria-busy="true" />
    </div>
  );
}

async function ActivitySurface({ searchParams }: { searchParams: Promise<{ w?: string; view?:string }> }) {
  const { w,view } = await searchParams;
  const watching=view==="playback";
  const drive=w?"&w="+encodeURIComponent(w):"";
  const workspace = await resolveGlobalWorkspace(w);
  return (
    <div className="app-shell">
      <AppSidebar active="activity" basePath={workspace.basePath} activeStorageId={workspace.activeStorageId} />
      <main className="main product-main">
        <div className="section-heading library-heading">
          <div>
            <h1>{watching?"观看记录":"获取进度"}</h1>
            <p>{watching?"显示本账号在所有媒体库中的 Emby 播放进度。":"在巡影点「获取」或在 VidHub 请求播放未入库的影片后，可在这里跟踪 AI 搜索、转存和入库。仅搜索片名不会启动任务。"}</p>
          </div>
        </div>
        <nav className="record-tabs" aria-label="任务与播放">
          <Link href={"/activity?view=tasks"+drive} aria-current={!watching?"page":undefined}>获取进度</Link>
          <Link href={"/activity?view=playback"+drive} aria-current={watching?"page":undefined}>观看记录</Link>
        </nav>
        {watching?<WatchHistory/>:<ActivityFeed key={workspace.activeStorageId ?? "all"} storageId={workspace.activeStorageId} />}
        <GitHubNameplate />
      </main>
    </div>
  );
}
