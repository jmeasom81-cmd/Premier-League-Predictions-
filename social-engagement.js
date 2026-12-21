// Home-first activity, team navigation and shared emoji controls.
import { plpSupabase as sb } from './plp-client.js?v=1';
import {loadLeagueHistory,decorateNicknames} from './team-nicknames.js?v=1';
const HOME='https://premier-league-predictions-ten.vercel.app/';
const emojis=['👍','👏','😂','😭','🔥'];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const stamp=v=>{try{return new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(v))}catch{return ''}};
let context=null,news=null,newsBusy=false,lastNews=0,timer=null,rxBusy=false,lastRx=0,rxSignature='',rxCache=new Map(),directory=[],dirAt=0,dirBusy=false,showAll=false;
window.plpSocialEnabled=true;
window.plpHomeLink=HOME;
window.plpPublishNotice=async(title,body)=>{
 const c=await ctx();if(!c)return false;
 const {error}=await sb.rpc('publish_owner_home_announcement',{p_league_id:c.league,p_title:title,p_body:body,p_source_type:'owner_generator'});
 if(error){toast('Notice Board not updated: '+error.message);return false}
 toast('Posted to the Notice Board');loadNews(true);return true;
};
const key=(k,t)=>k+'|'+t;
const css=document.createElement('style');css.id='plp-social-css';css.textContent=`
.plpTeamName{background:transparent;border:0;color:inherit;text-align:left;font:inherit;font-weight:inherit;text-decoration:underline;text-decoration-color:#8a70ba66;text-underline-offset:3px;padding:0;cursor:pointer}
.plpTeamName:focus-visible,.socialButton:focus-visible,.socialAlert:focus-visible{outline:2px solid #7755b5;outline-offset:2px}
.socialHome{border:1px solid #ddd5ed;background:#fff;border-radius:17px;padding:13px;margin:0 0 12px;box-shadow:0 4px 16px #21114b0a}
.socialHead{display:flex;align-items:center;justify-content:space-between;gap:8px}
.socialHead h2{font-size:16px;color:#281454;margin:0}
.socialCount{background:#4b269d;color:#fff;font-size:11px;font-weight:800;border-radius:20px;padding:4px 8px}
.socialActions{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin-top:10px}
.socialButton{background:#efeafb;color:#4b269d;border:0;border-radius:10px;padding:9px 12px;font-size:11px;font-weight:900;cursor:pointer}
.socialButton.primary{background:#4b269d;color:white}
.socialAlert{display:flex;align-items:center;gap:8px;border:0;border-bottom:1px solid #f0edf5;border-radius:0;background:none;width:100%;padding:10px 0;text-align:left;color:#282239;cursor:pointer}
.socialAlert:last-child{border:0}.socialAlert.unread{font-weight:850}.socialAlert .socialDot{flex:none;width:7px;height:7px;background:#7552be;border-radius:50%}
.socialAlert .socialDot.read{background:transparent}.socialAlert span{font-size:12px;line-height:1.35;flex:1}.socialAlert small{font-size:10px;color:#817b90;font-weight:400;display:block;margin-top:2px}
.socialEmpty{font-size:11px;color:#82798f;margin-top:8px}
.socialRx{display:flex;align-items:center;flex-wrap:wrap;gap:4px;padding-top:7px;min-height:0}.socialRx button{border:1px solid #e7e0f0;background:#faf9fd;color:#4b3670;border-radius:20px;padding:5px 7px;font-size:13px;line-height:1.1;cursor:pointer}
.plpPredictionReaction{grid-column:1/-1;flex-basis:100%;min-width:0}.socialRx button.hasCount{background:#f1ebfc;border-color:#b5a1dc;font-weight:800}.socialRx button.mine{border-color:#8d6dc7;background:#eee6fc}.socialRx button:disabled{cursor:default}.socialRx button em{font:normal 10px system-ui}
.dmBubble.mine .socialRx button{background:#fff;color:#3e247e}.dmBubble.mine .socialRx button.mine{background:#e9e1fa}
#nav .socialNavCount{position:absolute;right:2px;top:0;font-size:9px;background:#edb936;color:#171027;min-width:15px;height:15px;display:grid;place-items:center;border-radius:20px;font-weight:900}
.hfWhatsApp{display:none!important}
.socialToast{position:fixed;left:50%;bottom:75px;transform:translateX(-50%);z-index:16000;background:#302053;color:#fff;border-radius:10px;padding:10px 14px;font-size:12px;max-width:90vw}
`;document.head.appendChild(css);
function toast(t){document.querySelector('.socialToast')?.remove();const el=document.createElement('div');el.className='socialToast';el.textContent=t;document.body.append(el);setTimeout(()=>el.remove(),3000)}
function activeHome(){return !!document.querySelector('#nav button[data-v="home"].active')}
async function ctx(){
 const {data:{session}}=await sb.auth.getSession();
 const c=window.plpLeagueContext;
 if(!session||!c||c.userId!==session.user.id||c.role==='visitor'){
  if(context){context=null;news=null;directory=[];rxCache.clear();lastNews=lastRx=dirAt=0;rxSignature=''}
  window.plpTeamDirectory=[];window.plpSocialUserId=null;return null;
 }
 if(context?.uid!==session.user.id||context?.league!==c.leagueId){
  news=null;directory=[];rxCache.clear();lastNews=lastRx=dirAt=0;rxSignature='';
  context={uid:session.user.id,league:c.leagueId};window.plpSocialUserId=context.uid;
 }
 return context;
}
async function loadDirectory(force=false){
 if(dirBusy||(!force&&Date.now()-dirAt<30000))return;
 const c=await ctx();if(!c)return;dirBusy=true;
 try{
   const {data,error}=await sb.from('league_standings_with_ai').select('entrant_id,entrant_type,team_name,manager_name,badge,total_points,exact_scores,correct_outcomes').eq('league_id',c.league);
   if(error)throw error;if(c!==context)return;
   directory=(data||[]).sort((a,b)=>Number(b.total_points)-Number(a.total_points)||Number(b.exact_scores)-Number(a.exact_scores)||Number(b.correct_outcomes)-Number(a.correct_outcomes)||String(a.team_name).localeCompare(String(b.team_name)));
   window.plpTeamDirectory=directory;dirAt=Date.now();decorateTeams();loadLeagueHistory(c.league,90000).catch(e=>console.warn('Team nicknames:',e));
 }catch(e){console.warn('Team directory:',e)}finally{dirBusy=false}
}
const norm=v=>String(v??'').normalize('NFKC').trim().toLocaleLowerCase('en-GB').replace(/\s+/g,' ');
function aliasMap(){
 const map=new Map();
 for(const t of directory){for(const label of [t.team_name,t.manager_name,(t.badge||'⚽')+' '+t.team_name,(t.badge||'⚽')+' '+t.manager_name]){
  const n=norm(label);if(!n||n.length<3)continue;
  if(map.has(n)&&map.get(n)!==String(t.entrant_id))map.set(n,null);else if(!map.has(n))map.set(n,String(t.entrant_id));
 }}
 return map;
}
function decorateTeams(){
 if(!directory.length)return;
 const aliases=aliasMap();
 // Structured labels across the app, not names embedded in narrative text or PL fixture cards.
 const roots=document.querySelectorAll('#main,.mc3Overlay,.lcOverlay,.lvOverlay,.rhOverlay,.cmcOverlay,.prOverlay,.lrOverlay,.phOverlay,.sfHost');
 for(const root of roots)for(const el of root.querySelectorAll('b,strong,.msgname,.mc3PersonName,.sfRankName,.rhPersonName,.cmcPersonName,.cmcName,.lvName,.hfTeamName,.hfPulseText,.leader,.personName,.lrName,.sfName')){
  if(el.closest('button,a,input,textarea,select,[data-plp-team],[data-mc3-team],.mc3Team,.fixture,.hfClubName,.dmBackdrop,[data-social-kind]'))continue;
  for(const tn of [...el.childNodes].filter(n=>n.nodeType===3)){
   let name=norm(tn.nodeValue),id=aliases.get(name);
   if(!id)continue;
   const b=document.createElement('button');b.type='button';b.className='plpTeamName';b.dataset.plpTeam=id;b.textContent=tn.nodeValue;b.setAttribute('aria-haspopup','dialog');tn.replaceWith(b);
  }
 }
}
function describe(n){
 const actor=n.actor||'A league member';
 if(n.kind==='message')return actor+' sent you a private message';
 const target={home_message:'a league post',notice:'a notice',chat:'a chat message',stats:'your season stats',prediction:'your prediction',dm:'your private message'}[n.target_type]||'your activity';
 return n.kind==='mention'?actor+' mentioned you in '+target:actor+' reacted '+(n.emoji||'')+' to '+target;
}
function renderHome(){
 const nav=document.querySelector('#nav button[data-v="home"]');
 const n=Number(news?.unread||0);
 if(nav){nav.style.position='relative';let b=nav.querySelector('.socialNavCount');if(n){if(!b){b=document.createElement('span');b.className='socialNavCount';nav.append(b)}const text=n>99?'99+':String(n);if(b.textContent!==text)b.textContent=text}else b?.remove()}
 if(!activeHome())return;
 const host=document.querySelector('.hfHost')||document.getElementById('main');if(!host||!context)return;
 let card=host.querySelector(':scope > .socialHome');
 if(!card){card=document.createElement('section');card.className='socialHome';card.setAttribute('aria-label','Notifications');host.prepend(card)}
 const items=news?.items||[],visible=showAll?items:items.slice(0,3);
 const html='<div class="socialHead"><h2>🔔 Notifications</h2><span class="socialCount">'+(n?n+' unread':'Up to date')+'</span></div>'+
 (visible.length?visible.map(x=>'<button class="socialAlert '+(x.read?'':'unread')+'" data-social-alert="'+esc(x.id)+'"><i class="socialDot '+(x.read?'read':'')+'"></i><span>'+esc(describe(x))+'<small>'+esc(stamp(x.created_at))+'</small></span><b>›</b></button>').join(''):
 '<div class="socialEmpty">'+(news?'No new alerts.':'Checking your notifications…')+'</div>')+
 '<div class="socialActions"><button class="socialButton primary" data-social-action="messages">✉️ Messages</button>'+
 (items.length>3?'<button class="socialButton" data-social-action="expand">'+(showAll?'Show less':'View all')+'</button>':'')+
 (items.some(x=>!x.read&&x.kind!=='message')?'<button class="socialButton" data-social-action="read">Mark alerts read</button>':'')+
 (document.querySelector('.mcNav.livePhase')?'<button class="socialButton" data-social-action="match">🔴 Live matches</button>':'')+'</div>';
 if(card.__socialHtml!==html){card.__socialHtml=html;card.innerHTML=html}
}
async function loadNews(force=false){
 if(newsBusy||(!force&&Date.now()-lastNews<10000))return;
 const c=await ctx();if(!c)return;newsBusy=true;
 try{const {data,error}=await sb.rpc('social_notifications',{l:c.league});if(error)throw error;if(c!==context)return;news=data||{items:[],unread:0};lastNews=Date.now();renderHome()}
 catch(e){console.warn('Notifications:',e)}finally{newsBusy=false}
}
window.plpRefreshNotifications=()=>loadNews(true);
function ensureVisibleSlots(){
 // Legacy results screens use the same live fixture IDs and explicit reaction slots.
 return [...document.querySelectorAll('[data-social-kind][data-social-key]')].filter(el=>el.getClientRects().length>0);
}
function renderRx(el,val){
 if(!val)return;
 const k=el.dataset.socialKind,t=el.dataset.socialKey;
 const options=val.can_react===false?emojis.filter(e=>val.counts?.[e]):emojis;
 const html=options.length?'<div class="socialRx" aria-label="Emoji reactions">'+options.map(e=>'<button type="button" data-social-emoji="'+e+'" class="'+((val.mine===e?'mine ':'')+(val.counts?.[e]?'hasCount':''))+'" aria-label="React '+e+'" aria-pressed="'+(val.mine===e)+'" '+(val.can_react===false?'disabled':'')+'>'+e+(val.counts?.[e]?' <em>'+Number(val.counts[e])+'</em>':'')+'</button>').join('')+'</div>':'';
 if(el.__socialRx!==html){el.__socialRx=html;el.innerHTML=html}
}
async function refreshRx(force=false){
 const slots=ensureVisibleSlots();if(!slots.length){rxSignature='';return;}
 const targets=[...new Map(slots.map(el=>{const kind=el.dataset.socialKind,t=el.dataset.socialKey;return [key(kind,t),{kind,key:t}]})).values()];
 const sig=targets.map(x=>key(x.kind,x.key)).sort().join(';');
 for(const el of slots)renderRx(el,rxCache.get(key(el.dataset.socialKind,el.dataset.socialKey)));
 if(rxBusy||(!force&&sig===rxSignature&&Date.now()-lastRx<12000))return;
 const c=await ctx();if(!c)return;rxBusy=true;
 try{for(let i=0;i<targets.length;i+=100){
   const {data,error}=await sb.rpc('social_get_reactions',{l:c.league,targets:targets.slice(i,i+100)});if(error)throw error;if(c!==context)return;
   for(const v of data||[])rxCache.set(key(v.kind,v.key),v);
 }
 lastRx=Date.now();rxSignature=sig;
 for(const el of ensureVisibleSlots())renderRx(el,rxCache.get(key(el.dataset.socialKind,el.dataset.socialKey)));
 }catch(e){console.warn('Reactions:',e)}finally{rxBusy=false}
}
const renderSoon=()=>{clearTimeout(timer);timer=setTimeout(()=>{decorateTeams();decorateNicknames();renderHome();refreshRx(false);loadNews(false);loadDirectory(false)},180)};
async function react(btn){
 const el=btn.closest('[data-social-kind]'),c=await ctx();if(!el||!c||btn.disabled)return;
 btn.disabled=true;
 try{
  const {error}=await sb.rpc('social_react',{l:c.league,k:el.dataset.socialKind,t:el.dataset.socialKey,e:btn.dataset.socialEmoji});if(error)throw error;
  await refreshRx(true);loadNews(true);
 }catch(e){toast(e.message||'Reaction could not be saved')}finally{if(btn.isConnected)btn.disabled=false}
}
function findContent(type,t){
 if(type==='home_message')return [...document.querySelectorAll('[data-lf-story]')].find(e=>e.dataset.lfStory===t);
 if(type==='notice')return [...document.querySelectorAll('[data-social-kind="notice"]')].find(e=>e.dataset.socialKey===t)?.closest('.noticebox');
 if(type==='chat')return [...document.querySelectorAll('[data-social-kind="chat"]')].find(e=>e.dataset.socialKey===t)?.closest('.msg');
}
async function jump(n){
 const c=await ctx();if(!c)return;
 if(n.kind==='message'){await window.openPLPDirectMessages?.(n.target_key)}
 else if(n.target_type==='dm'){
  const {data,error}=await sb.rpc('social_dm_peer',{l:c.league,t:n.target_key});if(error||!data){toast('Conversation unavailable');return}
  await window.openPLPDirectMessages?.(data);
 }else if(n.target_type==='stats'){window.openPLPSeasonStats?.(n.target_key)}
 else if(n.target_type==='prediction'){window.openPLPTeamProfile?.(n.target_key.split(':')[0])}
 else{
  window.setViewGlobal?.(n.target_type==='chat'?'chat':'home');
  let el=null;for(let i=0;i<16&&!el;i++){el=findContent(n.target_type,n.target_key);if(!el)await new Promise(r=>setTimeout(r,150))}
  if(el){let p=el;while(p){if(p.tagName==='DETAILS')p.open=true;p=p.parentElement}el.scrollIntoView({behavior:'smooth',block:'center'});el.animate?.([{outline:'3px solid #b99ce8'},{outline:'0 solid transparent'}],{duration:1800})}
  else toast('Open the league feed or chat to view the message.');
 }
 if(n.kind!=='message')await sb.rpc('social_read_notification',{l:c.league,n:n.id});await loadNews(true);
}
document.addEventListener('click',e=>{
 const btn=e.target.closest?.('[data-plp-team],[data-social-emoji],[data-social-alert],[data-social-action]');
 if(!btn)return;
 if(btn.dataset.plpTeam){e.preventDefault();window.openPLPTeamProfile?.(btn.dataset.plpTeam);return}
 if(btn.dataset.socialEmoji){e.preventDefault();react(btn);return}
 if(btn.dataset.socialAlert){const n=news?.items?.find(x=>x.id===btn.dataset.socialAlert);if(n)jump(n).catch(e=>toast(e.message||'Could not open notification'));return}
 const a=btn.dataset.socialAction;
 if(a==='messages')window.openPLPDirectMessages?.();
 if(a==='expand'){showAll=!showAll;renderHome()}
 if(a==='match')window.openPLPMatchCentre?.();
 if(a==='read')ctx().then(async c=>{if(c){await sb.rpc('social_read_notification',{l:c.league,n:'all'});loadNews(true)}});
});
document.addEventListener('toggle',renderSoon,true);
new MutationObserver(renderSoon).observe(document.body,{childList:true,subtree:true});
window.addEventListener('focus',()=>{loadDirectory(true);loadNews(true);refreshRx(true)});
sb.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){context=null;news=null;directory=[];rxCache.clear();lastNews=lastRx=dirAt=0;rxSignature='';document.querySelector('.socialNavCount')?.remove();document.querySelector('.socialHome')?.remove();window.plpTeamDirectory=[];window.plpSocialUserId=null;}else setTimeout(renderSoon,250)});
setInterval(()=>{if(!document.hidden){loadNews(true);refreshRx(true);loadDirectory(false);renderHome()}},15000);
setTimeout(renderSoon,200);
