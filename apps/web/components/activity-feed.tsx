"use client";

import { EraseButton } from "./record-controls";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ChevronDown, ChevronRight, Clock3, Loader2, RotateCcw, TriangleAlert, X } from "lucide-react";
import { showHref } from "@media-track/workflow/scope";
import type {
  ActivityActiveRun,
  ActivityCompletedItem,
  ActivityView,
  RetryRefusalReason,
} from "../lib/activity-view";
// The run kind via the view type, NOT the workflow root barrel: the barrel `export *`s
// ./postgres.js (pg), and a type-only barrel import can drag pg into this client bundle
// (see request-track-button.tsx).
type RunKind = ActivityActiveRun["kind"];
import { activeRunLabel } from "../lib/activity-season-label";
import { isDemoModeClient } from "../lib/demo-mode";
import { demoCompletedItems, demoInProgressActivityItems } from "../lib/demo-session";
import { useDemoAcquisitions, useDemoInProgress } from "../lib/use-demo-session";
import { tmdbImageUrl } from "../lib/tmdb-image-url";

const POLL_MS = 2600;

function useProgress(storageId:string|undefined, detailed:boolean) {
  const [view,setView]=useState<ActivityView>({active:[],recentCompleted:[]});
  const [updated,setUpdated]=useState("");
  const [error,setError]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let alive=true;
    let timer:ReturnType<typeof setTimeout>;
    let pending: AbortController | undefined;
    const poll=async()=>{
      const params=new URLSearchParams();
      if(storageId) params.set("w",storageId);
      if(detailed) params.set("trace","1");
      const request = new AbortController();
      pending = request;
      const timeout = setTimeout(() => request.abort(), 12000);
      try {
        const res=await fetch("/api/activity?"+params,{cache:"no-store",signal:request.signal});
        if (alive && res.status === 401) {
          window.location.replace("/login");
          return;
        }
        if(!res.ok) throw Error();
        const data:ActivityView=await res.json();
        if(alive){setView(data);setUpdated(new Date().toLocaleTimeString());setError(false)}
      } catch { if(alive) setError(true) }
      finally { clearTimeout(timeout) }
      if(alive) timer=setTimeout(() => { void poll(); }, detailed?POLL_MS:5000);
    };
    void poll();
    return ()=>{alive=false;pending?.abort();clearTimeout(timer)};
  },[storageId,detailed,refresh]);
  return {view,updated,error,reload:()=>setRefresh(n=>n+1)};
}

function stage(run:ActivityActiveRun) {
  const stages:Record<string,string>={search:"AI 搜索中",pick:"筛选片源",transfer:"正在转存",verify:"核验文件",organize:"整理文件",mark:"正在入库",finalize:"正在收尾"};
  return run.status==="queued"?"排队中":stages[run.progress?.phase ?? ""] ?? "准备中";
}

export function ProgressLink({storageId}:{storageId?:string|undefined}) {
  const {view,updated,error}=useProgress(storageId,false);
  const run=view.active.find(r=>r.status==="running") ?? view.active[0];
  const last=view.recentCompleted[0];
  const message=error?"暂时无法同步，正在重连":!updated?"正在同步…":view.offline115?"115 已掉线 · 请重新绑定":run?
    stage(run)+" · "+run.title+(view.active.length>1?" 等 "+view.active.length+" 项":""):
    last?"最近 · "+last.title+" · "+completedPillLabel(last.status):"暂无任务 · 查看 AI 搜索与转存记录";
  return <Link className="progress-link" href={storageId?"/activity?w="+encodeURIComponent(storageId):"/activity"}>
    {run && !error?<Loader2 size={16} className="act-spin"/>:<Clock3 size={16}/>}
    <strong>获取进度</strong><span>{message}</span><ChevronRight size={16}/>
  </Link>;
}

function stamp(at:string) {
  return new Date(at).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false});
}

