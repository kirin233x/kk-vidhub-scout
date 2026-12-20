import { isManagementRequest } from "../../../../lib/management-origin";
import {connection,type NextRequest} from "next/server";
import {isDemoMode} from "../../../../lib/demo-mode";
import {getCurrentAccountId,getWorkflowRepository,scanUploadsIfDue} from "../../../../lib/workflow-runtime";
import {getVirtualEmbyCatalogCache} from "../../../../lib/virtual-emby-proxy";
import {LibraryError,libraryCatalog,describeEntry,manageEntry} from "../../../../lib/library-management";

const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});
export async function POST(req:NextRequest){
  await connection();
  if(isDemoMode() || !isManagementRequest(req) ||
    Number(req.headers.get("content-length"))>2048)return reply({message:"请从巡影媒体库操作。"},403);
  const body=await req.json().catch(()=>null);
  if(!body || !["list","remove","preview","trash","restore","scan"].includes(body.action) ||
    Object.keys(body).some(k=>!["action","key","token","confirm"].includes(k)))return reply({message:"无效的操作。"},400);
  const owner=await getCurrentAccountId(),repo=getWorkflowRepository();
  if(!(await repo.getAccountById(owner))?.isOwner)return reply({message:"仅限管理员。"},403);
  try{
    if(body.action==="list"){
      const {entries,index}=await libraryCatalog(repo,owner);
      return reply({items:entries.map(describeEntry),scan:{at:index.at,skipped:index.skipped,storage:index.storage}});
    }
    if(body.action==="scan"){
      const result=await scanUploadsIfDue(true);
      if(!result)return reply({message:"当前没有可用的 115 网盘，请先检查设置。"},409);
      return reply(result,result.ok?200:409);
    }
    if(typeof body.key!=="string"||!/^[0-9a-f]{64}$/.test(body.key))return reply({message:"请选择有效资源。"},400);
    const result=await manageEntry(repo,owner,body);
    if(body.action!=="preview")getVirtualEmbyCatalogCache().invalidate(owner);
    return reply(result);
  }catch(e){
    const message=e instanceof LibraryError?e.message:
      /(?:AUTH|990001|LOGIN|登录)/i.test(e instanceof Error?e.message:"")?"115 登录已过期，请在设置中重新授权。":
      "未能完成核对，请刷新并检查网盘连接和目录。";
    return reply({message},409);
  }
}
