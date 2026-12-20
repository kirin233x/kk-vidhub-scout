import type {ResourceProvider,WebSearchHit,ResourceCandidate,SearchReceipt} from "@media-track/workflow";
import {createHash} from "node:crypto";

const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\s\p{P}]/gu,"");
const matches=(name:string,q:string)=>norm(q).length>=2&&norm(name).includes(norm(q));
async function mapLimited<T,R>(items:T[],max:number,fetchOne:(x:T)=>Promise<R>):Promise<R[]> {
  const found:R[]=[];
  let next=0;
  await Promise.all(Array.from({length:Math.min(max,items.length)},async()=>{
    while(next<items.length){const i=next++;found[i]=await fetchOne(items[i]!)}
  }));
  return found;
}

type Hit={title:string;type:"115"|"magnet";url:string;password:string;source:string};

function magnetLabelBefore(text:string,index:number):string {
  if(index<3||text.slice(index-2,index)!=="](")return "";
  const lineStart=text.lastIndexOf("\n",index-2)+1;
  const line=text.slice(lineStart,index-2);
  let depth=0,open=-1;
  for(let i=line.length-1;i>=0;i--){
    const ch=line[i];
    if(ch==="]")depth++;
    else if(ch==="["){
      if(depth===0){open=i;break}
      depth--;
    }
  }
  if(open<0)return "";
  return line.slice(open+1).replace(/\\([.\[\]()*_])/g,"$1").trim();
}

const VIDEO_HINT_RE=/(?:\.(?:mkv|mp4|avi|mov|webm|ts)$|2160p|1080p|720p|480p|4k|blu-?ray|web-?dl|webrip|hdrip|bdrip|dvdrip|remux|hd\d{3,4}p|x26[45]|h\.?26[45]|hevc)/i;

// Never pass web prose or arbitrary URLs to the transfer executor.
export async function verifyLinks(q:string,hits:WebSearchHit[],request=fetch){
  const shares=new Map<string,string>(),result:Hit[]=[];
  const seenMagnets=new Set<string>();
  for(const hit of hits){
    const text=(hit.url+"\n"+hit.snippet.slice(0,10000)).replace(/&amp;/gi,"&");
    for(const m of text.matchAll(/https?:\/\/(?:www\.)?(?:115\.com|115cdn\.com|anxia\.com)\/s\/([a-z0-9]{4,32})\b(?:\?password=([a-z0-9]{4,12})\b)?/gi)){
      const near=text.slice(m.index!+m[0].length,m.index!+m[0].length+45);
      const code=m[2]??near.match(/^[\s，,。;；]*(?:提取码|访问码|密码)[:：\s]*([a-z0-9]{4,12})\b/i)?.[1]??"";
      if(code||!shares.has(m[1]!))shares.set(m[1]!,code);
    }
    for(const m of text.matchAll(/magnet:\?xt=urn:btih:([a-f0-9]{40})\b[^\s<>"')\]）]*/gi)){
      const hash=m[1]!.toLowerCase();
      if(seenMagnets.has(hash))continue;
      const dn=new URLSearchParams(m[0].slice(8)).get("dn")?.trim()??"";
      const title=dn||magnetLabelBefore(text,m.index!);
      if(!matches(title,q)||title.length>220||/[\x00-\x1f]|https?:|magnet:/i.test(title)||!VIDEO_HINT_RE.test(title))continue;
      seenMagnets.add(hash);
      result.push({title,url:"magnet:?xt=urn:btih:"+hash,type:"magnet",password:"",source:"网页磁力"});
    }
  }
  const validated=await mapLimited([...shares],3,async ([share,password]):Promise<Hit|undefined>=>{
    try{
      const params=new URLSearchParams({share_code:share,receive_code:password,offset:"0",limit:"20"});
      const res=await request("https://webapi.115.com/share/snap?"+params,{redirect:"error",signal:AbortSignal.timeout(2400),cache:"no-store"});
      if(!res.ok)return;
      const data=await res.json(),rows=data?.data?.list;
      if(!data.state||!Array.isArray(rows)||!rows.length)return;
      const names=rows.map((r:{n?:string;name?:string})=>String(r.n??r.name??""));
      // The executor receives whole shares, so skip mixed bundles.
      if(!names.every(s=>matches(s,q)&&s.length<=220&&!/[\x00-\x1f]/.test(s))||Number(data.data.count??rows.length)>rows.length)return;
      return {title:names[0]!,url:"https://115.com/s/"+share,type:"115",password,source:"115 分享快照"};
    }catch{/* Ignore expired or unverifiable shares. */}
  });
  for(const hit of validated)if(hit)result.push(hit);
  return result;
}

// The title and magnet can be separate fields. Only accept one unambiguous
// title/year/name/hash combination from a fixed origin. Never send drive auth.
async function publicListing(path:string,request:typeof fetch) {
  const res=await request("https://avgood.com"+path,{
    credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4500),
  });
  if(!res.ok||!res.body)return "";
  const reader=res.body.getReader(),decoder=new TextDecoder();
  let text="",bytes=0;
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.length;
      if(bytes>512000)return "";
      text+=decoder.decode(value,{stream:true});
    }
    return text+decoder.decode();
  }finally{await reader.cancel()}
}

