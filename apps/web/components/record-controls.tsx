"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2, History } from "lucide-react";
import { useRouter } from "../lib/use-router";
import { isDemoModeClient } from "../lib/demo-mode";

const kinds={
  notice:{name:"通知",note:"只清理通知。获取进度、媒体库和网盘文件会保留。"},
  activity:{name:"获取记录",note:"移除已结束的获取记录和检索过程，同步更新 VidHub 的获取进度。正在执行的任务、通知和媒体文件会保留。"},
  playback:{name:"观看记录",note:"同步清除本账号在 Emby 上的续播进度和已看标记。文件会保留，客户端本地记录需在设备上管理。"},
};

export function EraseButton({kind,ids,title,storage,onDone}:{
  kind:keyof typeof kinds;
  ids?:string[];
  title?:string;
  storage?:string|null|undefined;
  onDone?:()=>void;
}){
  const router=useRouter(),dialog=useRef<HTMLDialogElement>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const before=useRef(0);
  if(isDemoModeClient())return null;
  const copy=kinds[kind],label=(ids?"删除":"清空")+copy.name;
  const submit=async()=>{
    if(busy)return;
    setBusy(true);setError("");
    try{
      const response=await fetch("/api/records",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({kind,storage,before:before.current,...(ids?{ids}:{all:true,confirm:"clear-"+kind})})});
      const data=await response.json();
      if(!response.ok)throw Error(data.message||"操作未完成");
      dialog.current?.close();
      if(onDone)onDone();else router.refresh();
      if(kind==="notice")window.dispatchEvent(new Event("scout-inbox-changed"));
    }catch(e){setError(e instanceof Error?e.message:"请稍后重试。")}finally{setBusy(false)}
  };
  return <>
    <button type="button" className={ids?"erase-one":"erase-all"} aria-label={label+(title?" · "+title:"")}
      title={label} onClick={()=>{setError("");before.current=Date.now();dialog.current?.showModal()}}>
      <Trash2 size={15} aria-hidden/>{!ids&&label}
    </button>
    <dialog className="scout-confirm" ref={dialog} aria-label={label} onCancel={e=>{if(busy)e.preventDefault()}}>
      <h2>{label}？</h2>
      <p>{title || (kind==="playback"?"本账号的全部观看记录":(storage?"当前网盘":"全部网盘")+"的"+copy.name)}</p>
      <p className="record-hint">{copy.note}</p>
      {error&&<p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" disabled={busy} onClick={()=>dialog.current?.close()}>取消</button>
        <button type="button" disabled={busy} className="confirm-erase" onClick={submit}>{busy?"处理中…":"确认"+(ids?"删除":"清空")}</button>
      </div>
    </dialog>
  </>;
}

type Watched={id:string;title:string;at:string;type:string;season:number;episode:number;played:boolean;minutes:number};
export function WatchHistory(){
  const [items,setItems]=useState<Watched[]|null>(null),[error,setError]=useState(false);
  const [version,bump]=useState(0);
  const refresh=()=>bump(n=>n+1);
  useEffect(()=>{
    const c=new AbortController();
    fetch("/api/records",{cache:"no-store",signal:c.signal}).then(async r=>{
      if(!r.ok)throw Error();
      const data=await r.json();
      if(!c.signal.aborted){setItems(data.items);setError(false)}
    }).catch(()=>{if(!c.signal.aborted)setError(true)});
    return ()=>c.abort();
  },[version]);
  return <section className="watch-history">
    <div className="record-actions"><span>本账号 · {items?.length??"…"} 条</span>
      <button type="button" className="refresh-records" onClick={refresh}>刷新</button>
      {!!items?.length&&<EraseButton kind="playback" onDone={refresh}/>}
    </div>
    {error?<p role="alert">暂时无法读取，请刷新重试。</p>:!items?<p>正在读取播放进度…</p>:!items.length?
      <div className="quiet-state"><History size={24}/>还没有观看记录</div>:items.map(p=>{
        const label=p.title+(p.type==="movie"?"":" · 第 "+p.season+" 季 第 "+p.episode+" 集");
        return <article className="watch-row" key={p.id}>
          <div><strong>{label}</strong><span>{new Date(p.at).toLocaleString("zh-CN")} · {p.played?"已看完":"看到第 "+p.minutes+" 分钟"}</span></div>
          <EraseButton kind="playback" ids={[p.id]} title={label} onDone={refresh}/>
        </article>
      })}
  </section>;
}
