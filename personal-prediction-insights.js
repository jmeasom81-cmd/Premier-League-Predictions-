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
'.piSense{margin:10px 0;padding:10px;background:#fff;border:1px solid #d8cdef;border-radius:12px;color:#2e204b}.piSense[hidden]{display:none}.piSenseTitle{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:5px;font-size:13px}.piSenseTitle span{font-size:11px;color:#655e73}.piSenseSamples{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));text-align:center;font-size:10px;color:#6b6376;gap:4px}.piSenseMore{margin-top:8px;font-size:12px}.piSenseMore summary{color:#4b269d;font-weight:800;cursor:pointer;padding:5px 0}.piSenseMore h5{font-size:12px;margin:10px 0 5px}.piDetails{margin:12px 0 8px;border:1px solid #d8cdef;border-radius:13px;background:#faf8ff;overflow:hidden}.piDetails>summary{cursor:pointer;list-style:none;padding:12px;display:flex;align-items:center;gap:10px;font-weight:800;color:#382068;font-size:13px}.piDetails>summary::-webkit-details-marker{display:none}.piDetails>summary:after{content:"+";margin-left:auto;font-size:18px}.piDetails[open]>summary:after{content:"−"}.piDetails[open]>summary{border-bottom:1px solid #e3dcef}.piBody{padding:9px;display:grid;gap:9px}.piCard{background:#fff;border:1px solid #e8e2f1;border-radius:12px;padding:12px;min-width:0}.piCard h4{font-size:14px;color:#241153;margin:0 0 8px}.piCard h5{font-size:12px;color:#392365;margin:12px 0 6px}.piNote{font-size:12px;line-height:1.45;color:#655e73;margin:6px 0}.piMetrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:8px 0}.piMetric{text-align:center;background:#f4f0fa;border-radius:9px;padding:8px 4px;min-width:0}.piMetric b{display:block;font-size:19px;color:#30205a;overflow-wrap:anywhere}.piMetric span{display:block;color:#696174;font-size:10px;line-height:1.2;margin-top:3px}.piLine{border-top:1px solid #f0edf4;display:flex;justify-content:space-between;gap:9px;padding:8px 0;font-size:12px;line-height:1.35}.piLine b{text-align:right;color:#30205a;max-width:55%}.piTip{border:1px solid #e8d9af;background:#fff9e9;border-radius:9px;padding:9px;font-size:12px;line-height:1.45;margin:7px 0}.piGood{background:#edf9f4;border-color:#cce8db}.piForm{display:flex;gap:5px;flex-wrap:wrap;margin:6px 0}.piForm span{display:flex;flex-direction:column;align-items:center;min-width:39px;gap:3px;font-size:10px;color:#6d6477}.piForm b{width:31px;padding:5px 0;border-radius:7px;text-align:center;background:#72697f;color:#fff;font-size:12px}.piForm .W{background:#08775c}.piForm .L{background:#b52c3c}.piRecent{border-top:1px solid #eeeaf3;padding:8px 0;display:grid;grid-template-columns:1fr auto;gap:6px;font-size:12px}.piRecent b{color:#2d1c55}.piRecent small{display:block;color:#655e73;margin-top:3px}.piSub{font-size:12px;color:#54486a;margin-bottom:2px}.piRetry{border:0;background:#4b269d;color:#fff;border-radius:8px;padding:8px 12px;font-weight:800;font-size:12px;cursor:pointer}.piDetails summary:focus-visible,.piRetry:focus-visible{outline:3px solid #ebc461;outline-offset:2px}';
 document.head.appendChild(el);
}
function tipFor(c,baseline,ai=false){
 if(c.n<4)return note('Small sample: '+c.n+' submitted '+(c.n===1?'prediction':'predictions')+'. No trend label yet.');
 const parts=[];const diff=c.predFor-c.actualFor,ag=c.predAgainst-c.actualAgainst;
 if(Math.abs(diff)>=.4)parts.push((ai?'The AI has ':'You have ')+(diff>0?'overestimated':'underestimated')+' '+c.club+'’s goals by '+f1(Math.abs(diff))+' per fixture on average.');
 if(Math.abs(ag)>=.4)parts.push((ai?'The AI has ':'You have ')+(ag>0?'overestimated':'underestimated')+' goals they concede by '+f1(Math.abs(ag))+' per fixture on average.');
 if(baseline.n>=10){const d=c.correct/c.n-baseline.correct/baseline.n;if(d>=.15)parts.push((ai?'The AI’s accuracy with this club is ':'Your accuracy with this club is ')+Math.round(d*100)+' percentage points above '+(ai?'its':'your')+' season rate.');else if(d<=-.15)parts.push((ai?'The AI’s accuracy with this club is ':'Your accuracy with this club is ')+Math.round(-d*100)+' percentage points below '+(ai?'its':'your')+' season rate.');}
 return parts.length?'<div class="piTip">'+parts.map(esc).join(' ')+'</div>':note('No strong goal-bias or accuracy difference in the current sample.');
}
function recent(rows,ai=false){return rows.length?rows.map(r=>'<div class="piRecent"><span><b>'+esc(r.home_team)+' v '+esc(r.away_team)+'</b><small>'+esc(date(r.kickoff_at))+' · Result '+esc(r.actual_home+'–'+r.actual_away)+' · '+(hasPick(r)?(ai?'AI pick ':'Your pick ')+esc(r.predicted_home+'–'+r.predicted_away):'No prediction')+'</small></span><b>'+esc(hasPick(r)?r.points+' pts':'—')+'</b></div>').join(''):note('No completed matches in this sample.')}
function clubCard(c,baseline,form,ai=false){
 const v=c.venueSummary,history=Array.isArray(form)&&form.length?form.slice(0,5):c.recentForm;
 let content='<div class="piMetrics">'+metric(c.points,'Points earned')+metric(c.exacts,'Exact scores')+metric(pct(c.correct,c.n),'Outcome correct')+'</div>'+note(c.n+' of '+c.completed+' completed fixtures predicted'+(c.missed?' · '+c.missed+' missed':'')+'. Points include any applied Joker bonus.');
 content+=tipFor(c,baseline,ai);
 content+='<h5>'+(c.venue==='home'?'When playing at home':'When playing away')+'</h5>'+line('Submitted / completed',v.n+' / '+v.completed)+line('Points / exacts',v.points+' / '+v.exacts)+line('Correct outcome',pct(v.correct,v.n));
 if(c.n){content+='<h5>'+(ai?'AI':'Your')+' goals versus actual goals</h5>'+line(c.club+' scored',f1(c.predFor)+' predicted · '+f1(c.actualFor)+' actual')+line(c.club+' conceded',f1(c.predAgainst)+' predicted · '+f1(c.actualAgainst)+' actual')+'<h5>'+(ai?'AI':'Your')+' calls for this club</h5>'+c.calls.map(x=>line(({W:'Win',D:'Draw',L:'Loss'})[x.key],x.correct+'/'+x.n+' correct'+(x.n?' ('+pct(x.correct,x.n)+')':''))).join('');
 if(c.popular.length)content+=line('Most-used club-relative pick'+(c.popular.length>1?'s':''),c.popular.map(x=>x.score+' ('+x.n+'×, '+x.exacts+' exact)').join(' · '))+note('Club’s goals shown first, even when playing away.');}
 content+='<h5>Last five results</h5>'+(history.length?'<div class="piForm">'+history.map(m=>'<span title="'+esc((m.opponent||'')+' '+m.score)+'"><b class="'+esc(m.result)+'">'+esc(m.result)+'</b>'+esc(m.score)+'</span>').join('')+'</div>'+note('Newest first · '+history.map(m=>m.opponent||'').join(' · ')):note('Recent form unavailable.'));
 content+='<h5>'+(ai?'AI’s':'Your')+' last five completed fixtures involving '+esc(c.club)+'</h5>'+recent(c.latest,ai);
 return card(c.club,content);
}
function render(f,payload,kind='human'){
 const ai=kind==='ai';
 const rows=(payload.rows||[]).filter(r=>r.fixture_id!==f.fixture_id&&Date.parse(r.kickoff_at)<Date.parse(f.kickoff_at)).sort(newest),season=summary(rows),home=clubProfile(rows,f.home_team,'home'),away=clubProfile(rows,f.away_team,'away');
 const meetings=rows.filter(r=>r.home_team===f.home_team&&r.away_team===f.away_team||r.home_team===f.away_team&&r.away_team===f.home_team);
 const last=summary(rows.filter(hasPick).slice(0,10));let top='<div class="piMetrics">'+metric(season.points,'Season points')+metric(pct(season.correct,season.n),'Outcome correct')+metric(season.exacts,'Exact scores')+'</div>'+note(season.n+' predictions from '+season.completed+' completed fixtures · '+payload.season+'. Correct outcomes include exact scores.');
 if(season.n>=10){top+=line('Last 10 predictions',last.points+' pts · '+pct(last.correct,last.n)+' correct')+line('Average total goals',f1(season.predictedGoals)+' predicted · '+f1(season.actualGoals)+' actual');}
 if(season.missed)top+=note(season.missed+' completed fixture'+(season.missed===1?' was':'s were')+' not predicted.');
 const insights=card(ai?'AI season':'Your season',top)+clubCard(home,season,f.home_form,ai)+clubCard(away,season,f.away_form,ai);
 const h2h=Array.isArray(f.h2h)?f.h2h.slice(0,5):[];
 return insights+card('Head-to-head', '<h5>'+(ai?'AI':'Your')+' prediction history for this pairing</h5>'+recent(meetings,ai)+(h2h.length?'<h5>Previous competitive meetings</h5>'+h2h.map(m=>line((m.home_team||'')+' v '+(m.away_team||'')+' · '+date(m.date),m.home_score+'–'+m.away_score)).join(''):note('No older competitive meetings available in this dataset.')))+note(ai?'Based only on eligible AI predictions published before the deadline and completed official results. Historical patterns are not guarantees.':'Private to your account. Based on completed official results and your saved scores. Historical patterns are not guarantees. Suggested scores are editable drafts and are never automatically saved.');
}
async function getHistory(ctx,season,kind='human'){
 const key=ctx.userId+'|'+ctx.leagueId+'|'+season+'|'+kind,now=Date.now(),old=cache.get(key),generation=epoch;
 if(old&&now-old.at<120000)return old.data;
 if(inflight.has(key))return inflight.get(key);
 const promise=(async()=>{const {data,error}=await sb.rpc(kind==='ai'?'get_ai_fixture_prediction_history':'get_my_fixture_prediction_history',{p_league_id:ctx.leagueId,p_season:season});if(error)throw error;if(!data||!Array.isArray(data.rows))throw Error('Invalid response');if(generation===epoch)cache.set(key,{data,at:Date.now()});return data})();
 inflight.set(key,promise);try{return await promise}finally{if(inflight.get(key)===promise)inflight.delete(key)}
}
async function open(panel){
 if(!panel?.isConnected||!panel.open)return;
 const f=window.getPLPPredictionFixture?.(panel.dataset.piFixture),ctx=window.plpLeagueContext,body=panel.querySelector('.piBody'),generation=epoch,kind=panel.dataset.piKind==='ai'?'ai':'human';
 if(!body||!f||!ctx?.userId||!ctx?.leagueId||(kind==='human'&&ctx.role==='visitor'))return;
 body.innerHTML=note(kind==='ai'?'Loading AI prediction history…':'Loading your personal prediction record…');
 try{const data=await getHistory(ctx,f.season,kind);if(panel.isConnected&&panel.open&&generation===epoch&&window.plpLeagueContext?.userId===ctx.userId&&window.plpLeagueContext?.leagueId===ctx.leagueId)body.innerHTML=render(f,data,kind)}
 catch{if(panel.isConnected&&panel.open&&generation===epoch)body.innerHTML=note('Prediction insights could not load yet.')+'<button class="piRetry" type="button" data-pi-retry>Retry</button>'}
}

