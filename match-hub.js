import { plpSupabase as sb } from './plp-client.js?v=1';
import { renderJokerBadge, hasValidPrediction, renderMissingPredictions } from './prediction-outcomes.js?v=20261229missing';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const idOf=p=>String(p?.user_id||p?.entrant_id||p?.ai_team_id||'');
const hasPick=hasValidPrediction;
const hasScore=r=>r?.home_score!=null&&r?.away_score!=null;
const points=(p,h,a)=>!hasPick(p)||h==null||a==null?null:(+p.home_score===+h&&+p.away_score===+a?3:Math.sign(+p.home_score-p.away_score)===Math.sign(+h-a)?1:0)*(p.christmas_joker===true?2:1);
const fmt=v=>{try{return new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(v))}catch{return 'Time unavailable'}};
const rowId=r=>String(r?.appFixture?.fixture_id||r?.app_fixture_id||r?.fixture_id||'');
const phase=r=>({live:'LIVE',syncing:'Live · score syncing',confirming:'FT · provisional',final:'Full time',locked:'Locked · awaiting kickoff',upcoming:'Upcoming'})[r?.phase]||'Upcoming';
const byPoints=(a,b)=>(b.points-a.points)||b.exact-a.exact||a.name.localeCompare(b.name);
const nfmt=n=>Number(n||0).toLocaleString('en-GB');
const isHuman=p=>p.entrant_type!=='ai'&&!!p.user_id;
const finished=h=>h.result_home_score!=null&&h.result_away_score!=null;

export function clubStats(history,club){
 const games=history.filter(h=>finished(h)&&(h.home_team===club||h.away_team===club));
 let picks=0,total=0,exact=0,outcomes=0,w=0,d=0,l=0,gf=0,ga=0;
 const dist=new Map(),people=new Map();
 for(const h of games){
  const home=h.home_team===club, f=home?+h.result_home_score:+h.result_away_score,a=home?+h.result_away_score:+h.result_home_score;
  gf+=f;ga+=a;if(f>a)w++;else if(f===a)d++;else l++;
  for(const p of h.predictions||[]){
   if(!isHuman(p)||!hasPick(p))continue;
   const pf=home?p.home_score:p.away_score,pa=home?p.away_score:p.home_score;
   const k=pf+'–'+pa;dist.set(k,(dist.get(k)||0)+1);
   const earned=p.points!=null?+p.points:points(p,h.result_home_score,h.result_away_score);
   picks++;total+=earned||0; if(+pf===f&&+pa===a)exact++;else if(Math.sign(+pf-pa)===Math.sign(f-a))outcomes++;
   const pid=idOf(p),v=people.get(pid)||{name:p.display_name||p.team_name||'Player',points:0,exact:0,picks:0};
   v.points+=earned||0;v.exact+=+pf===f&&+pa===a?1:0;v.picks++;people.set(pid,v);
  }
 }
 return {games:games.length,picks,total,exact,outcomes,w,d,l,gf,ga,popular:[...dist].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5),earners:[...people.values()].sort(byPoints).slice(0,5),form:[...games].sort((a,b)=>new Date(b.kickoff_at)-new Date(a.kickoff_at)).slice(0,5).map(h=>{const home=h.home_team===club,f=home?h.result_home_score:h.result_away_score,a=home?h.result_away_score:h.result_home_score;return {opponent:home?h.away_team:h.home_team,home,score:f+'–'+a,outcome:f>a?'W':f===a?'D':'L'}})};
}

export function projectedTable(standings,rows,overrideId='',overrideScore=null){
 const map=new Map((standings||[]).map(x=>[String(x.entrant_id||x.user_id),{id:String(x.entrant_id||x.user_id),name:x.manager_name||x.display_name||x.team_name||'Player',team:x.team_name||'',points:+x.total_points||0,exact:+x.exact_scores||0,outcomes:+x.correct_outcomes||0,live:0}]));
 for(const r of rows||[]){
  if(!['live','confirming','syncing'].includes(r.phase)||r.appFixture?.result_home_score!=null)continue;
  const score=rowId(r)===overrideId&&overrideScore?overrideScore:[r.home_score,r.away_score];
  if(score[0]==null||score[1]==null)continue;
  for(const p of r.appFixture?.predictions||[]){
   const v=map.get(idOf(p)),pts=points(p,...score);if(!v||pts==null)continue;v.points+=pts;v.live+=pts;
   if([3,6].includes(pts))v.exact++;else if([1,2].includes(pts))v.outcomes++;
  }
 }
 return [...map.values()].sort((a,b)=>b.points-a.points||b.exact-a.exact||b.outcomes-a.outcomes||a.team.localeCompare(b.team)).map((p,i)=>({...p,position:i+1}));
}

