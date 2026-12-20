import { createHash } from "node:crypto";
import { Pan115CookieClient, type ConnectedStorage, type Pan115Item, type TrackedSeasonState, type WorkflowRepository } from "@media-track/workflow";

export class LibraryError extends Error {}
const UPLOADS = "emby_upload_index_v1";
const HIDDEN = "emby_hidden_uploads_v1";
const fingerprint = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const validId = (s: string) => /^[1-9]\d{0,22}$/.test(s);
const changed = "资源有变化，请刷新列表并重新确认。";

type Entry = {
  state: TrackedSeasonState;
  drive: ConnectedStorage;
  root: string;
  ids: string[];
  manual: boolean;
  hidden: boolean;
  key: string;
};
type Cloud = Pick<Pan115CookieClient, "getDirectoryInfo" | "listItems" | "deleteItems">;
type Video = {id:string; name:string; bytes:number; dir:string};
type Index = {storage?:string;roots?:{movie:string;tv:string};states?:TrackedSeasonState[];skipped?:number;at?:string};
export async function libraryCatalog(repo:WorkflowRepository, owner:string) {
  const [drives,tracked,raw,hiddenRaw]=await Promise.all([
    repo.listConnectedStorages(owner),
    repo.listTrackedSeasonStates({accountId:owner,connectedStorageId:null}),
    repo.getAccountSetting(owner,UPLOADS), repo.getAccountSetting(owner,HIDDEN),
  ]);
  const index:Index=JSON.parse(raw||"{}"),hidden=new Set<string>(JSON.parse(hiddenRaw||"[]"));
  const copies=await repo.listEpisodeCopiesForSeasons?.([...new Set(tracked.map(s=>s.season.id))])??[];
  const uploaded=(index.states??[]).filter(s=>s.connectedStorageId===index.storage&&s.season.id.startsWith("upload:"));
  const entries:Entry[]=[];
  for(const state of [...tracked,...uploaded]){
    const drive=drives.find(d=>d.id===state.connectedStorageId && d.accountId===owner);
    if(!drive || state.accountId!==owner)continue;
    const {season,title}=state;
    const manual=season.id.startsWith("upload:");
    const root=manual ? index.roots?.[title.type==="movie"?"movie":"tv"]
      : title.type==="movie"?drive.moviesCid:title.type==="anime"?drive.animeCid:drive.tvCid;
    const ids=new Set<string>();
    for(const ep of state.episodes){
      if(!ep.obtained)continue;
      const copy=copies.find(c=>c.trackedSeasonId===season.id && c.storageId===drive.id && c.episodeCode===ep.episodeCode);
      if(copy?.fileStatus==="missing_on_drive")continue;
      for(const id of copy?.fileIds??ep.verifiedFileIds)if(id)ids.add(String(id));
    }
    const fileIds=[...ids].sort();
    const key=fingerprint([owner,drive.id,season.id,season.storageDirectoryId,title.type,title.tmdbId,season.seasonNumber,fileIds]);
    entries.push({key,state,drive,manual,root:root||"",ids:fileIds,hidden:manual&&hidden.has(season.id)});
  }
  return {entries, index};
}

// Only this safe projection may be sent to a browser. A drive contains credentials.
export function describeEntry(entry:Entry) {
  const {state,drive,ids,manual,hidden,key}=entry;
  return {
    key,title:state.title.title,year:state.title.year,type:state.title.type,season:state.season.seasonNumber,
    episode:manual?state.episodes[0]?.episodeCode:null,storage:drive.id,drive:drive.label|| (drive.provider==="pan115"?"115 网盘":drive.provider),
    count:ids.length,manual,hidden,canDelete:drive.provider==="pan115"&&drive.status==="active"&&!!ids.length&&!!entry.root,
  };
}

function cloudFor(drive:ConnectedStorage):Cloud {
  const cookie=(drive.payload as {cookie?:string}|null)?.cookie;
  if(!cookie || drive.provider!=="pan115" || drive.status!=="active")throw new LibraryError("请先在设置中重新授权原 115 账号。");
  return new Pan115CookieClient({cookie});
}

function fileId(item:Pan115Item) {
  return String(item.fid??item.file_id??item.id??"");
}

