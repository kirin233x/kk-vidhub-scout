import { isManagementRequest } from "../../lib/management-origin";
import { connection, NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { Pan115CookieClient,parsePan115ShareUrl } from "@media-track/workflow";
import {getCurrentAccountId,getWorkflowRepository,getAccountScopedSettings,getWorkerResourceProvider,queueForVerifiedEmbyOwner} from "../../lib/workflow-runtime";
import {getTmdbSearchProvider} from "../../lib/agent-api/acquire";
import {assertNotDemoFromEnv} from "../../lib/demo-mode";
import {page} from "./screen";

const headers={"Cache-Control":"no-store","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer"};
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers});
export async function GET(req:NextRequest){
  await connection();
  if(!isManagementRequest(req,false))return reply({},403);
  return new Response(page,{headers:{...headers,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}

const normal=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu,"");
function parseLink(value:string,password:string){
  const magnet=value.replace(/&amp;/gi,"&").match(/^magnet:\?xt=urn:btih:([a-f0-9]{40})(?:&.*)?$/i);
  if(magnet)return {hash:magnet[1]!.toLowerCase()};
  const share=parsePan115ShareUrl(value);
  if(!share)return null;
  const code=share.receiveCode||password;
  if(!/^[a-z0-9]{0,12}$/i.test(code))return null;
  return {shareCode:share.shareCode,receiveCode:code};
}

export async function POST(req:NextRequest){
  await connection();
  if(!isManagementRequest(req)||Number(req.headers.get("content-length"))>8192)
    return reply({},403);
  try{
    assertNotDemoFromEnv(process.env);
    const repo=getWorkflowRepository(),owner=await getCurrentAccountId();
    if(!(await repo.getAccountById(owner))?.isOwner)return reply({},403);
    const drive=(await repo.listConnectedStorages(owner)).find(s=>s.provider==="pan115"&&s.status==="active");
    if(!drive)return reply({message:"115 未连接或需要重新登录。"},409);
    const data=await req.json();
    const q=String(data.q??"").trim(),tv=data.type==="tv",season=Number(data.season??1);
    const scope={accountId:owner,connectedStorageId:drive.id};
    const cookie=(drive.payload as {cookie?:string}).cookie;
    if(!cookie)return reply({message:"115 未连接，请在巡影设置中重新绑定原账号。"},409);
    const client=new Pan115CookieClient({cookie});
    if(data.action==="health"){
      if(!drive.moviesCid || !drive.tvCid) return reply({message:"115 影视目录仍在准备中。"},409);
      const movie=await client.getDirectoryInfo({directoryId:drive.moviesCid});
      const tv=await client.getDirectoryInfo({directoryId:drive.tvCid});
      if(!movie?.state||!tv?.state)return reply({message:"无法确认 115 影视目录，请在设置检查绑定。"},409);
      return reply({connected:true,via:"巡影",movies:movie.path.map(d=>d.name).join("/"),tv:tv.path.map(d=>d.name).join("/")});
    }
    if(data.action==="tasks"){
      const tasks=await client.listOfflineTasks();
      return reply({tasks:tasks.map(({name,status,statusText,percentDone})=>({name,status,statusText,percentDone}))});
    }
    if(data.action==="inbox"){
      // Compatibility for non-library pushes. All network operations with
      // credentials go to 115 through the existing storage adapter.
      if(!q||q.length>4096||/[\x00-\x1f]/.test(q))return reply({message:"链接格式不正确。"},400);
      const link=parseLink(q,String(data.password??"").trim());
      const direct=/^ed2k:\/\/\|file\|[^|]+\|[0-9]+\|[0-9a-f]{32}\|/i.test(q) ||
        (/^https?:\/\/[^\s]+$/i.test(q) && !/(?:115\.com|115cdn\.com|anxia\.com)\/s\//i.test(q));
      if(!link&&!direct)return reply({message:"不支持的链接，请核对 115 分享或离线链接。"},400);
      let directoryId=String(data.cid??"").trim();
      if(!directoryId){
        const inbox=(await client.listItems({directoryId:"0"})).find(item=>
          (item.n??item.name)==="最近接收" && !item.fid && !item.file_id);
        directoryId=String(inbox?.cid??inbox?.id??"");
      }
      if(!/^\d{1,20}$/.test(directoryId))return reply({message:"请指定已存在的目录。"},400);
      const destination=await client.getDirectoryInfo({directoryId});
      if(!destination?.state)return reply({message:"目标目录无效，未提交。"},409);
      const result=link?.shareCode?await client.receiveShare({directoryId,shareCode:link.shareCode,receiveCode:link.receiveCode??""})
        :await client.addOfflineTask({directoryId,url:link?.hash?"magnet:?xt=urn:btih:"+link.hash:q});
      if(!result.ok||result.alreadyTransferred)return reply({message:result.alreadyTransferred?"任务已存在，请检查原任务。":"115 未接受该任务。"},409);
      return reply({message:"115 已接受，请核对目标目录。",directory:destination.path.map(d=>d.name).join("/")});
    }
    const index=JSON.parse(await repo.getAccountSetting(owner,"emby_upload_index_v1")||"{}");
    if(data.action==="status"){
      const row=await repo.getWorkflowRunSnapshot(String(data.id),scope);
      if(!row)return reply({message:"任务不存在或已过期。"},404);
      const run=row.workflowRun;
      const messages={queued:"排队中",running:"正在检索与验证",succeeded:"任务完成",failed:"获取失败，请查看巡影活动",no_coverage:"本次未确认入库，请查看获取进度",partial:"部分完成",reserved:"等待上映"};
      return reply({message:messages[run.status],title:row.title.title,activity:run.progress?.activity,finishedAt:run.finishedAt,pending:["queued","running"].includes(run.status),status:run.status});
    }
    if(data.action==="queue"){
      const id=Number(data.id);
      if(!Number.isSafeInteger(id)||id<=0||!Number.isInteger(season)||season<1||season>999)return reply({},400);
      const hidden=new Set(JSON.parse(await repo.getAccountSetting(owner,"emby_hidden_uploads_v1")||"[]"));
      const imported=index.storage===drive.id&&index.states?.some((s:any)=>s.accountId===owner&&s.title.tmdbId===id&&s.title.type==="movie"&&!hidden.has(s.season.id));
      if(!tv&&imported)return reply({message:"手动上传的文件已入库，无需重复转存。"});
      const result=await queueForVerifiedEmbyOwner(owner,tv?"tmdb_tv_"+id+"_s"+season:"tmdb_movie_"+id,drive.id);
      if(result.status==="unsupported")return reply({message:result.message},422);
      return reply({message:result.status==="already_tracked"?"已经加入媒体库或追踪列表。":"已提交巡影，正在等待匹配片源。",run:result.workflowRunId});
    }
    if(data.action==="search"||data.action==="sources"){
      if(q.length<1||q.length>100||/^(magnet:|https?:|ed2k:)|115(?:cdn)?\.com\/s\//i.test(q))return reply({message:"请输入片名，或切换到链接转存。"},400);
      if(data.action==="search"){
        const rows=await (await getTmdbSearchProvider(owner)).searchCatalog(q,process.env.EMBY_EXPANDED_SEARCH!=="0");
        return reply({items:rows.sort((a,b)=>Number(normal(b.title)===normal(q))-Number(normal(a.title)===normal(q)))
          .map(m=>({id:m.tmdbId,title:m.title,originalTitle:m.originalTitle,year:m.year,type:m.mediaType}))});
      }
      const provider=await getWorkerResourceProvider(getAccountScopedSettings(owner),"pan115",owner);
      const snapshot=await provider.search({keyword:q,workflowRunId:"preview_"+randomUUID()});
      const items=snapshot.candidates.flatMap(c=>{
        const url=String(c.providerPayload.url??""),password=String(c.providerPayload.password??"");
        const link=parseLink(url,password);
        if(!link||!normal(c.title).includes(normal(q)))return [];
        return [{title:c.title.slice(0,165),url,password,kind:link.hash?"磁力离线":"115 分享",source:c.source.slice(0,45)}];
      }).sort((a,b)=>Number(a.kind==="磁力离线")-Number(b.kind==="磁力离线"));
      return reply({items,health:snapshot.sourceHealth?.status});
    }
    if(index.storage!==drive.id||!index.roots)return reply({message:"115 手动入库目录未就绪。"},409);
    if(data.action==="check"){
      if(!/^[a-f0-9-]{36}$/.test(data.id))return reply({},400);
      const job=JSON.parse(await repo.getAccountSetting(owner,"save115:"+data.id)||"null");
      if(!job||job.storage!==drive.id)return reply({message:"未找到这项任务。"},404);
      const files=await client.listItems({directoryId:job.dir});
      const task=job.hash?(await client.listOfflineTasks()).find(t=>t.infoHash.toLowerCase()===job.hash):null;
      if(task&&[-1,5].includes(task.status))return reply({message:"115 离线失败，请尝试其他来源。"});
      if(task&&task.percentDone<100)return reply({pending:true,message:"115 离线进度 "+task.percentDone+"%"});
      if(files.length)return reply({message:"已在目标目录看到 "+files.length+" 项。VidHub 入库仍需匹配片名。"});
      return reply({pending:true,message:"115 已收到请求，尚未确认文件落盘。"});
    }
    if(data.action!=="link")return reply({},400);
    const link=parseLink(q,String(data.password||"").trim());
    const title=String(data.title??"").trim();
    if(!link||!title||title.length>90||/[\\/:*?"<>|\x00-\x1f]/.test(title)||title.startsWith("."))return reply({message:"请填写合法目录名和 115 分享链接或 40 位 BTIH 磁力链接。"},400);
    const parentId=tv?index.roots.tv:index.roots.movie;
    if(!/^[1-9]\d*$/.test(parentId))return reply({},409);
    const siblings=await client.listItems({directoryId:parentId});
    if(siblings.some(f=>(f.n??f.name)===title))return reply({message:"已有同名目录或文件，已阻止重复提交。请核对网盘或更换目录名。"},409);
    const dir=await client.createFolder({parentId,name:title});
    if(!/^[1-9]\d*$/.test(dir))return reply({message:"未能确认新目录。"},409);
    const result=link.hash?await client.addOfflineTask({url:"magnet:?xt=urn:btih:"+link.hash,directoryId:dir}):
      await client.receiveShare({shareCode:link.shareCode!,receiveCode:link.receiveCode!,directoryId:dir});
    if(!result.ok||result.alreadyTransferred)return reply({message:result.alreadyTransferred?"任务已存在，请在 115 检查原任务。":"115 未接受任务，请检查分享有效期、提取码及离线额度。"},409);
    const id=randomUUID();
    await repo.setAccountSetting(owner,"save115:"+id,JSON.stringify({storage:drive.id,dir,hash:link.hash}));
    return reply({message:"115 已接受，正在核对目标文件夹。",job:id});
  }catch(e){
    if(e instanceof Error && (e.name==="Pan115AuthError" || e.message.startsWith("PAN115_AUTH_FAILED")))
      return reply({message:"115 授权已失效，请在巡影设置中重新绑定原账号。"},409);
    return reply({message:"请求未能确认，请先检查获取进度和 115 目标目录，避免重复提交。"},502);
  }
}