const RADIO={
 '2026-12-26|Aston Villa|Leeds United':{station:'talkSPORT',source:'Official talkSPORT coverage',url:'https://talksport.com/football/4518020/premier-league-live-today-stats-schedule-games-results-winners/'},
 '2026-12-26|Newcastle United|Manchester City':{station:'talkSPORT',source:'Official talkSPORT coverage',url:'https://talksport.com/football/4784560/where-watch-newcastle-v-man-city-time-teams-score/'},
 '2026-12-27|Crystal Palace|Arsenal':{station:'talkSPORT',source:'Official talkSPORT coverage',url:'https://talksport.com/football/4783089/crystal-palace-arsenal-date-kick-off-time/'},
 '2026-12-26|Tottenham Hotspur|AFC Bournemouth':{station:'BBC Radio 5 Live',source:'Listed commentary · check BBC schedule',url:'https://www.bbc.co.uk/sounds/play/live:bbc_radio_five_live'},
 '2026-12-26|Hull City|Liverpool':{station:'BBC Radio 5 Live',source:'Listed commentary · check BBC schedule',url:'https://www.bbc.co.uk/sounds/play/live:bbc_radio_five_live'},
 '2026-12-27|Coventry City|Chelsea':{station:'BBC Radio 5 Live',source:'Listed commentary · check BBC schedule',url:'https://www.bbc.co.uk/sounds/play/live:bbc_radio_five_live'},
 "2026-12-27|Manchester United|Nott'm Forest":{station:'BBC Radio 5 Live',source:'Listed commentary · check BBC schedule',url:'https://www.bbc.co.uk/sounds/play/live:bbc_radio_five_live'}
};
const WATCH={
 '2026-12-26|Aston Villa|Leeds United':{id:'Jv371wa3PrM',name:'Frank Thinks'},
 '2026-12-26|Tottenham Hotspur|AFC Bournemouth':{id:'D1MBIpZpkoQ',name:'WeAreTottenhamTV'},
 '2026-12-26|Hull City|Liverpool':{id:'myTgya_eHmY',name:'Hull v Liverpool watchalong'}
};
export function youtubeId(raw){
 try{const u=new URL(raw);if(u.protocol!=='https:')return '';const host=u.hostname.toLowerCase();let id='';
 if(host==='youtu.be')id=u.pathname.split('/')[1];else if(['youtube.com','www.youtube.com','m.youtube.com'].includes(host))id=u.pathname==='/watch'?u.searchParams.get('v'):['live','embed'].includes(u.pathname.split('/')[1])?u.pathname.split('/')[2]:'';
 return /^[a-zA-Z0-9_-]{11}$/.test(id||'')?id:''}catch{return ''}
}
const external=(url,label)=>{try{const u=new URL(url);if(u.protocol!=='https:')return ''}catch{return ''}return '<a class="mhBtn" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(label)+' ↗</a>'};
const card=(title,content)=>'<section class="mhCard"><h2>'+esc(title)+'</h2>'+content+'</section>';
const metric=(val,label)=>'<div class="mhMetric"><b>'+esc(val)+'</b><span>'+esc(label)+'</span></div>';
const empty=s=>'<p class="mhNote">'+esc(s)+'</p>';
const tabs=['Overview','League impact','Statistics','Watch & listen'];
let ov,fixtureId='',activeTab='Overview',fixtureRows=[],history=[],current=[],standings=[],userId='',leagueId='',timer=null,loading=false,lastFull=0,historyAvailable=false,token=0,mediaFixture='',lastSignature='';
function css(){if(document.getElementById('mh-css'))return;const s=document.createElement('style');s.id='mh-css';s.textContent=
'.mhOverlay{position:fixed;inset:0;z-index:12000;background:#f5f3fa;color:#241b38;overflow:auto;overscroll-behavior:contain;padding-bottom:32px}.mhShell{max-width:760px;margin:auto;min-height:100%}.mhHead{background:linear-gradient(145deg,#2e124b,#211346);color:#fff;padding:16px 14px;border-radius:0 0 22px 22px}.mhTop{display:flex;justify-content:space-between;align-items:center;gap:10px}.mhHead h1{margin:4px 0;font-size:18px}.mhClose,.mhRefresh,.mhTab,.mhSwitch,.mhBtn{border:0;cursor:pointer;font:inherit;font-weight:800;text-decoration:none}.mhClose,.mhRefresh{background:#ffffff22;color:#fff;padding:8px 11px;border-radius:9px}.mhHeaderScore{display:grid;grid-template-columns:1fr auto 1fr;gap:8px;align-items:center;text-align:center;padding:18px 0 10px}.mhHeaderScore b{font-size:15px;line-height:1.2;overflow-wrap:anywhere}.mhScore{font-size:32px;font-weight:950;white-space:nowrap}.mhPhase{font-size:10px;background:#fff2;color:#fff;border-radius:20px;padding:4px 8px;font-weight:950}.mhDate{font-size:11px;text-align:center;margin-top:8px;opacity:.87}.mhSwitches{display:flex;gap:7px;overflow-x:auto;padding:10px 12px;scrollbar-width:thin}.mhSwitch{min-width:116px;background:#fff;color:#43365e;padding:9px 8px;border-radius:10px;border:1px solid #ded6eb;text-align:left;font-size:11px;line-height:1.3}.mhSwitch.active{background:#332054;color:#fff}.mhSwitch small{display:block;font-size:9px;margin-top:3px}.mhTabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:8px 10px;gap:5px;position:sticky;top:0;background:#f5f3fa;z-index:2}.mhTab{padding:10px 2px;line-height:1.2;background:#e9e4f2;color:#43365e;border-radius:10px;font-size:12px}.mhTab.active{background:#3b215e;color:white}.mhContent{padding:0 12px 10px}.mhCard{background:#fff;border:1px solid #e0d9ea;border-radius:16px;padding:14px;margin:10px 0;box-shadow:0 2px 8px #30104b09}.mhCard h2{font-size:16px;margin:0 0 10px;line-height:1.2}.mhCard h3{font-size:13px;margin:14px 0 6px}.mhNote{font-size:12px;line-height:1.45;color:#655d73;margin:7px 0}.mhMetrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.mhMetric{background:#f3f0f8;border-radius:10px;padding:9px 5px;text-align:center;min-width:0}.mhMetric b{display:block;font-size:21px;color:#321b55;overflow-wrap:anywhere}.mhMetric span{display:block;font-size:10px;margin-top:3px;color:#686074}.mhRow{display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #ece8f1;padding:9px 0;font-size:12px}.mhRow:first-child{border-top:0}.mhRow span{min-width:0;overflow-wrap:anywhere}.mhRow strong{white-space:nowrap}.mhScorePick{font-size:14px;font-weight:900;white-space:nowrap}.mhBar{height:8px;border-radius:6px;background:#e9e4f2;overflow:hidden;margin:2px 0 9px}.mhBar i{display:block;height:100%;background:#5c3a8a;border-radius:6px}.mhUp{color:#08775c}.mhDown{color:#b72842}.mhTag{border-radius:8px;padding:4px 7px;background:#f0edf5;font-size:11px;font-weight:800}.mhForm{display:flex;gap:6px;margin:8px 0}.mhForm b{border-radius:8px;color:white;padding:6px 8px;font-size:12px}.mhForm .W{background:#08775c}.mhForm .D{background:#777080}.mhForm .L{background:#ba3851}.mhBtn{display:inline-flex;align-items:center;justify-content:center;background:#3b215e;color:#fff!important;border-radius:10px;padding:10px 12px;line-height:1.25;font-size:12px;margin:4px 4px 4px 0}.mhBtn.alt{color:#3b215e!important;background:#eee8f7}.mhMediaPlayer{position:fixed;bottom:0;left:50%;transform:translateX(-50%);width:min(100%,460px);box-sizing:border-box;z-index:5;background:#211346;color:#fff;padding:8px 12px;box-shadow:0 -3px 12px #2d1b4733;border-radius:15px 15px 0 0}.mhMediaPlayer[hidden]{display:none}.mhMediaTop{display:flex;align-items:center;justify-content:space-between;gap:7px;font-size:11px;margin-bottom:6px}.mhMediaPlayer iframe{width:min(100%,360px);height:202px;display:block;border:0;margin:auto;border-radius:8px}.mhMediaPlayer a{color:#fff;font-size:11px}.mhPaste{width:100%;border:1px solid #d7cfe3;border-radius:10px;padding:10px;font-size:13px;margin:6px 0}.mhBusy{padding:24px;text-align:center;color:#655d73}.mhBadge{color:#785100;background:#ffecad;border-radius:8px;padding:5px 8px;font-size:11px;font-weight:900}.mhStatHead,.mhStatLine{display:grid;grid-template-columns:1fr 1fr;align-items:center;text-align:center;gap:8px;padding:8px 2px;font-size:12px}.mhStatLine{grid-template-columns:1fr 2fr 1fr;border-top:1px solid #ece8f1}.mhStatLine b{font-size:15px;color:#321b55}.mhStatLine span{color:#655d73}.mhOverlay.mhPlaying .mhShell{padding-bottom:270px}.mhEvent{display:grid;grid-template-columns:54px 1fr;gap:10px;padding:10px 0;border-top:1px solid #ece8f1;font-size:12px}.mhEventTime{font-weight:900;color:#3b215e}.mhEvent small,.mhLineup small{display:block;color:#655d73;margin-top:3px}.mhLineup{padding:9px 0;border-top:1px solid #ece8f1;font-size:12px}.mhLineup b{font-weight:800}.mhSwing{background:#f3f0f8;border-radius:10px;padding:9px;margin:8px 0;font-size:12px}.mhSwing summary{cursor:pointer;font-weight:800;color:#43266e}.mhHint{font-size:11px;color:#655d73;margin:8px 0}.mhCompare{display:grid;grid-template-columns:1fr;gap:9px}@media(min-width:620px){.mhCompare{grid-template-columns:1fr 1fr}}.mhHeroButton{display:flex;align-items:center;justify-content:center;width:100%;border:1px solid #d8c9eb;background:#f4effa;color:#43266e;border-radius:10px;padding:9px;font-size:12px;font-weight:900;cursor:pointer;margin:8px 0}.mhBtn:focus-visible,.mhTab:focus-visible,.mhSwitch:focus-visible,.mhClose:focus-visible{outline:3px solid #edb945;outline-offset:2px}';
 document.head.appendChild(s)}
function match(){const r=fixtureRows.find(r=>rowId(r)===fixtureId);const f=current.find(x=>String(x.fixture_id)===fixtureId);const h=history.find(x=>String(x.fixture_id)===fixtureId);
 if(r)return {...r,info:f||h||r.appFixture||{}};
 const x=f||h||window.getPLPStreamlinedFixtures?.().find(x=>String(x.fixture_id)===fixtureId);if(!x)return null;
 const final=finished(x),locked=new Date(x.prediction_lock_at)<=new Date();
 return {appFixture:h||null,info:x,fixture_id:x.fixture_id,home_team:x.home_team,away_team:x.away_team,kickoff_at:x.kickoff_at,matchweek:x.matchweek,phase:final?'final':locked?(new Date(x.kickoff_at)>new Date()?'locked':'syncing'):'upcoming',home_score:final?x.result_home_score:null,away_score:final?x.result_away_score:null};
}
function picks(r){return (r?.appFixture?.predictions||[]).filter(hasPick)}
function switcher(r){
 const rows=fixtureRows.filter(x=>rowId(x)&&['live','syncing','confirming','locked'].includes(x.phase));const same=(current.length?current:(window.getPLPStreamlinedFixtures?.()||[])).filter(x=>x.matchweek===r.matchweek&&String(x.fixture_id)!==fixtureId&&!rows.some(y=>rowId(y)===String(x.fixture_id))).map(x=>({fixture_id:x.fixture_id,home_team:x.home_team,away_team:x.away_team,kickoff_at:x.kickoff_at,phase:finished(x)?'final':'upcoming',home_score:x.result_home_score,away_score:x.result_away_score}));
 const all=[r,...rows.filter(x=>rowId(x)!==fixtureId),...same];
 return all.map(x=>'<button class="mhSwitch '+(rowId(x)===fixtureId?'active':'')+'" data-mh-fixture="'+esc(rowId(x))+'">'+esc(x.home_team)+' v '+esc(x.away_team)+'<small>'+esc(phase(x))+(hasScore(x)?' · '+esc(x.home_score+'–'+x.away_score):'')+'</small></button>').join('');
}
function predictionList(r){
 const missing=['live','syncing','confirming','final'].includes(r.phase)?renderMissingPredictions(r.appFixture?.predictions):'';
 const ps=picks(r);if(!ps.length)return empty(r.phase==='upcoming'?'Other contestants’ scores are hidden until the fixture locks.':'No sealed predictions available yet.')+missing;
 const sorted=ps.map(p=>({...p,now:r.phase==='final'&&p.points!=null?+p.points:points(p,r.home_score,r.away_score)})).sort((a,b)=>(b.now??-1)-(a.now??-1)||String(a.team_name).localeCompare(String(b.team_name)));
 const groups=[['Home win',p=>+p.home_score>+p.away_score],['Draw',p=>+p.home_score===+p.away_score],['Away win',p=>+p.home_score<+p.away_score]];
 return groups.map(([name,test])=>{const list=sorted.filter(test);return list.length?'<h3>'+name+' · '+list.length+'</h3>'+list.map(p=>'<div class="mhRow"><span><b>'+esc(p.team_name||p.display_name||'Player')+'</b><br><small>'+esc(p.display_name||p.manager_name||'')+'</small></span><span class="mhScorePick">'+esc(p.home_score+'–'+p.away_score)+renderJokerBadge(p)+'</span><strong class="'+(p.now>0?'mhUp':'')+'">'+(p.now==null?'Locked':esc(p.now+' pts'))+'</strong></div>').join(''):''}).join('')+missing;
}
function breakdown(r){
 const ps=picks(r);if(!ps.length)return empty('League predictions become visible when the match locks.');
 const counts=[['Home win',ps.filter(p=>+p.home_score>+p.away_score).length],['Draw',ps.filter(p=>+p.home_score===+p.away_score).length],['Away win',ps.filter(p=>+p.home_score<+p.away_score).length]];
 const freq=new Map();for(const p of ps){const k=p.home_score+'–'+p.away_score;freq.set(k,(freq.get(k)||0)+1)}const popular=[...freq].sort((a,b)=>b[1]-a[1]);
 return counts.map(([label,n])=>'<div class="mhRow"><span>'+label+'</span><strong>'+n+' / '+ps.length+'</strong></div><div class="mhBar"><i style="width:'+(n/ps.length*100)+'%"></i></div>').join('')+empty('Most popular score: '+popular[0][0]+' · '+popular[0][1]+' picks')+(ps.some(p=>p.christmas_joker===true)?'<div class="mhBadge">🃏 '+ps.filter(p=>p.christmas_joker===true).length+' Christmas Joker(s) · double points</div>':'');
}
function leagueImpact(r){
 if(!hasScore(r))return empty('Live points and position changes will appear when a score is available.');
 const ps=picks(r),scored=ps.map(p=>({p,pts:r.phase==='final'&&p.points!=null?+p.points:points(p,r.home_score,r.away_score)}));const exact=scored.filter(x=>[3,6].includes(x.pts)).length,scoring=scored.filter(x=>x.pts>0).length,total=scored.reduce((s,x)=>s+(x.pts||0),0);
 const cur=projectedTable(standings,fixtureRows),base=projectedTable(standings,[]),bp=new Map(base.map(x=>[x.id,x.position]));
 const mov=cur.filter(x=>x.position!==bp.get(x.id)).sort((a,b)=>Math.abs(bp.get(b.id)-b.position)-Math.abs(bp.get(a.id)-a.position)).slice(0,5);
 let html='<div class="mhMetrics">'+metric(total,'League points')+metric(exact,'Exact scores')+metric(scoring,'Scoring teams')+'</div>';
 if(r.phase==='final')return html+empty('Confirmed result. Points shown for this fixture only.');
 if(mov.length)html+='<h3>Live league movement · all matches in play</h3>'+mov.map(x=>{const delta=bp.get(x.id)-x.position;return '<div class="mhRow"><span>'+esc(x.name)+' · #'+esc(x.position)+'</span><strong class="'+(delta>0?'mhUp':'mhDown')+'">'+(delta>0?'↑':'↓')+Math.abs(delta)+'</strong></div>'}).join('');
 if(r.phase==='confirming')return html+empty('Full-time result awaiting confirmation; estimates are provisional.');
 const scenarios=[[r.home_team,[+r.home_score+1,+r.away_score]],[r.away_team,[+r.home_score,+r.away_score+1]]];
 html+='<h3>What if the next goal goes in?</h3>'+scenarios.map(([team,score])=>{const changes=scored.map(({p,pts})=>({p,delta:points(p,...score)-pts})).filter(x=>x.delta!==0);
 const winners=changes.filter(x=>x.delta>0).sort((a,b)=>b.delta-a.delta),losers=changes.filter(x=>x.delta<0).sort((a,b)=>a.delta-b.delta);
 const me=scored.find(x=>idOf(x.p)===userId),myNext=me?points(me.p,...score):null,myDelta=me?myNext-me.pts:null;
 const next=projectedTable(standings,fixtureRows,fixtureId,score);const curPos=new Map(cur.map(x=>[x.id,x.position]));const top=next.filter(x=>curPos.has(x.id)&&curPos.get(x.id)!==x.position).sort((a,b)=>Math.abs(curPos.get(b.id)-b.position)-Math.abs(curPos.get(a.id)-a.position))[0];
 return '<div class="mhRow"><span><b>'+esc(team)+'</b> '+esc(score.join('–'))+'<br><small>'+winners.length+' gain · '+losers.length+' lose'+(top?' · '+esc(top.name)+' '+(curPos.get(top.id)>top.position?'↑':'↓')+Math.abs(curPos.get(top.id)-top.position)+' place(s)':'')+'</small></span><strong class="'+(winners.length>=losers.length?'mhUp':'mhDown')+'">'+(winners.length?'+': '')+winners.reduce((s,x)=>s+x.delta,0)+' / '+losers.reduce((s,x)=>s+x.delta,0)+' pts</strong></div>'+(me?'<div class="mhSwing">Your prediction: '+esc(me.pts)+' → '+esc(myNext)+' pts <b class="'+(myDelta>0?'mhUp':myDelta<0?'mhDown':'')+'">('+(myDelta>0?'+':'')+esc(myDelta)+')</b></div>':'')+(changes.length?'<details class="mhSwing"><summary>Who gains or loses points?</summary>'+[...winners,...losers].map(x=>'<div class="mhRow"><span>'+esc(x.p.display_name||x.p.team_name||'Player')+renderJokerBadge(x.p)+'</span><strong class="'+(x.delta>0?'mhUp':'mhDown')+'">'+(x.delta>0?'+':'')+esc(x.delta)+'</strong></div>').join('')+'</details>':'')}).join('');
 return html+empty('Provisional estimates; other live matches held at their current scores.');
}
function clubCard(club){
 const s=clubStats(history,club);
 if(!historyAvailable)return card(club,empty('Season history is temporarily unavailable. Refresh to retry.'));
 return card(club,'<div class="mhMetrics">'+metric(nfmt(s.total),'Points earned')+metric(nfmt(s.picks),'Human predictions')+metric(s.games,'Completed matches')+metric(s.exact,'Exact scores')+metric(s.outcomes,'Outcome only')+metric(s.picks?((s.exact+s.outcomes)/s.picks*100).toFixed(0)+'%':'—','Success rate')+'</div><h3>Last five results</h3><div class="mhForm">'+s.form.map(f=>'<b class="'+f.outcome+'" title="'+esc(f.opponent+' '+f.score)+'">'+f.outcome+'</b>').join('')+'</div>'+empty(s.w+' wins · '+s.d+' draws · '+s.l+' defeats · '+s.gf+' scored / '+s.ga+' conceded')+'<h3>Most popular predicted scores</h3>'+empty('Club goals first, regardless of home or away.')+(s.popular.length?s.popular.map(([score,n])=>'<div class="mhRow"><span>'+esc(score)+'</span><strong>'+n+' picks</strong></div>').join(''):empty('No completed predictions yet.'))+'<h3>Top points earners from '+esc(club)+' fixtures</h3>'+s.earners.map((p,i)=>'<div class="mhRow"><span>'+ (i+1)+'. '+esc(p.name)+'</span><strong>'+p.points+' pts</strong></div>').join(''));
}
function h2hCard(r){const list=Array.isArray(r.info?.h2h)?r.info.h2h:[];const rows=list.length?list:history.filter(h=>finished(h)&&((h.home_team===r.home_team&&h.away_team===r.away_team)||(h.home_team===r.away_team&&h.away_team===r.home_team))&&String(h.fixture_id)!==fixtureId).slice(0,5);return card('Head-to-head',rows.length?rows.slice(0,6).map(h=>'<div class="mhRow"><span>'+esc(h.home_team)+' v '+esc(h.away_team)+'<br><small>'+esc(h.competition||'League match')+'</small></span><strong>'+esc(h.home_score??h.result_home_score)+'–'+esc(h.away_score??h.result_away_score)+'</strong></div>').join(''):empty('No prior meetings available in the current data.'));}

const extras=new Map(),pendingExtras=new Set();
const extraTime=s=>s?.updated_at?(' · checked '+new Date(s.updated_at).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'})):'';
function matchStats(r,s,full=false){
 const rows=Array.isArray(s?.rows)?s.rows:[];
 const source=s?.source||'ESPN';
 const stats=card('Match statistics',rows.length?'<div class="mhStatHead"><b>'+esc(r.home_team)+'</b><b>'+esc(r.away_team)+'</b></div>'+rows.map(x=>'<div class="mhStatLine"><b>'+esc(x.home)+'</b><span>'+esc(x.label)+'</span><b>'+esc(x.away)+'</b></div>').join('')+empty('Source: '+source+extraTime(s)+(source==='Fantasy Premier League'?' · selected player contributions only; possession and shots are not available from this feed.':' · updates automatically when available.')):empty(s?.status==='upcoming'?'Match statistics appear once the game begins and the feed supplies them.':s?.status==='error'?'Unable to load statistics; will retry.':s?.status==='unavailable'?'No match statistics currently available.':'Checking for match statistics…'));
 const timeline=Array.isArray(s?.timeline)?s.timeline:[],contrib=Array.isArray(s?.contributions)?s.contributions:[],lineups=Array.isArray(s?.lineups)?s.lineups:[];
 const team=x=>x==='home'?r.home_team:x==='away'?r.away_team:'';
 const icon=x=>/yellow/i.test(x)?'🟨':/red card/i.test(x)?'🟥':/goal/i.test(x)?'⚽':/substitution/i.test(x)?'🔄':'•';
 const eventList=timeline.slice(0,full?50:3).map(x=>'<div class="mhEvent"><span class="mhEventTime">'+esc(x.clock||'—')+'</span><span><b>'+icon(x.type)+' '+esc(x.type)+'</b>'+((x.players||[]).length?'<div>'+esc(x.players.join(' · '))+'</div>':'')+(team(x.side)?'<small>'+esc(team(x.side))+'</small>':'')+'</span></div>').join('');
 const contribList=contrib.slice(0,full?100:6).map(x=>'<div class="mhRow"><span><b>'+esc(x.name)+'</b><br><small>'+esc(team(x.side))+' · '+esc(x.type)+'</small></span><strong>'+esc(x.count)+'</strong></div>').join('');
 const evCard=card('Match events',eventList?eventList+empty('ESPN · most recent first'+extraTime(s)):contribList?contribList+empty('Fantasy Premier League · player totals; exact event minutes are not supplied.'):empty(s?.status==='upcoming'?'Key events will appear during the match.':s?'No verified match events available yet.':'Checking match events…'));
 if(!full)return evCard+'<button class="mhHeroButton" data-mh-tab="Statistics">View statistics &amp; lineups</button><button class="mhHeroButton" data-mh-tab="League impact">View league impact &amp; predictions</button>';
 const lineupCard=card('Starting lineups',lineups.length?'<div class="mhCompare">'+lineups.map(t=>'<div><h3>'+esc(team(t.side))+(t.formation?' · '+esc(t.formation):'')+'</h3>'+t.starters.map(p=>'<div class="mhLineup"><b>'+esc(p.number?p.number+' ':'')+esc(p.name)+'</b>'+(p.position?'<small>'+esc(p.position)+'</small>':'')+'</div>').join('')+(t.bench?.length?'<details><summary>Substitutes ('+t.bench.length+')</summary>'+t.bench.map(p=>'<div class="mhLineup">'+esc(p.name)+'</div>').join('')+'</details>':'')+'</div>').join('')+'</div>'+empty('Source: ESPN · supplied lineup information.'):empty('Starting lineups have not been supplied by the provider.'));
 return (s?.venue?card('Venue',esc(s.venue)):'')+stats+evCard+lineupCard;
}

function showExtras(){
 if(!ov)return;const r=match();if(!r)return;const id=fixtureId,entry=extras.get(id)||{},s=entry.stats,y=entry.youtube,radio=entry.radio;
 const stat=ov.querySelector('#mh-extra-stats');
 if(stat){
  stat.innerHTML=matchStats(r,s,activeTab==='Statistics');
 }
 const radioBox=ov.querySelector('#mh-radio-results'),watchBox=ov.querySelector('#mh-watch-results');
 if(radioBox&&watchBox){
  const listed=Array.isArray(radio?.listings)?radio.listings:[];
  const radios=listed.length?listed.map(x=>'<div class="mhRow"><span><b>'+esc(x.station)+'</b><br><small>'+esc(x.title||'Match commentary')+'</small></span><strong class="mhUp">Confirmed listing</strong></div>'+external(x.url,'Listen live')+external(x.source_url,'Programme schedule')).join(''):empty(radio?.status==='not_found'?'No exact match-specific commentary listing was found.':radio?.status==='outside_window'?'Automatic schedule checks run within seven days of kick-off.':radio?.status==='unavailable'||radio?.status==='error'?'The broadcaster schedule lookup is currently unavailable. Use the station links below.':'Checking BBC and talkSPORT schedules…');
  const videos=Array.isArray(y?.videos)?y.videos:[];
  const watches=videos.length?videos.map((v,i)=>'<div class="mhRow"><span><b>'+esc(v.channel)+'</b><br><small>'+esc(v.title)+'</small></span><strong class="mhUp">'+(i===0&&v.viewers!=null?'Top discovered · ':'')+(v.viewers==null?'LIVE':nfmt(v.viewers)+' watching')+'</strong></div><button class="mhBtn" data-mh-video="'+esc(v.id)+'">▶ Play mini player</button>'+external('https://www.youtube.com/watch?v='+v.id,'Open YouTube')).join('')+empty('Ranked by available live viewer counts among matching, embeddable results. Counts may change.'+extraTime(y)):empty(y?.status==='not_configured'?'Automatic YouTube ranking awaits the server API key. Use the watchalong search below.':y?.status==='outside_window'?'Live discovery runs from 45 minutes before kick-off to three hours after.':y?.status==='not_found'?'No matching live, embeddable fan watchalong was found.':y?.status==='unavailable'||y?.status==='error'?'YouTube discovery temporarily unavailable.':'Checking for live fan watchalongs…');
  radioBox.innerHTML=radios+empty('Checks published BBC and talkSPORT schedules.'+(radio?.updated_at?extraTime(radio):''));watchBox.innerHTML=watches;
 }
}
async function loadExtras(force=false){
 const id=fixtureId,section=['Overview','Statistics'].includes(activeTab)?'stats':activeTab==='Watch & listen'?'media':'';
 if(!ov||!section||!match())return;const key=id+':'+section,entry=extras.get(id)||{},last=entry[section+'At']||0;
 if(pendingExtras.has(key)||(!force&&Date.now()-last<(section==='stats'?75000:90000)))return;
 pendingExtras.add(key);
 try{
  const {data,error}=await sb.functions.invoke('match-extra-feed',{body:{fixture_id:id,section}});
  if(error||!data||data.fixture_id!==id)throw Error('Unavailable');
  const next=extras.get(id)||{};for(const k of ['stats','radio','youtube'])if(data[k])next[k]=data[k];next[section+'At']=Date.now();extras.set(id,next);
 }catch{
  const next=extras.get(id)||{};for(const k of section==='stats'?['stats']:['radio','youtube'])if(!next[k])next[k]={status:'error'};next[section+'At']=Date.now();extras.set(id,next);
 }finally{pendingExtras.delete(key);if(ov&&fixtureId===id)showExtras()}
}

function mediaKey(r){return String(r.kickoff_at||'').slice(0,10)+'|'+r.home_team+'|'+r.away_team}
function media(r){
 const radio=RADIO[mediaKey(r)],watch=WATCH[mediaKey(r)],search='https://www.youtube.com/results?search_query='+encodeURIComponent(r.home_team+' '+r.away_team+' '+String(r.kickoff_at||'').slice(0,10)+' fan watchalong commentary');
 return card('Radio commentary','<div id="mh-radio-results" aria-live="polite"></div>'+(radio?'<div class="mhRow"><span><b>'+esc(radio.station)+'</b><br><small>'+esc(radio.source)+'</small></span></div>'+external(radio.url,radio.station==='talkSPORT'?'Listen / match coverage':'Open BBC Sounds')+(radio.station==='talkSPORT'?external('https://talksport.com/','talkSPORT web player'):''):empty('No match-specific online radio listing verified for this fixture.'))+
 '<h3>Check the stations</h3>'+external('https://www.bbc.co.uk/sounds/play/live:bbc_radio_five_live','BBC 5 Live')+external('https://www.bbc.co.uk/sounds/play/live:bbc_radio_five_live_sports_extra','5 Sports Extra')+external('https://talksport.com/','talkSPORT')+empty('Official players open in a separate browser tab. Return to the predictions app while listening if the broadcaster and your device support background playback.'))+
 card('Fan watchalongs','<div id="mh-watch-results" aria-live="polite"></div>'+(watch?'<div class="mhRow"><span><b>'+esc(watch.name)+'</b><br><small>Listed fan commentary · live status not guaranteed</small></span></div><button class="mhBtn" data-mh-video="'+esc(watch.id)+'">▶ Play mini player</button>'+external('https://www.youtube.com/watch?v='+watch.id,'Open YouTube'):'')+external(search,'Find watchalongs on YouTube')+empty('Commentary and reaction only, not a match broadcast. YouTube controls availability, advertising and embedding permissions. The mini-player stays visible when you switch matches or tabs; close it to stop playback.')+'<label for="mh-url">Have a watchalong link?</label><input class="mhPaste" id="mh-url" type="url" placeholder="https://www.youtube.com/watch?v=…" aria-label="YouTube watchalong URL"><button class="mhBtn alt" data-mh-paste>Open in mini player</button><div id="mh-media-error" class="mhNote" role="status"></div>')+(r.info?.highlight_url?card('Highlights',external(r.info.highlight_url,'Watch official highlights')):'');
}
function showPlayer(id){if(!/^[a-zA-Z0-9_-]{11}$/.test(id)||!ov)return;const player=ov.querySelector('.mhMediaPlayer'),r=match();player.hidden=false;ov.classList.add('mhPlaying');mediaFixture=fixtureId;player.innerHTML='<div class="mhMediaTop"><b>▶ '+esc(r?r.home_team+' v '+r.away_team:'Watchalong')+'</b><a target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/watch?v='+id+'">Open YouTube ↗</a><button type="button" class="mhClose" data-mh-stop aria-label="Close and stop watchalong">✕</button></div><iframe title="YouTube fan watchalong" src="https://www.youtube-nocookie.com/embed/'+id+'?autoplay=1&playsinline=1" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>'}
function stopPlayer(){const p=ov?.querySelector('.mhMediaPlayer');if(p){p.hidden=true;p.innerHTML=''}ov?.classList.remove('mhPlaying');mediaFixture=''}
function render(force=false){
 const r=match();if(!ov||!r)return;
 const signature=JSON.stringify([fixtureId,r.phase,r.home_score,r.away_score,r.minutes,r.appFixture?.predictions,fixtureRows.map(x=>[rowId(x),x.phase,x.home_score,x.away_score]),standings,history.length]);
 if(!force&&signature===lastSignature)return;lastSignature=signature;
 ov.querySelector('.mhHeaderScore').dataset.plp2Id=fixtureId;
 ov.querySelector('.mhHeaderScore').dataset.plp2Value=r.home_score+':'+r.away_score;
 ov.querySelector('.mhHeaderScore').innerHTML='<b>'+(window.plpClubBadgeMarkup?.(r.home_team)||'')+esc(r.home_team)+'</b><div><span class="mhPhase">'+esc(phase(r))+(r.phase==='live'&&r.minutes?' · '+esc(r.minutes)+'′':'')+'</span><div class="mhScore">'+(hasScore(r)?esc(r.home_score+'–'+r.away_score):'v')+'</div></div><b>'+(window.plpClubBadgeMarkup?.(r.away_team)||'')+esc(r.away_team)+'</b>';
 ov.querySelector('.mhDate').textContent='MW'+(r.matchweek||'—')+' · '+fmt(r.kickoff_at);
 ov.querySelector('.mhSwitches').innerHTML=switcher(r);
 ov.querySelector('.mhTabs').innerHTML=tabs.map(t=>'<button class="mhTab '+(t===activeTab?'active':'')+'" data-mh-tab="'+esc(t)+'" aria-pressed="'+(t===activeTab)+'">'+esc(t)+'</button>').join('');
 const body=ov.querySelector('.mhContent');if(activeTab==='Watch & listen'&&!force&&body.querySelector('#mh-url'))return;
 let view='';
 if(activeTab==='Overview'){
  const me=picks(r).find(p=>idOf(p)===userId),own=me|| (r.info?.your_home_score!=null?{home_score:r.info.your_home_score,away_score:r.info.your_away_score}:null);
  view=card('Your prediction',own?'<div class="mhRow"><span class="mhScorePick">'+esc(own.home_score+'–'+own.away_score)+renderJokerBadge(own)+'</span><strong>'+ (hasScore(r)?esc((r.phase==='final'&&me?.points!=null?me.points:points(own,r.home_score,r.away_score))+' pts'):'Awaiting kick-off')+'</strong></div>':empty('No prediction submitted.'))+ '<div id="mh-extra-stats" aria-live="polite"></div>';
 }else if(activeTab==='League impact')view=card('League prediction impact',leagueImpact(r))+card('Prediction breakdown',breakdown(r))+'<details class="mhCard"><summary>All sealed predictions</summary>'+predictionList(r)+'</details>'+(r.phase==='final'&&typeof window.openPLPCompletedMatch==='function'?'<button class="mhBtn alt" data-mh-original>Open original match details &amp; reactions</button>':'');
 else if(activeTab==='Statistics')view='<div id="mh-extra-stats" aria-live="polite"></div>'+card('Club form','<div class="mhCompare">'+[r.home_team,r.away_team].map(club=>{const s=clubStats(history,club);return '<div><b>'+esc(club)+'</b><div class="mhForm">'+s.form.map(f=>'<b class="'+f.outcome+'" title="'+esc(f.opponent+' '+f.score)+'">'+f.outcome+'</b>').join('')+'</div>'+empty(s.games+' completed · '+s.total+' prediction points')+'</div>'}).join('')+'</div>'+empty('Based on completed matches in the prediction league.'))+h2hCard(r)+empty('Human predictions only · completed fixtures from the latest 200 locked league matches. Each match contributes to both clubs. Points include any applicable Joker bonus.')+'<div class="mhCompare">'+clubCard(r.home_team)+clubCard(r.away_team)+'</div>';
 else view=media(r);
 const predictionOpen=!!body.querySelector("details.mhCard[open]");body.innerHTML=view;if(predictionOpen&&activeTab==="League impact"){const detail=body.querySelector("details.mhCard");if(detail)detail.open=true}showExtras();loadExtras();
}
async function refresh(force=false){
 if(loading||!ov)return;loading=true;const myToken=token;
 try{
  const ctx=window.plpLeagueContext;if(!ctx?.leagueId||!ctx?.userId)throw Error('Please sign in again.');
  if(ctx.leagueId!==leagueId||ctx.userId!==userId){leagueId=ctx.leagueId;userId=ctx.userId;history=[];current=[];lastFull=0;historyAvailable=false;standings=[];fixtureRows=[]}
  const full=force||!lastFull||Date.now()-lastFull>60000;
  const livePromise=typeof window.getPLPMatchHubData==='function'?window.getPLPMatchHubData(force):Promise.resolve(null);
  const tasks=[livePromise];if(full)tasks.push(sb.rpc('get_league_history',{p_league_id:leagueId,p_limit:200}),sb.rpc('get_current_match_centre',{p_league_id:leagueId}));
  const result=await Promise.allSettled(tasks);if(myToken!==token||!ov||window.plpLeagueContext?.userId!==userId)return;
  const d=result[0].status==='fulfilled'?result[0].value:null;
  if(d){fixtureRows=d.rows||[];standings=d.standings||[]}
  if(full){const h=result[1],c=result[2];if(h?.status==='fulfilled'&&!h.value.error){history=h.value.data||[];historyAvailable=true;}if(c?.status==='fulfilled'&&!c.value.error)current=c.value.data||[];if(h?.status==='fulfilled'&&!h.value.error&&c?.status==='fulfilled'&&!c.value.error)lastFull=Date.now()}
  // Keep recently confirmed results current without counting a fixture twice.
  const map=new Map(history.map(x=>[String(x.fixture_id),x]));
  for(const r of fixtureRows){if(r.appFixture&&finished(r.appFixture)){const old=map.get(rowId(r));map.set(rowId(r),{...old,...r.appFixture,predictions:(r.appFixture.predictions||[]).filter(isHuman)})}}
  history=[...map.values()];if(!match())throw Error('Match information unavailable. Refresh to retry.');
  render(force);loadExtras(force);
 }catch(e){if(ov&&myToken===token){const b=ov.querySelector('.mhContent');if(!match())b.innerHTML=empty(e.message||'Unable to load match.');else b.insertAdjacentHTML('afterbegin',empty('Refresh delayed. Showing last available data.'))}}
 finally{loading=false}
}
function close(){token++;clearInterval(timer);timer=null;stopPlayer();ov?.remove();ov=null;loading=false;lastSignature=''}
function select(id){if(!id)return;if(fixtureId!==String(id)){fixtureId=String(id);lastSignature='';render(true);ov?.scrollTo({top:0,behavior:'instant'});if(!match())refresh(true)}}
function open(id){
 if(!id)return;css();if(ov){select(id);return}
 fixtureId=String(id);activeTab='Overview';lastSignature='';token++;
 ov=document.createElement('div');ov.className='mhOverlay';ov.setAttribute('role','dialog');ov.setAttribute('aria-label','Match Hub');
 ov.innerHTML='<div class="mhShell"><header class="mhHead"><div class="mhTop"><div><small>PREMIER LEAGUE PREDICTIONS</small><h1>Match Hub</h1></div><div><button class="mhRefresh" data-mh-refresh aria-label="Refresh match">↻</button> <button class="mhClose" data-mh-close aria-label="Close match hub">✕</button></div></div><div class="mhHeaderScore"><span></span><b>Loading…</b><span></span></div><div class="mhDate"></div></header><nav class="mhSwitches" aria-label="Switch match"></nav><nav class="mhTabs" aria-label="Match sections"></nav><main class="mhContent"><div class="mhBusy">Loading match insights…</div></main><div class="mhMediaPlayer" hidden></div></div>';
 ov.addEventListener('click',e=>{const btn=e.target.closest('button');if(!btn)return;if(btn.hasAttribute('data-mh-close'))close();else if(btn.hasAttribute('data-mh-refresh'))refresh(true);else if(btn.hasAttribute('data-mh-original')){const id=fixtureId;close();window.openPLPCompletedMatch?.(id)}else if(btn.dataset.mhFixture)select(btn.dataset.mhFixture);else if(btn.dataset.mhTab){activeTab=btn.dataset.mhTab;render(true)}else if(btn.dataset.mhVideo)showPlayer(btn.dataset.mhVideo);else if(btn.hasAttribute('data-mh-stop'))stopPlayer();else if(btn.hasAttribute('data-mh-paste')){const video=youtubeId(ov.querySelector('#mh-url')?.value||'');if(video)showPlayer(video);else ov.querySelector('#mh-media-error').textContent='Please enter a valid HTTPS YouTube video link.'}});
 document.body.appendChild(ov);ov.querySelector('[data-mh-close]')?.focus();
 refresh(true);timer=setInterval(()=>refresh(false),15000);
}
if(typeof window!=='undefined'){window.openPLPMatchHub=open;window.addEventListener('keydown',e=>{if(e.key==='Escape'&&ov)close()});sb.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){close();history=[];current=[];fixtureRows=[];standings=[];lastFull=0;historyAvailable=false;leagueId='';userId='';extras.clear()}});}
