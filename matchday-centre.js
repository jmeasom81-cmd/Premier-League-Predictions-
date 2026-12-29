// MATCH CENTRE V3.3 - resilient live-score fallback
// History is the reliable base. Live feed + projected table are optional enhancements.
// V3.2 uses a lightweight active-match RPC and parallel enhancement calls.

import { plpSupabase as mc3Sb } from './plp-client.js?v=1';
import { renderPredictionOutcomes, renderJokerBadge, hasValidPrediction, renderMissingPredictions } from './prediction-outcomes.js?v=20261229missing';




const MC3_UK='Europe/London';
const MC3_TTL=12000;

let mc3LeagueId=null;
let mc3UserId=null;
let mc3Data=null;
let mc3FetchedAt=0;
let mc3FetchPromise=null;
let mc3PreviousActive=null;
let mc3Timer=null;
let mc3LastRenderSignature=null;
let mc3TeamSelection=null;
let mc3TeamRefreshToken=0;
let mc3TeamSnapshot=null;
let mc3TeamPending=null;
let mc3TeamFetchedAt=0;

const mc3Esc=v=>String(v??'').replace(/[&<>"']/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));
const mc3Num=v=>Number(v??0);

function mc3SafeDate(v,opts){
  try{
    const d=new Date(v);
    if(!Number.isFinite(d.getTime()))return '—';
    return new Intl.DateTimeFormat('en-GB',{timeZone:MC3_UK,...opts}).format(d);
  }catch{return '—'}
}
const mc3FmtTime=v=>mc3SafeDate(v,{hour:'2-digit',minute:'2-digit'});
const mc3FmtDay=v=>mc3SafeDate(v,{weekday:'short',day:'numeric',month:'short'});

function mc3CleanTeam(s){
  return String(s||'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
}
function mc3CanonicalTeam(s){
  const n=mc3CleanTeam(s);
  const aliases={
    'afc bournemouth':'bournemouth','bournemouth':'bournemouth',
    'brighton and hove albion':'brighton','brighton':'brighton',
    'manchester city':'mancity','man city':'mancity',
    'manchester united':'manutd','man united':'manutd','man utd':'manutd',
    'nottingham forest':'forest','nott m forest':'forest','nottm forest':'forest',
    'tottenham hotspur':'spurs','tottenham':'spurs','spurs':'spurs',
    'newcastle united':'newcastle','newcastle':'newcastle',
    'leeds united':'leeds','leeds':'leeds',
    'coventry city':'coventry','coventry':'coventry',
    'hull city':'hull','hull':'hull',
    'ipswich town':'ipswich','ipswich':'ipswich',
    'aston villa':'villa','villa':'villa',
    'crystal palace':'palace','palace':'palace',
    'west ham united':'westham','west ham':'westham',
    'wolverhampton wanderers':'wolves','wolves':'wolves',
    'arsenal':'arsenal','everton':'everton','sunderland':'sunderland',
    'brentford':'brentford','liverpool':'liverpool','fulham':'fulham',
    'chelsea':'chelsea','burnley':'burnley'
  };
  return aliases[n]||n.replace(/\b(fc|afc)\b/g,'').replace(/ /g,'');
}
const mc3FixtureKey=(h,a)=>`${mc3CanonicalTeam(h)}|${mc3CanonicalTeam(a)}`;
const mc3Outcome=(h,a)=>+h>+a?'H':+h<+a?'A':'D';

function mc3Points(p,h,a){
  if(!p||p.home_score==null||p.away_score==null||h==null||a==null)return null;
  const ph=+p.home_score,pa=+p.away_score,ah=+h,aa=+a;
  const factor=p.christmas_joker?2:1;
  if(ph===ah&&pa===aa)return 3*factor;
  return mc3Outcome(ph,pa)===mc3Outcome(ah,aa)?factor:0;
}

function mc3Css(){
  if(document.getElementById('mc3-css'))return;
  const s=document.createElement('style');
  s.id='mc3-css';
  s.textContent=`
    #nav .plpLiveNav,.plpLiveHome{display:none!important}
    #nav.mcNavReady:not(.resultsHubReady){grid-template-columns:repeat(8,1fr)!important}
    #nav.mcNavReady.resultsHubReady{grid-template-columns:repeat(9,1fr)!important}
    #nav .mcNav{color:#5a35b1}
    #nav .mcNav.active{color:#5a35b1!important}
    #nav .mcNav.livePhase{color:#c52f43!important}
    #nav .mcNav i{position:relative}
    #nav .mcNav.livePhase i::after{content:"";position:absolute;width:6px;height:6px;border-radius:50%;background:#e23d4f;right:-4px;top:-1px;box-shadow:0 0 0 3px rgba(226,61,79,.12);animation:mc3Pulse 1.3s infinite}
    @keyframes mc3Pulse{0%,100%{transform:scale(.9);opacity:.7}50%{transform:scale(1.25);opacity:1}}

    .mc3Overlay{position:fixed;inset:0;z-index:9900;background:#f6f6fb;overflow:auto;padding-bottom:30px}
    .mc3Shell{max-width:760px;margin:auto;min-height:100vh}
    .mc3Head{background:linear-gradient(135deg,#351153,#171044 68%,#4d1a55);color:#fff;padding:calc(15px + env(safe-area-inset-top)) 14px 20px;border-radius:0 0 28px 28px;position:sticky;top:0;z-index:5;box-shadow:0 8px 25px rgba(25,18,65,.18)}
    .mc3Head.live{background:linear-gradient(135deg,#401249,#171044 65%,#7b1d35)}
    .mc3HeadTop{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
    .mc3Eyebrow{font-size:9px;font-weight:950;letter-spacing:.12em;text-transform:uppercase;opacity:.82;display:flex;gap:7px;align-items:center}
    .mc3Dot{width:7px;height:7px;border-radius:50%;background:#bda7f3}
    .mc3Head.live .mc3Dot{background:#ff6070;box-shadow:0 0 0 4px rgba(255,96,112,.12);animation:mc3Pulse 1.3s infinite}
    .mc3Title{font-size:24px;line-height:1.05;font-weight:950;margin-top:6px}
    .mc3Sub{font-size:11px;opacity:.76;margin-top:4px;line-height:1.35}
    .mc3Close{border:0;border-radius:10px;padding:8px 11px;background:rgba(255,255,255,.14);color:#fff;font-weight:950}
    .mc3Body{padding:12px}
    .mc3Loading,.mc3Empty,.mc3Warn{background:#fff;border:1px solid #e8e7ef;border-radius:18px;padding:24px 17px;text-align:center;color:#716f82;font-size:12px;line-height:1.5}
    .mc3Warn{background:#fffaf0;border-color:#eddca9;padding:12px 13px;margin-bottom:10px;font-size:10px;color:#78652e}

    .mc3Fresh{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#fff;border:1px solid #e5e2ec;border-radius:14px;padding:9px 10px;margin-bottom:10px}
    .mc3Fresh.ok{border-color:#b9e8d9;background:#f2fff9}
    .mc3Fresh.fallback{border-color:#f1d99b;background:#fffaf0}
    .mc3Fresh b{display:block;font-size:10px;color:#342e43}
    .mc3Fresh span{display:block;font-size:8px;color:#7d7988;line-height:1.35;margin-top:2px}
    .mc3Refresh{border:0;border-radius:10px;padding:8px 9px;background:#eee9fb;color:#52319f;font-size:9px;font-weight:950;white-space:nowrap}

    .mc3SectionTitle{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin:15px 2px 8px}
    .mc3SectionTitle h2{margin:0;font-size:16px}
    .mc3SectionTitle span{font-size:9px;color:#7d7988;font-weight:850}

    .mc3Game{background:#fff;border:1px solid #e8e7ef;border-radius:19px;padding:14px;margin-bottom:11px;box-shadow:0 8px 24px rgba(25,18,65,.055)}
    .mc3GameTop{display:flex;justify-content:space-between;gap:8px;align-items:center}
    .mc3Meta{font-size:8.5px;color:#716f82;font-weight:900;text-transform:uppercase}
    .mc3Pill{display:inline-flex;align-items:center;gap:5px;border-radius:999px;padding:5px 8px;font-size:9px;font-weight:950}
    .mc3Pill.locked{background:#eee9fb;color:#5a35b1}
    .mc3Pill.live{background:#fde9ec;color:#b52c3c}
    .mc3Pill.confirming{background:#fff3c9;color:#7b5a00}
    .mc3Pill.final{background:#e5f8f2;color:#08775c}

    .mc3Fixture{display:grid;grid-template-columns:1fr auto 1fr;gap:9px;align-items:center;margin:12px 0 9px}
    .mc3Team{font-size:13px;font-weight:950;line-height:1.2}
    .mc3Team.away{text-align:right}
    .mc3ScoreWrap{text-align:center;min-width:68px}
    .mc3Score{font-size:31px;font-weight:950;white-space:nowrap;line-height:1}
    .mc3Kickoff{font-size:20px;font-weight:950;white-space:nowrap;line-height:1}
    .mc3ScoreSub{font-size:8px;color:#817c8c;font-weight:900;margin-top:4px;text-transform:uppercase}

    .mc3Mine{display:flex;justify-content:space-between;align-items:center;gap:10px;border-radius:13px;padding:10px 11px;background:#f7f6fb;margin-top:8px}
    .mc3MineText{font-size:10px;color:#504b5e;font-weight:800;line-height:1.35}
    .mc3MineText b{display:block;color:#241153;font-size:11px;margin-bottom:2px}
    .mc3Pts{border-radius:999px;padding:6px 8px;font-size:9px;font-weight:950;white-space:nowrap}
    .mc3Pts.exact{background:#dff9f1;color:#08775c}
    .mc3Pts.one{background:#fff3c9;color:#7b5a00}
    .mc3Pts.zero{background:#fde9ec;color:#b52c3c}
    .mc3Pts.none{background:#ecebf1;color:#716f82}
    .mc3PointsStatus{display:flex;flex-direction:column;align-items:flex-end;gap:3px;min-width:0;max-width:136px}
    .mc3ExactImpossible{font-size:8.5px;font-weight:900;color:#9b2435;text-align:right;line-height:1.25}

    .mc3Breakdown,.mc3Mini{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:9px}
    .mc3Break,.mc3MiniStat{border-radius:11px;padding:9px 5px;text-align:center;background:#f7f6fb}
    .mc3Break.home{background:#e7f5ff;color:#176b96}
    .mc3Break.draw{background:#f2eff8;color:#62547c}
    .mc3Break.away{background:#fff0ea;color:#9a4b22}
    .mc3Break b,.mc3MiniStat b{display:block;font-size:18px}
    .mc3Break span,.mc3MiniStat span{font-size:7.5px;text-transform:uppercase;font-weight:900}
    .mc3Popular{font-size:9.5px;color:#716f82;margin-top:8px;text-align:center}

    .mc3Details{margin-top:9px;border:1px solid #eceaf2;border-radius:13px;overflow:hidden}
    .mc3Details summary{list-style:none;cursor:pointer;padding:10px 11px;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:10px;font-weight:950;background:#faf9fd;color:#4f4760}
    .mc3Details summary::-webkit-details-marker{display:none}
    .mc3People{border-top:1px solid #eceaf2}
    .mc3Person{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:9px 10px;border-top:1px solid #f0eff4}
    .mc3Person:first-child{border-top:0}
    .mc3PersonName{font-size:10.5px;font-weight:950;color:#2f2940;min-width:0}
    .mc3PersonName small{display:block;font-size:8px;color:#827e8d;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .mc3HubLink{width:100%;border:1px solid #cfbce8;background:#f7f2ff;color:#4c2c83;border-radius:10px;padding:9px;font-size:12px;font-weight:950;cursor:pointer;margin:8px 0}.mc3HubLink:focus-visible{outline:3px solid #efbe54}
    .mc3Pick{font-size:10px;font-weight:950;color:#4b4658;white-space:nowrap}

    .mc3Table{background:#fff;border:1px solid #ded8eb;border-radius:19px;padding:13px;margin-top:14px}
    .mc3TableHead{display:flex;justify-content:space-between;align-items:flex-end;gap:8px;margin-bottom:8px}
    .mc3TableHead h2{margin:0;font-size:17px}
    .mc3TableHead span{font-size:8.5px;color:#7d7988;text-align:right;font-weight:850}
    .mc3Table table{width:100%;border-collapse:collapse}
    .mc3Table th{font-size:8px;text-transform:uppercase;color:#817d8d;text-align:left;padding:7px 4px;border-bottom:1px solid #ece9f1}
    .mc3Table th.num,.mc3Table td.num{text-align:right}
    .mc3Table td{font-size:10px;padding:8px 4px;border-bottom:1px solid #f0eef4}
    .mc3Table tr.me{background:#f1ecff}
    .mc3TeamCell{font-weight:900;max-width:160px}
    .mc3TeamCell small{display:block;font-size:7.5px;color:#858190;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .mc3Move{font-size:9px;font-weight:950}
    .mc3Move.up{color:#08775c}.mc3Move.down{color:#b52c3c}.mc3Move.same{color:#817d8d}
    .mc3LiveAdd{font-size:8px;font-weight:950;color:#08775c}
    .mc3TeamLink{display:block;width:100%;text-align:left;border:0;background:none;color:#351153;font:inherit;cursor:pointer;padding:5px 0;overflow-wrap:anywhere}
    .mc3TeamLink:focus-visible{outline:2px solid #7656c8;outline-offset:2px;border-radius:4px}
    .mc3TeamLink .mc3Chevron{color:#7656c8;padding-left:4px}
    .mc3TeamDialog{border:0;border-radius:20px;padding:0;width:min(94vw,540px);max-height:88dvh;overflow:auto;background:#f6f6fb;color:#262139;box-shadow:0 20px 70px #1e123b55}
    .mc3TeamDialog::backdrop{background:#1c123c88}
    .mc3TeamDialogHead{position:sticky;top:0;z-index:2;display:flex;align-items:flex-start;justify-content:space-between;gap:12px;background:#351153;color:white;padding:18px;border-radius:20px 20px 0 0}
    .mc3TeamDialogHead h2{font-size:19px;margin:0;overflow-wrap:anywhere}
    .mc3TeamDialogHead p{font-size:12px;margin:5px 0 0;color:#e3d8f4}
    .mc3TeamDialogBody{padding:14px}
    .mc3TeamSummary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:16px}
    .mc3TeamSummary>div{padding:12px 5px;border-radius:12px;background:#fff;border:1px solid #e8e7ef;text-align:center}
    .mc3TeamSummary b{display:block;font-size:20px;color:#351153}
    .mc3TeamSummary span{font-size:10px;color:#716f82}
    .mc3TeamDaySection h3{font-size:14px;margin:16px 0 8px}
    .mc3TeamMatch{background:#fff;border:1px solid #e8e7ef;border-radius:13px;padding:11px;margin-bottom:8px}
    .mc3TeamMatchTop{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:9px;font-size:11px}
    .mc3TeamMatchTop b{font-size:13px;overflow-wrap:anywhere}
    .mc3TeamMatchGrid{display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:center}
    .mc3TeamMatchGrid small{display:block;font-size:10px;color:#716f82;margin-bottom:3px}
    .mc3TeamMatchGrid strong{font-size:15px}
    .mc3TeamMatchGrid .mc3Pts{white-space:normal;text-align:center}
    .mc3TeamMatchGrid .mc3PointsStatus{max-width:110px}
    .mc3TeamDialog .mc3TableNote{font-size:11px}
    .mc3TeamActions{display:grid;gap:8px;margin-top:16px}
    .mc3TeamActions button{border:0;border-radius:12px;padding:13px;background:#4b269d;color:#fff;font-size:14px;font-weight:900;text-align:center;cursor:pointer}
    .mc3TeamActions button.alt{background:#eee9fb;color:#4b269d}
    .mc3TableNote,.mc3Footer{text-align:center;color:#858293;font-size:8.5px;line-height:1.45;margin-top:8px}

    @media(max-width:520px){
      #nav.mcNavReady button{font-size:6.1px!important}
      #nav.mcNavReady button i{font-size:15px!important}
      .mc3Body{padding:10px}.mc3Title{font-size:22px}.mc3Team{font-size:12px;min-width:0;overflow-wrap:anywhere}.mc3Score{font-size:28px}
      .mc3Fresh{flex-wrap:wrap}.mc3Fresh>div{min-width:0}.mc3Fresh>div:last-child{justify-content:flex-start!important}
      .mc3Fixture{grid-template-columns:minmax(0,1fr) auto minmax(0,1fr)}
      .mc3Table td{font-size:9.5px}.mc3TeamCell{max-width:130px}
    }
  `;
  document.head.appendChild(s);
}

async function mc3Context(){
  if(mc3LeagueId&&mc3UserId)return true;
  try{
    const {data:{session}}=await mc3Sb.auth.getSession();
    if(!session)return false;
    mc3UserId=session.user.id;

    const {data,error}=await mc3Sb.from('league_members')
      .select('league_id,status,joined_at')
      .eq('user_id',mc3UserId)
      .eq('status','active')
      .order('joined_at',{ascending:false})
      .limit(1);

    if(error)throw error;
    if(!data?.length)return false;
    mc3LeagueId=data[0].league_id;
    return true;
  }catch(e){
    console.warn('Match Centre V3 context:',e);
    return false;
  }
}

function mc3AddAi(history,aiPicks){
  const byFixture=new Map();
  for(const p of aiPicks||[]){
    const id=String(p.fixture_id||'');
    if(!byFixture.has(id))byFixture.set(id,[]);
    byFixture.get(id).push({...p,user_id:null,entrant_type:'ai',display_name:p.manager_name});
  }
  return (history||[]).map(h=>({
    ...h,
    predictions:[...(Array.isArray(h.predictions)?h.predictions:[]),...(byFixture.get(String(h.fixture_id))||[])]
  }));
}

function mc3BuildRows(feed,history){
  const now=Date.now();
  const rows=[];
  const used=new Set();
  const byPair=new Map((history||[]).map(h=>[mc3FixtureKey(h.home_team,h.away_team),h]));

  for(const f of feed?.live||[]){
    const h=byPair.get(mc3FixtureKey(f.home_team,f.away_team))||null;
    const id=String(h?.fixture_id||`feed:${f.external_fixture_id||mc3FixtureKey(f.home_team,f.away_team)}`);
    if(used.has(id))continue;
    used.add(id);
    const confirmed=h?.result_home_score!=null;
    rows.push({
      phase:confirmed?'final':'live',
      ...f,
      appFixture:h,
      home_team:h?.home_team||f.home_team,
      away_team:h?.away_team||f.away_team,
      matchweek:h?.matchweek||f.matchweek,
      kickoff_at:h?.kickoff_at||f.kickoff_at||f.start_time,
      home_score:confirmed?h.result_home_score:f.home_score,
      away_score:confirmed?h.result_away_score:f.away_score
    });
  }

  for(const f of feed?.recent_final||[]){
    const h=byPair.get(mc3FixtureKey(f.home_team,f.away_team))||null;
    const id=String(h?.fixture_id||`feed:${f.external_fixture_id||mc3FixtureKey(f.home_team,f.away_team)}`);
    if(used.has(id))continue;
    used.add(id);
    const confirmed=h?.result_home_score!=null;
    rows.push({
      phase:confirmed?'final':'confirming',
      ...f,
      appFixture:h,
      home_team:h?.home_team||f.home_team,
      away_team:h?.away_team||f.away_team,
      matchweek:h?.matchweek||f.matchweek,
      kickoff_at:h?.kickoff_at||f.kickoff_at||f.start_time,
      home_score:confirmed?h.result_home_score:f.home_score,
      away_score:confirmed?h.result_away_score:f.away_score
    });
  }

  for(const h of history||[]){
    const id=String(h.fixture_id);
    if(used.has(id))continue;

    const ko=new Date(h.kickoff_at).getTime();
    const lock=new Date(h.prediction_lock_at).getTime();
    if(!Number.isFinite(ko)||!Number.isFinite(lock))continue;

    const hasResult=h.result_home_score!=null&&h.result_away_score!=null;
    const age=now-ko;

    if(!hasResult&&lock<=now&&ko>now){
      rows.push({
        phase:'locked',appFixture:h,
        home_team:h.home_team,away_team:h.away_team,matchweek:h.matchweek,kickoff_at:h.kickoff_at
      });
      used.add(id);
    }else if(!hasResult&&ko<=now&&age<4*60*60*1000){
      rows.push({
        phase:age>=105*60*1000?'confirming':'syncing',
        appFixture:h,home_team:h.home_team,away_team:h.away_team,
        matchweek:h.matchweek,kickoff_at:h.kickoff_at,
        home_score:null,away_score:null
      });
      used.add(id);
    }else if(hasResult&&age>=0&&age<4*60*60*1000){
      rows.push({
        phase:'final',appFixture:h,
        home_team:h.home_team,away_team:h.away_team,matchweek:h.matchweek,kickoff_at:h.kickoff_at,
        home_score:h.result_home_score,away_score:h.result_away_score
      });
      used.add(id);
    }
  }

  const rank={live:0,syncing:1,confirming:2,locked:3,final:4};
  rows.sort((a,b)=>(rank[a.phase]??9)-(rank[b.phase]??9)||
    (new Date(a.kickoff_at).getTime()||0)-(new Date(b.kickoff_at).getTime()||0));
  return rows;
}

async function mc3Fetch(force=false,providerForce=false){
  if(!force&&mc3Data&&Date.now()-mc3FetchedAt<MC3_TTL)return mc3Data;
  if(mc3FetchPromise)return mc3FetchPromise;

  mc3FetchPromise=(async()=>{
    if(!await mc3Context())return null;

    // History is essential. Everything else is optional.
    const histRes=await mc3Sb.rpc('get_active_match_centre_history',{p_league_id:mc3LeagueId});
    if(histRes.error)throw histRes.error;

    const mc3Timeout=(promise,ms,label)=>Promise.race([
      promise,
      new Promise((_,reject)=>setTimeout(()=>reject(new Error(label+' timed out')),ms))
    ]);

    let ctx={standings:[],ai_picks:[],current_user_id:mc3UserId};
    let feed={ok:false,live:[],recent_final:[],source:'history',source_label:'Prediction history'};

    const [ctxSet,feedSet,cacheSet,manualSet]=await Promise.allSettled([
      mc3Timeout(
        mc3Sb.rpc('get_match_centre_context',{p_league_id:mc3LeagueId}),
        2200,
        'Match Centre context'
      ),
      mc3Timeout(
        mc3Sb.functions.invoke('live-score-feed',{body:{force:providerForce}}),
        3800,
        'Live score provider'
      ),
      mc3Timeout(
        mc3Sb.rpc('get_live_score_state_feed',{p_league_id:mc3LeagueId}),
        1400,
        'Stored live scores'
      ),
      mc3Timeout(
        mc3Sb.rpc('get_manual_live_scores',{p_league_id:mc3LeagueId}),
        5000,
        'Owner live scores'
      )
    ]);

    if(ctxSet.status==='fulfilled'&&!ctxSet.value.error&&ctxSet.value.data){
      ctx={...ctx,...ctxSet.value.data};
    }else if(ctxSet.status==='rejected'){
      console.warn('Match Centre V3.3 context enhancement unavailable:',ctxSet.reason);
    }

    const cachedFeed=cacheSet.status==='fulfilled'&&!cacheSet.value.error&&cacheSet.value.data?.ok===true
      ?cacheSet.value.data
      :null;

    if(feedSet.status==='fulfilled'&&!feedSet.value.error&&feedSet.value.data?.ok===true){
      feed=feedSet.value.data;
      if(!(feed.live||[]).length && cachedFeed?.live?.length){
        feed=cachedFeed;
      }
    }else if(cachedFeed){
      feed=cachedFeed;
    }else if(feedSet.status==='rejected'){
      console.warn('Match Centre V3.3 live feed unavailable:',feedSet.reason);
    }

    const history=mc3AddAi(histRes.data||[],ctx.ai_picks||[]);
    const rows=mc3BuildRows(feed,history);
    // A failed permission check is not the same as a non-owner response.
    // Do not grant access using a guessed or stale role; make retry visible.
    const manualAvailable=manualSet.status==='fulfilled'&&!manualSet.value.error&&!!manualSet.value.data;
    const manual=manualAvailable
      ?manualSet.value.data
      :{is_owner:false,overrides:[],eligible:[]};
    if(!manualAvailable)console.warn('Owner live score permissions unavailable:',manualSet.status==='rejected'?manualSet.reason:manualSet.value?.error);
    const byFixture=new Map(rows.map(row=>[String(row.appFixture?.fixture_id||row.app_fixture_id||''),row]));
    for(const edit of manual.overrides||[]){
      const row=byFixture.get(String(edit.fixture_id));
      if(!row||row.phase==='final'||row.phase==='locked')continue;
      row.home_score=Number(edit.home_score);
      row.away_score=Number(edit.away_score);
      row.manual_override=true;
      row.manual_updated_at=edit.updated_at;
      if(row.phase==='syncing')row.phase='live';
    }

    mc3Data={
      feed,history,rows,manual,manualAvailable,
      standings:ctx.standings||[],
      current_user_id:ctx.current_user_id||mc3UserId,
      fetched_at:feed.fetched_at||new Date().toISOString()
    };
    mc3FetchedAt=Date.now();
    window.dispatchEvent(new Event("plp:matchday-snapshot"));
    return mc3Data;
  })();

  try{return await mc3FetchPromise}
  finally{mc3FetchPromise=null}
}

function mc3Preds(row){
  return (row.appFixture?.predictions||[]).filter(hasValidPrediction);
}
function mc3HasScore(row){
  return row.home_score!=null&&row.away_score!=null;
}
function mc3Mine(row){
  return mc3Preds(row).find(p=>String(p.user_id||p.entrant_id)===String(mc3UserId))||null;
}
function mc3Status(row){
  if(row.phase==='locked')return {label:'🔒 Locked In',cls:'locked'};
  if(row.phase==='live')return {label:row.minutes?`${row.minutes>=90?'90+':row.minutes}′ LIVE`:'LIVE',cls:'live'};
  if(row.phase==='syncing')return {label:'🔴 Live · syncing',cls:'live'};
  if(row.phase==='confirming')return {label:'🏁 FT · Confirming',cls:'confirming'};
  return {label:'✓ Final',cls:'final'};
}
function mc3ExactImpossible(p,row){
  if(!p||!row||row.phase==='locked'||row.phase==='final'||!mc3HasScore(row)||p.home_score==null||p.away_score==null)return false;
  const [ph,pa,h,a]=[p.home_score,p.away_score,row.home_score,row.away_score].map(Number);
  return [ph,pa,h,a].every(Number.isFinite)&&(h>ph||a>pa);
}
function mc3PointsPill(pts,row,p){
  if(pts==null)return '<span class="mc3Pts none">No pick</span>';
  const cls=[3,6].includes(pts)?'exact':[1,2].includes(pts)?'one':'zero';
  if(row.phase==='final')return `<span class="mc3Pts ${cls}">${pts} pt${pts===1?'':'s'}</span>`;
  const pill=`<span class="mc3Pts ${cls}">${pts} pt${pts===1?'':'s'} if it ends now</span>`;
  return mc3ExactImpossible(p,row)
    ?`<div class="mc3PointsStatus">${pill}<span class="mc3ExactImpossible">${p?.christmas_joker?6:3} points no longer possible</span></div>`
    :pill;
}
function mc3Breakdown(row){
  const ps=mc3Preds(row);
  let home=0,draw=0,away=0;
  const scores=new Map();

  for(const p of ps){
    const o=mc3Outcome(p.home_score,p.away_score);
    if(o==='H')home++;else if(o==='D')draw++;else away++;
    const k=`${p.home_score}–${p.away_score}`;
    scores.set(k,(scores.get(k)||0)+1);
  }

  const popular=[...scores.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0]||null;
  return {ps,home,draw,away,popular};
}
function mc3People(row){
  const ps=mc3Preds(row).map(p=>({
    ...p,
    nowPoints:mc3HasScore(row)?mc3Points(p,row.home_score,row.away_score):null
  }));

  ps.sort((a,b)=>{
    if(mc3HasScore(row)&&(b.nowPoints??-1)!==(a.nowPoints??-1))return (b.nowPoints??-1)-(a.nowPoints??-1);
    return String(a.team_name||a.display_name||'').localeCompare(String(b.team_name||b.display_name||''));
  });
  return ps;
}

function mc3RowKey(row){
  return String(row?.appFixture?.fixture_id||row?.external_fixture_id||mc3FixtureKey(row?.home_team,row?.away_team));
}

function mc3MeaningfulSignature(d){
  const rows=(d?.rows||[]).map(r=>[
    mc3RowKey(r),
    r.phase,
    r.home_score??'',
    r.away_score??'',
    r.manual_override?'owner':'provider',
    r.manual_updated_at||'',
    r.appFixture?.result_home_score??'',
    r.appFixture?.result_away_score??'',
    (r.appFixture?.predictions||[]).map(p=>`${p.user_id||p.entrant_id||p.ai_team_id}:${p.home_score}:${p.away_score}:${p.christmas_joker===true}:${p.display_name||''}:${p.team_name||''}:${p.has_prediction}`).join(',')
  ].join(':')).join('|');

  const table=(d?.standings||[]).map(x=>[
    x.entrant_id,
    x.total_points,
    x.exact_scores,
    x.correct_outcomes
  ].join(':')).join('|');

  const ownerMatches=(d?.manual?.eligible||[]).map(x=>x.fixture_id).join('|');
  return rows+'||'+table+'||'+Boolean(d?.manual?.is_owner)+'||'+ownerMatches+'||'+Boolean(d?.manualAvailable);
}

function mc3UpdateLiveLabels(d){
  const body=document.querySelector('.mc3Overlay .mc3Body');
  if(!body)return;

  const cards=[...body.querySelectorAll('.mc3Game[data-mc3-key]')];
  const byKey=new Map(cards.map(card=>[card.dataset.mc3Key,card]));

  for(const row of d?.rows||[]){
    const card=byKey.get(mc3RowKey(row));
    if(!card)continue;
    const pill=card.querySelector('.mc3Pill');
    if(pill){
      const status=mc3Status(row);
      pill.textContent=status.label;
      pill.className='mc3Pill '+status.cls;
    }
  }

  const f=d?.feed||{};
  const delayed=!!f.stale;
  const liveOk=f.ok===true&&!delayed;
  const fresh=body.querySelector('.mc3Fresh');
  if(fresh){
    fresh.classList.toggle('ok',liveOk);
    fresh.classList.toggle('fallback',!liveOk);
    const b=fresh.querySelector('b');
    const span=fresh.querySelector('span');
    const src=f.source_label||(liveOk?'Live score provider':'Prediction history');
    let stamp='just now';
    const ts=f.source_updated_at||f.fetched_at||d?.fetched_at;
    if(ts){
      const x=mc3SafeDate(ts,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
      if(x!=='—')stamp=x;
    }
    if(b)b.textContent=(liveOk?'⚡ ':'↻ ')+src;
    if(span)span.textContent=(delayed?'⚠️ Score provider delayed · last received':liveOk?'Live scores connected':'Locked picks available · live score provider will keep retrying')+' · '+stamp;
  }
}

function mc3Game(row){
  try{
    const h=row.appFixture||{};
    const status=mc3Status(row);
    const mine=mc3Mine(row);
    const people=mc3People(row);
    const b=mc3Breakdown(row);

    const myPick=mine?`${mine.home_score}–${mine.away_score}`:null;
    const myPts=mc3HasScore(row)
      ?(row.phase==='final'&&mine?.points!=null?Number(mine.points):mc3Points(mine,row.home_score,row.away_score))
      :null;

    const scored=mc3HasScore(row)?people.filter(p=>p.nowPoints!=null):[];
    const exact=scored.filter(p=>[3,6].includes(p.nowPoints)).length;
    const scoring=scored.filter(p=>p.nowPoints>0).length;
    const zero=scored.filter(p=>p.nowPoints===0).length;

    const centre=row.phase==='locked'
      ?`<div class="mc3Kickoff">${mc3Esc(mc3FmtTime(row.kickoff_at))}</div><div class="mc3ScoreSub">${mc3Esc(mc3FmtDay(row.kickoff_at))}</div>`
      :mc3HasScore(row)
        ?`<div class="mc3Score">${mc3Esc(row.home_score)}–${mc3Esc(row.away_score)}</div><div class="mc3ScoreSub">${row.phase==='final'?'Final score':row.phase==='confirming'?'Awaiting confirmation':'Current score'}</div>`
        :`<div class="mc3Kickoff">—</div><div class="mc3ScoreSub">Score syncing</div>`;

    return `<section class="mc3Game" data-mc3-key="${mc3Esc(mc3RowKey(row))}">
      <div class="mc3GameTop">
        <div class="mc3Meta">MW${mc3Esc(row.matchweek||h.matchweek||'')} · ${mc3Esc(mc3FmtDay(row.kickoff_at))}</div>
        <div class="mc3Pill ${status.cls}">${mc3Esc(status.label)}</div>
      </div>

      <div class="mc3Fixture" ${h.fixture_id?`role="button" tabindex="0" aria-label="Open match hub" style="cursor:pointer" onclick="window.openPLPMatchHub?.('${mc3Esc(h.fixture_id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}"`: ''}>
        <div class="mc3Team">${window.plpClubBadgeMarkup?.(h.home_team||row.home_team)||''}${mc3Esc(h.home_team||row.home_team)}</div>
        <div class="mc3ScoreWrap" data-plp2-id="${mc3Esc(mc3RowKey(row))}" data-plp2-value="${mc3Esc(row.home_score+':'+row.away_score)}">${centre}</div>
        <div class="mc3Team away">${window.plpClubBadgeMarkup?.(h.away_team||row.away_team)||''}${mc3Esc(h.away_team||row.away_team)}</div>
      </div>

      ${h.fixture_id?`<button class="mc3HubLink" type="button" onclick="window.openPLPMatchHub?.('${mc3Esc(h.fixture_id)}')">📊 Open Match Hub · insights, media &amp; club stats ›</button>`:''}
      ${row.manual_override?
        `<div style="background:#eafaf3;color:#20674c;padding:8px 10px;margin:8px 0;border-radius:10px;font-size:10px;font-weight:850">✍️ Owner live update · ${mc3Esc(mc3FmtTime(row.manual_updated_at))} · provisional</div>`:''}
      ${mc3Data?.manual?.is_owner&&(mc3Data.manual.eligible||[]).some(e=>String(e.fixture_id)===String(h.fixture_id))
        ?`<button type="button" data-plp-owner-live-open="${mc3Esc(h.fixture_id)}" class="mc3Refresh" style="display:block;margin:2px 0 9px;background:#4b269d;color:#fff">✏️ Update this score</button>`:''}
      <div class="mc3Mine">
        <div class="mc3MineText"><b>Your prediction</b>${myPick?mc3Esc(myPick)+renderJokerBadge(mine):'No prediction recorded for this match'}${row.phase==='locked'?'<br><span style="font-size:8px;color:#817d8d">Locked and now visible to the league</span>':''}</div>
        ${row.phase==='locked'?'<span class="mc3Pts none">Locked</span>':mc3PointsPill(myPts,row,mine)}
      </div>
      ${mine?mc3PredictionReaction(mine.user_id||mine.entrant_id,h.fixture_id):''}

      ${row.phase==='locked'
        ?`<div class="mc3Breakdown">
            <div class="mc3Break home"><b>${b.home}</b><span>Home win</span></div>
            <div class="mc3Break draw"><b>${b.draw}</b><span>Draw</span></div>
            <div class="mc3Break away"><b>${b.away}</b><span>Away win</span></div>
          </div>
          ${b.popular?`<div class="mc3Popular">Most popular exact score: <b>${mc3Esc(b.popular[0])}</b> · ${b.popular[1]} pick${b.popular[1]===1?'':'s'}</div>`:''}`
        :mc3HasScore(row)
          ?`<div class="mc3Mini">
              <div class="mc3MiniStat"><b>${exact}</b><span>Exact now</span></div>
              <div class="mc3MiniStat"><b>${scoring}</b><span>Scoring</span></div>
              <div class="mc3MiniStat"><b>${zero}</b><span>Missing out</span></div>
            </div>`
          :''}

      ${people.some(p=>p.christmas_joker===true)?`<div class="plpJokerCount">🃏 ${people.filter(p=>p.christmas_joker===true).length} Christmas Joker${people.filter(p=>p.christmas_joker===true).length===1?'':'s'} ${row.phase==='final'?'played':'in play'} · double points</div>`:''}
      <details class="mc3Details">
        <summary>${row.phase==='locked'?'All locked predictions':'League detail'} · ${people.length} pick${people.length===1?'':'s'}</summary>
        <div class="mc3People">
          ${people.length?renderPredictionOutcomes(people,p=>`
            <div class="mc3Person">
              <div class="mc3PersonName"><button type="button" class="mc3TeamLink" data-mc3-team="${mc3Esc(p.user_id||p.entrant_id||'')}">${mc3Esc(p.badge||'⚽')} ${mc3Esc(p.team_name||p.display_name||'Player')}</button>
                <small>${p.entrant_type==='ai'?'AI · ':''}${mc3Esc(p.display_name||p.manager_name||'')}</small>
              </div>
              <div class="mc3Pick">${mc3Esc(p.home_score)}–${mc3Esc(p.away_score)}${renderJokerBadge(p)}</div>
              ${row.phase==='locked'
                ?'<span class="mc3Pts none">Locked</span>'
                :mc3PointsPill(row.phase==='final'&&p.points!=null?Number(p.points):p.nowPoints,row,p)}
              ${mc3PredictionReaction(p.user_id||p.entrant_id||p.ai_team_id,h.fixture_id)}
            </div>`)
            :'<div class="mc3Person"><div class="mc3PersonName">No predictions recorded</div></div>'}
          ${['live','syncing','confirming','final'].includes(row.phase)?renderMissingPredictions(h.predictions):''}
        </div>
      </details>
      ${row.appFixture&&['live','syncing','confirming','final'].includes(row.phase)?'<div data-social-kind="fixture" data-social-key="'+mc3Esc(row.appFixture.fixture_id)+'"></div>':''}
    </section>`;
  }catch(e){
    console.warn('Match Centre V3 game card:',e,row);
    return `<section class="mc3Game"><div class="mc3Empty">This fixture could not be drawn, but the rest of Match Centre is still available.</div></section>`;
  }
}

function mc3Projection(data){
    const active=(data.rows||[]).filter(r=>
      ['live','confirming'].includes(r.phase)&&mc3HasScore(r)&&r.appFixture&&
      r.appFixture.result_home_score==null
    );

    const base=[...(data.standings||[])].sort((a,b)=>
      mc3Num(b.total_points)-mc3Num(a.total_points)||
      mc3Num(b.exact_scores)-mc3Num(a.exact_scores)||
      mc3Num(b.correct_outcomes)-mc3Num(a.correct_outcomes)||
      String(a.team_name||'').localeCompare(String(b.team_name||''))
    );

    const basePos=new Map(base.map((x,i)=>[String(x.entrant_id),i+1]));
    const map=new Map(base.map(x=>[String(x.entrant_id),{...x,live_points:0,live_exacts:0,live_outcomes:0}]));

    for(const row of active){
      for(const p of mc3Preds(row)){
        const id=String(p.user_id||p.entrant_id||'');
        if(!id||!map.has(id))continue;
        const pts=mc3Points(p,row.home_score,row.away_score);
        if(pts==null)continue;
        const x=map.get(id);
        x.live_points+=pts;
        if([3,6].includes(pts))x.live_exacts++;
        else if([1,2].includes(pts))x.live_outcomes++;
      }
    }

    const projected=[...map.values()].map(x=>({
      ...x,
      projected_points:mc3Num(x.total_points)+x.live_points,
      projected_exacts:mc3Num(x.exact_scores)+x.live_exacts,
      projected_outcomes:mc3Num(x.correct_outcomes)+x.live_outcomes
    })).sort((a,b)=>
      b.projected_points-a.projected_points||
      b.projected_exacts-a.projected_exacts||
      b.projected_outcomes-a.projected_outcomes||
      String(a.team_name||'').localeCompare(String(b.team_name||''))
    );

    return {active,projected,basePos};
}

function mc3ProjectedTable(data){
  try{
    const {active,projected,basePos}=mc3Projection(data);
    if(!active.length||!projected.length)return '';
    return `<section class="mc3Table">
      <div class="mc3TableHead"><h2>🔴 Live Table — As It Stands</h2><span>If the current score<br>stayed exactly as it is</span></div>
      <table>
        <thead><tr><th>#</th><th>Team</th><th class="num">Pts</th><th class="num">Live</th><th class="num">Move</th></tr></thead>
        <tbody>${projected.map((x,i)=>{
          const pos=i+1;
          const bp=basePos.get(String(x.entrant_id))||pos;
          const mv=bp-pos;
          const me=String(x.entrant_id)===String(data.current_user_id);
          const mcls=mv>0?'up':mv<0?'down':'same';
          const mtxt=mv>0?`↑${mv}`:mv<0?`↓${Math.abs(mv)}`:'—';
          return `<tr class="${me?'me':''}">
            <td><b>${pos}</b></td>
            <td class="mc3TeamCell"><button type="button" class="mc3TeamLink" data-mc3-team="${mc3Esc(x.entrant_id)}" aria-haspopup="dialog">${mc3Esc(x.badge||'⚽')} ${mc3Esc(x.team_name||x.manager_name||'Team')}<span class="mc3Chevron" aria-hidden="true">›</span>
              <small>${x.entrant_type==='ai'?'AI · ':''}${mc3Esc(x.manager_name||'')}${me?' · YOU':''}</small></button>
            </td>
            <td class="num"><b>${x.projected_points}</b></td>
            <td class="num"><span class="mc3LiveAdd">+${x.live_points}</span></td>
            <td class="num"><span class="mc3Move ${mcls}">${mtxt}</span></td>
          </tr>`;
        }).join('')}</tbody>
      </table>
      <div class="mc3TableNote">Tap a team for today’s predictions and points. Provisional only until results are confirmed.</div>
    </section>`;
  }catch(e){
    console.warn('Match Centre V3 projected table:',e);
    return '';
  }
}

// Team drill-down uses the same live row and scoring logic as the projected table.
const mc3PredictionReaction=(id,fixture)=>id&&fixture?'<div class="plpPredictionReaction" data-social-kind="prediction" data-social-key="'+mc3Esc(id+':'+fixture)+'"></div>':'';
const mc3DayKey=v=>mc3SafeDate(v,{year:'numeric',month:'2-digit',day:'2-digit'});

function mc3TeamRows(snapshot,data,now=Date.now()){
  const today=mc3DayKey(now);
  const liveById=new Map((data?.rows||[]).map(r=>[mc3RowKey(r),r]));
  return (snapshot||[]).filter(f=>mc3DayKey(f.kickoff_at)===today||(f.result_home_score!=null&&f.result_away_score!=null)).map(f=>{
    const live=liveById.get(String(f.fixture_id));
    const final=f.result_home_score!=null&&f.result_away_score!=null;
    const future=new Date(f.kickoff_at).getTime()>now;
    const row=final?{phase:'final',home_score:f.result_home_score,away_score:f.result_away_score}
      :future?{phase:'locked'}
      :live&&live.phase!=='locked'?live:{phase:'syncing'};
    const p=f.submitted&&!f.sealed&&f.home_score!=null&&f.away_score!=null?f:null;
    const pts=p&&mc3HasScore(row)?mc3Points(p,row.home_score,row.away_score):null;
    return {f,row,p,pts,group:final||row.phase==='final'?'final':future?'upcoming':'live'};
  }).filter(x=>x.group!=='upcoming'||x.f.submitted)
    .sort((a,b)=>new Date(a.f.kickoff_at)-new Date(b.f.kickoff_at));
}

function mc3TeamMatchHtml(x){
  const {f,row,p,pts,group}=x;
  const status=group==='upcoming'?{label:mc3FmtTime(f.kickoff_at),cls:'locked'}:mc3Status(row);
  const pick=p?`${mc3Esc(p.home_score)} – ${mc3Esc(p.away_score)}`:f.submitted?'🔒 Sealed':'No prediction';
  const score=mc3HasScore(row)?`${mc3Esc(row.home_score)} – ${mc3Esc(row.away_score)}`:'—';
  const points=pts!=null?mc3PointsPill(pts,row,p):
    '<span class="mc3Pts none">'+(group==='upcoming'?'Not started':!f.submitted?'No pick':f.sealed?'Sealed':'Awaiting score')+'</span>';
  return `<article class="mc3TeamMatch">
    <div class="mc3TeamMatchTop"><b>${mc3Esc(f.home_team)} v ${mc3Esc(f.away_team)}</b><span class="mc3Pill ${status.cls}">${mc3Esc(status.label)}</span></div>
    <div class="mc3TeamMatchGrid"><div><small>Prediction</small><strong>${pick}</strong></div>
    <div><small>${group==='final'?'Final score':'Current score'}</small><strong>${score}</strong></div><div>${points}</div></div>
    ${p?mc3PredictionReaction(mc3TeamSelection,f.fixture_id):''}
  </article>`;
}

function mc3DrawTeam(data,warning=''){
  const dialog=document.querySelector('.mc3TeamDialog');
  if(!dialog?.open||!mc3TeamSelection)return;
  const body=dialog.querySelector('.mc3TeamDialogBody');
  const {projected}=mc3Projection(data||{});
  const pos=projected.findIndex(x=>String(x.entrant_id)===mc3TeamSelection);
  const entrant=projected[pos]||window.plpTeamDirectory?.find(x=>String(x.entrant_id)===mc3TeamSelection);
  if(entrant){
    dialog.querySelector('h2').textContent=(entrant.badge||'⚽')+' '+(entrant.team_name||entrant.manager_name||'Team');
    dialog.querySelector('h2').dataset.nicknameFor=String(entrant.entrant_id);
    dialog.querySelector('p').textContent=(entrant.manager_name||'')+' · '+mc3FmtDay(Date.now());
  }
  const rows=mc3TeamRows(mc3TeamSnapshot,data);
  const todayPts=rows.filter(x=>x.group==='final'&&mc3DayKey(x.f.kickoff_at)===mc3DayKey(Date.now())).reduce((n,x)=>n+(x.pts??0),0);
  const todayLive=rows.filter(x=>x.group==='live').reduce((n,x)=>n+(x.pts??0),0);
  const section=(group,label)=>{
    const items=rows.filter(x=>x.group===group);
    return items.length?`<section class="mc3TeamDaySection"><h3>${label} · ${items.length}</h3>${items.map(mc3TeamMatchHtml).join('')}</section>`:'';
  };
  const confirmed=rows.filter(x=>x.group==='final'&&x.f.result_home_score!=null&&x.f.result_away_score!=null).sort((a,b)=>new Date(b.f.kickoff_at)-new Date(a.f.kickoff_at));
  const cutoff=confirmed.length?mc3DayKey(confirmed[Math.min(4,confirmed.length-1)].f.kickoff_at):'';
  const recent=confirmed.filter((x,i)=>i<5||mc3DayKey(x.f.kickoff_at)===cutoff);
  const days=new Map();
  for(const x of recent){const key=mc3DayKey(x.f.kickoff_at);if(!days.has(key))days.set(key,[]);days.get(key).push(x);}
  const recentHtml=mc3TeamSnapshot===null?(warning?'':'<div class="mc3Loading">Loading recent confirmed results…</div>'):
    '<section class="mc3TeamDaySection"><h3>Recent confirmed results · '+recent.length+'</h3>'+
    ([...days.values()].map(items=>'<div class="mc3TableNote">'+mc3Esc(mc3FmtDay(items[0].f.kickoff_at))+'</div>'+items.map(mc3TeamMatchHtml).join('')).join('')||'<div class="mc3Empty">No confirmed results yet.</div>')+'</section>';
  const liveNow=(data?.rows||[]).some(r=>['live','syncing','confirming'].includes(r.phase));
  const summary=liveNow&&entrant&&pos>=0?`<div class="mc3TeamSummary">
    <div><b>${pos+1}</b><span>Live position</span></div>
    <div><b>${entrant.projected_points}</b><span>Live total points</span></div>
    <div><b>+${entrant.live_points}</b><span>Provisional points</span></div></div>`:'';
  const actions='<div class="mc3TeamActions"><button type="button" data-team-season>📊 View season stats</button>'+(
    entrant&&entrant.entrant_type!=='ai'&&mc3TeamSelection!==String(data?.current_user_id||mc3UserId||window.plpSocialUserId)?'<button type="button" class="alt" data-team-message>✉️ Message this team</button>':'')+'</div>';
  const html=summary+(warning?`<div class="mc3Warn">${mc3Esc(warning)}</div>`:'')+
    (liveNow?(mc3TeamSnapshot===null?(warning?'':'<div class="mc3Loading">Loading today’s predictions…</div>'):
      `<div class="mc3TableNote">Today: ${todayPts} confirmed · ${todayLive} provisional points</div>`+
      section('live','Live matches')+section('upcoming','Upcoming today')+
      (!rows.length?'<div class="mc3Empty">No matches or submitted predictions to show today.</div>':'')+
      '<div class="mc3TableNote">Upcoming fixtures appear only when a prediction has been submitted. Predictions stay sealed until the existing reveal deadline.</div>'):'')+recentHtml+actions;
  if(body.__teamHtml!==html){
    body.__teamHtml=html;
    const scroll=dialog.scrollTop;
    body.innerHTML=html;
    dialog.scrollTop=scroll;
  }
}

async function mc3RefreshTeam(data){
  if(!mc3TeamSelection||!document.querySelector('.mc3TeamDialog')?.open)return;
  mc3DrawTeam(data);
  if(mc3TeamPending||Date.now()-mc3TeamFetchedAt<12000)return;
  const token=++mc3TeamRefreshToken;
  const entrant=mc3TeamSelection;
  const league=mc3LeagueId;
  const task=(async()=>{
    try{
      const {data:rows,error}=await mc3Sb.rpc('get_team_day_performance',{p_league_id:league,p_entrant_id:entrant});
      if(error)throw error;
      if(token!==mc3TeamRefreshToken||entrant!==mc3TeamSelection)return;
      mc3TeamSnapshot=Array.isArray(rows)?rows:[];
      mc3TeamFetchedAt=Date.now();
      mc3DrawTeam(mc3Data||data);
    }catch(e){
      if(token===mc3TeamRefreshToken)mc3DrawTeam(mc3Data||data,'Team results could not refresh. Retrying automatically.');
      console.warn('Team performance:',e);
    }
  })();
  mc3TeamPending=task;
  await task;
  if(mc3TeamPending===task)mc3TeamPending=null;
}

function mc3CloseTeam(){
  const id=mc3TeamSelection;
  mc3TeamSelection=null;
  mc3TeamRefreshToken++;
  mc3TeamSnapshot=null;
  mc3TeamFetchedAt=0;
  mc3TeamPending=null;
  const dialog=document.querySelector('.mc3TeamDialog');
  if(dialog?.open)dialog.close();
  dialog?.remove();
  if(id)[...document.querySelectorAll('[data-mc3-team],[data-plp-team]')].find(b=>(b.dataset.mc3Team||b.dataset.plpTeam)===id)?.focus({preventScroll:true});
}

async function mc3OpenTeam(id){
  id=String(id||'');
  if(!id)return;
  const d=await mc3Fetch(false).catch(()=>mc3Data);
  if(!d?.standings?.some(x=>String(x.entrant_id)===id)&&!window.plpTeamDirectory?.some(x=>String(x.entrant_id)===id))return;
  mc3CloseTeam();
  mc3TeamSelection=id;
  const dialog=document.createElement('dialog');
  dialog.className='mc3TeamDialog';
  dialog.setAttribute('aria-labelledby','mc3-team-title');
  dialog.innerHTML='<header class="mc3TeamDialogHead"><div><h2 id="mc3-team-title">Team performance</h2><p>Today</p></div><button type="button" class="mc3Close" aria-label="Close team performance">✕</button></header><div class="mc3TeamDialogBody"></div>';
  dialog.querySelector('button').onclick=mc3CloseTeam;
  dialog.addEventListener('cancel',e=>{e.preventDefault();mc3CloseTeam()});
  dialog.addEventListener('click',e=>{
    const season=e.target.closest?.('[data-team-season]'),message=e.target.closest?.('[data-team-message]');
    if(season||message){
      const target=mc3TeamSelection;
      mc3CloseTeam();
      if(document.querySelector('.mc3Overlay'))mc3Close();
      if(season){
        document.querySelector('.cmcOverlay .cmcClose')?.click();
        if(document.querySelector('.rhOverlay'))window.closePLPResults?.();
        if(document.querySelector('.phOverlay'))window.closePLPTrophies?.();
        document.querySelector('.prOverlay .prClose')?.click();
        window.openPLPSeasonStats?.(target);
      }
      else window.openPLPDirectMessages?.(target);
      return;
    }
    if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)mc3CloseTeam()}});
  (document.querySelector('.mc3Overlay')||document.body).appendChild(dialog);
  dialog.showModal();
  mc3RefreshTeam(d||mc3Data);
}

function mc3ProviderBar(d){
  const f=d?.feed||{};
  const delayed=!!f.stale;
  const liveOk=f.ok===true&&!delayed;
  const src=f.source_label||(liveOk?'Live score provider':'Prediction history');
  const ts=f.source_updated_at||f.fetched_at||d?.fetched_at;
  let stamp='just now';
  if(ts){
    const x=mc3SafeDate(ts,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    if(x!=='—')stamp=x;
  }

  return `<div class="mc3Fresh ${liveOk?'ok':'fallback'}">
    <div><b>${liveOk?'⚡':'↻'} ${mc3Esc(src)}</b>
      <span>${delayed?'⚠️ Score provider delayed · last received':liveOk?'Live scores connected':'Locked picks available · live score provider will keep retrying'} · ${mc3Esc(stamp)}</span>
    </div>
    <div style="display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:6px">
      ${d?.manual?.is_owner&&(d.manual.eligible||[]).length
        ?'<button type="button" class="mc3Refresh" data-plp-owner-live-open style="background:#4b269d;color:#fff">✏️ Update live score</button>':''}
      <button type="button" class="mc3Refresh" data-mc3-refresh>↻ Refresh</button>
    </div>
  </div>${d?.manualAvailable===false
    ?'<div class="mc3Warn">Live-score editing permissions could not be checked. Tap Refresh to retry.</div>'
    :d?.manual?.is_owner===true&&!(d.manual.eligible||[]).length
      ?'<div class="mc3Warn">Owner signed in · No match is currently eligible for a manual live-score update.</div>':''}`;
}

function mc3Header(rows){
  if(rows.some(r=>r.phase==='live'||r.phase==='syncing'))
    return {eyebrow:'Live now',sub:'Current scores · sealed picks · provisional points · live table',live:true};
  if(rows.some(r=>r.phase==='confirming'))
    return {eyebrow:'Full time',sub:'Final whistle reached · waiting for confirmation',live:true};
  if(rows.some(r=>r.phase==='locked'))
    return {eyebrow:'Predictions locked',sub:'Sealed picks are now visible before kickoff',live:false};
  return {eyebrow:'Recently final',sub:'Confirmed results and settled prediction points',live:false};
}
function mc3Section(rows,phases,title,sub){
  const r=rows.filter(x=>phases.includes(x.phase));
  if(!r.length)return '';
  return `<div class="mc3SectionTitle"><h2>${title}</h2><span>${sub}</span></div>${r.map(mc3Game).join('')}`;
}

async function mc3Render(force=false,providerForce=false){
  const ov=document.querySelector('.mc3Overlay');
  if(!ov)return;
  const body=ov.querySelector('.mc3Body');
  if(!body)return;

  if(force)body.innerHTML='<div class="mc3Loading">Building Match Centre…</div>';

  try{
    const d=await mc3Fetch(force,providerForce);
    if(!d)throw new Error('No active league found');

    mc3RefreshTeam(d);
    const renderSignature=mc3MeaningfulSignature(d);

    // Background polling should not rebuild the whole Match Centre when only
    // the provider timestamp/minute has changed. That full DOM replacement was
    // causing the visible page jump every ~15 seconds.
    if(!force && mc3LastRenderSignature===renderSignature && body.querySelector('.mc3Game')){
      mc3UpdateLiveLabels(d);
      return;
    }

    const oldScrollTop=ov.scrollTop;
    const openDetailKeys=[...body.querySelectorAll('.mc3Game[data-mc3-key] details[open]')]
      .map(x=>x.closest('.mc3Game')?.dataset.mc3Key)
      .filter(Boolean);

    const rows=d.rows||[];
    const hs=mc3Header(rows);
    const head=ov.querySelector('.mc3Head');
    head?.classList.toggle('live',hs.live);

    if(head){
      head.querySelector('.mc3Eyebrow').innerHTML=`<span class="mc3Dot"></span>${mc3Esc(hs.eyebrow)}`;
      head.querySelector('.mc3Sub').textContent=hs.sub;
    }

    if(!rows.length){
      body.innerHTML='<div class="mc3Empty"><b>Nothing is locked or live right now.</b><br>Match Centre appears from the prediction deadline (15 minutes before kickoff) through the live match and recent final result.</div>';
      return;
    }

    const lvHtml=typeof window.getPLPLiveVidiprinterHtml==='function'
      ?window.getPLPLiveVidiprinterHtml()
      :'';

    body.innerHTML=
      mc3ProviderBar(d)+
      '<div class="lvStableSlot" data-lv-slot>'+lvHtml+'</div>'+
      mc3Section(rows,['live','syncing'],'🔴 Live Now','Scores refresh automatically')+
      mc3Section(rows,['confirming'],'🏁 FT · Confirming','Provider says finished')+
      mc3Section(rows,['locked'],'🔒 Locked In','Predictions are sealed')+
      mc3ProjectedTable(d)+
      mc3Section(rows,['final'],'✓ Recently Final','Officially confirmed')+
      '<div class="mc3Footer">Match Centre refreshes automatically. Locked predictions come from the app database; live scores are an enhancement and cannot alter saved predictions or official results.</div>';

    mc3LastRenderSignature=renderSignature;

    // Preserve the user's exact reading position and any expanded league-detail
    // rows when a meaningful score/phase change really does require a redraw.
    for(const key of openDetailKeys){
      const card=[...body.querySelectorAll('.mc3Game[data-mc3-key]')]
        .find(x=>x.dataset.mc3Key===key);
      const details=card?.querySelector('details');
      if(details)details.open=true;
    }
    ov.scrollTop=oldScrollTop;
    requestAnimationFrame(()=>{ if(document.contains(ov)) ov.scrollTop=oldScrollTop; });

    if(typeof window.wirePLPLiveVidiprinter==='function'){
      window.wirePLPLiveVidiprinter();
    }

    const refresh=body.querySelector('[data-mc3-refresh]');
    if(refresh)refresh.onclick=async()=>{
      refresh.disabled=true;
      refresh.textContent='Refreshing…';
      mc3Data=null;
      await mc3Render(true,true);
    };
  }catch(e){
    console.warn('Match Centre V3 render:',e);

    // Last-chance history-only fallback. Do not take down the screen for an enhancement failure.
    try{
      if(await mc3Context()){
        const histRes=await mc3Sb.rpc('get_active_match_centre_history',{p_league_id:mc3LeagueId});
        if(!histRes.error){
          const history=histRes.data||[];
          const rows=mc3BuildRows({ok:false,live:[],recent_final:[]},history);
          if(rows.length){
            body.innerHTML=
              '<div class="mc3Warn"><b>Live score connection unavailable.</b><br>Showing the locked fixture and predictions directly from the league database.</div>'+
              mc3Section(rows,['live','syncing'],'🔴 Live Now','Score provider reconnecting')+
              mc3Section(rows,['confirming'],'🏁 FT · Confirming','Awaiting confirmation')+
              mc3Section(rows,['locked'],'🔒 Locked In','Predictions are sealed')+
              mc3Section(rows,['final'],'✓ Recently Final','Officially confirmed');
            return;
          }
        }
      }
    }catch(fallbackError){
      console.warn('Match Centre V3 fallback:',fallbackError);
    }

    body.innerHTML='<div class="mc3Empty"><b>Match Centre could not load this time.</b><br>Your predictions and official results are unaffected. Tap Match again to retry.</div>';
  }
}

async function mc3Open(){
  mc3CloseTeam();
  mc3Css();
  mc3LastRenderSignature=null;

  // Remove both legacy and V3 overlays so only one centre can exist.
  document.querySelector('.mcOverlay')?.remove();
  document.querySelector('.lcOverlay')?.remove();
  document.querySelector('.rhOverlay')?.remove();
  document.querySelector('.mc3Overlay')?.remove();

  const nav=document.getElementById('nav');
  mc3PreviousActive=nav?.querySelector('button.active:not(.mcNav)')||null;

  if(nav){
    nav.querySelectorAll('button').forEach(b=>b.classList.remove('active'));
    nav.querySelector('.mcNav')?.classList.add('active');
  }

  const ov=document.createElement('div');
  ov.className='mc3Overlay';
  ov.innerHTML=`<div class="mc3Shell">
    <div class="mc3Head">
      <div class="mc3HeadTop">
        <div>
          <div class="mc3Eyebrow"><span class="mc3Dot"></span>Match Centre</div>
          <div class="mc3Title">Matchday</div>
          <div class="mc3Sub">Locked picks · live scores · as-it-stands table</div>
          <div style="font-size:9px;opacity:.65;margin-top:4px">App v${mc3Esc(document.querySelector('meta[name="plp-release"]')?.content||'')}</div>
        </div>
        <button class="mc3Close" type="button">✕</button>
      </div>
      <div class="slMatchLinks"><button type="button" class="mc3Close" data-sl-results>Results</button><button type="button" class="mc3Close" data-sl-fixtures>All upcoming fixtures</button></div>
    </div>
    <div class="mc3Body"><div class="mc3Loading">Building Match Centre…</div></div>
  </div>`;

  ov.querySelector('.mc3Close').onclick=mc3Close;
  ov.querySelector('[data-sl-results]').onclick=()=>{mc3Close();window.openPLPResults?.()};
  ov.querySelector('[data-sl-fixtures]').onclick=()=>{mc3Close();window.openPLPStreamlinedFixtures?.()};
  ov.addEventListener('click',e=>{
    const button=e.target.closest?.('[data-mc3-team]');
    if(button)mc3OpenTeam(button.dataset.mc3Team);
  });
  document.body.appendChild(ov);
  document.body.style.overflow='hidden';
  await mc3Render(true,false);
}

function mc3Close(){
  mc3CloseTeam();
  document.querySelector('.mc3Overlay')?.remove();
  document.body.style.overflow='';

  const nav=document.getElementById('nav');
  if(nav){
    nav.querySelector('.mcNav')?.classList.remove('active');
    if(mc3PreviousActive&&document.contains(mc3PreviousActive))mc3PreviousActive.classList.add('active');
    else nav.querySelector('button[data-v="home"]')?.classList.add('active');
  }
  mc3PreviousActive=null;
}

function mc3EnsureNav(data){
  const nav=document.getElementById('nav');
  if(!nav)return;

  const rows=data?.rows||[];
  let b=nav.querySelector('.mcNav');

  if(!rows.length){
    nav.classList.remove('mcNavReady');
    b?.remove();
    return;
  }

  nav.classList.add('mcNavReady');

  if(!b){
    b=document.createElement('button');
    b.className='mcNav';
    b.innerHTML='<i>⚽</i>Match';
    b.onclick=e=>{
      e.preventDefault();
      e.stopPropagation();
      mc3Open();
    };
    const ai=nav.querySelector('button[data-v="ai"]');
    nav.insertBefore(b,ai||nav.lastElementChild);
  }else{
    // Replace any earlier onclick owner with V3.
    b.onclick=e=>{
      e.preventDefault();
      e.stopPropagation();
      mc3Open();
    };
  }

  const live=rows.some(r=>['live','syncing','confirming'].includes(r.phase));
  b.classList.toggle('livePhase',live);
  b.title='Match Centre';
}

async function mc3Sync(force=false){
  try{
    const d=await mc3Fetch(force,false);
    if(!d)return;
    mc3EnsureNav(d);
    if(document.querySelector('.mc3Overlay'))await mc3Render(false,false);
    else if(document.querySelector('.mc3TeamDialog')?.open)mc3RefreshTeam(d);
  }catch(e){
    console.warn('Match Centre V3 sync:',e);
  }
}

function mc3Schedule(){
  clearTimeout(mc3Timer);
  mc3Timer=setTimeout(()=>{
    if(mc3Data)mc3EnsureNav(mc3Data);
  },100);
}

mc3Css();
window.getPLPMatchdaySnapshot=()=>mc3Data&&({rows:mc3Data.rows||[],fetched_at:mc3Data.fetched_at});
window.getPLPMatchHubData=async(force=false)=>{const d=await mc3Fetch(force,false);return d?{rows:d.rows||[],standings:d.standings||[]}:null;};
window.openPLPMatchCentre=mc3Open;
window.openPLPLiveCentre=mc3Open;
window.getPLPManualLiveContext=()=>({manual:mc3Data?.manual||null,rows:(mc3Data?.rows||[]).map(x=>({
  fixture_id:x.appFixture?.fixture_id||x.app_fixture_id||null,
  home_score:x.home_score,away_score:x.away_score,
  phase:x.phase,manual_override:!!x.manual_override
}))});
window.refreshPLPMatchCentreAfterScore=async()=>{
 mc3Data=null;mc3FetchedAt=0;mc3LastRenderSignature=null;
 if(document.querySelector('.mc3Overlay'))await mc3Render(true,false);
};
window.closePLPMatchCentre=mc3Close;
window.openPLPTeamProfile=mc3OpenTeam;

window.addEventListener('focus',()=>mc3Sync(true));
mc3Sb.auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(event==='SIGNED_IN'&&mc3UserId&&session?.user?.id!==mc3UserId)){
    mc3CloseTeam();mc3LeagueId=null;mc3UserId=null;mc3Data=null;mc3FetchedAt=0;mc3LastRenderSignature=null;
  }
});

const mc3Main=document.getElementById('main');
if(mc3Main)new MutationObserver(mc3Schedule).observe(mc3Main,{childList:true,subtree:true});

document.addEventListener('click',e=>{
  if(e.target.closest?.('#nav button[data-v]')){
    mc3CloseTeam();
    document.querySelector('.mc3Overlay')?.remove();
    document.body.style.overflow='';
    mc3PreviousActive=null;
    setTimeout(mc3Schedule,80);
  }
},true);

// Refresh every 10 seconds while Match Centre is visible, less often in the background.
// Each viewer receives the shared short-lived server snapshot.
let mc3LastPassivePoll=0;
setInterval(()=>{
  const now=Date.now();
  if(document.querySelector('.mc3Overlay,.mc3TeamDialog')||now-mc3LastPassivePoll>=30000){
    mc3LastPassivePoll=now;
    mc3Sync(true);
  }
},10000);
setTimeout(()=>mc3Sync(true),500);