function Trace({view,id,item}:{view:ActivityView;id:string;item?:ActivityCompletedItem}) {
  const trace=view.traces?.find(t=>t.id===id);
  if(!trace) return item?<div className="run-log">{stamp(item.createdAt)}</div>:null;
  const searched=trace.steps.filter(s=>s.tool==="searchResources").map(s=>(s.activity??"").replace(/^正在搜索资源[:：]/,""));
  const extra=trace.keywords.filter(k=>!searched.includes(k));
  const terms=new Set([...extra,...searched,...trace.searches.map(r=>r.keyword)]);
  const attempts=Math.max(trace.transfers,trace.steps.filter(s=>s.phase==="transfer" && s.tool?.startsWith("transfer")).length);
  const elapsed=Math.max(0,Math.floor(((trace.finished?Date.parse(trace.finished):Date.now())-Date.parse(trace.started))/1000));
  const steps=trace.steps.filter(s=>s.activity && s.tool!=="readSkill");
  return <div className="run-log">
    {item?.status==="no_coverage" && <div className="run-warn">{attempts>0?"已找到候选并尝试转存，未确认入库。请检查网盘连接和转存记录。":trace.detailHits?"找到详情页候选，未发起转存。":"未找到匹配片源，未发起转存。"}</div>}
    <div>{stamp(trace.started)} 开始 · {trace.finished?"用时":"已等待"} {Math.floor(elapsed/60)} 分 {elapsed%60} 秒</div>
    <details open={!item}>
      <summary>查看过程 · {terms.size} 个搜索词 · {attempts} 次转存尝试</summary>
      {!!trace.searches.length && <div className="source-rows">{trace.searches.map(r=>
        <div className="source-row" key={JSON.stringify([r.keyword,r.source])}>
          <span><strong>{r.source}</strong> · {r.keyword}</span>
          <span className={r.state==="failed"?"run-warn":""}>{r.state==="searching"?(trace.finished?"未确认":"检索中…"):
            r.state==="failed"?"来源暂不可用":(r.state==="degraded"?"部分来源异常 · ":"")+"115 分享 "+r.shares+" · 磁力 "+r.magnets+" · 片名命中 "+r.matched+" · "+(r.durationMs/1000).toFixed(1)+" 秒"}</span>
        </div>)}</div>}
      {trace.detailHits>0 && !trace.searches.length && <div>网页详情 · AvGood 找到候选</div>}
      {extra.length>0 && <div>补充检索词 · {extra.join("、")}</div>}
      {steps.length ? <ol>{steps.slice().reverse().map((s,i)=><li key={steps.length-i}>
        <time>{new Date(s.at).toLocaleTimeString("zh-CN",{hour12:false})}</time>
        <span>{s.tool==="searchResources"?"AI 搜索 · "+s.activity.replace(/^正在搜索资源[:：]/,""):s.activity}</span>
      </li>)}</ol>:<p>暂无步骤记录</p>}
    </details>
  </div>;
}

