import {describe,expect,it,vi} from "vitest";
import type {Pan115Item,WorkflowRepository} from "@media-track/workflow";
import {describeEntry,libraryCatalog,manageEntry} from "./library-management";

async function setup(manual=false){
  const owner="owner",storage="disk-1";
  const drive={id:storage,accountId:owner,provider:"pan115",status:"active",moviesCid:"25",payload:{cookie:"test-secret"}};
  const state={
    accountId:owner,connectedStorageId:storage,title:{type:"movie",title:"标题",tmdbId:56,year:2000},
    season:{id:manual?"upload:test":"movie_56",seasonNumber:1,storageDirectoryId:"27"},
    episodes:[{episodeCode:"S01E01",obtained:true,verifiedFileIds:["34"]}],
  };
  const states=manual?[]:[state];
  const settings:Record<string,string>={emby_upload_index_v1:JSON.stringify({storage,states:manual?[state]:[],roots:{movie:"25"}})};
  const removed=vi.fn();
  const repo={
    listConnectedStorages:async()=>[drive],
    listTrackedSeasonStates:async()=>states,
    getAccountSetting:async(_:string,k:string)=>settings[k]??null,
    compareAndSetAccountSetting:async(_:string,k:string,prev:string|null,v:string)=>{
      if((settings[k]??null)!==prev)return false;
      settings[k]=v;
      return true;
    },
    removeManagedSeason:async(_id:number,_scope:unknown,_type:string,_season:number,guard:{confirm:()=>Promise<void>})=>{
      await guard.confirm();removed();return {status:"untracked",removedSeasons:1};
    },
  } as unknown as WorkflowRepository;
  const tree:Record<string,Pan115Item[]>={
    "27":[{cid:"28",fc:0,n:"子目录"},{fid:"31",s:999,n:"不要删除.mkv"}],
    "28":[{fid:"34",fc:1,s:50000,n:"正片.mp4"},{fid:"35",s:999,n:"字幕.srt"}],
  };
  const cloud={
    getDirectoryInfo:vi.fn(async()=>({state:true,path:[{cid:"25",name:"电影"},{cid:"27",name:"影片"}]})),
    listItems:vi.fn(async(input:{directoryId:string})=>tree[input.directoryId]??[]),
    deleteItems:vi.fn(async(input:{fileIds:string[]})=>{
      tree["28"]=tree["28"]!.filter(i=>!input.fileIds.includes(String(i.fid)));
      return {ok:true,message:"ok"};
    }),
  };
  const catalog=()=>libraryCatalog(repo,owner);
  const entry=(await catalog()).entries[0]!;
  const getCloud=vi.fn(()=>cloud);
  const run=(action:string,token?:string)=>manageEntry(repo,owner,{key:entry.key,action,confirm:action,...(token?{token}:{})},getCloud);
  const preview=async()=>{const x=await run("preview");if(!("token" in x))throw Error();return x};
  return {states,drive,entry,tree,cloud,run,catalog,getCloud,removed,preview};
}
describe("safe 115 media management",()=>{
  it("previews only server-indexed files and never exposes credentials",async()=>{
    const f=await setup();
    expect(JSON.stringify(describeEntry(f.entry))).not.toContain("test-secret");
    const p=await f.preview();
    expect(p.files).toEqual([{name:"子目录/正片.mp4",bytes:50000}]);
    expect(f.cloud.deleteItems).not.toHaveBeenCalled();
    await f.run("trash",p.token);
    expect(f.cloud.deleteItems).toHaveBeenCalledExactlyOnceWith({fileIds:["34"]});
    expect(f.removed).toHaveBeenCalledTimes(1);
  });
  it("does not touch 115 on library-only removal",async()=>{
    const f=await setup();
    await f.run("remove");
    expect(f.getCloud).not.toHaveBeenCalled();
    expect(f.removed).toHaveBeenCalledTimes(1);
  });
  it("cannot reuse a stale preview when files changed",async()=>{
    const f=await setup();
    const p=await f.preview();
    f.tree["28"]![0]!.n="另一个文件.mp4";
    await expect(f.run("trash",p.token)).rejects.toThrow(/变化/);
    expect(f.cloud.deleteItems).not.toHaveBeenCalled();
    expect(f.removed).not.toHaveBeenCalled();
  });
  it("cannot remove shared files or files outside the configured root",async()=>{
    const f=await setup();
    const p=await f.preview();
    f.states.push({...f.states[0]!,season:{...f.states[0]!.season,id:"other"}});
    await expect(f.run("trash",p.token)).rejects.toThrow(/其他条目/);
    f.states.pop();
    f.drive.moviesCid="42";
    await expect(f.run("preview")).rejects.toThrow(/目录/);
    expect(f.cloud.deleteItems).not.toHaveBeenCalled();
  });
  it("requires explicit confirmation and successful readback",async()=>{
    const f=await setup();
    await expect(f.run("trash")).rejects.toThrow(/确认/);
    expect(f.cloud.deleteItems).not.toHaveBeenCalled();
    const p=await f.preview();
    f.cloud.deleteItems.mockResolvedValueOnce({ok:true,message:"ok"});
    await expect(f.run("trash",p.token)).rejects.toThrow(/保留媒体库/);
    expect(f.removed).not.toHaveBeenCalled();
  });
  it("can hide, restore and delete a manual upload without untracking a different copy",async()=>{
    const f=await setup(true);
    await f.run("remove");expect((await f.catalog()).entries[0]?.hidden).toBe(true);
    await f.run("restore");expect((await f.catalog()).entries[0]?.hidden).toBe(false);
    const p=await f.preview();await f.run("trash",p.token);
    expect((await f.catalog()).entries).toHaveLength(0);
    expect(f.removed).not.toHaveBeenCalled();
  });
});
