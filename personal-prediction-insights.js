import { plpSupabase as sb } from './plp-client.js?v=1';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hasPick=r=>r.predicted_home!==null&&r.predicted_home!==undefined&&r.predicted_away!==null&&r.predicted_away!==undefined;
const pct=(n,d)=>d?Math.round(n/d*100)+'%':'—';
const f1=n=>Number(n).toFixed(1);
const date=v=>{try{return new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'Europe/London'}).format(new Date(v))}catch{return ''}};
const newest=(a,b)=>Date.parse(b.kickoff_at)-Date.parse(a.kickoff_at);
const exact=r=>hasPick(r)&&+r.predicted_home===+r.actual_home&&+r.predicted_away===+r.actual_away;
const correct=r=>hasPick(r)&&Math.sign(r.predicted_home-r.predicted_away)===Math.sign(r.actual_home-r.actual_away);
const result=(h,a)=>h>a?'W':h===a?'D':'L';
const cache=new Map(),inflight=new Map();
let epoch=0,lastAuthUser=null;

export function summary(rows){
 const submitted=rows.filter(hasPick),n=submitted.length;
 return {completed:rows.length,n,missed:rows.length-n,points:submitted.reduce((s,r)=>s+(Number(r.points)||0),0),exacts:submitted.filter(exact).length,correct:submitted.filter(correct).length,
  predictedGoals:n?submitted.reduce((s,r)=>s+Number(r.predicted_home)+Number(r.predicted_away),0)/n:null,
  actualGoals:n?submitted.reduce((s,r)=>s+Number(r.actual_home)+Number(r.actual_away),0)/n:null};
}
export function clubProfile(rows,club,venue){
 const games=rows.filter(r=>r.home_team===club||r.away_team===club).sort(newest);
 const picks=games.filter(hasPick),s=summary(games);
 const side=r=>r.home_team===club?'home':'away';
 const orient=r=>{const h=side(r)==='home';return {for: +(h?r.actual_home:r.actual_away),against:+(h?r.actual_away:r.actual_home),predFor:+(h?r.predicted_home:r.predicted_away),predAgainst:+(h?r.predicted_away:r.predicted_home)}};
 const avg=(k)=>picks.length?picks.reduce((sum,r)=>sum+orient(r)[k],0)/picks.length:null;
 const calls=['W','D','L'].map(k=>{const x=picks.filter(r=>{const o=orient(r);return result(o.predFor,o.predAgainst)===k});return {key:k,n:x.length,correct:x.filter(correct).length}});
 const dist=new Map();for(const r of picks){const o=orient(r),k=o.predFor+'–'+o.predAgainst;const a=dist.get(k)||{score:k,n:0,exacts:0};a.n++;if(exact(r))a.exacts++;dist.set(k,a)}
 const freq=[...dist.values()].sort((a,b)=>b.n-a.n||a.score.localeCompare(b.score));return {...s,club,venue,venueSummary:summary(games.filter(r=>side(r)===venue)),predFor:avg('predFor'),actualFor:avg('for'),predAgainst:avg('predAgainst'),actualAgainst:avg('against'),calls,popular:freq.filter(x=>x.n===freq[0]?.n).slice(0,3),latest:games.slice(0,5),recentForm:games.slice(0,5).map(r=>{const o=orient(r);return {result:result(o.for,o.against),score:o.for+'–'+o.against,opponent:side(r)==='home'?r.away_team:r.home_team,venue:side(r)==='home'?'H':'A',date:r.kickoff_at}})};
}
function card(title,content){return '<section class="piCard"><h4>'+esc(title)+'</h4>'+content+'</section>'}
const metric=(value,label)=>'<div class="piMetric"><b>'+esc(value)+'</b><span>'+esc(label)+'</span></div>';
const note=s=>'<p class="piNote">'+esc(s)+'</p>';
const line=(a,b)=>'<div class="piLine"><span>'+esc(a)+'</span><b>'+esc(b)+'</b></div>';
function css(){if(document.getElementById('pi-css'))return;const el=document.createElement('style');el.id='pi-css';el.textContent=
'.piDetails{margin:12px 0 8px;border:1px solid #d8cdef;border-radius:13px;background:#faf8ff;overflow:hidden}.piDetails>summary{cursor:pointer;list-style:none;padding:12px;display:flex;align-items:center;gap:10px;font-weight:800;color:#382068;font-size:13px}.piDetails>summary::-webkit-details-marker{display:none}.piDetails>summary:after{content:"+";margin-left:auto;font-size:18px}.piDetails[open]>summary:after{content:"−"}.piDetails[open]>summary{border-bottom:1px solid #e3dcef}.piBody{padding:9px;display:grid;gap:9px}.piCard{background:#fff;border:1px solid #e8e2f1;border-radius:12px;padding:12px;min-width:0}.piCard h4{font-size:14px;color:#241153;margin:0 0 8px}.piCard h5{font-size:12px;color:#392365;margin:12px 0 6px}.piNote{font-size:12px;line-height:1.45;color:#655e73;margin:6px 0}.piMetrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:8px 0}.piMetric{text-align:center;background:#f4f0fa;border-radius:9px;padding:8px 4px;min-width:0}.piMetric b{display:block;font-size:19px;color:#30205a;overflow-wrap:anywhere}.piMetric span{display:block;color:#696174;font-size:10px;line-height:1.2;margin-top:3px}.piLine{border-top:1px solid #f0edf4;display:flex;justify-content:space-between;gap:9px;padding:8px 0;font-size:12px;line-height:1.35}.piLine b{text-align:right;color:#30205a;max-width:55%}.piTip{border:1px solid #e8d9af;background:#fff9e9;border-radius:9px;padding:9px;font-size:12px;line-height:1.45;margin:7px 0}.piGood{background:#edf9f4;border-color:#cce8db}.piForm{display:flex;gap:5px;flex-wrap:wrap;margin:6px 0}.piForm span{display:flex;flex-direction:column;align-items:center;min-width:39px;gap:3px;font-size:10px;color:#6d6477}.piForm b{width:31px;padding:5px 0;border-radius:7px;text-align:center;background:#72697f;color:#fff;font-size:12px}.piForm .W{background:#08775c}.piForm .L{background:#b52c3c}.piRecent{border-top:1px solid #eeeaf3;padding:8px 0;display:grid;grid-template-columns:1fr auto;gap:6px;font-size:12px}.piRecent b{color:#2d1c55}.piRecent small{display:block;color:#655e73;margin-top:3px}.piSub{font-size:12px;color:#54486a;margin-bottom:2px}.piRetry{border:0;background:#4b269d;color:#fff;border-radius:8px;padding:8px 12px;font-weight:800;font-size:12px;cursor:pointer}.piDetails summary:focus-visible,.piRetry:focus-visible{outline:3px solid #ebc461;outline-offset:2px}';
 document.head.appendChild(el);
}
function tipFor(c,baseline){
 if(c.n<4)return note('Small sample: '+c.n+' submitted '+(c.n===1?'prediction':'predictions')+'. No trend label yet.');
 const parts=[];const diff=c.predFor-c.actualFor,ag=c.predAgainst-c.actualAgainst;
 if(Math.abs(diff)>=.4)parts.push('You have '+(diff>0?'overestimated':'underestimated')+' '+c.club+'’s goals by '+f1(Math.abs(diff))+' per fixture on average.');
 if(Math.abs(ag)>=.4)parts.push('You have '+(ag>0?'overestimated':'underestimated')+' goals they concede by '+f1(Math.abs(ag))+' per fixture on average.');
 if(baseline.n>=10){const d=c.correct/c.n-baseline.correct/baseline.n;if(d>=.15)parts.push('Your accuracy with this club is '+Math.round(d*100)+' percentage points above your season rate.');else if(d<=-.15)parts.push('Your accuracy with this club is '+Math.round(-d*100)+' percentage points below your season rate.');}
 return parts.length?'<div class="piTip">'+parts.map(esc).join(' ')+'</div>':note('No strong goal-bias or accuracy difference in the current sample.');
}
function recent(rows){return rows.length?rows.map(r=>'<div class="piRecent"><span><b>'+esc(r.home_team)+' v '+esc(r.away_team)+'</b><small>'+esc(date(r.kickoff_at))+' · Result '+esc(r.actual_home+'–'+r.actual_away)+' · '+(hasPick(r)?'Your pick '+esc(r.predicted_home+'–'+r.predicted_away):'No prediction')+'</small></span><b>'+esc(hasPick(r)?r.points+' pts':'—')+'</b></div>').join(''):note('No completed matches in this sample.')}
function clubCard(c,baseline,form){
 const v=c.venueSummary,history=Array.isArray(form)&&form.length?form.slice(0,5):c.recentForm;
 let content='<div class="piMetrics">'+metric(c.points,'Points earned')+metric(c.exacts,'Exact scores')+metric(pct(c.correct,c.n),'Outcome correct')+'</div>'+note(c.n+' of '+c.completed+' completed fixtures predicted'+(c.missed?' · '+c.missed+' missed':'')+'. Points include any applied Joker bonus.');
 content+=tipFor(c,baseline);
 content+='<h5>'+(c.venue==='home'?'When playing at home':'When playing away')+'</h5>'+line('Submitted / completed',v.n+' / '+v.completed)+line('Points / exacts',v.points+' / '+v.exacts)+line('Correct outcome',pct(v.correct,v.n));
 if(c.n){content+='<h5>Your goals versus actual goals</h5>'+line(c.club+' scored',f1(c.predFor)+' predicted · '+f1(c.actualFor)+' actual')+line(c.club+' conceded',f1(c.predAgainst)+' predicted · '+f1(c.actualAgainst)+' actual')+'<h5>Your calls for this club</h5>'+c.calls.map(x=>line(({W:'Win',D:'Draw',L:'Loss'})[x.key],x.correct+'/'+x.n+' correct'+(x.n?' ('+pct(x.correct,x.n)+')':''))).join('');
 if(c.popular.length)content+=line('Most-used club-relative pick'+(c.popular.length>1?'s':''),c.popular.map(x=>x.score+' ('+x.n+'×, '+x.exacts+' exact)').join(' · '))+note('Club’s goals shown first, even when playing away.');}
 content+='<h5>Last five results</h5>'+(history.length?'<div class="piForm">'+history.map(m=>'<span title="'+esc((m.opponent||'')+' '+m.score)+'"><b class="'+esc(m.result)+'">'+esc(m.result)+'</b>'+esc(m.score)+'</span>').join('')+'</div>'+note('Newest first · '+history.map(m=>m.opponent||'').join(' · ')):note('Recent form unavailable.'));
 content+='<h5>Your last five completed fixtures involving '+esc(c.club)+'</h5>'+recent(c.latest);
 return card(c.club,content);
}
function render(f,payload){
 const rows=(payload.rows||[]).filter(r=>r.fixture_id!==f.fixture_id&&Date.parse(r.kickoff_at)<Date.parse(f.kickoff_at)).sort(newest),season=summary(rows),home=clubProfile(rows,f.home_team,'home'),away=clubProfile(rows,f.away_team,'away');
 const meetings=rows.filter(r=>r.home_team===f.home_team&&r.away_team===f.away_team||r.home_team===f.away_team&&r.away_team===f.home_team);
 const last=summary(rows.filter(hasPick).slice(0,10));let top='<div class="piMetrics">'+metric(season.points,'Season points')+metric(pct(season.correct,season.n),'Outcome correct')+metric(season.exacts,'Exact scores')+'</div>'+note(season.n+' predictions from '+season.completed+' completed fixtures · '+payload.season+'. Correct outcomes include exact scores.');
 if(season.n>=10){top+=line('Last 10 predictions',last.points+' pts · '+pct(last.correct,last.n)+' correct')+line('Average total goals',f1(season.predictedGoals)+' predicted · '+f1(season.actualGoals)+' actual');}
 if(season.missed)top+=note(season.missed+' completed fixture'+(season.missed===1?' was':'s were')+' not predicted.');
 const insights=card('Your season',top)+clubCard(home,season,f.home_form)+clubCard(away,season,f.away_form);
 const h2h=Array.isArray(f.h2h)?f.h2h.slice(0,5):[];
 return insights+card('Head-to-head', '<h5>Your prediction history for this pairing</h5>'+recent(meetings)+(h2h.length?'<h5>Previous competitive meetings</h5>'+h2h.map(m=>line((m.home_team||'')+' v '+(m.away_team||'')+' · '+date(m.date),m.home_score+'–'+m.away_score)).join(''):note('Older competitive meetings can also be checked using the H2H button.')))+note('Private to your account. Based on completed official results and your saved scores. Historical patterns are not guarantees and no score is automatically selected.');
}
async function getHistory(ctx,season){
 const key=ctx.userId+'|'+ctx.leagueId+'|'+season,now=Date.now(),old=cache.get(key),generation=epoch;
 if(old&&now-old.at<120000)return old.data;
 if(inflight.has(key))return inflight.get(key);
 const promise=(async()=>{const {data,error}=await sb.rpc('get_my_fixture_prediction_history',{p_league_id:ctx.leagueId,p_season:season});if(error)throw error;if(!data||!Array.isArray(data.rows))throw Error('Invalid response');if(generation===epoch)cache.set(key,{data,at:Date.now()});return data})();
 inflight.set(key,promise);try{return await promise}finally{if(inflight.get(key)===promise)inflight.delete(key)}
}
async function open(panel){
 if(!panel?.isConnected||!panel.open)return;
 const f=window.getPLPPredictionFixture?.(panel.dataset.piFixture),ctx=window.plpLeagueContext,body=panel.querySelector('.piBody'),generation=epoch;
 if(!body||!f||!ctx?.userId||!ctx?.leagueId||ctx.role==='visitor')return;
 body.innerHTML=note('Loading your personal prediction record…');
 try{const data=await getHistory(ctx,f.season);if(panel.isConnected&&panel.open&&generation===epoch&&window.plpLeagueContext?.userId===ctx.userId&&window.plpLeagueContext?.leagueId===ctx.leagueId)body.innerHTML=render(f,data)}
 catch{if(panel.isConnected&&panel.open&&generation===epoch)body.innerHTML=note('Your prediction insights could not load yet.')+'<button class="piRetry" type="button" data-pi-retry>Retry</button>'}
}
if(typeof window!=='undefined'){
 css();
 document.addEventListener('toggle',e=>{if(e.target?.matches?.('details[data-pi-fixture]')&&e.target.open)open(e.target)},true);
 document.addEventListener('click',e=>{const b=e.target.closest?.('[data-pi-retry]');if(b)open(b.closest('details[data-pi-fixture]'))});
 sb.auth.onAuthStateChange((event,session)=>{const uid=session?.user?.id||null;if(event==='SIGNED_OUT'||(lastAuthUser!==null&&uid!==lastAuthUser)){epoch++;cache.clear();inflight.clear()}lastAuthUser=uid});
}
