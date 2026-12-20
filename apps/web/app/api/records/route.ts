import { connection, type NextRequest } from "next/server";
import {isDemoMode} from "../../../lib/demo-mode";
import {getCurrentAccountId,getWorkflowRepository} from "../../../lib/workflow-runtime";
import {getVirtualEmbyCatalogCache} from "../../../lib/virtual-emby-proxy";

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function GET(){
  await connection();
  const account=await getCurrentAccountId();
  const repo=getWorkflowRepository();
  const [rows,states]=await Promise.all([
    repo.listPlaybackProgress?.(account)??[],repo.listTrackedSeasonStates({accountId:account,connectedStorageId:null}),
  ]);
  const names=new Map(states.map(s=>[s.title.type+":"+s.title.tmdbId,s.title.title]));
  return reply({items:rows.map(p=>({
    id:[p.mediaType,p.tmdbId,p.seasonNumber,p.episodeNumber,p.lastPlayedAt].join(":"),
    title:names.get(p.mediaType+":"+p.tmdbId)??("TMDB "+p.tmdbId),tmdbId:p.tmdbId,type:p.mediaType,
    season:p.seasonNumber,episode:p.episodeNumber,played:p.played,at:p.lastPlayedAt,
    minutes:Math.floor(p.positionTicks/600000000),
  }))});
}

export async function POST(req:NextRequest) {
  await connection();
  if(isDemoMode() || !req.headers.get("host") || req.headers.get("origin")!==req.nextUrl.protocol+"//"+req.headers.get("host") ||
    req.headers.get("content-type")!=="application/json" || Number(req.headers.get("content-length"))>32768)
    return reply({message:"请从巡影页面操作。"},403);
  const body=await req.json().catch(()=>null);
  if(!body || !["notice","activity","playback"].includes(body.kind))return reply({message:"未知记录类型。"},400);
  const ids=body.all===true?null:body.ids;
  if(ids!==null && (!Array.isArray(ids)||ids.length===0||ids.length>100||
    !ids.every((id:unknown)=>typeof id==="string"&&id.length>0&&id.length<=256)))return reply({message:"未选择有效记录。"},400);
  if(ids===null && (body.all!==true||body.confirm!=="clear-"+body.kind))return reply({message:"请确认清空。"},400);
  const accountId=await getCurrentAccountId(),repo=getWorkflowRepository();
  const storage=body.storage??null;
  if(storage!==null && (typeof storage!=="string"||body.kind==="playback"||
    !(await repo.listConnectedStorages(accountId)).some(s=>s.id===storage)))return reply({message:"无效的网盘。"},404);
  if(!repo.eraseRecords)return reply({message:"当前数据库不支持记录管理。"},409);
  const before=new Date(Math.min(Date.now(),Number(body.before)||Date.now())).toISOString();
  const removed=await repo.eraseRecords({kind:body.kind,accountId,storage,ids,before});
  if(body.kind==="playback")getVirtualEmbyCatalogCache().invalidate(accountId);
  return reply({removed});
}