async function readManifest(entry:Entry, all:Entry[], client:Cloud) {
  const {root,state,ids,drive}=entry,dir=String(state.season.storageDirectoryId??"");
  if(!validId(root)||!validId(dir)||!ids.length||!ids.every(validId)||drive.provider!=="pan115"||drive.status!=="active")
    throw new LibraryError("未找到可安全删除的 115 视频，请先核对入库目录。");
  const wanted=new Set(ids);
  if(all.some(e=>e.key!==entry.key && e.drive.id===drive.id && e.ids.some(id=>wanted.has(id))))
    throw new LibraryError("其他条目也在使用这些文件，暂时只能移出媒体库。");
  const info=await client.getDirectoryInfo({directoryId:dir});
  if(!info?.state||!info.path.some(p=>String(p.cid)===root)||String(info.path.at(-1)?.cid)!==dir)
    throw new LibraryError("目录已移动或不在指定影视库内，未删除文件。");
  const videos:Video[]=[],visited=new Set<string>();
  const walk=async(directoryId:string, prefix:string, depth:number):Promise<void>=>{
    if(!validId(directoryId)||visited.has(directoryId)||depth>12||visited.size>=150)throw new LibraryError("无法完整核对目录结构。");
    visited.add(directoryId);
    const folders=[];
    for(const item of await client.listItems({directoryId})){
      const name=String(item.n??item.name??"");
      if(item.isDirectory??(String(item.fc)==="0"||(!item.fid&&!item.file_id&&item.cid!=null))){
        folders.push({id:String(item.cid??item.id),name});
        continue;
      }
      const id=fileId(item),bytes=Number(item.s??item.size);
      if(!wanted.has(id))continue;
      if(!Number.isSafeInteger(bytes)||bytes<=0||!name.match(/\.(mp4|mkv|avi|mov|m4v|ts|webm|flv|wmv|mpg|mpeg|m2ts)$/i))
        throw new LibraryError("索引中存在无法核实的视频，已停止操作。");
      videos.push({id,name:prefix+name,bytes,dir:directoryId});
      wanted.delete(id);
    }
    for(const folder of folders){
      if(!wanted.size)break;
      await walk(folder.id,prefix+folder.name+"/",depth+1);
    }
  };
  await walk(dir,"",0);
  if(wanted.size)throw new LibraryError("部分已入库文件找不到了，请核对网盘。仍可单独移出媒体库。");
  videos.sort((a,b)=>a.id.localeCompare(b.id));
  const path=info.path.map(p=>p.name).filter(Boolean).join("/");
  return {token:fingerprint([entry.key,root,path,videos]),path,videos};
}

async function moveToTrash(client:Cloud,manifest:Awaited<ReturnType<typeof readManifest>>,token:unknown){
  if(!token||manifest.token!==token)throw new LibraryError(changed);
  const fileIds=manifest.videos.map(f=>f.id);
  try{
    const response=await client.deleteItems({fileIds});
    if(!response.ok)throw new Error();
    const deleted=new Set(fileIds);
    for(const directoryId of new Set(manifest.videos.map(f=>f.dir))){
      if((await client.listItems({directoryId})).some(item=>deleted.has(fileId(item))))throw new Error();
    }
  }catch{
    throw new LibraryError("115 未确认全部删除，已保留媒体库条目。请核对原目录及回收站后再操作。");
  }
}

async function setHidden(repo:WorkflowRepository,owner:string,id:string,hide:boolean) {
  for(let i=0;i<5;i++){
    const old=await repo.getAccountSetting(owner,HIDDEN);
    const hidden=new Set<string>(JSON.parse(old||"[]"));
    if(hidden.has(id)===hide)return;
    if(hide)hidden.add(id);else hidden.delete(id);
    if(await repo.compareAndSetAccountSetting(owner,HIDDEN,old,JSON.stringify([...hidden])))return;
  }
  throw new LibraryError("索引正在更新，请刷新后再试。");
}

export async function manageEntry(repo:WorkflowRepository,owner:string,
  input:{action:string;key:string;token?:string;confirm?:string},getCloud:(drive:ConnectedStorage)=>Cloud=cloudFor) {
  const {entries}=await libraryCatalog(repo,owner);
  const entry=entries.find(e=>e.key===input.key);
  if(!entry)throw new LibraryError(changed);
  const {drive,manual,state}=entry;
  const {action}=input;
  if(action==="preview"){
    const m=await readManifest(entry,entries,getCloud(drive));
    return {path:m.path,token:m.token,files:m.videos.map(({name,bytes})=>({name,bytes}))};
  }
  if(!["remove","restore","trash"].includes(action)||input.confirm!==action || (action==="trash"&&!input.token))
    throw new LibraryError("请先确认操作。");
  if(action==="restore" && (!manual||!entry.hidden))throw new LibraryError(changed);
  const confirm=async()=>{
    const now=(await libraryCatalog(repo,owner)).entries;
    const current=now.find(e=>e.key===input.key);
    if(!current||current.hidden!==entry.hidden)throw new LibraryError(changed);
    if(action==="trash"){
      const client=getCloud(current.drive);
      await moveToTrash(client,await readManifest(current,now,client),input.token);
    }
  };
  if(manual){
    await confirm();
    await setHidden(repo,owner,state.season.id,action!=="restore");
    if(action==="trash"){
      // Remove this one deleted file from the manual index, retaining concurrent additions.
      for(let i=0;i<5;i++){
        const raw=await repo.getAccountSetting(owner,UPLOADS);
        if(!raw)break;
        const index:Index=JSON.parse(raw);
        if(!index.states?.some(s=>s.season.id===state.season.id))break;
        index.states=index.states.filter(s=>s.season.id!==state.season.id);
        if(await repo.compareAndSetAccountSetting(owner,UPLOADS,raw,JSON.stringify(index)))break;
      }
    }
  }else{
    if(!repo.removeManagedSeason)throw new LibraryError("此数据库无法安全移除资源。");
    const result=await repo.removeManagedSeason(state.title.tmdbId,{accountId:owner,connectedStorageId:drive.id},
      state.title.type==="movie"?"movie":"tv",state.season.seasonNumber,{seasonId:state.season.id,confirm});
    if(result.status==="in_flight")throw new LibraryError("正在获取或排队，请等任务结束再操作。");
    if(result.status!=="untracked")throw new LibraryError(changed);
  }
  return {message:action==="restore"?"已恢复到媒体库。":action==="trash"?"已从 115 原目录和媒体库移除。":"已移出媒体库，网盘文件已保留。"};
}
