"use client";

import {useEffect,useRef,useState} from "react";
import {FolderCog,History,RefreshCw,Trash2} from "lucide-react";
import Link from "next/link";
import {useRouter} from "../lib/use-router";
import {isDemoModeClient} from "../lib/demo-mode";
import type {describeEntry} from "../lib/library-management";

type Item=ReturnType<typeof describeEntry>;
type List={items:Item[];scan:{at?:string;skipped?:number;storage?:string}};
type Manifest={token:string;path:string;files:Array<{name:string;bytes:number}>};
type Selection={item:Item;action:"restore"|"trash"|"remove"};
const actions={remove:"移出媒体库",restore:"恢复到媒体库",trash:"删除 115 文件"};
function label(item:Item){
  return item.title+(item.year?" ("+item.year+")":"")+(item.type==="movie"?"":item.episode?" · "+item.episode:" · 第 "+item.season+" 季");
}
function size(bytes:number){
  return bytes>=1073741824?(bytes/1073741824).toFixed(2)+" GB":(bytes/1048576).toFixed(1)+" MB";
}
async function request<T>(body:object):Promise<T>{
  const response=await fetch("/api/library/manage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(data?.message||"暂时无法访问媒体库，请重试。");
  return data;
}

export function LibraryManager({storage,initialOpen}:{storage?:string|undefined;initialOpen:boolean}){
  const router=useRouter(),dialog=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(initialOpen),[list,setList]=useState<List>(),[query,setQuery]=useState("");
  const [selection,select]=useState<Selection>(),[manifest,setManifest]=useState<Manifest>();
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const [busy,setBusy]=useState<"list"|"scan"|"preview"|"change"|null>(null);
  const [version,bump]=useState(0);
  const refresh=()=>bump(v=>v+1);
  useEffect(()=>{
    if(!open||isDemoModeClient())return;
    let ignore=false;
    setBusy("list");
    request<List>({action:"list"}).then(data=>{if(!ignore)setList(data)})
      .catch(e=>{if(!ignore)setMessage(e.message)})
      .finally(()=>{if(!ignore)setBusy(null)});
    return ()=>{ignore=true};
  },[open,version,storage]);
  if(isDemoModeClient())return null;
  const scan=async()=>{
    setBusy("scan");setMessage("");
    try{setMessage((await request<{message:string}>({action:"scan"})).message);refresh()}
    catch(e){setMessage(e instanceof Error?e.message:"扫描未完成。")}finally{setBusy(null)}
  };
  const show=async(item:Item,action:Selection["action"])=>{
    select({item,action});setError("");setManifest(undefined);setMessage("");
    dialog.current?.showModal();
    if(action==="trash"){
      setBusy("preview");
      try{setManifest(await request<Manifest>({action:"preview",key:item.key}))}
      catch(e){setError(e instanceof Error?e.message:"核对失败。")}finally{setBusy(null)}
    }
  };
  const submit=async()=>{
    if(!selection||busy)return;
    const {item,action}=selection;
    setBusy("change");setError("");
    try{
      const result=await request<{message:string}>({action,key:item.key,token:manifest?.token,confirm:action});
      dialog.current?.close();setMessage(label(item)+" · "+result.message);
      refresh();router.refresh();window.dispatchEvent(new Event("scout-inbox-changed"));
    }catch(e){setError(e instanceof Error?e.message:"操作未完成。");setManifest(undefined)}
    finally{setBusy(null)}
  };
  const items=list?.items.filter(i=>(!storage||storage===i.storage)&&label(i).toLowerCase().includes(query.toLowerCase().trim()));
  const scanInfo=list?.scan;
  return <section className="library-manager" aria-label="媒体库管理">
    <div className="record-actions">
      <button type="button" className="refresh-records" aria-expanded={open} onClick={()=>{setOpen(!open);setBusy(null);setMessage("")}}>
        <FolderCog size={16}/>{open?"收起管理":"管理资源"}
      </button>
      {!storage && <a className="refresh-records" href="/save115">手动转存到 115</a>}
      <Link className="refresh-records" href="/activity?view=playback"><History size={15}/>观看记录</Link>
      {open&&<button className="refresh-records" type="button" disabled={!!busy} onClick={()=>{setMessage("");refresh()}}>
        <RefreshCw size={14}/>刷新列表
      </button>}
    </div>
    {open&&<div className="management-panel">
      <div className="record-actions">
        <span>本次显示 {items?.length??"…"} 条</span>
        <input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="按片名筛选" aria-label="筛选资源"/>
      </div>
      {(!storage||scanInfo?.storage===storage)&&<div className="manage-scan">
        <div>手动存入 115 的「影视库 / 电影」或「影视库 / 电视剧」约每 10 分钟扫描一次。
          {scanInfo?.at&&<span>上次扫描 {new Date(scanInfo.at).toLocaleString("zh-CN")} · 未匹配 {scanInfo.skipped??0} 个</span>}
        </div>
        <button className="refresh-records" type="button" disabled={!!busy} onClick={scan}>{busy==="scan"?"扫描中…":"立即扫描"}</button>
      </div>}
      {message&&<p role="status">{message}</p>}
      {busy==="list"&&!items&&<p>正在读取资源…</p>}
      {items?.length===0&&<p>{query?"没有匹配的资源。":"当前媒体库没有可管理的资源。"}</p>}
      <div className="management-list">
        {items?.map(i=><article className="watch-row" key={i.key}>
          <div><strong>{label(i)}</strong>
            <span>{i.drive} · {i.manual?"手动入库":"自动获取"} · {i.hidden?"已移出":i.count?i.count+" 个视频":"暂无视频"}</span></div>
          <div className="record-actions">
            <button className="refresh-records" type="button" disabled={!!busy} onClick={()=>show(i,i.hidden?"restore":"remove")}>
              {i.hidden?actions.restore:actions.remove}
            </button>
            {i.canDelete&&<button className="erase-all" type="button" disabled={!!busy} onClick={()=>show(i,"trash")}>
              <Trash2 size={14}/>{actions.trash}
            </button>}
          </div>
        </article>)}
      </div>
    </div>}
    <dialog className="scout-confirm" ref={dialog} aria-label="确认资源操作" onCancel={e=>{if(busy)e.preventDefault()}}>
      {selection&&<>
        <h2>{actions[selection.action]}？</h2>
        <p>{label(selection.item)} · {selection.item.drive}</p>
        {selection.action==="trash"?(busy==="preview"?<p>正在核对 115 目录和文件…</p>:manifest&&<>
          <p className="record-hint">{manifest.path}</p>
          <ul className="file-preview">{manifest.files.map((f,i)=><li key={i}>{f.name} · {size(f.bytes)}</li>)}</ul>
          <p>将删除以上 {manifest.files.length} 个视频，共 {size(manifest.files.reduce((s,f)=>s+f.bytes,0))}，并移出媒体库。其他文件、目录和回收站会保留。</p>
        </>):<p>{selection.action==="restore"?"重新在 VidHub 的已入库列表中显示。":"保留网盘文件，刷新后从 VidHub 的已入库列表移除。"}</p>}
        {!selection.item.manual&&<p className="record-hint">同时停止本条目的追踪，清除对应的任务和通知。</p>}
        {selection.item.manual&&selection.action==="remove"&&<p className="record-hint">后续扫描会跳过此条目，可在这里恢复。</p>}
        {error&&<p role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" disabled={!!busy} onClick={()=>dialog.current?.close()}>取消</button>
          <button type="button" className={selection.action==="restore"?"":"confirm-erase"}
            disabled={!!busy||(selection.action==="trash"&&!manifest)} onClick={submit}>
            {busy==="change"?"处理中…":selection.action==="trash"?"确认删除 "+(manifest?.files.length??"")+" 个视频":selection.action==="remove"?"确认移除":"确认恢复"}
          </button>
        </div>
      </>}
    </dialog>
  </section>;
}
