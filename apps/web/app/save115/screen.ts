export const page=String.raw`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>搜片存入 115</title>
<style>
*{box-sizing:border-box}body{margin:0;color:#172733;background:#f4f6fa;font:15px/1.6 -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:850px;margin:auto;padding:40px 18px}header,nav,form,article,.line{display:flex;align-items:center;gap:10px}header,article{justify-content:space-between}header{padding-bottom:22px;border-bottom:1px solid #d5dee6}strong{color:#1369ba}h1{font-size:31px;letter-spacing:-1px;margin:28px 0 6px}a{color:#1566ad;text-decoration:none}small,p{color:#56687c}nav{margin:26px 0 12px;flex-wrap:wrap}button,input,select{font:inherit;border:1px solid #d6dee7;border-radius:10px;padding:10px 14px;background:white;color:inherit;min-width:0}button{cursor:pointer;white-space:nowrap;font-weight:500}button:hover{border-color:#1972d1}button:disabled{opacity:.45;cursor:wait}button[aria-pressed=true],button.primary{background:#136ac6;color:white;border-color:#136ac6}form{flex-wrap:wrap;background:white;border:1px solid #dce4ee;border-radius:16px;padding:16px;box-shadow:0 5px 20px #273e6008}input{flex:1 1 225px}#details{width:100%;flex-wrap:wrap}article{background:white;border-bottom:1px solid #e6ebf1;padding:15px;overflow-wrap:anywhere}article:first-child{border-radius:13px 13px 0 0}article:last-child{border-radius:0 0 13px 13px}article div:first-child{flex:1;min-width:0}small{display:block}#jobs{margin:20px 0}#jobs article{border-left:3px solid #228578}#note{min-height:25px}#results button{color:#165eab}#results input{width:64px}footer{margin-top:36px;color:#607287;font-size:13px}[hidden]{display:none!important}@media(max-width:600px){main{padding-top:18px}nav button{padding:8px}article{flex-wrap:wrap}article div:first-child{flex-basis:100%}h1{font-size:26px}}
</style>
<main><header><strong>巡影　/　115 云盘</strong><a href="/activity">获取进度 ↗</a></header>
<h1>搜片存入 115</h1><p>按片名自动找片，或自己选择分享和离线资源。</p>
<nav><button data-mode="search">按片名</button><button data-mode="sources">挑选片源</button><button data-mode="link">链接转存</button></nav>
<form><input id="q" aria-label="搜索词或链接" required autocomplete="off"><button class="primary" id="go"></button>
<div id="details" class="line" hidden><select id="kind" aria-label="目录"><option value="movie">电影</option><option value="tv">电视剧</option></select><input id="title" placeholder="新目录名，例如 片名 (年份)" maxlength="90"><input type="password" id="code" placeholder="提取码（如有）" autocomplete="off"></div></form>
<p id="note" role="status"></p><button type="button" id="clearjobs" hidden>清空本机记录</button><section id="jobs"></section><section id="results"></section>
<footer>按片名获取由巡影管理。链接转存保存到 115 / 影视库 / 电影或电视剧，约每 10 分钟扫描一次。仅保存有权使用的内容。分享链接会转存整份分享。</footer></main>
<script>
const $=id=>document.getElementById(id), note=t=>$('note').textContent=t;
let mode,seq=0;
function switchTo(m){
 mode=m;seq++;$('results').replaceChildren();$('q').value='';$('code').value='';$('title').value='';
 for(const b of document.querySelectorAll('nav button'))b.setAttribute('aria-pressed',String(b.dataset.mode===m));
 $('q').placeholder=m==='link'?'粘贴 115 分享链接或 magnet 链接':'输入片名，例如 云海往事';
 $('q').maxLength=m==='link'?4096:100;
 $('details').hidden=m!=='link';$('title').required=m==='link';
 $('go').textContent=m==='link'?'存到 115':'搜索';$('go').disabled=false;
 note(m==='search'?'选择片名后自动检索并尝试转存。剧集可指定季。':m==='sources'?'按标题过滤，优先列出 115 分享。资源需自行核对。':'请填写新目录名。分享链接会保存全部内容。');
}
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>switchTo(b.dataset.mode));switchTo('search');
async function api(body){
 const r=await fetch('/save115',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
 const d=await r.json();if(!r.ok)throw Error(d.message||'请在本机使用巡影所有者身份打开。');return d;
}
function el(tag,text){const e=document.createElement(tag);e.textContent=text;return e}
function card(name,desc){
 const a=el('article',''),info=el('div',''),status=el('small',desc);
 info.append(el('b',name),status);a.append(info);return {a,status};
}
let jobs=[];
try{jobs=JSON.parse(localStorage.getItem('save115.jobs')||'[]').slice(0,8)}catch{}
function saveJobs(){
 try{localStorage.setItem('save115.jobs',JSON.stringify(jobs.slice(0,8)))}catch{}
 $('clearjobs').hidden=!$('jobs').childElementCount;
}
$('clearjobs').onclick=()=>{jobs=[];$('jobs').replaceChildren();saveJobs();note('已清除本机任务卡片，后台任务仍会继续。')};
function draw(j){
 const {a,status}=card(j.title,j.message),b=el('button','刷新');$('jobs').prepend(a);
 const erase=el('button','删除记录');
 erase.onclick=()=>{a.remove();jobs=jobs.filter(x=>x!==j);saveJobs()};
 a.append(erase);$('clearjobs').hidden=false;
 if(!j.id)return;
 a.append(b);let count=0,timer;
 async function poll(){clearTimeout(timer);if(!a.isConnected)return;b.disabled=true;
 try{const r=await api({action:j.action,id:j.id});status.textContent=r.message;if(r.pending&&++count<40)timer=setTimeout(poll,15000)}
 catch(e){status.textContent=e.message}finally{b.disabled=false}}
 b.onclick=poll;timer=setTimeout(poll,6000);
}
jobs.slice().reverse().forEach(draw);
async function submit(body,title,b){
 b.disabled=true;note('正在提交，请勿重复点击…');
 try{const d=await api(body),j={title,message:d.message,id:d.run||d.job,action:d.run?'status':'check'};
 draw(j);if(j.id){jobs.unshift(j);saveJobs()}
 note(d.message);if(body.action==='link'){$('q').value='';$('code').value=''}
 }catch(e){note(e.message)}finally{b.disabled=false}
}
document.querySelector('form').onsubmit=async e=>{
 e.preventDefault();const q=$('q').value.trim(),n=++seq,b=$('go');
 if(!q)return;
 if(mode==='link')return submit({action:'link',q,title:$('title').value.trim(),type:$('kind').value,password:$('code').value},$('title').value,b);
 b.disabled=true;$('results').replaceChildren();note('正在检索…');
 try{const d=await api({action:mode,q});if(n!==seq)return;
 note(d.items.length?'找到 '+d.items.length+' 条'+(mode==='sources'?'候选，请核对版本后再保存。':'影片资料，片源需另行验证。'):d.health==='unreachable'?'搜索源暂时不可用。':'没有匹配结果，请尝试原片名或其他关键词。');
 for(const x of d.items){
 const tv=x.type==='tv',label=x.kind?x.kind+' · '+x.source:(tv?'电视剧':'电影')+' · '+(x.year||'年份未知');
 const {a}=card(x.title,label),button=el('button',x.kind?'选用链接':'搜片并保存');
 const season=el('input','');if(tv){season.type='number';season.value='1';season.min='1';season.max='999';season.setAttribute('aria-label','季数');a.append('第',season,'季')}
 button.onclick=()=>{if(x.kind){switchTo('link');$('q').value=x.url;$('code').value=x.password;$('title').value=q;$('title').focus();return}
 submit({action:'queue',id:x.id,type:x.type,season:Number(season.value)},x.title+' · '+label+(tv?' 第'+season.value+'季':''),button)};
 a.append(button);$('results').append(a)
 }
 }catch(err){if(n===seq)note(err.message)}finally{if(n===seq)b.disabled=false}
}
</script></html>`;