export function ActivityFeed({ storageId }: { storageId?: string | undefined }) {
  const {view,updated,error,reload}=useProgress(storageId,true);
  const running = view.active.filter((run) => run.status === "running");
  const queued = view.active
    .filter((run) => run.status === "queued")
    .sort((a, b) => (a.queuePosition ?? 0) - (b.queuePosition ?? 0));
  const completed = view.recentCompleted;
  // Demo: acquisitions are client-only (no DB run) → surface this session's
  // acquired titles as completed items, and in-progress playbacks as live 获取中
  // rows, so the activity page reflects them like production.
  const demoAcq = useDemoAcquisitions();
  const isDemo = isDemoModeClient();
  const demoDone = isDemo ? demoCompletedItems(demoAcq) : [];
  const demoActive = demoInProgressActivityItems(useDemoInProgress());
  const allCompleted = [...demoDone, ...completed];

  return (
    <div className="activity">
      <div className="run-sync"><span role="status">{error?"同步失败，正在重连"+(updated?" · 上次更新 "+updated:""):updated?"自动刷新 · "+updated+" 更新":"正在同步任务…"}</span><button type="button" onClick={reload}>立即刷新</button></div>
      {view.offline115 && <Link className="run-warn" href="/settings">115 已掉线，转存和播放可能失败。到设置重新绑定原账号 →</Link>}
      {updated && <>
      <section className="act-section">
        <div className="act-section-head act-section-head-static">获取中 · {running.length+demoActive.length}</div>
        {running.length === 0 && demoActive.length === 0 ? (
          <p className="act-empty">当前没有正在处理的任务。</p>
        ) : (
          <>
            {demoActive.map((item) => (
              <DemoRunningRow item={item} key={item.id} />
            ))}
            {running.map((run) => (
              <article key={run.runId}><RunningRow run={run} storageId={storageId} /><Trace view={view} id={run.runId}/></article>
            ))}
          </>
        )}
      </section>

      <CollapsibleSection title="排队中" count={queued.length} defaultOpen>
        {queued.length === 0 ? (
          <p className="act-empty">没有排队的任务。</p>
        ) : (
          queued.map((run) => <QueuedRow run={run} key={run.runId} />)
        )}
      </CollapsibleSection>

      {allCompleted.length>0&&<div className="record-actions"><span>已结束的任务</span><EraseButton kind="activity" storage={storageId} onDone={reload}/></div>}
      <CollapsibleSection title="最近结果" count={allCompleted.length} defaultOpen>
        {allCompleted.length === 0 ? (
          <p className="act-empty">还没有获取记录。</p>
        ) : (
          allCompleted.map((item) => <article key={item.workflowRunId}><CompletedRow item={item} reload={reload}/><Trace view={view} id={item.workflowRunId} item={item}/></article>)
        )}
      </CollapsibleSection>
      </>}
    </div>
  );
}

function poster(posterPath: string | null, title: string, tone: string) {
  const src = tmdbImageUrl(posterPath, "w342");
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="act-poster" src={src} alt="" loading="lazy" />
  ) : (
    <span className={`act-poster act-poster-fallback tone-${tone}`}>{title.slice(0, 2)}</span>
  );
}

/** 「第 1/2 季」, or 「换源」 for a replace run (title-level). */
function seasonLabel(run: ActivityActiveRun): string {
  return activeRunLabel({ ...run, seasonNumbers: run.seasonNumbers ?? [] });
}

function RunningRow({ run, storageId }: { run: ActivityActiveRun; storageId?: string | undefined }) {
  const percent = Math.max(3, Math.min(100, run.progress?.percent ?? 3));
  const headline =
    run.progress?.needed && run.progress.needed > 0
      ? `已确认 ${run.progress.obtained ?? 0} / ${run.progress.needed} 集`
      : null;
  return (
    <Link className="act-row act-row-active" href={showHref(run.tmdbId, "library", storageId, run.type)}>
      {poster(run.posterPath, run.title, "info")}
      <div className="act-row-body">
        <div className="act-row-head">
          <strong>{run.title}</strong><span className="act-pill">{stage(run)}</span>
          {seasonLabel(run) ? <span className="act-sub">{seasonLabel(run)}</span> : null}
          {headline ? <span className="act-frac">{headline}</span> : null}
        </div>
        <div className="act-bar">
          <div className="act-bar-fill" style={{ width: `${percent}%` }} />
        </div>
        <div className="act-ticker-row">
          <Loader2 size={14} className="act-spin" aria-hidden />
          <Ticker text={run.progress?.activity ?? "正在准备…"} />
        </div>
      </div>
    </Link>
  );
}

