import {randomUUID} from "node:crypto";
import type {ResourceProvider,ResourceSnapshot} from "@media-track/workflow";

const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]/gu,"");
const license=/^https?:\/\/creativecommons\.org\/(?:publicdomain\/(?:zero|mark)|licenses\/by(?:-sa)?)\//i;
const cache=new Map<string,{until:number;rows:{title:string;hash:string;identifier:string}[]}>();
async function lookup(keyword:string){
  const cached=cache.get(keyword);
  if(cached&&cached.until>Date.now())return cached.rows;
  const title=keyword.replace(/["\\]/g," ").trim();
  if(title.length<2||title.length>100)return [];
  const params=new URLSearchParams({q:'title:"'+title+'" AND mediatype:movies AND licenseurl:*',rows:"30",output:"json"});
  for(const k of ["identifier","title","licenseurl","downloads"])params.append("fl[]",k);
  params.set("sort[]","downloads desc");
  const signal=AbortSignal.timeout(6500);
  const get=async(path:string)=>{
    const r=await fetch("https://archive.org/"+path,{signal,redirect:"error",cache:"no-store"});
    if(!r.ok)throw Error("archive unavailable");
    return await r.json();
  };
  const docs:{identifier:string;title:string;licenseurl:string}[]=(await get("advancedsearch.php?"+params)).response.docs;
  const matches=docs.filter(d=>typeof d.title==="string"&&normalize(d.title)===normalize(title)&&license.test(d.licenseurl)&&/^[a-z0-9_.-]+$/i.test(d.identifier)).slice(0,3);
  const found=await Promise.allSettled(matches.map(async d=>{
    const {metadata,files}=await get("metadata/"+d.identifier);
    if(!license.test(metadata.licenseurl)||normalize(metadata.title)!==normalize(title)||metadata["access-restricted-item"]||metadata["noindex"])return null;
    if(!files.some((f:{name:string})=>/\.(mp4|mkv|webm|ogv|mov)$/i.test(f.name)))return null;
    const torrent=files.find((f:{btih:string;name:string})=>f.name===d.identifier+"_archive.torrent"&&/^[a-f0-9]{40}$/i.test(f.btih));
    if(!torrent)return null;
    const year=String(metadata.date??metadata.year??"").match(/^\d{4}/)?.[0];
    return {title:d.title+(year?" ("+year+")":""),hash:String(torrent.btih),identifier:d.identifier};
  }));
  if(found.length&&found.every(f=>f.status==="rejected"))throw Error("archive metadata unavailable");
  const rows=found.flatMap(f=>f.status==="fulfilled"&&f.value?[f.value]:[]);
  if(cache.size>=256)cache.delete(cache.keys().next().value!);
  cache.set(keyword,{until:Date.now()+1800000,rows});
  return rows;
}
export const archiveProvider:ResourceProvider={
 async search({keyword}):Promise<ResourceSnapshot>{
   const id="archive_"+randomUUID();
   const rows=await lookup(keyword);
   return {id,keyword,provider:"archive.org",createdAt:new Date().toISOString(),
     candidates:rows.map((r,index)=>({id:id+"_"+index,index,snapshotId:id,title:r.title,type:"magnet",source:"archive.org/"+r.identifier,
       providerPayload:{url:"magnet:?xt=urn:btih:"+r.hash,password:"",datetime:"",rawType:"magnet"}}))};
 }
};
