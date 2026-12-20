"use client";

import Link from "next/link";
import { Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { lastQueryKey } from "@media-track/workflow/scope";

/** Persists the current search query (per drive) so navigation can restore it. */
export function RememberQuery({ query, basePath = "/" }: { query: string; basePath?: string }) {
  const router=useRouter();
  const key=lastQueryKey(basePath),recentKey=key+".recent";
  const [terms,setTerms]=useState<string[]>([]);
  useEffect(()=>{
    try{
      const old=sessionStorage.getItem(key);
      const saved:unknown=JSON.parse(sessionStorage.getItem(recentKey)??"[]");
      const recent=Array.isArray(saved)?saved.filter((v):v is string=>typeof v==="string"):[];
      const next=[...new Set([query.trim(),old??"",...recent].filter(x=>x&&x.length<=160))].slice(0,16);
      sessionStorage.setItem(key,query);
      sessionStorage.setItem(recentKey,JSON.stringify(next));
      setTerms(next);
    }catch{setTerms([])}
  },[key,query,recentKey]);

  const erase=(word?:string)=>{
    const next=word?terms.filter(w=>w!==word):[];
    setTerms(next);
    try{
      if(next.length)sessionStorage.setItem(recentKey,JSON.stringify(next));
      else sessionStorage.removeItem(recentKey);
      if(!word || sessionStorage.getItem(key)?.trim()===word)sessionStorage.removeItem(key);
    }catch{}
    if(query && (!word||word===query.trim()))router.replace(basePath+"?tab=search");
  };
  if(!terms.length)return null;
  return <section className="query-recent" aria-label="搜索记录">
    <div className="record-actions"><span>最近搜索 · 本标签页</span>
      <button type="button" className="erase-all" onClick={()=>erase()}>清空搜索记录</button>
    </div>
    <div className="query-terms">{terms.map(term=><span key={term}>
      <Link href={basePath+"?tab=search&q="+encodeURIComponent(term)}>{term}</Link>
      <button type="button" aria-label={"删除搜索记录 · "+term} onClick={()=>erase(term)}><X size={14} aria-hidden/></button>
    </span>)}</div>
  </section>;
}

/**
 * 搜索 nav entry that restores the last query (per drive): leaving for 媒体库/通知
 * and coming back must not reset the result list.
 */
export function SearchNavLink({
  active,
  knownQuery = "",
  basePath = "/",
}: {
  active: boolean;
  knownQuery?: string;
  /** Tree model: the active workspace path ("/w/<id>" or "/") so search stays in it. */
  basePath?: string;
}) {
  const router = useRouter();
  return (
    <Link
      className={`nav-item ${active ? "is-active" : ""}`}
      href={`${basePath}?tab=search&q=${encodeURIComponent(knownQuery)}`}
      onClick={(event) => {
        if (knownQuery) {
          return; // server-known query already in href
        }
        let remembered = "";
        try {
          remembered = sessionStorage.getItem(lastQueryKey(basePath)) ?? "";
        } catch {
          remembered = "";
        }
        if (remembered) {
          event.preventDefault();
          router.push(`${basePath}?tab=search&q=${encodeURIComponent(remembered)}`);
        }
      }}
    >
      <Search size={16} aria-hidden />
      搜索
    </Link>
  );
}