function Ticker({ text }: { text: string }) {
  // Two absolutely-stacked lines: the outgoing slides up & out, the incoming slides
  // up into place. On collapse we keep ONLY the incoming — its key is stable, so
  // React preserves the element (no remount) and it's already at rest (translateY
  // 0 = the is-in end state) → seamless, no "jump in from the top" flash.
  const idRef = useRef(0);
  const [lines, setLines] = useState<{ id: number; text: string }[]>([{ id: 0, text }]);
  const prev = useRef(text);

  useEffect(() => {
    if (text === prev.current) {
      return;
    }
    prev.current = text;
    idRef.current += 1;
    const id = idRef.current;
    setLines((current) => {
      const outgoing = current[current.length - 1];
      return outgoing ? [outgoing, { id, text }] : [{ id, text }];
    });
    const timer = setTimeout(() => setLines([{ id, text }]), 380);
    return () => clearTimeout(timer);
  }, [text]);

  return (
    <div className="act-ticker" aria-live="polite">
      {lines.map((line, index) => (
        <div
          key={line.id}
          className={`act-ticker-line${lines.length > 1 ? (index === 0 ? " is-out" : " is-in") : ""}`}
        >
          {line.text}
        </div>
      ))}
    </div>
  );
}

type DemoActivityItem = ReturnType<typeof demoInProgressActivityItems>[number];

/** Demo-only 获取中 row: clock-driven progress, no DB run (not a link). Mirrors
 *  RunningRow's poster + progress bar + step layout. */
function DemoRunningRow({ item }: { item: DemoActivityItem }) {
  const percent = Math.max(3, Math.min(100, item.progress));
  return (
    <div className="act-row act-row-active">
      {poster(item.posterPath, item.title, "info")}
      <div className="act-row-body">
        <div className="act-row-head">
          <strong>{item.title}</strong>
        </div>
        <div className="act-bar">
          <div className="act-bar-fill" style={{ width: `${percent}%` }} />
        </div>
        <div className="act-ticker-row">
          <Loader2 size={14} className="act-spin" aria-hidden />
          <Ticker text={item.step} />
        </div>
      </div>
    </div>
  );
}

function QueuedRow({ run }: { run: ActivityActiveRun }) {
  return (
    <div className="act-row act-row-queued">
      {poster(run.posterPath, run.title, "muted")}
      <div className="act-row-body act-row-inline">
        <strong>{run.title}</strong>
        {seasonLabel(run) ? <span className="act-sub">{seasonLabel(run)}</span> : null}
        <span className="act-pill">
          <Clock3 size={12} aria-hidden />第 {run.queuePosition} 位{run.missingCount > 0 ? ` · 缺 ${run.missingCount} 集` : ""}
        </span>
        <CancelButton runId={run.runId} title={run.title} kind={run.kind} />
      </div>
    </div>
  );
}

function completedPillLabel(status: ActivityCompletedItem["status"]): string {
  switch (status) {
    case "no_coverage":
      return "未入库";
    case "partial":
      return "部分入库";
    case "failed":
      return "获取失败";
    case "retrying":
      return "重试中…";
    case "replaced":
      return "已换源";
    default:
      return "已入库";
  }
}

function CompletedRow({ item,reload }: { item: ActivityCompletedItem; reload:()=>void }) {
  const ok =
    item.status === "complete" || item.status === "acquired" || item.status === "airing" || item.status === "replaced";
  const failed = item.status === "failed" || item.status==="no_coverage";
  return (
    <div className="act-row act-row-done">
      {poster(item.posterPath, item.title, ok ? "success" : "warn")}
      <div className="act-row-body act-row-inline">
        <strong>{item.title}</strong>
        {item.seasonLabel ? <span className="act-sub">{item.seasonLabel}</span> : null}
        <span className={`act-pill ${ok ? "tone-success" : "tone-warn"}`}>
          {ok ? <CheckCircle2 size={12} aria-hidden /> : <TriangleAlert size={12} aria-hidden />}
          {completedPillLabel(item.status)}
        </span>
        {item.sizeText ? <span className="act-sub">{item.sizeText}</span> : null}
        {failed ? <RetryButton runId={item.workflowRunId} title={item.title} /> : null}
        <EraseButton ids={[item.workflowRunId]} kind="activity" title={item.title} onDone={reload}/>
      </div>
    </div>
  );
}

