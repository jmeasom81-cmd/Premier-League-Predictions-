
/* Streamlined navigation; original route buttons stay in the DOM for deep links and legacy modules. */
const nav=document.getElementById('nav'),main=document.getElementById('main');
const css=document.createElement('style');css.id='sl-css';css.textContent=`
html body #nav.slNav.slNav.slNav{grid-template-columns:repeat(5,minmax(0,1fr))!important;gap:0!important}
html body #nav.slNav.slNav.slNav button:not([data-v="home"]):not([data-v="predict"]):not([data-v="table"]):not([data-v="more"]):not(.slMatchday){display:none!important}
html body #nav.slNav.slNav.slNav button[data-v="home"]{order:1}html body #nav.slNav.slNav.slNav button[data-v="predict"]{order:2}html body #nav.slNav.slNav.slNav .slMatchday{order:3}html body #nav.slNav.slNav.slNav button[data-v="table"]{order:4}html body #nav.slNav.slNav.slNav button[data-v="more"]{order:5}
html body #nav.slNav.slNav.slNav button{font-size:11px!important;min-width:0;white-space:nowrap;padding:8px 2px 7px!important;min-height:48px;color:#5c526e}
html body.plpVisitor #nav.slNav.slNav.slNav button[data-v="predict"]{display:none!important}
#nav.slNav:has(.mcNav.active,.resultsHubNav.active,.plpLiveNav.active) .slMatchday,#nav.slNav:has([data-v="stats"].active) [data-v="table"],#nav.slNav:has([data-v="ai"].active,[data-v="chat"].active) [data-v="more"]{color:#4b269d!important;background:#ede7fb!important}
.slMatchday.slLive i{color:#b52c3c}
html body #nav.slNav.slNav.slNav button.active{color:#4b269d!important;background:#efe8fb!important;border-radius:12px}
html body #nav.slNav.slNav.slNav button i{font-size:0!important}
html body #nav.slNav.slNav.slNav{padding:5px 5px calc(5px + env(safe-area-inset-bottom));box-shadow:0 -4px 18px #27164b11}
#main .plpOfficialTable tbody tr:nth-child(even){background:#f8f6fc}
#main .plpOfficialTable td{padding-top:10px;padding-bottom:10px}
#main .fixture,#main .aiBox{border-color:#e2dced}
.slLeagueInfo .noticebox{margin-top:10px}
.slNavLinks{gap:6px}.slNavLinks button{flex:1 1 auto;text-align:center;min-height:40px}

.slNavLinks,.slMatchLinks{display:flex;gap:7px;flex-wrap:wrap;margin:0 0 10px}
.slNavLinks button{border:1px solid #e5dff0;background:white;color:#351767;border-radius:10px;padding:9px 12px;font-weight:800;font-size:12px}
.slNavLinks button.slSelected{background:#351767;color:white}
.slMatchLinks{margin:12px 0 0}
.slSenseFold,.slReason,.slHomeFold{border:1px solid #e2dcec;border-radius:12px;background:#fff;margin:8px 0;padding:9px 11px;color:#2a194b}
.slSenseFold summary,.slReason summary,.slHomeFold summary,.mhCard summary{cursor:pointer;font-size:12px;font-weight:850}
.slHomeFold{padding:13px}.slHomeFold[open]>summary{margin-bottom:9px}
.slSenseFold .piSense{margin:8px 0 0}.slReason .notice{margin:9px 0}
.hfHost{display:flex;flex-direction:column}.hfHost>.hfHero{order:-10}.hfHost>.hfPrediction{order:-9}.hfHost>.hfLiveSlot{order:-8}.hfHost>.slToday{order:-7}.hfHost>.socialHome,.hfHost>#dm-home-card{order:-6}
.hfHost>.hfHero,.hfHost>.hfCard{flex-shrink:0}
.slFixtureOverlay{position:fixed;inset:0;background:#f6f6fb;z-index:10500;overflow:auto;padding:15px}
.slFixtureShell{max-width:760px;margin:auto}.slFixtureHead{display:flex;justify-content:space-between;align-items:center}.slFixtureBtn{display:flex;justify-content:space-between;align-items:center;width:100%;text-align:left;border:1px solid #e8e7ef;background:#fff;color:#241153;border-radius:12px;padding:12px;margin:6px 0;font-weight:800}.slFixtureBtn small{font-weight:500;color:#716f82}
`;document.head.append(css);
const action=(v)=>nav?.querySelector('[data-v="'+v+'"]')?.click();
function invoke(name,fallback){if(typeof window[name]==='function')window[name]();else if(fallback)action(fallback);else alert('This section is still loading. Please try again.')}
const routes={table:()=>action('table'),stats:()=>action('stats'),trophies:()=>invoke('openPLPTrophyCabinet','stats'),rivalries:()=>invoke('openPLPRivalries','stats'),ai:()=>action('ai'),chat:()=>action('chat'),messages:()=>invoke('openPLPDirectMessages'),more:()=>action('more')};
function links(kind,selected){
 const visitor=document.body.classList.contains('plpVisitor')||window.plpLeagueContext?.role==='visitor';
 const group=kind==='league'?[['table','Table'],['stats','Stats'],['trophies','Trophies'],['rivalries','Rivalries']]:visitor?[['more','Settings']]:[['ai','AI predictor'],['chat','League chat'],['messages','Messages'],['more','Settings & admin']];
 const box=document.createElement('section');box.className='slNavLinks';box.dataset.slKind=kind;box.setAttribute('aria-label',kind==='league'?'League sections':'More sections');
 for(const [id,label] of group){const b=document.createElement('button');b.type='button';b.textContent=label;if(id===selected){b.className='slSelected';b.setAttribute('aria-current','page')}b.onclick=routes[id];box.appendChild(b)}
 return box;
}
let queued=false;
function sync(){
 queued=false;if(!nav||!main)return;
 if(!nav.classList.contains('slNav'))nav.classList.add('slNav');
 let match=nav.querySelector('.slMatchday');if(!match){match=document.createElement('button');match.type='button';match.className='slMatchday';match.innerHTML='<i aria-hidden="true"></i>Matchday';match.onclick=()=>invoke('openPLPMatchCentre');nav.appendChild(match)}
 const live=!!nav.querySelector('.mcNav.livePhase');if(match.classList.contains('slLive')!==live)match.classList.toggle('slLive',live);
 const active=nav.querySelector('button[data-v].active')?.dataset.v;
 const kind=['table','stats'].includes(active)?'league':['ai','chat','more'].includes(active)?'more':null;
 const existing=main.querySelector(':scope > .slNavLinks');
 if(kind){if(!existing||existing.dataset.slKind!==kind||existing.dataset.slActive!==active){existing?.remove();const box=links(kind,active);box.dataset.slActive=active;main.prepend(box)}}else if(existing)existing.remove();
}
function queue(){if(!queued){queued=true;requestAnimationFrame(sync)}}
if(nav&&main){new MutationObserver(queue).observe(nav,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});new MutationObserver(queue).observe(main,{childList:true,subtree:true});queue()}
let fixtureOverlay=null;
function closeFixtures(){fixtureOverlay?.remove();fixtureOverlay=null}
window.openPLPStreamlinedFixtures=()=>{
 closeFixtures();const rows=(window.getPLPStreamlinedFixtures?.()||[]).filter(f=>['open','soon','locked'].includes(f.slState)&&new Date(f.kickoff_at)>new Date()).sort((a,b)=>new Date(a.kickoff_at)-new Date(b.kickoff_at));
 const ov=document.createElement('div');fixtureOverlay=ov;ov.className='slFixtureOverlay';ov.setAttribute('role','dialog');ov.setAttribute('aria-label','Upcoming fixtures');
 const shell=document.createElement('div');shell.className='slFixtureShell';shell.innerHTML='<div class="slFixtureHead"><h2>Upcoming fixtures</h2><button type="button" class="btn secondary small">Close</button></div>';shell.querySelector('button').onclick=closeFixtures;
 let prev=null;for(const f of rows){if(f.matchweek!==prev){prev=f.matchweek;const h=document.createElement('h3');h.textContent='Matchweek '+prev;shell.appendChild(h)}const b=document.createElement('button');b.type='button';b.className='slFixtureBtn';const label=document.createElement('span');label.textContent=f.home_team+' v '+f.away_team;const time=document.createElement('small');time.textContent=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(f.kickoff_at));b.append(label,time);b.onclick=()=>{if(typeof window.openPLPMatchHub==='function')window.openPLPMatchHub(f.fixture_id)};shell.appendChild(b)}
 if(!rows.length){const p=document.createElement('p');p.textContent='No upcoming fixtures in the loaded 21-day window.';shell.appendChild(p)}
 ov.append(shell);document.body.append(ov);
};
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('.mhOverlay'))closeFixtures()});