const validScore=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isInteger(Number(v))&&Number(v)>=0&&Number(v)<=20;
const sameScore=(a,b,h,g)=>Number(a)===h&&Number(b)===g;
const call=(h,a)=>Math.sign(h-a);
const outcomeName=n=>n>0?'Home win':n<0?'Away win':'Draw';
export function senseCheck(rows,f,h,a){
 const source=rows.filter(r=>r.fixture_id!==f.fixture_id&&Date.parse(r.kickoff_at)<Date.parse(f.kickoff_at)&&r.actual_home!=null&&r.actual_away!=null);
 const picked=source.filter(hasPick),same=picked.filter(r=>sameScore(r.predicted_home,r.predicted_away,h,a)),outcome=call(h,a),sameOutcome=picked.filter(r=>call(r.predicted_home,r.predicted_away)===outcome);
 const home=source.filter(r=>r.home_team===f.home_team),away=source.filter(r=>r.away_team===f.away_team);
 const actualFrequency=rs=>({n:rs.length,exact:rs.filter(r=>sameScore(r.actual_home,r.actual_away,h,a)).length,outcome:rs.filter(r=>call(r.actual_home,r.actual_away)===outcome).length});
 const ownFrequency=rs=>{const matches=rs.filter(hasPick).filter(r=>call(r.predicted_home,r.predicted_away)===outcome);return {n:matches.length,correct:matches.filter(correct).length}};
 const homeProfile=clubProfile(source,f.home_team,'home'),awayProfile=clubProfile(source,f.away_team,'away');
 return {score:h+'–'+a,outcome:outcomeName(outcome),league:actualFrequency(source),home:actualFrequency(home),away:actualFrequency(away),exact:{n:same.length,correct:same.filter(exact).length},sameOutcome:{n:sameOutcome.length,correct:sameOutcome.filter(correct).length},homeOwn:ownFrequency(home),awayOwn:ownFrequency(away),homeProfile,awayProfile,baseline:summary(source)};
}
const frac=(n,d)=>d?n+'/'+d+' ('+pct(n,d)+')':'No sample';
function senseHtml(s,f,kind){
 const ai=kind==='ai',who=ai?'AI':'Your',bias=[];
 for(const c of [s.homeProfile,s.awayProfile]){
  const diff=c.predFor-c.actualFor;
  if(c.n>=4&&Math.abs(diff)>=.4)bias.push((ai?'The AI has':'You have')+' '+(diff>0?'overestimated':'underestimated')+' '+c.club+'’s goals by '+f1(Math.abs(diff))+' per game across '+c.n+' picks.');
 }
 if(!bias.length&&s.sameOutcome.n>=5&&s.baseline.n>=10){
  const delta=s.sameOutcome.correct/s.sameOutcome.n-s.baseline.correct/s.baseline.n;
  if(Math.abs(delta)>=.15)bias.push((ai?'The AI’s':'Your')+' '+s.outcome.toLowerCase()+' calls have been '+Math.round(Math.abs(delta)*100)+' percentage points '+(delta>0?'more':'less')+' accurate than '+(ai?'its':'your')+' season average.');
 }
 const compact='<div class="piSenseTitle"><b>🔍 '+(ai?'AI ':'')+'Prediction Sense Check</b><span>'+esc(s.score)+' · '+esc(s.outcome)+'</span></div><div class="piMetrics">'+metric(s.league.n?pct(s.league.exact,s.league.n):'—','Actual score frequency')+metric(s.exact.n?pct(s.exact.correct,s.exact.n):'—',who+' exact hit rate')+metric(s.sameOutcome.n?pct(s.sameOutcome.correct,s.sameOutcome.n):'—',who+' outcome accuracy')+'</div><div class="piSenseSamples"><span>'+esc(s.league.exact+'/'+s.league.n+' results')+'</span><span>'+esc(s.exact.correct+'/'+s.exact.n+' same picks')+'</span><span>'+esc(s.sameOutcome.correct+'/'+s.sameOutcome.n+' calls')+'</span></div>';
 const sampleSmall=s.exact.n<5||s.sameOutcome.n<5;
 return compact+(bias.length?'<div class="piTip">'+esc(bias[0])+'</div>':'')+(sampleSmall?note('Small personal sample for this score or outcome; treat the figures cautiously.'):'')+'<details class="piSenseMore"><summary>Why these figures?</summary><h5>Actual results this season</h5>'+line('League · exact '+s.score,frac(s.league.exact,s.league.n))+line('League · '+s.outcome,frac(s.league.outcome,s.league.n))+line(f.home_team+' at home · exact',frac(s.home.exact,s.home.n))+line(f.home_team+' at home · outcome',frac(s.home.outcome,s.home.n))+line(f.away_team+' away · exact',frac(s.away.exact,s.away.n))+line(f.away_team+' away · outcome',frac(s.away.outcome,s.away.n))+'<h5>'+who+' previous calls for this outcome</h5>'+line('All league fixtures',frac(s.sameOutcome.correct,s.sameOutcome.n))+line(f.home_team+' at home',frac(s.homeOwn.correct,s.homeOwn.n))+line(f.away_team+' away',frac(s.awayOwn.correct,s.awayOwn.n))+(bias.length>1?note(bias[1]):'')+note('Historical frequencies and prior accuracy, not a calibrated forecast or guarantee. This does not change the score you enter.')+'</details>'+note('Historical rates, not a probability of this match.');
}
const senseStates=new WeakMap();
async function updateSense(panel,force=false){
 if(!panel?.isConnected)return;
 const f=window.getPLPPredictionFixture?.(panel.dataset.piSense),ctx=window.plpLeagueContext,kind=panel.dataset.piKind==='ai'?'ai':'human';
 if(!f||!ctx?.userId||!ctx?.leagueId||(kind==='human'&&ctx.role==='visitor'))return;
 let h,a;
 if(kind==='ai'){
  if(f.ai_home_score==null||f.ai_away_score==null||!f.ai_published_at||Date.parse(f.ai_published_at)>Date.now()){panel.hidden=true;return}
  h=f.ai_home_score;a=f.ai_away_score;
 }else{
  h=document.getElementById('h-'+f.fixture_id)?.value;a=document.getElementById('a-'+f.fixture_id)?.value;
 }
 const old=senseStates.get(panel)||{},key=String(h)+'|'+String(a),serial=(old.serial||0)+1;
 if(!force&&old.key===key)return;
 senseStates.set(panel,{key,serial});panel.hidden=false;
 if(!validScore(h)||!validScore(a)){panel.innerHTML=note('Enter both scores to see your Prediction Sense Check.');return}
 panel.innerHTML=note('Checking completed results and '+(kind==='ai'?'AI':'your')+' prediction history…');
 const generation=epoch;
 try{
  const data=await getHistory(ctx,f.season,kind);
  if(panel.isConnected&&senseStates.get(panel)?.serial===serial&&generation===epoch&&window.plpLeagueContext?.userId===ctx.userId&&window.plpLeagueContext?.leagueId===ctx.leagueId)panel.innerHTML=senseHtml(senseCheck(data.rows,f,+h,+a),f,kind);
 }catch{if(panel.isConnected&&generation===epoch&&senseStates.get(panel)?.serial===serial)panel.innerHTML=note('Sense check temporarily unavailable.')+'<button class="piRetry" type="button" data-pi-sense-retry>Retry</button>'}
}
function attachSense(){
 const main=document.getElementById('main');if(!main)return;
 const scan=node=>{if(node.nodeType!==1)return;const update=p=>{if(!p.closest('details.slSenseFold:not([open])'))updateSense(p)};if(node.matches?.('[data-pi-sense]'))update(node);node.querySelectorAll?.('[data-pi-sense]').forEach(update)};
 scan(main);
 new MutationObserver(records=>{for(const record of records)for(const n of record.addedNodes)scan(n)}).observe(main,{childList:true,subtree:true});
 document.addEventListener('input',e=>{const t=e.target;if(t?.matches?.('input[type="number"]')&&/^[ha]-/.test(t.id)){const p=t.closest('.fixture')?.querySelector('[data-pi-sense]');if(p){const fold=p.closest('.slSenseFold');if(!fold||fold.open)updateSense(p)}}});
 document.addEventListener('toggle',e=>{if(e.target?.matches?.('details.slSenseFold')&&e.target.open){const p=e.target.querySelector('[data-pi-sense]');if(p)updateSense(p)}},true);
 document.addEventListener('click',e=>{const b=e.target.closest?.('[data-pi-sense-retry]');if(b)updateSense(b.closest('[data-pi-sense]'),true)});
}