export async function detailListings(q:string,request:typeof fetch=fetch):Promise<Hit[]> {
  if(norm(q).length<2||q.length>90||/[\r\n]/.test(q))return [];
  const html=await publicListing("/c/s/?q="+encodeURIComponent(q),request);
  const paths=new Set<string>();
  for(const m of html.matchAll(/<a\s+href="(\/c\/\d{1,12}\.html)"[^>]*>([\s\S]{1,650}?)<\/a>/gi)){
    const label=m[2]!.replace(/<[^>]*>/g,"").trim();
    if(matches(label,q)&&/\((?:19|20)\d{2}\)/.test(label))paths.add(m[1]!);
  }
  const hits=await mapLimited([...paths],3,async path=>{
    const page=await publicListing(path,request).catch(()=>"");
    const title=page.match(/<title>\s*([^<]{1,160}?)\s*\(((?:19|20)\d{2})\)/i);
    if(!title||norm(title[1]!)!==norm(q))return [];
    const names=[...page.matchAll(/【种子名称】[:：]\s*([^<>\r\n]{1,210}?)\.torrent/gi)];
    const hashes=new Set([...page.matchAll(/magnet:\?xt=urn:btih:([a-f0-9]{40})\b/gi)].map(m=>m[1]!.toLowerCase()));
    const name=names[0]?.[1]?.trim();
    if(names.length!==1||hashes.size!==1||!name||!matches(name,q)||!name.match(/\b(?:19|20)\d{2}\b/g)?.includes(title[2]!)
      ||!/(?:720p|1080p|2160p|blu-?ray|web-?dl)/i.test(name)||/[\x00-\x1f]|https?:|magnet:/i.test(name))return [];
    return [{title:name,url:"magnet:?xt=urn:btih:"+[...hashes][0],type:"magnet" as const,password:"",source:"网页详情 · AvGood"}];
  });
  return hits.flat();
}

type Report = (run:string,receipt:SearchReceipt)=>Promise<void>;
type Evidence = Pick<Hit,"title"> & {type:string};

// Report actual provider work, including the first automatic search that
// happens before the AI tool loop. No URLs, access codes or tool arguments.
export function observedSource(name:string,base:ResourceProvider,report:Report):ResourceProvider {
  return {search(input){
    return observed(input.workflowRunId,input.keyword,name,report,()=>base.search(input),snapshot=>snapshot.candidates,
      snapshot=>snapshot.sourceHealth?.status);
  }};
}