function RetryButton({ runId, title }: { runId: string; title: string }) {
  const [busy, setBusy] = useState(false);

  const retry = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/activity/retry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      const result = (await res.json()) as {
        status?: string;
        reason?: RetryRefusalReason;
      };
      if (result.status !== "retried") {
        // Distinguish the two refusal causes. "可能已在处理" is wrong — and
        // misleading — for a patrol run: patrols are not queue-claimable, so they
        // can never be retried this way; the user should re-trigger a patrol.
        window.alert(
          result.reason === "kind_not_retriable"
            ? `「${title}」是巡检任务，不能单独重试。请在设置里触发一次巡检，或等待下一次自动巡检。`
            : `「${title}」无法重试（可能已在处理）。`,
        );
      }
      // The next poll reconciles: the run re-appears in 排队中/获取中.
    } catch {
      window.alert("重试失败，请稍后再试。");
    } finally {
      // Always release the spinner — a "not_retriable" (or any non-error) response
      // must not leave the button stuck busy until a full page refresh.
      setBusy(false);
    }
  };

  if (busy) {
    return (
      <span className="act-cancel act-cancel-busy">
        <Loader2 size={14} className="act-spin" aria-hidden />
      </span>
    );
  }
  return (
    <button type="button" className="act-retry" aria-label={`重试获取 ${title}`} onClick={retry}>
      <RotateCcw size={13} aria-hidden /> 重试
    </button>
  );
}

/** What the cancel control says. A queued acquisition takes its title out of the
 *  library with it; a replace run only drops this attempt — the library stays, and the
 *  swap waits for the next patrol (a patrol-queued replace run may carry only 待换
 *  episodes and no message, so the note speaks of the swap). */
export function cancelCopy(kind: RunKind): { action: string; confirm: string; note: string | null } {
  return kind === "replace_request"
    ? { action: "取消这次换源", confirm: "取消这次换源", note: "等下次巡检再换" }
    : { action: "取消获取", confirm: "取消并移出", note: null };
}

function CancelButton({ runId, title, kind }: { runId: string; title: string; kind: RunKind }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const copy = cancelCopy(kind);

  const cancel = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/activity/cancel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId }),
      });
      const result = (await res.json()) as { status?: string };
      if (result.status !== "cancelled") {
        window.alert(`「${title}」已开始处理，无法取消。`);
      }
    } catch {
      window.alert("取消失败，请重试。");
    }
    // The next poll reconciles the list (removed if cancelled, or shown running).
  };

  if (busy) {
    return <span className="act-cancel act-cancel-busy"><Loader2 size={14} className="act-spin" aria-hidden /></span>;
  }
  if (confirming) {
    return (
      <span className="act-confirm">
        {copy.note ? <span className="act-confirm-note">{copy.note}</span> : null}
        <span className="act-confirm-buttons">
          <button type="button" className="act-confirm-yes" onClick={cancel}>{copy.confirm}</button>
          <button type="button" className="act-confirm-no" onClick={() => setConfirming(false)}>留着</button>
        </span>
      </span>
    );
  }
  return (
    <button type="button" className="act-cancel" aria-label={`${copy.action} ${title}`} onClick={() => setConfirming(true)}>
      <X size={15} aria-hidden />
    </button>
  );
}

function CollapsibleSection({
  title,
  count,
  note,
  defaultOpen,
  children,
}: {
  title: string;
  count: number;
  note?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen ?? true);
  return (
    <section className="act-section">
      <button type="button" className="act-section-head" onClick={() => setOpen((value) => !value)}>
        {open ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
        {title} · {count}
        {note ? <span className="act-section-note">{note}</span> : null}
      </button>
      {open ? <div className="act-rows">{children}</div> : null}
    </section>
  );
}
