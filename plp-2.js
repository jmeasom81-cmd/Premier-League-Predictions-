/* PLP 2.0: isolated decorations, never writes a prediction or changes a score. */
import {plpSupabase as sb} from './plp-client.js?v=1';
const q=(sel,el=document)=>el.querySelector(sel);
const el=(tag,cls,txt)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(txt!=null)x.textContent=txt;return x};
const ctxKey=()=>{const x=window.plpLeagueContext;return x?.userId&&x?.leagueId?x.userId+'|'+x.leagueId:''};
function resultKind(r){
 if(r.predicted_home==null||r.predicted_away==null)return 'missed';
 if(+r.predicted_home===+r.actual_home&&+r.predicted_away===+r.actual_away)return 'exact';
 return Math.sign(r.predicted_home-r.predicted_away)===Math.sign(r.actual_home-r.actual_away)?'correct':'wrong';
}
const completed=rows=>rows.filter(r=>r.actual_home!=null&&r.actual_away!=null).sort((a,b)=>Date.parse(b.kickoff_at)-Date.parse(a.kickoff_at)).slice(0,5).reverse();
let formCache=null,request=null,currentKey='';
function clearPrivate(){formCache=null;request=null;scoreBaseline.clear();scoreFlash.clear();document.querySelectorAll('.plp2FormSlot').forEach(s=>s.replaceChildren())}
function drawForm(){
 const slot=q('.plp2FormSlot'),ctx=window.plpLeagueContext,key=ctxKey();if(!slot||!key||document.body.classList.contains('plpVisitor'))return;
 const season='2026/27',now=Date.now();
 if(formCache?.key===key){
  const {data,at,unavailable}=formCache;
  const sig=key+'|'+JSON.stringify(data)+'|'+!!unavailable;if(slot.dataset.plp2Sig!==sig){
   slot.dataset.plp2Sig=sig;slot.replaceChildren(el('span','plp2FormLabel','Last 5 results'));
   if(!data.length)slot.append(el('span','plp2FormNote',unavailable?'Recent form temporarily unavailable':'No completed fixtures yet'));
   for(const row of data){
    const kind=resultKind(row),points=kind==='missed'?'–':(row.points!=null?String(row.points):'–');
    const label=kind==='exact'?'Exact score':kind==='correct'?'Correct outcome':kind==='wrong'?'Incorrect':'No prediction';
    const chip=el('span','plp2FormChip '+kind,points);chip.title=String(row.home_team||'Home')+' v '+String(row.away_team||'Away')+' · '+label+(points==='–'?'':' · '+points+' pts');chip.setAttribute('aria-label',chip.title);slot.append(chip);
   }
   if(data.length)slot.append(el('span','plp2FormNote','Oldest → newest · points'));
  }
  if(now-at<60000)return;
 }
 if(request?.key===key||formCache?.retryAfter>now)return;
 const entry={key};request=entry;
 sb.rpc('get_my_fixture_prediction_history',{p_league_id:ctx.leagueId,p_season:season}).then(({data,error})=>{
  if(request!==entry||ctxKey()!==key)return;
  if(error||!Array.isArray(data?.rows))throw Error('Form unavailable');
  formCache={key,data:completed(data.rows),at:Date.now()};queue();
 }).catch(()=>{if(request!==entry||ctxKey()!==key)return;if(!formCache||formCache.key!==key){formCache={key,data:[],at:0,unavailable:true,retryAfter:Date.now()+60000};const s=q('.plp2FormSlot');if(s){s.dataset.plp2Sig=key+'|[]|true';s.replaceChildren(el('span','plp2FormNote','Recent form temporarily unavailable'));}}else formCache.retryAfter=Date.now()+60000}).finally(()=>{if(request===entry)request=null});
}
function drawPodium(){
 const slot=q('#main .plp2PodiumSlot'),table=q('#main .plpOfficialTable');if(!slot||!table)return;
 const rows=[...table.querySelectorAll('tbody tr[data-plp-standing]')].slice(0,3);
 const leaders=rows.map(r=>({id:r.dataset.plpStanding,rank:r.cells[0]?.querySelector('b')?.textContent?.trim(),name:q('.plpTeamName',r)?.textContent?.trim(),points:r.cells[2]?.textContent?.trim()})).filter(x=>x.id&&x.name&&x.rank&&x.points!=null);
 const sig=JSON.stringify(leaders);if(slot.dataset.plp2Sig===sig)return;slot.dataset.plp2Sig=sig;slot.replaceChildren();if(!leaders.length)return;
 const grid=el('div','plp2Podium');grid.setAttribute('aria-label','Current top three');
 for(const l of leaders){const b=el('button','plp2PodiumTeam');b.type='button';b.setAttribute('aria-label','Position '+l.rank+', '+l.name+', '+l.points+' points — open team profile');b.append(el('span','plp2PodiumRank',l.rank),el('span','plp2PodiumName',l.name));const pts=el('span','plp2PodiumPts',l.points+' ');pts.append(el('small','','pts'));b.append(pts);b.addEventListener('click',()=>{const target=[...table.querySelectorAll('tr[data-plp-standing]')].find(r=>r.dataset.plpStanding===l.id);q('.plpTeamName',target||table)?.click()});grid.append(b)}
 slot.append(grid);
}
const scoreBaseline=new Map(),scoreFlash=new Map();
function scoreRow(r){
 const id=String(r?.appFixture?.fixture_id||r?.app_fixture_id||r?.fixture_id||r?.external_fixture_id||'');
 if(!id||r.home_score==null||r.away_score==null)return null;
 const h=Number(r.home_score),a=Number(r.away_score);if(!Number.isInteger(h)||!Number.isInteger(a)||h<0||a<0)return null;
 return {id,h,a,phase:r.phase};
}
function shouldFlash(old,n){return !!old&&['live','confirming'].includes(old.phase)&&['live','confirming'].includes(n.phase)&&((n.h===old.h+1&&n.a===old.a)||(n.a===old.a+1&&n.h===old.h))}
function recordScores(){
 if(!ctxKey())return;
 const now=Date.now();
 for(const r of window.getPLPMatchdaySnapshot?.()?.rows||[]){const n=scoreRow(r);if(!n)continue;const old=scoreBaseline.get(n.id);if(shouldFlash(old,n))scoreFlash.set(n.id,{value:n.h+':'+n.a,until:now+2600});else if(old&&(old.h!==n.h||old.a!==n.a||n.phase==='final'))scoreFlash.delete(n.id);scoreBaseline.set(n.id,n)}
 for(const [id,f] of scoreFlash)if(f.until<now)scoreFlash.delete(id);
}
function paintScores(){
 for(const x of document.querySelectorAll('[data-plp2-id][data-plp2-value]')){const f=scoreFlash.get(x.dataset.plp2Id);if(!f||f.value!==x.dataset.plp2Value||f.until<Date.now())continue;
  const token=String(f.until);if(x.dataset.plp2Animated===token)continue;x.dataset.plp2Animated=token;x.classList.add('plp2GoalFlash');setTimeout(()=>{if(x.dataset.plp2Animated===token)x.classList.remove('plp2GoalFlash')},Math.max(0,f.until-Date.now()));
 }
}
let activeView='',pending=false;
function draw(){
 pending=false;
 const key=ctxKey();if(key!==currentKey){clearPrivate();currentKey=key}
 const main=q('#main'),view=q('#nav button[data-v].active')?.dataset.v||'';
 if(main&&view!==activeView){activeView=view;if(view){main.classList.remove('plp2Entering');void main.offsetWidth;main.classList.add('plp2Entering')}}
 if(!key)return;
 recordScores();drawForm();drawPodium();paintScores();
}
function queue(){if(!pending){pending=true;requestAnimationFrame(draw)}}
new MutationObserver(queue).observe(document.body,{childList:true,subtree:true});
window.addEventListener('plp:matchday-snapshot',queue);
window.addEventListener('focus',queue);document.addEventListener('click',queue);
setInterval(()=>{if(document.visibilityState==='visible'&&q('.plp2FormSlot'))queue()},60000);
queue();
