import {createClient} from "https://esm.sh/@supabase/supabase-js@2.49.4";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const reply=(v:any,status=200)=>new Response(JSON.stringify(v),{status,headers:cors});
const norm=(s:any)=>String(s??"").toLowerCase().replace(/['’]/g,"").replace(/[^a-z0-9]+/g," ").trim();
const aliases=(s:string)=>{
 const n=norm(s);const a:Record<string,string[]>={"aston villa":["villa"],"leeds united":["leeds"],"manchester united":["man utd","man united","manchester utd"],"manchester city":["man city"],"tottenham hotspur":["tottenham","spurs"],"afc bournemouth":["bournemouth"],"nottm forest":["nottingham forest","notts forest","nottm forest"],"newcastle united":["newcastle"],"hull city":["hull"],"coventry city":["coventry"],"brighton hove albion":["brighton"],"wolverhampton wanderers":["wolves"],"west ham united":["west ham"],"ipswich town":["ipswich"],"leicester city":["leicester"],"sunderland":["sunderland afc"]};
 return [n,...(a[n]||[])];
};
const includesTeam=(text:any,team:string)=>aliases(team).some(x=>(" "+norm(text)+" ").includes(" "+x+" "));
const both=(text:any,f:any)=>includesTeam(text,f.home_team)&&includesTeam(text,f.away_team);
const teamMatches=(t:any,name:string)=>[t?.displayName,t?.shortDisplayName,t?.name,t?.location].some(v=>aliases(name).includes(norm(v)));
const json=async(url:string)=>{const res=await fetch(url,{signal:AbortSignal.timeout(7000),headers:{Accept:"application/json","User-Agent":"Premier-League-Predictions/1.0"}});if(!res.ok)throw Error("Provider unavailable");return await res.json()};
const dateUK=(date:string)=>{const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(date));return ["year","month","day"].map(k=>p.find(v=>v.type===k)?.value).join("-")};
const statsLabels:Record<string,string>={possessionpct:"Possession",possession:"Possession",totalshots:"Shots",shots:"Shots",shotsontarget:"Shots on target",shotsonGoal:"Shots on target",shotsongoal:"Shots on target",corners:"Corners",cornerkicks:"Corners",woncorners:"Corners",fouls:"Fouls",foulscommitted:"Fouls",totalpasses:"Passes",accuratepasses:"Completed passes",passpct:"Pass accuracy",blockedshots:"Blocked shots",totaltackles:"Tackles",interceptions:"Interceptions",yellowcards:"Yellow cards",redcards:"Red cards",offsides:"Offsides",saves:"Saves",expectedgoals:"Expected goals (xG)",xg:"Expected goals (xG)"};
const statKey=(s:any)=>norm(s).replace(/ /g,"");
const arr=(v:any)=>Array.isArray(v)?v:[];
function details(raw:any,h:any,a:any,c:any){
 const side=(id:any)=>String(id)===String(h.team?.id)?"home":String(id)===String(a.team?.id)?"away":null;
 const evs=arr(raw.keyEvents).length?arr(raw.keyEvents):arr(raw.header?.competitions?.[0]?.details).length?arr(raw.header.competitions[0].details):arr(c.details);
 const seen=new Set<string>();
 const timeline=evs.map((v:any)=>{
  const type=String(v.type?.text||v.type?.name||"");
  if(!/goal|yellow|red card|substitution|penalty|var/i.test(type))return null;
  const names=arr(v.participants).map((x:any)=>x.athlete?.displayName||x.athlete?.fullName).filter(Boolean);
  if(!names.length)for(const x of arr(v.athletesInvolved)){const n=x.displayName||x.fullName||x.athlete?.displayName;if(n)names.push(n)}
  const clock=String(v.clock?.displayValue||"");const minute=Number(clock.match(/\d+/)?.[0]||0),added=Number(clock.match(/\+\s*(\d+)/)?.[1]||0);
  const team=side(v.team?.id||v.teamId);const key=String(v.id||[type,clock,team,names.join("|")].join(":"));
  if(seen.has(key))return null;seen.add(key);
  return {type,clock,minute,added,side:team,players:names.slice(0,4)};
 }).filter(Boolean).sort((x:any,y:any)=>y.minute-x.minute||y.added-x.added).slice(0,50);
 const lineups=arr(raw.rosters).map((t:any)=>{
  const team=side(t.team?.id),roster=arr(t.roster);
  const players=roster.map((p:any)=>({name:p.athlete?.displayName||p.athlete?.fullName,number:p.jersey||p.athlete?.jersey||"",position:p.position?.abbreviation||"",starter:p.starter===true})).filter((p:any)=>p.name);
  return {side:team,formation:typeof t.formation==="string"?t.formation:"",starters:players.filter((p:any)=>p.starter).slice(0,11),bench:players.filter((p:any)=>!p.starter).slice(0,20)};
 }).filter((t:any)=>t.side&&t.starters.length);
 return {timeline,lineups,venue:raw.gameInfo?.venue?.fullName||c.venue?.fullName||null};
}
async function fplDetails(f:any){
 if(f.external_provider!=="fpl"||!/^\d+$/.test(String(f.external_fixture_id)))return null;
 const base="https://fantasy.premierleague.com/api/";
 const games=await json(base+"fixtures/");
 const game=arr(games).find((g:any)=>String(g.id)===String(f.external_fixture_id)&&Math.abs(Date.parse(g.kickoff_time)-Date.parse(f.kickoff_at))<2*3600000);
 if(!game||!game.started)return null;
 const labels:Record<string,string>={goals_scored:"Goals scored",assists:"Assists",own_goals:"Own goals",penalties_saved:"Penalties saved",penalties_missed:"Penalties missed",yellow_cards:"Yellow cards",red_cards:"Red cards",saves:"Saves"};
 const supplied=arr(game.stats).filter((v:any)=>labels[v.identifier]&&Array.isArray(v.h)&&Array.isArray(v.a));
 const rows=supplied.map((v:any)=>({label:labels[v.identifier],home:String(v.h.reduce((sum:number,x:any)=>sum+(Number(x.value)||0),0)),away:String(v.a.reduce((sum:number,x:any)=>sum+(Number(x.value)||0),0))}));
 let players:any[]=[];try{const boot=await json(base+"bootstrap-static/");players=arr(boot.elements)}catch{}
 const name=(id:any)=>{const p=players.find(x=>String(x.id)===String(id));return p?[p.first_name,p.second_name].filter(Boolean).join(" ")||p.web_name:null};
 const contributions=supplied.filter((v:any)=>v.identifier!=="saves").flatMap((v:any)=>[["home",v.h],["away",v.a]].flatMap(([side,items]:any)=>items.map((x:any)=>({side,type:labels[v.identifier],name:name(x.element),count:Number(x.value)})).filter((x:any)=>x.name&&x.count>0)));
 return {rows,contributions,source:"Fantasy Premier League",updated_at:new Date().toISOString()};
}
async function combinedStats(f:any){
 let espn:any;
 try{espn=await stats(f)}catch{espn={status:"unavailable",source:"ESPN",reason:"ESPN request unavailable"}}
 if(Date.now()<Date.parse(f.kickoff_at))return espn;
 // FPL provides selected player events, not possession, shots or a timed match narrative.
 if(espn.status!=="available"||!espn.timeline?.length){
  try{const fallback=await fplDetails(f);if(fallback){
   if(espn.status!=="available"&&fallback.rows.length){espn={...espn,status:"available",source:fallback.source,rows:fallback.rows,updated_at:fallback.updated_at}}
   if(fallback.contributions.length){espn.contributions=fallback.contributions;espn.contribution_source=fallback.source}
  }}catch{}
 }
 return espn;
}

async function stats(f:any){
 const date=dateUK(f.kickoff_at).replace(/[^0-9]/g,"");
 const root="https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/";
 const board=await json(root+"scoreboard?dates="+date);
 const matching=(board.events||[]).filter((e:any)=>{const c=e.competitions?.[0];const h=c?.competitors?.find((x:any)=>x.homeAway==="home"),a=c?.competitors?.find((x:any)=>x.homeAway==="away");return teamMatches(h?.team,f.home_team)&&teamMatches(a?.team,f.away_team)&&Math.abs(Date.parse(e.date)-Date.parse(f.kickoff_at))<3*3600000});
 if(matching.length!==1)return {status:"unavailable",source:"ESPN",reason:"No uniquely matched ESPN fixture."};
 const event=matching[0],c=event.competitions[0],h=c.competitors.find((x:any)=>x.homeAway==="home"),a=c.competitors.find((x:any)=>x.homeAway==="away");
 let raw:any;try{raw=await json(root+"summary?event="+encodeURIComponent(event.id))}catch{raw={}};
 const teamRows=Array.isArray(raw.boxscore?.teams)?raw.boxscore.teams:Array.isArray(raw.teamStats)?raw.teamStats:[];
 const find=(team:any)=>teamRows.find((t:any)=>String(t.team?.id||t.teamId)===String(team.team?.id))||team;
 const parse=(t:any)=>{const result:Record<string,string>={};for(const s of t?.statistics||t?.stats||[]){const k=statKey(s.name||s.label||s.displayName||s.abbreviation),label=statsLabels[k];const v=s.displayValue??s.value;if(label&&v!==undefined&&v!==null&&v!=="")result[label]=String(v)}return result};
 const home=parse(find(h)),away=parse(find(a));const started=["in","post"].includes(event.status?.type?.state||c.status?.type?.state);const rows=started?Object.keys(home).filter(k=>away[k]!=null).map(k=>({label:k,home:home[k],away:away[k]})):[];
 return {status:rows.length?"available":started?"unavailable":"upcoming",source:"ESPN",rows,...details(raw,h,a,c),reason:rows.length?null:"ESPN has not supplied match statistics.",updated_at:new Date().toISOString()};
}
async function talkSport(f:any){
 const url="https://talksport.com/football/4536814/premier-league-radio-commentary-how-listen-talksport/";
 const response=await fetch(url,{signal:AbortSignal.timeout(7000),headers:{Accept:"text/html"}});
 if(!response.ok)throw Error("Schedule unavailable");
 const html=await response.text();
 const flat=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,"").replace(/<\/(?:p|h[1-6]|li|div|section|article|tr)>|<br\s*\/?>/gi,"\n").replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").replace(/&#8211;|&ndash;/gi,"–");
 const start=flat.search(/Upcoming Premier League games on talkSPORT/i);
 if(start<0)throw Error("No fixture listing");
 const after=flat.slice(start),end=after.search(/How to listen to the Premier League live on talkSPORT/i);
 const block=end>0?after.slice(0,end):after.slice(0,13000);
 const kickoff=new Date(f.kickoff_at),dateParts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",weekday:"long",day:"numeric",month:"long",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(kickoff);
 const part=(type:string)=>dateParts.find(x=>x.type===type)?.value||"";
 const marker=new RegExp("\\b"+part("weekday")+"\\s+"+part("day")+"(?:st|nd|rd|th)?\\s+"+part("month")+"\\b","i");
 const sections=block.split(/(?=\b(?:MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\s+\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\b)/gi);
 for(const section of sections){
  if(!marker.test(section))continue;
  const time=part("hour")+":"+part("minute"),lines=section.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  for(let i=0;i<lines.length;i++){
   const line=lines[i];
   if(line.includes(time)&&both(line,f)&&/\btalkSPORT(?:\s*2)?\s+EXCLUSIVE\b/i.test(line)){
    const two=/\btalkSPORT\s*2\s+EXCLUSIVE\b/i.test(line);
    return [{station:two?"talkSPORT 2":"talkSPORT",title:line.slice(0,180),url:"https://talksport.com/",source_url:url,source:"Official talkSPORT fixture schedule"}];
   }
  }
 }
 return [];
}
async function radio(f:any){
 const date=dateUK(f.kickoff_at), stations=[["bbc_radio_five_live","BBC Radio 5 Live","fivelive"],["bbc_radio_five_live_sports_extra","BBC Radio 5 Sports Extra","5livesportsextra"]];
 const checks=await Promise.allSettled([talkSport(f),...stations.map(async([id,name,slug])=>{
  const url="https://www.bbc.co.uk/programmes/schedules/"+slug+"/"+date.replace(/-/g,"/")+".json";
  const d=await json(url);const entries=d.schedule?.day?.broadcasts;
  if(!Array.isArray(entries))throw Error("No programme schedule");
  return entries.filter((b:any)=>{const p=b.programme||{};const title=[p.display_titles?.title,p.display_titles?.subtitle,p.title,p.short_synopsis,p.medium_synopsis].filter(Boolean).join(" ");return both(title,f)&&/commentary|live football|live coverage/i.test(title)&&Date.parse(b.start)<=Date.parse(f.kickoff_at)+30*60000&&Date.parse(b.end)>=Date.parse(f.kickoff_at)}).map((b:any)=>({station:name,title:b.programme?.display_titles?.subtitle||b.programme?.title||"Match commentary",url:"https://www.bbc.co.uk/sounds/play/live:"+id,source_url:url.replace(/\.json$/,""),source:"BBC published schedule"}));
 })]);
 const listings=checks.flatMap(x=>x.status==="fulfilled"?x.value:[]);
 return {status:listings.length?"confirmed":checks.every(x=>x.status==="rejected")?"unavailable":"not_found",listings,source:"BBC and talkSPORT published schedules",updated_at:new Date().toISOString()};
}
async function youtube(f:any,key:string){
 const q=f.home_team+" "+f.away_team+" watchalong";
 const search=await json("https://www.googleapis.com/youtube/v3/search?"+new URLSearchParams({part:"snippet",type:"video",eventType:"live",videoEmbeddable:"true",maxResults:"25",q,relevanceLanguage:"en",regionCode:"GB",key}));
 const ids=(search.items||[]).map((x:any)=>x.id?.videoId).filter((x:any)=>/^[A-Za-z0-9_-]{11}$/.test(x));
 if(!ids.length)return {status:"not_found",videos:[],updated_at:new Date().toISOString()};
 const d=await json("https://www.googleapis.com/youtube/v3/videos?"+new URLSearchParams({part:"snippet,liveStreamingDetails,status",id:ids.join(","),key}));
 const videos=(d.items||[]).filter((v:any)=>{const t=v.snippet?.title||"";const live=v.liveStreamingDetails;return /^[\w-]{11}$/.test(v.id)&&v.status?.embeddable===true&&v.snippet?.liveBroadcastContent==="live"&&live?.actualStartTime&&!live?.actualEndTime&&both(t,f)&&/watch\s*along|watch-along|fan commentary|live commentary|live reaction/i.test(t)&&!/\bfull match\b|\bfree stream\b|\bmatch footage\b|\bwatch the match live\b/i.test(t)}).map((v:any)=>({id:v.id,title:v.snippet.title,channel:v.snippet.channelTitle,viewers:v.liveStreamingDetails.concurrentViewers==null?null:Number(v.liveStreamingDetails.concurrentViewers)})).sort((a:any,b:any)=>(b.viewers??-1)-(a.viewers??-1)).slice(0,5);
 return {status:videos.length?"available":"not_found",videos,updated_at:new Date().toISOString()};
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const url=Deno.env.get("SUPABASE_URL")!,secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const jwt=req.headers.get("Authorization")?.replace(/^Bearer /i,"");if(!jwt)return reply({error:"Sign in required"},401);
  const {data:{user},error:authError}=await admin.auth.getUser(jwt);if(authError||!user)return reply({error:"Sign in required"},401);
  const body=await req.json(),id=String(body.fixture_id||"");if(!/^[0-9a-f-]{36}$/i.test(id))return reply({error:"Invalid fixture"},400);
  const {data:f}=await admin.from("fixtures").select("id,league_id,home_team,away_team,kickoff_at,status,external_provider,external_fixture_id").eq("id",id).maybeSingle();
  if(!f)return reply({error:"Fixture unavailable"},404);
  const {data:member}=await admin.from("league_members").select("user_id").eq("league_id",f.league_id).eq("user_id",user.id).eq("status","active").maybeSingle();
  if(!member)return reply({error:"Not a league member"},403);
  const now=Date.now(),delta=now-Date.parse(f.kickoff_at),stamp=dateUK(f.kickoff_at);
  const base="match-extra:v3:"+f.id+":"+stamp+":";
  const cached=async(section:string,ttl:number,run:()=>Promise<any>)=>{
   const k=base+section;const {data:old}=await admin.from("live_score_cache").select("payload,expires_at").eq("cache_key",k).maybeSingle();
   if(old&&Date.parse(old.expires_at)>now)return old.payload;
   let value;try{value=await run()}catch{value={status:"unavailable",reason:"Provider temporarily unavailable",updated_at:new Date().toISOString()}}
   await admin.from("live_score_cache").upsert({cache_key:k,provider:"match-extra",payload:value,fetched_at:new Date().toISOString(),expires_at:new Date(now+ttl).toISOString(),updated_at:new Date().toISOString()});
   return value;
  };
  // One YouTube search per fixture per 90-minute bucket, shared across every user.
  const getWatch=async()=>{
   const key=Deno.env.get("YOUTUBE_API_KEY");if(!key)return {status:"not_configured",videos:[]};
   if(delta< -45*60000||delta>180*60000)return {status:"outside_window",videos:[]};
   const bucket=Math.floor(now/5400000),k=base+"youtube:"+bucket;
   const {data:old}=await admin.from("live_score_cache").select("payload").eq("cache_key",k).maybeSingle();if(old)return old.payload;
   const {error}=await admin.from("live_score_cache").insert({cache_key:k,provider:"match-extra",payload:{status:"checking",videos:[]},fetched_at:new Date().toISOString(),expires_at:new Date((bucket+1)*5400000).toISOString(),updated_at:new Date().toISOString()});
   if(error)return {status:"checking",videos:[]};
   let value;try{value=await youtube(f,key)}catch{value={status:"unavailable",videos:[]}}
   await admin.from("live_score_cache").update({payload:value,updated_at:new Date().toISOString()}).eq("cache_key",k);
   return value;
  };
  const wantsMedia=body.section==="media",wantsStats=body.section==="stats";
  const [s,r,y]=await Promise.all([wantsMedia?null:delta< -90*60000?{status:"upcoming",source:"ESPN"}:cached("stats",delta>180*60000?3600000:75000,()=>combinedStats(f)),wantsStats?null:delta< -7*86400000||delta>180*60000?{status:"outside_window",listings:[]}:cached("radio",3600000,()=>radio(f)),wantsStats?null:getWatch()]);
  return reply({fixture_id:id,stats:s,radio:r,youtube:y});
 }catch{return reply({error:"Match extras temporarily unavailable"},503)}
});