// Pick guide: predicts the player's habits, not the result. Only completed, previously
// submitted personal picks are considered. Drafts are never written to any database.
export function earlierResults(rows,f,now=Date.now()){
 const cutoff=Math.min(Date.parse(f.kickoff_at),now);
 if(!Number.isFinite(cutoff))return [];
 return rows.filter(r=>String(r.fixture_id)!==String(f.fixture_id)&&Date.parse(r.kickoff_at)<cutoff&&validScore(r.actual_home)&&validScore(r.actual_away));
}
export function habitSuggestion(rows,f,now=Date.now()){
 const source=earlierResults(rows,f,now),picked=source.filter(r=>hasPick(r)&&validScore(r.predicted_home)&&validScore(r.predicted_away));
 if(picked.length<3)return {pick:null,n:picked.length};
 const home=picked.filter(r=>r.home_team===f.home_team||r.away_team===f.home_team);
 const away=picked.filter(r=>r.home_team===f.away_team||r.away_team===f.away_team);
 const pair=picked.filter(r=>(r.home_team===f.home_team&&r.away_team===f.away_team)||(r.home_team===f.away_team&&r.away_team===f.home_team));
 const ageWeight=r=>1+.5*Math.pow(.5,Math.max(0,(now-Date.parse(r.kickoff_at))/86400000)/45);
 const orient=(r,club,side)=>{const same=side==='home'?r.home_team===club:r.away_team===club;return same?[+r.predicted_home,+r.predicted_away]:[+r.predicted_away,+r.predicted_home]};
 const weights=new Map(),raw=new Map();
 const add=(rs,weight,club,side)=>{
  if(!rs.length||!weight)return;
  const dist=new Map();let total=0;
  for(const r of rs){
   const target=club?orient(r,club,side):[+r.predicted_home,+r.predicted_away],key=target.join(':');
   const venue=club&&(side==='home'?r.home_team===club:r.away_team===club),w=ageWeight(r)*(venue?1.9:1);
   dist.set(key,(dist.get(key)||0)+w);total+=w;
   if(!club)raw.set(key,(raw.get(key)||0)+1);
  }
  for(const [key,w] of dist)weights.set(key,(weights.get(key)||0)+weight*w/total);
 };
 add(picked,.32,null,null);add(home,.34*Math.min(1,home.length/7),f.home_team,'home');add(away,.34*Math.min(1,away.length/7),f.away_team,'away');
 // A previous pairing is useful, but a single game must not dominate.
 add(pair,.16*Math.min(1,pair.length/3),f.home_team,'home');
 const ordered=[...weights].sort((a,b)=>b[1]-a[1]||(raw.get(b[0])||0)-(raw.get(a[0])||0)||a[0].localeCompare(b[0]));
 if(!ordered.length)return {pick:null,n:picked.length};
 const score=ordered[0][0].split(':').map(Number);
 return {pick:score,n:picked.length,homeN:home.length,awayN:away.length,homeMatches:home.filter(r=>orient(r,f.home_team,'home').join(':')===ordered[0][0]).length,awayMatches:away.filter(r=>orient(r,f.away_team,'away').join(':')===ordered[0][0]).length,overallMatches:raw.get(ordered[0][0])||0,pairN:pair.length,distribution:Object.fromEntries(ordered.map(([k,w])=>[k,w/ordered.reduce((sum,x)=>sum+x[1],0)]))};
}
// Football results drive score probabilities; personal preferences only break close ties.
export function intelligentSuggestion(rows,f,now=Date.now()){
 const source=[...new Map(earlierResults(rows,f,now).map((r,i)=>[r.fixture_id??i,r])).values()];
 const habit=habitSuggestion(source,f,now),cutoff=Math.min(now,Date.parse(f.kickoff_at));
 const home=source.filter(r=>r.home_team===f.home_team||r.away_team===f.home_team);
 const away=source.filter(r=>r.home_team===f.away_team||r.away_team===f.away_team);
 const evidence={n:habit.n,homeN:home.length,awayN:away.length};
 if(source.length<24||home.length<3||away.length<3)
  return {...evidence,pick:habit.pick,mode:habit.pick?'habit':'none'};
 const weight=r=>Math.pow(.5,Math.max(0,(cutoff-Date.parse(r.kickoff_at))/86400000)/60);
 let total=0,hs=0,as=0;
 for(const r of source){const w=weight(r);total+=w;hs+=w*Number(r.actual_home);as+=w*Number(r.actual_away)}
 const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
 const lgH=clamp((hs+5*1.55)/(total+5),.7,2.5),lgA=clamp((as+5*1.22)/(total+5),.6,2.3);
 const strengths=(rs,club,targetHome)=>{
  let wSum=0,attack=0,defence=0;
  for(const r of rs){
   const atHome=r.home_team===club,w=weight(r)*(atHome===targetHome?1:.55);
   wSum+=w;
   attack+=w*Number(atHome?r.actual_home:r.actual_away)/(atHome?lgH:lgA);
   defence+=w*Number(atHome?r.actual_away:r.actual_home)/(atHome?lgA:lgH);
  }
  return {attack:(attack+3)/(wSum+3),defence:(defence+3)/(wSum+3)};
 };
 const H=strengths(home,f.home_team,true),A=strengths(away,f.away_team,false);
 const muH=clamp(lgH*H.attack*A.defence,.25,4.5),muA=clamp(lgA*A.attack*H.defence,.25,4.5);
 const poisson=mu=>{const p=[Math.exp(-mu)];for(let i=1;i<=20;i++)p.push(p[i-1]*mu/i);return p};
 const ph=poisson(muH),pa=poisson(muA),normal=ph.reduce((a,b)=>a+b,0)*pa.reduce((a,b)=>a+b,0);
 const scores=[],outcomes={home:0,draw:0,away:0};
 for(let h=0;h<ph.length;h++)for(let a=0;a<pa.length;a++){
  const probability=ph[h]*pa[a]/normal,outcome=h>a?'home':h<a?'away':'draw';
  outcomes[outcome]+=probability;scores.push({h,a,probability,outcome});
 }
 // Expected points = one for a correct outcome plus two extra for exact.
 const influence=.08*Math.min(1,habit.n/15);
 for(const score of scores){
  score.expected=outcomes[score.outcome]+2*score.probability;
  score.rank=score.expected+influence*(habit.distribution?.[score.h+':'+score.a]||0);
 }
 scores.sort((a,b)=>b.rank-a.rank||b.probability-a.probability||a.h+a.a-b.h-b.a);
 const best=scores[0];
 return {...evidence,pick:[best.h,best.a],mode:'model',outcomes,expectedPoints:best.expected,exactProbability:best.probability,meanHome:muH,meanAway:muA};
}
export function pickConsiderations(rows,f,h,a,now=Date.now()){
 const source=earlierResults(rows,f,now),s=senseCheck(source,f,h,a);
 const picked=source.filter(hasPick),overall=s.baseline.n?s.baseline.correct/s.baseline.n:null;
 const same=s.sameOutcome,own=s.exact;
 const evidence=[];
 if(same.n>=5&&overall!==null){
  const delta=same.correct/same.n-overall;
  evidence.push({text:'Your '+s.outcome.toLowerCase()+' calls: '+same.correct+'/'+same.n+' correct ('+pct(same.correct,same.n)+'), vs '+pct(s.baseline.correct,s.baseline.n)+' overall.'+(delta<=-.1?' Reconsider the winner.':delta>=.1?' This is one of your stronger outcomes.':'')});
 }else if(same.n>0)evidence.push({text:'Your '+s.outcome.toLowerCase()+' calls: '+same.correct+'/'+same.n+' correct. Small sample — take care.'});
 const profiles=[{c:s.homeProfile,goal:h},{c:s.awayProfile,goal:a}];
 const biases=profiles.filter(x=>x.c.n>=4).map(({c,goal})=>({club:c.club,n:c.n,diff:c.predFor-c.actualFor,goal,actual:c.actualFor})).filter(b=>Math.abs(b.diff)>=.35).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff));
 if(biases.length){
  const b=biases[0],adjust=b.diff<0&&b.goal<b.actual?' Consider giving them another goal.':b.diff>0&&b.goal>b.actual?' Consider reducing their goal total.':' Recheck their goal total.';
  evidence.unshift({text:'You have '+(b.diff>0?'overestimated':'underestimated')+' '+b.club+'’s goals by '+f1(Math.abs(b.diff))+' per game ('+b.n+' picks).'+adjust});
 }else if(picked.length>=5&&Math.abs(s.baseline.predictedGoals-s.baseline.actualGoals)>=.35){
  const diff=s.baseline.predictedGoals-s.baseline.actualGoals;evidence.unshift({text:'Your predictions average '+f1(s.baseline.predictedGoals)+' goals, actual games '+f1(s.baseline.actualGoals)+'. Consider '+(diff>0?'a lower':'a higher')+' goal total.'});
 }
 if(!evidence.length&&picked.length<5)evidence.push({text:'Not enough completed personal picks yet for a reliable trend. Use club form and your own judgement.'});
 if(!evidence.length)evidence.push({text:'No clear goals bias in your completed predictions. Check the club form before deciding.'});
 return {outcome:s.outcome,exact:own,actual:s.league,baseline:s.baseline,items:evidence.slice(0,2).map(x=>x.text)};
}
const guideStates=new WeakMap(),manualDrafts=new Map();
const guideContext=()=>{const c=window.plpLeagueContext;return c?.userId&&c?.leagueId?String(c.userId)+'|'+String(c.leagueId):''};
const savedKey=f=>f.your_home_score!=null&&f.your_away_score!=null?String(f.your_home_score)+':'+String(f.your_away_score):'';
const editable=(f,h,a)=>!!h&&!!a&&!h.disabled&&!a.disabled&&Date.now()>=Date.parse(f.prediction_open_at)&&Date.now()<Date.parse(f.prediction_lock_at)&&!['completed','postponed','cancelled'].includes(f.fixture_status)&&f.result_home_score==null&&f.result_away_score==null;
const guideInputs=f=>[document.getElementById('h-'+f.fixture_id),document.getElementById('a-'+f.fixture_id)];
function guideSummary(check,ai){
 const fragments=[];
 if(check.exact.n)fragments.push('Exact: '+check.exact.correct+'/'+check.exact.n+' previous calls');
 if(check.actual.n)fragments.push('This score occurred '+check.actual.exact+'/'+check.actual.n+' times this season');
 return '<div class="plpGuideHeading"><b>'+(ai?'AI performance check':'Things to consider')+'</b><span>'+esc(check.outcome)+'</span></div><ul>'+check.items.map(line=>'<li>'+esc(ai?line.replace(/^You have /,'The AI has ').replace(/^Your /,'The AI’s ').replace(/^Your predictions /,'The AI’s predictions ').replace('personal picks','AI picks'):line)+'</li>').join('')+'</ul>'+(fragments.length?'<div class="plpGuideEvidence">'+esc(fragments.join(' · '))+'</div>':'');
}
function applyDraftStatus(panel,f,h,a){
 const card=panel.closest('.fixture'),status=card?.querySelector('[data-plp-pick-status]'),button=card?.querySelector('[data-plp-save-prediction]');
 const base=savedKey(f),changed=h.value+':'+a.value!==base,hasEntry=h.value!==''||a.value!=='',valid=validScore(h.value)&&validScore(a.value);
 const isDraft=base?changed:hasEntry;
 if(status){
  if(isDraft)status.innerHTML='<strong>'+(base?'UNSAVED CHANGES':'DRAFT – NOT SAVED')+'</strong><small>'+esc(base?'Your saved pick is '+base.replace(':','–')+'. Save changes to update it.':'This prediction is not saved and won’t count yet.')+'</small>';
  else status.textContent=base?'✓ Saved prediction '+base.replace(':','–'):'No prediction saved';
  status.classList.toggle('saved',!!base&&!changed);
  status.classList.toggle('plpDraftStatus',isDraft);
 }
 card?.classList.toggle('plpHasDraft',isDraft);
 if(button){button.textContent=base?(changed?'Save changes':'Update prediction'):'Save pick';button.setAttribute('aria-label',valid?'Save prediction for '+f.home_team+' vs '+f.away_team:'Enter both scores, then save prediction')}
}
async function drawGuide(panel,force=false){
 if(!panel?.isConnected)return;
 const f=window.getPLPPredictionFixture?.(panel.dataset.plpGuide),ctx=window.plpLeagueContext,key=guideContext(),ai=panel.dataset.plpGuideKind==='ai';
 if(!f||!key||(!ai&&ctx.role==='visitor'))return;
 if(ai&&(f.ai_home_score==null||f.ai_away_score==null||!f.ai_published_at||Date.parse(f.ai_published_at)>Date.now())){panel.hidden=true;return}
 const [h,a]=ai?[null,null]:guideInputs(f),base=savedKey(f),draftKey=key+'|'+String(f.fixture_id),old=guideStates.get(panel)||{};
 if(!ai&&!editable(f,h,a)){panel.hidden=true;return}
 panel.hidden=false;
 if(!ai&&!old.initialised&&manualDrafts.has(draftKey)){
  const d=manualDrafts.get(draftKey);
  if(d.base===base){h.value=d.h;a.value=d.a;panel.dataset.plpGuideEdited='1'}else manualDrafts.delete(draftKey);
 }
 if(!ai)applyDraftStatus(panel,f,h,a);
 const pickKey=ai?f.ai_home_score+':'+f.ai_away_score:h.value+':'+a.value;
 if(!force&&old.key===pickKey)return;
 const serial=(old.serial||0)+1;guideStates.set(panel,{key:pickKey,serial,initialised:true});
 const generation=epoch,stillHere=()=>panel.isConnected&&guideStates.get(panel)?.serial===serial&&generation===epoch&&guideContext()===key;
 try{
  const data=await getHistory(ctx,f.season,ai?'ai':'human');
  if(!stillHere())return;
  const rows=data.rows,suggestion=ai?null:intelligentSuggestion(rows,f),latest=window.getPLPPredictionFixture?.(f.fixture_id);
  if(!ai&&(!latest||!editable(latest,h,a)||savedKey(latest)!==base)){panel.hidden=true;return}
  let draft=false;
  if(!ai&&!base&&!panel.dataset.plpGuideEdited&&h.value===''&&a.value===''&&suggestion.pick){
   h.value=String(suggestion.pick[0]);a.value=String(suggestion.pick[1]);panel.dataset.plpGuideAuto='1';draft=true;
   guideStates.set(panel,{key:h.value+':'+a.value,serial,initialised:true});
  }
  const hv=ai?f.ai_home_score:h.value,av=ai?f.ai_away_score:a.value,valid=validScore(hv)&&validScore(av);
  let html='';
  if(!ai){
   applyDraftStatus(panel,f,h,a);
   if(!base&&suggestion.pick){
    const score=suggestion.pick.join('–'),same=valid&&+hv===suggestion.pick[0]&&+av===suggestion.pick[1];
    const details=suggestion.mode==='model'
     ? 'Based on recent results, home/away form and goals scored/conceded. '+(suggestion.n>=3?'Personalised using your own '+suggestion.n+' past predictions to help choose between close score suggestions. ':'Not enough personal prediction history yet; this draft uses football results only. ')+'Estimated outcome: home '+pct(suggestion.outcomes.home,1)+' · draw '+pct(suggestion.outcomes.draw,1)+' · away '+pct(suggestion.outcomes.away,1)+'.'
     : 'Limited football history; this personal draft uses your own '+suggestion.n+' previous predictions.';
    html+='<div class="plpGuideSuggest"><b>'+esc((same?'Your personal draft: ':'Your original personal draft: ')+score)+'</b><small>'+esc(details)+'</small><small class="plpDraftInstruction">Edit either score if you wish. Tap Save pick to submit your score.</small></div>';
   }else if(!base){html+=note('Not enough completed match history for a reliable draft. Enter your own score and tap Save pick.')}
   
  }
  if(valid)html+=guideSummary(pickConsiderations(rows,f,+hv,+av),ai);
  else if(base||suggestion?.pick)html+=note('Enter both scores to see what to consider.');
  panel.innerHTML=html;
  if(draft){const sense=panel.closest('.fixture')?.querySelector('[data-pi-sense]');if(sense&&!sense.closest('details.slSenseFold:not([open])'))updateSense(sense)}
 }catch{
  if(stillHere())panel.innerHTML=note('Personal prediction history is temporarily unavailable. You can still enter and save a score.')+'<button class="piRetry" type="button" data-plp-guide-retry>Retry</button>';
 }
}
function attachGuide(){
 const main=document.getElementById('main');if(!main)return;
 const scan=node=>{if(node.nodeType!==1)return;if(node.matches?.('[data-plp-guide]'))drawGuide(node);node.querySelectorAll?.('[data-plp-guide]').forEach(p=>drawGuide(p))};
 scan(main);new MutationObserver(records=>{for(const r of records)for(const node of r.addedNodes)scan(node)}).observe(main,{childList:true,subtree:true});
 document.addEventListener('input',e=>{
  const t=e.target;if(!t?.matches?.('input[type="number"]')||!/^[ha]-/.test(t.id))return;
  const panel=t.closest('.plpPickEditable')?.querySelector('[data-plp-guide]'),f=window.getPLPPredictionFixture?.(panel?.dataset.plpGuide);
  if(!panel||!f)return;const [h,a]=guideInputs(f);if(!editable(f,h,a))return;
  panel.dataset.plpGuideEdited='1';manualDrafts.set(guideContext()+'|'+String(f.fixture_id),{base:savedKey(f),h:h.value,a:a.value});applyDraftStatus(panel,f,h,a);drawGuide(panel,true);
 });
 document.addEventListener('click',e=>{const b=e.target.closest?.('[data-plp-guide-retry]');if(b)drawGuide(b.closest('[data-plp-guide]'),true)});
 window.addEventListener('plp:prediction-saved',e=>manualDrafts.delete(guideContext()+'|'+String(e.detail?.fixtureId)));
}

if(typeof window!=='undefined'){
 css();attachSense();attachGuide();
 document.addEventListener('toggle',e=>{if(e.target?.matches?.('details[data-pi-fixture]')&&e.target.open)open(e.target)},true);
 document.addEventListener('click',e=>{const b=e.target.closest?.('[data-pi-retry]');if(b)open(b.closest('details[data-pi-fixture]'))});
 sb.auth.onAuthStateChange((event,session)=>{const uid=session?.user?.id||null;if(event==='SIGNED_OUT'||(lastAuthUser!==null&&uid!==lastAuthUser)){epoch++;cache.clear();inflight.clear();manualDrafts.clear()}lastAuthUser=uid});
}
