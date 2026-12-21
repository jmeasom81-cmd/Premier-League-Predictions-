// Nicknames reflect confirmed season records, not private or upcoming predictions.
import {plpSupabase as sb} from './plp-client.js?v=1';
let cache=null,pending=null,labels=new Map();
export async function loadLeagueHistory(league, maxAge=30000){
 const uid=window.plpLeagueContext?.userId;
 const key=league+'|'+uid;
 if(cache?.key===key&&Date.now()-cache.at<maxAge)return cache.data;
 if(pending?.key===key)return pending.task;
 const task=(async()=>{
  const {data,error}=await sb.rpc('get_league_journey_current',{p_league_id:league});
  if(error)throw error;
  if(window.plpLeagueContext?.leagueId!==league||window.plpLeagueContext?.userId!==uid)throw Error('League changed');
  cache={key,at:Date.now(),data};labels=makeNicknames(data);decorateNicknames();return data;
 })();
 pending={key,task};try{return await task}finally{if(pending?.task===task)pending=null}
}
const n=v=>Number(v)||0, ratio=(a,b)=>n(b)>0?n(a)/n(b):0,pct=(a,b)=>Math.round(100*ratio(a,b))+'%';
export function makeNicknames(data){
 const rows=data?.nickname_stats||[],res=new Map(),used=new Set(),candidates=[];
 const full=rows.filter(r=>n(r.picks)>=Math.max(10,n(r.completed_matches)*.5));
 const add=(title,eligible,value,describe,weight=0)=>{
  const group=rows.filter(eligible).map(r=>({r,v:value(r)})).filter(x=>Number.isFinite(x.v));
  group.sort((a,b)=>b.v-a.v||String(a.r.entrant_id).localeCompare(String(b.r.entrant_id)));
  for(const {r,v} of group){
   const rank=group.filter(x=>x.v>v).length;
   const strength=1-rank/Math.max(1,group.length-1);
   candidates.push({id:r.entrant_id,title,why:describe(r),strength:strength+weight});
  }
 };
 const regular=r=>full.includes(r),has=r=>n(r.picks)>0;
 add('Top of the Tree',has,r=>n(r.total_points),r=>r.total_points+' confirmed league points this season.',.32);
 add('Mr Consistent',r=>regular(r)&&n(r.weeks)>=4&&n(r.avg_week)>=3,r=>-n(r.variation),r=>'Weekly points vary by just '+r.variation+' points (standard deviation), averaging '+r.avg_week+' across '+r.weeks+' completed matchweeks.',.18);
 add('The Nearly Man',regular,r=>ratio(r.near_exact,r.picks),r=>r.near_exact+' of '+r.picks+' confirmed predictions were just one goal away from the exact score.',.15);
 add('The 2–1 Specialist',r=>regular(r)&&n(r.two_one)>=10,r=>ratio(r.two_one,r.picks),r=>'Predicted 2–1 on '+r.two_one+' occasions ('+pct(r.two_one,r.picks)+' of confirmed picks).',.18);
 add('The Draw Diplomat',regular,r=>ratio(r.draw,r.picks),r=>r.draw+' draws predicted ('+pct(r.draw,r.picks)+').',.09);
 add('The Away Day Expert',r=>regular(r)&&n(r.away)>=10,r=>ratio(r.away_scored,r.away),r=>r.away_scored+' of '+r.away+' away-win calls scored points ('+pct(r.away_scored,r.away)+').');
 add('Home Comforts',regular,r=>ratio(r.home,r.picks),r=>r.home+' home wins predicted ('+pct(r.home,r.picks)+').');
 add('The Goal Glutton',regular,r=>n(r.goals),r=>'Averages '+r.goals+' predicted goals per match.');
 add('The Defensive Mind',regular,r=>ratio(r.low,r.picks),r=>r.low+' predictions of two total goals or fewer ('+pct(r.low,r.picks)+').');
 add('The Clean Sheet Collector',regular,r=>ratio(r.clean,r.picks),r=>r.clean+' calls included a team scoring zero ('+pct(r.clean,r.picks)+').');
 add('Both Teams Believer',regular,r=>ratio(r.btts,r.picks),r=>r.btts+' predictions had both teams scoring ('+pct(r.btts,r.picks)+').');
 add('The Sniper',regular,r=>ratio(r.exact_scores,r.picks),r=>r.exact_scores+' exact scores from '+r.picks+' confirmed picks ('+pct(r.exact_scores,r.picks)+').',.13);
 add('The Points Machine',regular,r=>ratio(r.scored,r.picks),r=>r.scored+' scoring picks from '+r.picks+' ('+pct(r.scored,r.picks)+').');
 add('The Weekend Warrior',r=>regular(r)&&n(r.weeks)>0,r=>n(r.best_week),r=>'Best completed matchweek: '+r.best_week+' points.');
 add('The Form Horse',regular,r=>n(r.recent_points),r=>r.recent_points+' points from the latest five confirmed predictions.');
 add('The 1–1 Enthusiast',r=>regular(r)&&n(r.one_one)>=5,r=>ratio(r.one_one,r.picks),r=>r.one_one+' predictions of 1–1 ('+pct(r.one_one,r.picks)+').');
 add('The Goal-Fest Fan',regular,r=>ratio(r.high,r.picks),r=>r.high+' predictions of four or more total goals ('+pct(r.high,r.picks)+').');
 add('The Goal Detective',regular,r=>-n(r.error),r=>'Average combined home/away score error of '+r.error+' goals per prediction.');
 add('The Regular',has,r=>ratio(r.picks,r.completed_matches),r=>r.picks+' predictions across '+r.completed_matches+' confirmed fixtures.');
 add('The Favourite Score Loyalist',r=>regular(r)&&r.favourite,r=>ratio(r.favourite.uses,r.picks),r=>'Favourite score '+r.favourite.home+'–'+r.favourite.away+', used '+r.favourite.uses+' times ('+pct(r.favourite.uses,r.picks)+').');
 add('The Home Turf Reader',r=>regular(r)&&n(r.home)>=10,r=>ratio(r.home_scored,r.home),r=>r.home_scored+' scoring home-win calls from '+r.home+' ('+pct(r.home_scored,r.home)+').');
 add('The Stalemate Reader',r=>regular(r)&&n(r.draw)>=10,r=>ratio(r.draw_scored,r.draw),r=>r.draw_scored+' scoring draw calls from '+r.draw+' ('+pct(r.draw_scored,r.draw)+').');
 add('The Road Tripper',regular,r=>ratio(r.away,r.picks),r=>r.away+' away wins predicted ('+pct(r.away,r.picks)+').');
 add('The Steady Earner',r=>regular(r)&&n(r.weeks)>0,r=>n(r.strong_weeks),r=>r.strong_weeks+' completed matchweeks with seven or more points.');
 add('The High-Score Hunter',r=>regular(r)&&n(r.high_exacts)>0,r=>n(r.high_exacts),r=>r.high_exacts+' exact scores in matches predicted to have four or more goals.');
 add('The Outcome Oracle',regular,r=>ratio(r.correct_outcomes,r.picks),r=>r.correct_outcomes+' one-point outcome calls, excluding exact scores.');
 add('The Big-Point Threat',regular,r=>ratio(3*n(r.exact_scores),r.total_points),r=>3*n(r.exact_scores)+' of '+r.total_points+' points came from exact scores.');
 // One descriptive title per team, one team per title. Reserve AI identity and low-activity labels.
 for(const r of rows){
  if(r.entrant_type==='ai'){res.set(String(r.entrant_id),{title:'The Algorithm',why:'AI entrant: '+n(r.total_points)+' confirmed points, '+n(r.exact_scores)+' exact scores from '+n(r.picks)+' predictions.'});used.add('The Algorithm')}
  else if(!regular(r)){const title=n(r.picks)===0?'The Waiting Game':'The Part-Time Pundit';res.set(String(r.entrant_id),{title:used.has(title)?'The Occasional Oracle':title,why:n(r.picks)+' predictions from '+n(r.completed_matches)+' confirmed fixtures.'});used.add(title)}
 }
 candidates.sort((a,b)=>b.strength-a.strength||a.title.localeCompare(b.title)||String(a.id).localeCompare(String(b.id)));
 for(const c of candidates)if(!res.has(String(c.id))&&!used.has(c.title)){res.set(String(c.id),c);used.add(c.title)}
 for(const r of rows)if(!res.has(String(r.entrant_id))){const f=r.favourite;res.set(String(r.entrant_id),{title:f?'The '+f.home+'–'+f.away+' Tactician':'The Contender',why:f?'Most frequent score: '+f.home+'–'+f.away+' on '+f.uses+' of '+r.picks+' confirmed predictions.':n(r.total_points)+' confirmed league points.'})}
 return res;
}
let serial=0;
function put(anchor,id){
 const meta=labels.get(String(id).replace(/^ai:/,''));if(!meta)return;
 const next=anchor.nextElementSibling;let holder=next?.classList.contains('plpNickname')?next:null;
 if(!holder){holder=document.createElement('span');holder.className='plpNickname';const b=document.createElement('button');b.type='button';b.className='plpNicknameButton';b.setAttribute('aria-expanded','false');const details=document.createElement('span');details.className='plpNicknameDetails';details.id='plp-nickname-'+ ++serial;details.hidden=true;b.setAttribute('aria-controls',details.id);b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();details.hidden=!details.hidden;b.setAttribute('aria-expanded',String(!details.hidden))});holder.append(b,details);anchor.after(holder)}
 const btn=holder.firstElementChild,details=holder.lastElementChild;if(btn.textContent!==meta.title+' ⓘ')btn.textContent=meta.title+' ⓘ';if(details.textContent!==meta.why)details.textContent=meta.why;
}
export function decorateNicknames(){
 if(!labels.size)return;
 for(const el of document.querySelectorAll('button[data-plp-team],button[data-mc3-team],[data-nickname-for]')){
  if(el.closest('.plpNickname')||el.parentElement?.closest('button,a,select'))continue;
  put(el,el.dataset.plpTeam||el.dataset.mc3Team||el.dataset.nicknameFor);
 }
}
const css=document.createElement('style');css.textContent='.plpNickname{display:block;line-height:1.3;margin:3px 0;max-width:100%;min-width:0}.plpNicknameButton{display:inline-block!important;background:#eee8fa!important;color:#54358d!important;border:1px solid #ded3f3!important;border-radius:9px!important;padding:3px 6px!important;font-size:10px!important;line-height:1.2!important;font-weight:750!important;text-align:left!important;white-space:normal!important;cursor:pointer}.plpNicknameButton:focus-visible{outline:2px solid #7451ba;outline-offset:2px}.plpNicknameDetails{display:block;color:#514365;background:#f6f2fc;border-radius:8px;font-size:11px!important;line-height:1.35;padding:6px;margin-top:4px;font-weight:500;max-width:220px;white-space:normal;overflow-wrap:anywhere}.plpNicknameDetails[hidden]{display:none!important}';document.head.append(css);
sb.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){cache=null;pending=null;labels.clear();document.querySelectorAll('.plpNickname').forEach(x=>x.remove())}});
