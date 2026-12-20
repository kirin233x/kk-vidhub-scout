import {createHash} from "node:crypto";
import type {MediaSearchCandidate,Pan115Item,TrackedSeasonState} from "@media-track/workflow";

const clean=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\p{P}\s]+/gu,"");
const RELEASE_TAG_RE=/[ ._\[\]()-]+(?:2160p|1080p|720p|480p|4k|uhd|hd\d{3,4}p|hdr\d*|dv|web-?dl|webrip|blu-?ray|bdrip|hdrip|dvdrip|remux|x26[45]|h\.?26[45]|hevc|avc|10bit|aac|ac3|dts|ddp|atmos|uncut|extended|unrated|hd中字|bd中字|高清中字|中文字幕|韩语中字|日语中字|英语中字|国语中字|双语|简繁|中字)(?=$|[ ._\[\]()-]|[\u4e00-\u9fff]).*/i;
const GENERIC_MOVIE_RE=/^(?:video|movie|film|main|feature|正片|电影|视频|\d{1,3})$/i;

function extractTitleAndYear(raw:string):{title:string;altTitles:string[];year:number}|null {
  let text=raw.normalize("NFKC").trim();
  while(/^[\[【(（][^\]】)）]{1,40}[\]】)）]\s*/.test(text)){
    const next=text.replace(/^[\[【(（][^\]】)）]{1,40}[\]】)）]\s*/,"").trim();
    if(!next)break;
    text=next;
  }
  const leadYear=text.match(/^((?:19|20)\d{2})[ ._-]+(.+)$/);
  let yearNum=0;
  if(leadYear){
    yearNum=Number(leadYear[1]);
    text=leadYear[2]!;
  }
  const year=text.match(/(?:^|[ ._(\[-])((?:19|20)\d{2})(?=$|[ ._)\]-])/);
  if(year&&year.index){
    yearNum=Number(year[1]);
    text=text.slice(0,year.index);
  }
  const title=text
    .replace(RELEASE_TAG_RE,"")
    .replace(/[\[【][^\]】]*[\]】]/g," ")
    .replace(/[._]+/g," ")
    .replace(/[-\s]+$/,"")
    .trim();
  if(!title||title.length>100||/https?:|[\\/]/i.test(title))return null;
  const altTitles:string[]=[];
  const dual=title.match(/^([\u4e00-\u9fff\u3400-\u4dbf0-9·：:《》\- ]{2,}?)\s+([A-Za-z][A-Za-z0-9'’:&\- ]{2,})$/);
  if(dual){
    const cjk=dual[1]!.trim(),latin=dual[2]!.trim();
    if(clean(cjk).length>=2)altTitles.push(cjk);
    if(clean(latin).length>=2)altTitles.push(latin);
  }
  return {title,altTitles,year:yearNum};
}

export function parseUpload(file:string, folders:string[], type:"movie"|"tv") {
  if(!/\.(mp4|mkv|avi|mov|m4v|ts|webm|flv|wmv|mpg|mpeg)$/i.test(file)||/\b(sample|trailer)\b|预告片/i.test(file))return null;
  const stem=file.replace(/\.[^.]+$/,"").normalize("NFKC");
  let ep=stem.match(/S(\d{1,3})[ ._-]*E(\d{1,4})|第\s*(\d+)\s*[集话]|(?:^|[ ._\[\]-])(?:EP?|Ep)[ ._-]?(\d{1,4})(?=$|[ ._\[\]-])/);
  if(!ep && type==="tv" && folders.length){
    const bare=stem.match(/^(?:[\[【])?0*(\d{1,3})(?:[\]】])?(?:[ ._-].*)?$/) ??
      stem.match(/[ ._-]0*(\d{1,3})(?=$|[ ._-](?:2160p|1080p|720p|4k|web|hd|bd|x26|h26|hevc|中字|国语))/i);
    const num=bare?Number(bare[1]):0;
    if(bare && num>=1 && num<=999 && !(num>=1900 && num<=2099)){
      ep=Object.assign([bare[0],undefined,undefined,undefined,bare[1]],{index:bare.index}) as unknown as RegExpMatchArray;
    }
  }
  if(type==="tv"&&!ep || type==="movie"&&ep)return null;
  const season=Number(ep?.[1]??folders.join("/").match(/(?:Season\s*|S|第)0*(\d+)(?:季|\b)/i)?.[1]??1);
  const n=Number(ep?.[2]??ep?.[3]??ep?.[4]??1);
  if(!season||!n)return null;
  const fromFile=extractTitleAndYear(ep?stem.slice(0,ep.index):stem);
  const folderRaw=folders.length?(type==="tv"?folders[0]!:folders[folders.length-1]!):"";
  const fromFolder=folderRaw?extractTitleAndYear(folderRaw):null;
  let chosen=type==="tv"&&fromFolder?fromFolder:fromFile;
  if(type==="movie"&&(!chosen||GENERIC_MOVIE_RE.test(chosen.title))&&fromFolder)chosen=fromFolder;
  if(!chosen)return null;
  const altTitles=[...chosen.altTitles];
  if(type==="movie"&&fromFolder&&chosen!==fromFolder){
    for(const t of [fromFolder.title,...fromFolder.altTitles])if(!altTitles.includes(t))altTitles.push(t);
  }
  const year=chosen.year||(fromFolder?.year??0);
  return {type,title:chosen.title,altTitles,year,season,code:"S"+String(season).padStart(2,"0")+"E"+String(n).padStart(2,"0")};
}

export async function scanUploads(accountId:string,storage:string,roots:{movie:string;tv:string},
  list:(dir:string)=>Promise<Pan115Item[]>, search:(title:string)=>Promise<MediaSearchCandidate[]>, previous:TrackedSeasonState[]){
  const states:TrackedSeasonState[]=[];
  const visited=new Set<string>(),cache=new Map<string,MediaSearchCandidate[]>();
  let skipped=0;
  async function resolveCandidate(parsed:NonNullable<ReturnType<typeof parseUpload>>):Promise<MediaSearchCandidate|null>{
    const queries=[parsed.title,...parsed.altTitles].filter((v,i,a)=>a.indexOf(v)===i);
    for(const q of queries){
      if(!cache.has(q))cache.set(q,await search(q));
      const hits=cache.get(q)!.filter(m=>m.mediaType===parsed.type&&(!parsed.year||m.year===parsed.year)&&
        [m.title,m.originalTitle].some(t=>clean(t)===clean(q)));
      if(hits.length===1)return hits[0]!;
    }
    return null;
  }
  async function walk(dir:string,folders:string[],type:"movie"|"tv"){
    if(!/^[1-9]\d*$/.test(dir)||visited.has(dir)||folders.length>12)throw Error("invalid scan tree");
    visited.add(dir);
    for(const item of await list(dir)){
      const name=String(item.n??item.name??"");
      if(!name||name.startsWith("."))continue;
      if(item.isDirectory??(String(item.fc)==="0"||(!item.fid&&!item.file_id&&item.cid!=null))){
        await walk(String(item.cid??item.id),[...folders,name],type);continue;
      }
      const id=String(item.fid??item.file_id??item.id);
      if(!/^[1-9]\d*$/.test(id)||Number(item.s??item.size??1)<=0)continue;
      const parsed=parseUpload(name,folders,type);
      if(!parsed){if(/\.(mp4|mkv|avi|mov|m4v|ts)$/i.test(name))skipped++;continue}
      const key=createHash("sha256").update(JSON.stringify([storage,dir,id,name,folders,type])).digest("hex");
      const existing=previous.find(s=>s.season.id==="upload:"+key);
      if(existing){states.push(existing);continue}
      const m=await resolveCandidate(parsed);
      if(!m){skipped++;continue}
      const titleId="tmdb_"+type+"_"+m.tmdbId,anchor="upload:"+key;
      states.push({accountId,importedAt:new Date().toISOString(),connectedStorageId:storage,title:{...m,id:titleId,type,aliases:[]},
        season:{id:anchor,mediaTitleId:titleId,seasonNumber:parsed.season,status:"completed",qualityPreference:"",
          storageDirectoryId:dir,totalEpisodes:1,latestAiredEpisode:1,latestAiredSource:"manual"},
        episodes:[{trackedSeasonId:anchor,episodeCode:parsed.code,title:parsed.code,airDate:null,airStatus:"aired",
          obtained:true,metadataStatus:"storage_only",verifiedFileIds:[id]}]});
    }
  }
  await walk(roots.movie,[],"movie");
  await walk(roots.tv,[],"tv");
  return {states,skipped};
}