async function observed<T>(run:string|undefined,keyword:string,source:string,report:Report|undefined,
  search:()=>Promise<T>,evidence:(result:T)=>Evidence[],health?:(result:T)=>string|undefined){
  if(!run||!report||run.startsWith("preview_")||keyword.length>100||/https?:|magnet:|[\r\n]/i.test(keyword))return search();
  const clock=Date.now();
  async function write(state:SearchReceipt["state"],items:Evidence[]=[]){
    const row:SearchReceipt={keyword,source,at:new Date(clock).toISOString(),state,
      shares:items.filter(i=>i.type==="115").length,magnets:items.filter(i=>i.type==="magnet").length,
      matched:items.filter(i=>matches(i.title,keyword)).length,durationMs:Date.now()-clock};
    try{await report!(run!,row)}catch{console.warn("[auto115] progress write failed")}
  }
  const started=write("searching");
  try{
    const result=await search();
    const status=health?.(result);
    await started;
    await write(!status||status==="healthy"?"done":status==="degraded"?"degraded":"failed",evidence(result));
    return result;
  }catch(error){await started;await write("failed");throw error}
}

export function automatic115(base:ResourceProvider,lookup:(q:string)=>Promise<WebSearchHit[]>,
  details?:(q:string)=>Promise<Hit[]>,report?:Report):ResourceProvider{
  const runs=new Map<string,Map<string,Promise<Hit[]>>>();
  return {async search(input){
    const q=input.keyword.trim(),run=input.workflowRunId;
    if(!run||norm(q).length<2||q.length>90||/https?:|magnet:|[\r\n]/i.test(q))return base.search(input);
    let terms=runs.get(run);
    if(!terms){
      if(runs.size>=32)runs.delete(runs.keys().next().value!);
      terms=new Map();runs.set(run,terms);
    }
    let supplement=terms.get(norm(q));
    if(!supplement){
      const web=observed(run,q,"网页分享与磁力",report,async()=>verifyLinks(q,await lookup(q)),x=>x);
      const extra=details?observed(run,q,"AvGood 详情",report,()=>details(q),x=>x):Promise.resolve([]);
      supplement=Promise.allSettled([web,extra]).then(results=>{
        const hits=results.flatMap(r=>r.status==="fulfilled"?r.value:[]);
        if(results.some(r=>r.status==="rejected"))terms!.delete(norm(q));
        return hits;
      });
      terms.set(norm(q),supplement);
    }
    const [primary,more]=await Promise.all([base.search(input).catch(error=>({error})),supplement]);
    if("error" in primary&&!more.length)throw primary.error;
    const snapshot="error" in primary?{id:run,provider:"auto115",keyword:q,createdAt:new Date().toISOString(),candidates:[]}:primary;
    const candidates:ResourceCandidate[]=[...snapshot.candidates];
    for(const h of more)candidates.push({id:"",snapshotId:"",index:0,title:h.title,type:h.type,source:h.source,
      providerPayload:{url:h.url,password:h.password,rawType:h.type,datetime:""}});
    const seen=new Set<string>();
    const score=(c:ResourceCandidate)=>matches(c.title,q)?(c.type==="115"?3:2):0;
    const ranked=candidates.sort((a,b)=>score(b)-score(a)).filter(c=>{
      const url=String(c.providerPayload.url??"");
      const hash=url.match(/^magnet:\?xt=urn:btih:([a-f0-9]{40})\b/i)?.[1];
      const share=url.match(/^(?:https?:\/\/)?(?:www\.)?(?:115\.com|115cdn\.com|anxia\.com)\/s\/([a-z0-9]+)/i)?.[1];
      const key=hash?hash.toLowerCase():share?"share:"+share+":"+(c.providerPayload.password||url.split("password=")[1]||""):url||c.id;
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    const id="auto115_"+createHash("sha256").update(JSON.stringify([run,q,snapshot.id,ranked.map(c=>c.providerPayload.url)])).digest("hex").slice(0,32);
    console.log("[auto115] candidates",ranked.length,"matched",ranked.filter(c=>score(c)).length,"web",more.length);
    return {...snapshot,id,...(more.length?{provider:"auto115",sourceHealth:"error" in primary?{status:"degraded" as const,unhealthySources:["primary"]}:primary.sourceHealth?.status==="healthy"?primary.sourceHealth:{status:"degraded" as const,unhealthySources:primary.sourceHealth?.unhealthySources??[]}}:{}),
      candidates:ranked.map((c,i)=>({...c,id:id+"_candidate_"+(i+1),index:i,snapshotId:id}))};
  }};
}
