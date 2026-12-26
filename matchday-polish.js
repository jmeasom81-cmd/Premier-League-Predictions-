
/* Matchday polish: reuse canonical fixture data and existing club lookup. */
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ukDay=v=>{try{return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(v))}catch{return ''}};
const time=v=>{try{return new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'}).format(new Date(v))}catch{return 'TBC'}};
const date=v=>{try{return new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short'}).format(new Date(v))}catch{return ''}};
const badge=name=>window.plpClubBadgeMarkup?.(name)||'';
const failed=new Set();
function hydrate(root){
 if(!root||root.nodeType!==1)return;
 const items=[...(root.matches?.('[data-plp-club]')?[root]:[]),...root.querySelectorAll?.('[data-plp-club]')||[]];
 for(const el of items){if(el.dataset.plpBadgeDone)continue;const url=window.plpClubBadgeUrl?.(el.dataset.plpClub);if(!url||failed.has(url))continue;
  el.dataset.plpBadgeDone='1';const image=document.createElement('img');image.alt='';image.width=28;image.height=28;image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';
  image.addEventListener('load',()=>el.classList.add('plpBadgeLoaded'),{once:true});image.addEventListener('error',()=>{failed.add(url);image.remove();el.classList.remove('plpBadgeLoaded')},{once:true});el.append(image);image.src=url;
 }
}
function applyTheme(){
 const dark=document.documentElement.dataset.plpTheme==='dark';
 document.querySelectorAll('[data-plp-theme-toggle]').forEach(b=>{const label=dark?'☀ Light mode':'☾ Dark mode';if(b.textContent!==label)b.textContent=label;if(b.getAttribute('aria-pressed')!==String(dark))b.setAttribute('aria-pressed',String(dark))});
}
document.addEventListener('click',e=>{const b=e.target.closest?.('[data-plp-theme-toggle]');if(!b)return;const dark=document.documentElement.dataset.plpTheme!=='dark';if(dark)document.documentElement.dataset.plpTheme='dark';else delete document.documentElement.dataset.plpTheme;try{localStorage.setItem('plp-theme',dark?'dark':'light')}catch{}applyTheme()});
function fixtureRows(core,snapshot,now=Date.now()){
 const byId=new Map();
 for(const f of core||[]){if(!f.fixture_id||f.slState==='postponed')continue;const done=f.result_home_score!=null&&f.result_away_score!=null;byId.set(String(f.fixture_id),{id:String(f.fixture_id),home:f.home_team,away:f.away_team,kickoff:f.kickoff_at,phase:done?'final':'upcoming',h:done?f.result_home_score:null,a:done?f.result_away_score:null})}
 for(const r of snapshot?.rows||[]){const id=String(r.appFixture?.fixture_id||r.app_fixture_id||r.fixture_id||'');if(!id)continue;const old=byId.get(id);if(old?.phase==='final')continue;const f=r.appFixture||{};
  if(!['locked','live','syncing','confirming','final'].includes(r.phase))continue;
  byId.set(id,{id,home:r.home_team||f.home_team||old?.home,away:r.away_team||f.away_team||old?.away,kickoff:r.kickoff_at||f.kickoff_at||old?.kickoff,phase:r.phase,h:r.home_score??null,a:r.away_score??null,minutes:r.minutes});
 }
 const all=[...byId.values()].filter(r=>r.home&&r.away&&ukDay(r.kickoff)).sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff));
 const today=all.filter(r=>ukDay(r.kickoff)===ukDay(now));
 if(today.length)return {rows:today,heading:'Today’s matches'};
 const next=all.find(r=>Date.parse(r.kickoff)>now);return {rows:next?all.filter(r=>ukDay(r.kickoff)===ukDay(next.kickoff)):[],heading:next?'Next fixtures · '+date(next.kickoff):'Upcoming fixtures'};
}
function status(r){
 if(r.phase==='final')return 'FT';
 if(r.phase==='confirming')return 'FT · confirming';
 if(r.phase==='live')return r.minutes?String(r.minutes)+'′ · LIVE':'LIVE';
 if(r.phase==='syncing')return 'Live · syncing';
 if(r.phase==='upcoming'&&Date.parse(r.kickoff)<=Date.now())return 'Awaiting score';
 return time(r.kickoff);
}
function drawTicker(){
 const slot=document.querySelector('.hfHost .plpTickerSlot');if(!slot||!window.plpLeagueContext)return;
 const data=fixtureRows(window.getPLPStreamlinedFixtures?.()||[],window.getPLPMatchdaySnapshot?.());
 const sig=JSON.stringify(data);if(slot.dataset.plpTickerSig===sig)return;slot.dataset.plpTickerSig=sig;
 const old=slot.querySelector('.plpTickerTrack'),left=old?.scrollLeft||0;
 if(!data.rows.length){slot.innerHTML='';return}
 const live=data.rows.some(r=>['live','syncing','confirming'].includes(r.phase));
 slot.innerHTML='<section class="plpTicker" aria-label="Matchday scores"><div class="plpTickerHead"><h2>'+ (live?'<span class="plpLiveDot"></span>':'')+esc(data.heading)+'</h2><button type="button" class="plpTickerAll" data-plp-ticker-all>Matchday ›</button></div><div class="plpTickerTrack" tabindex="0" aria-label="Swipe or scroll for more fixtures">'+data.rows.map(r=>'<button type="button" class="plpTickerMatch" data-plp-ticker-id="'+esc(r.id)+'" aria-label="'+esc(r.home+' versus '+r.away+', '+(r.h!=null&&r.a!=null?r.h+'–'+r.a:status(r)))+'"><div class="plpTickerStatus '+(['live','syncing','confirming'].includes(r.phase)?'live':'')+'">'+esc(status(r))+'</div><div class="plpTickerScore" data-plp2-id="'+esc(r.id)+'" data-plp2-value="'+esc(r.h+':'+r.a)+'">'+badge(r.home)+'<b>'+(r.h!=null&&r.a!=null?esc(r.h+'–'+r.a):'v')+'</b>'+badge(r.away)+'</div><div class="plpTickerNames"><span>'+esc(r.home)+'</span><span>'+esc(r.away)+'</span></div></button>').join('')+'</div></section>';
 const track=slot.querySelector('.plpTickerTrack');track.scrollLeft=left;hydrate(slot);
}
document.addEventListener('click',e=>{const btn=e.target.closest?.('[data-plp-ticker-id],[data-plp-ticker-all]');if(!btn)return;if(btn.dataset.plpTickerId&&typeof window.openPLPMatchHub==='function')window.openPLPMatchHub(btn.dataset.plpTickerId);else window.openPLPMatchCentre?.()});
let pending=false;
function queue(){if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;drawTicker();applyTheme()})}
new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)hydrate(n);queue()}).observe(document.body,{childList:true,subtree:true});
window.addEventListener('plp:matchday-snapshot',queue);window.addEventListener('focus',queue);
hydrate(document.body);queue();
