const WEBSITE = "https://d23v15zp7t1vqk.cloudfront.net";
const GENRES = {pop:"14", hiphop:"18", country:"6", rock:"21", rnb:"15", dance:"17", alternative:"20", latin:"12"};
const MUSIC = "https://rss.applemarketingtools.com/api/v2/us/music/most-played/100/songs.json";
const ITUNES = "https://itunes.apple.com/us/rss/topsongs/limit=100/json";
const ASSET_TYPES = /\.(?:png|jpe?g|webp|gif|ico|avif|woff2?|ttf)$/i;

function json(data, status=200, ttl=0) {
  return new Response(JSON.stringify(data), {status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":ttl ? "public, max-age="+ttl:"no-store","X-Content-Type-Options":"nosniff"}});
}
function withCors(response, request) {
  const headers = new Headers(response.headers);
  if (request.headers.get("Origin") === WEBSITE) {
    headers.set("Access-Control-Allow-Origin", WEBSITE);
    headers.set("Cross-Origin-Resource-Policy","cross-origin");
  }
  headers.set("Vary","Origin");
  headers.set("X-Content-Type-Options","nosniff");
  return new Response(request.method === "HEAD" ? null : response.body,
    {status:response.status,headers});
}
async function upstream(url, headers={}) {
  return fetch(url,{headers:{Accept:"application/json",...headers},redirect:"error",
    signal:AbortSignal.timeout(8000)});
}
async function getJSON(url,headers={}) {
  const r=await upstream(url,headers);
  if(!r.ok) throw Error("Upstream "+r.status);
  return r.json();
}
function songs(data) {
  const list = Array.isArray(data?.feed?.results) ? data.feed.results.map(x=>({
    id:String(x.id||""),name:x.name,artistName:x.artistName,artworkUrl100:x.artworkUrl100||"",url:x.url||""
  })) : Array.isArray(data?.feed?.entry) ? data.feed.entry.map((x,i)=>({
    id:String(x?.id?.attributes?.["im:id"]||i),
    name:x?.["im:name"]?.label,artistName:x?.["im:artist"]?.label,
    artworkUrl100:x?.["im:image"]?.at(-1)?.label||"",url:x?.id?.label||""
  })) : [];
  return list.filter(x=>x.name&&x.artistName);
}
async function chart(urls, limit) {
  for(const url of urls) {
    try {
      const list=songs(await getJSON(url)).slice(0,limit);
      if(list.length>=5)return {list,source:new URL(url).hostname};
    } catch {}
  }
  throw Error("Chart unavailable");
}
async function tmdb(path,query,env) {
  if(!env.TMDB_READ_TOKEN&&!env.TMDB_API_KEY)return null;
  const url=new URL("https://api.themoviedb.org/3/"+path);
  for(const [k,v] of Object.entries(query))url.searchParams.set(k,v);
  const headers={};
  if(env.TMDB_READ_TOKEN)headers.Authorization="Bearer "+env.TMDB_READ_TOKEN;
  else url.searchParams.set("api_key",env.TMDB_API_KEY);
  return getJSON(url,headers);
}
async function handle(request,env) {
  const url=new URL(request.url), p=url.pathname;
  if(request.method==="OPTIONS") {
    const allowed=request.headers.get("Origin")===WEBSITE;
    return new Response(null,{status:allowed?204:403,headers:allowed?{
      "Access-Control-Allow-Methods":"GET, HEAD, OPTIONS","Access-Control-Max-Age":"86400"
    }:{}});
  }
  if(!["GET","HEAD"].includes(request.method))return json({error:"Method not allowed"},405);
  if(p==="/"||p==="/health")return json({ok:true,service:"Pacific's Arcade",runtime:"cloudflare-worker"});
  if(p==="/api/top-songs") {
    const c=await chart([MUSIC,ITUNES],100);
    return json({feed:{results:c.list},fetchedAt:new Date().toISOString(),source:c.source},200,1800);
  }
  if(p==="/api/genre-songs") {
    const genre=(url.searchParams.get("genre")||"").toLowerCase();
    if(!Object.hasOwn(GENRES,genre))return json({error:"unknown genre"},400);
    const id=GENRES[genre];
    const c=await chart([
      "https://rss.itunes.apple.com/api/v1/us/apple-music/top-songs/"+id+"/40/json",
      "https://itunes.apple.com/us/rss/topsongs/limit=40/genre="+id+"/json",
      "https://rss.itunes.apple.com/api/v1/us/itunes-music/top-songs/"+id+"/40/json"
    ],40);
    return json({genre,songs:c.list,fetchedAt:new Date().toISOString(),source:c.source},200,1800);
  }
  const season=p.match(/^\/api\/tmdb\/tv\/(\d{1,12})\/season\/(\d{1,3})$/);
  if(season) {
    const [,id,num]=season;
    const data=await tmdb("tv/"+id+"/season/"+num,{language:"en-US"},env);
    if(!data)return json({error:"tmdb metadata not configured"},503);
    const episodes=(Array.isArray(data.episodes)?data.episodes:[])
      .filter(e=>Number.isInteger(e.episode_number)&&e.episode_number>0)
      .map(e=>({number:e.episode_number,name:e.name||"",overview:e.overview||"",
        airdate:e.air_date||"",still:e.still_path?"https://image.tmdb.org/t/p/w500"+e.still_path:""}));
    return json({source:"tmdb",season:Number(num),episodes},200,3600);
  }
  if(p==="/api/tmdb/title-logo") {
    const type=url.searchParams.get("type"), id=url.searchParams.get("id")||"";
    if(!["movie","tv"].includes(type)||!/^\d{1,12}$/.test(id))return json({error:"invalid title"},400);
    let logo=null,source="none";
    try {
      const data=await tmdb(type+"/"+id+"/images",{include_image_language:"en,null"},env);
      const logos=(data?.logos||[]).filter(x=>typeof x.file_path==="string"&&/^\/[a-zA-Z0-9_.-]+$/.test(x.file_path));
      logos.sort((a,b)=>Number(b.iso_639_1==="en")-Number(a.iso_639_1==="en")||((b.vote_average||0)-(a.vote_average||0)));
      if(logos.length){logo="https://image.tmdb.org/t/p/w500"+logos[0].file_path;source="tmdb";}
    } catch {}
    return json({logo,source,configured:Boolean(env.TMDB_READ_TOKEN||env.TMDB_API_KEY)},200,logo?86400:1800);
  }
  // A fixed, owned-origin asset relay. It never accepts a user-supplied host,
  // forwards credentials, follows external redirects, or serves executable HTML.
  if(p.startsWith("/assets/")) {
    const path=p.slice("/assets".length);
    if(!/^\/[a-zA-Z0-9_./-]+$/.test(path)||path.includes("..")||path.includes("//")||!ASSET_TYPES.test(path))
      return json({error:"Invalid asset path"},400);
    const target=new URL(path,WEBSITE);
    if(target.origin!==WEBSITE)return json({error:"Origin forbidden"},403);
    const r=await fetch(target,{method:request.method,redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!r.ok)return json({error:"Asset unavailable"},r.status===404?404:502);
    const mime=r.headers.get("Content-Type")||"";
    if(!/^(image\/(?:png|jpeg|webp|gif|x-icon|vnd.microsoft.icon|avif)|font\/(?:woff2?|ttf)|application\/font-woff)(?:;|$)/i.test(mime))
      return json({error:"Unsupported content type"},415);
    return new Response(r.body,{headers:{"Content-Type":mime,"Cache-Control":"public, max-age=3600","X-Content-Type-Options":"nosniff"}});
  }
  return json({error:"Route not available"},404);
}
function cacheURL(request) {
  const u=new URL(request.url);
  if(u.search.length>512)return null;
  if(u.pathname==="/api/top-songs")u.search="";
  else if(u.pathname==="/api/genre-songs"){
    const v=(u.searchParams.get("genre")||"").toLowerCase();
    if(!Object.hasOwn(GENRES,v))return null;
    u.search="";u.searchParams.set("genre",v);
  }else if(/^\/api\/tmdb\/tv\/\d{1,12}\/season\/\d{1,3}$/.test(u.pathname))u.search="";
  else if(u.pathname==="/api/tmdb/title-logo"){
    const t=u.searchParams.get("type"),i=u.searchParams.get("id");
    if(!["movie","tv"].includes(t)||!/^\d{1,12}$/.test(i||""))return null;
    u.search="";u.searchParams.set("type",t);u.searchParams.set("id",i);
  }else return null;
  return new Request(u.href,{method:"GET"});
}
export default {
  async fetch(request,env={},ctx={}) {
    const origin=request.headers.get("Origin");
    if(origin&&origin!==WEBSITE)return json({error:"Origin not allowed"},403);
    const key=request.method==="GET"?cacheURL(request):null;
    try {
      const cache=typeof caches!=="undefined"?caches.default:null;
      if(key&&cache) {
        const hit=await cache.match(key);
        if(hit)return withCors(hit,request);
      }
      const response=await handle(request,env);
      if(key&&cache&&response.ok&&response.headers.get("Cache-Control")?.startsWith("public")) {
        const task=cache.put(key,response.clone()).catch(()=>{});
        if(ctx.waitUntil)ctx.waitUntil(task);
      }
      return withCors(response,request);
    } catch {
      return withCors(json({error:"Upstream temporarily unavailable"},502),request);
    }
  }
};
