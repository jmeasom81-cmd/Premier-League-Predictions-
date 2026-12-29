// Shared presentation for sealed, live and completed league predictions.
// The group describes the predicted outcome, never the points earned.
const OUTCOMES=[
  {key:'home',label:'Home win'},
  {key:'draw',label:'Draw'},
  {key:'away',label:'Away win'}
];

// Trust the server's revealed Joker flag, not the current points total.
export function renderJokerBadge(pick){
  return pick?.christmas_joker===true && pick.home_score!=null && pick.away_score!=null
    ? '<span class="plpJokerBadge" title="Christmas Joker — double points" aria-label="Christmas Joker, double points">🃏 JOKER · 2×</span>' : '';
}

export function groupPredictionOutcomes(picks){
  const groups=OUTCOMES.map(outcome=>({...outcome,picks:[]}));
  for(const pick of picks){
    if(pick.home_score==null||pick.away_score==null)continue;
    const home=Number(pick.home_score),away=Number(pick.away_score);
    if(!Number.isFinite(home)||!Number.isFinite(away))continue;
    groups[home>away?0:home===away?1:2].picks.push(pick);
  }
  return groups.filter(group=>group.picks.length);
}

export function renderPredictionOutcomes(picks,renderPick){
  return groupPredictionOutcomes(picks).map(group=>`
    <section class="plpOutcomeGroup outcome-${group.key}" aria-label="${group.label} predictions">
      <div class="plpOutcomeHeading"><span>${group.label}</span><span>${group.picks.length} pick${group.picks.length===1?'':'s'}</span></div>
      ${group.picks.map(renderPick).join('')}
    </section>`).join('');
}

// Revealed fixture RPCs return every active, non-visitor human with null
// scores when no prediction was saved. Never infer absence from a feed-only row.
const validScore=v=> (typeof v==='number'||(typeof v==='string'&&v.trim()!=='')) &&
  Number.isSafeInteger(Number(v)) && Number(v)>=0;
export const hasValidPrediction=p=>!!p && p.has_prediction!==false &&
  validScore(p.home_score) && validScore(p.away_score);

export function missingPredictions(rows){
  if(!Array.isArray(rows))return [];
  const humans=rows.filter(p=>p?.user_id && p.entrant_type!=='ai' &&
    (!p.status||p.status==='active') && p.role!=='visitor' &&
    !/^(chris|casey)(?:\s|$)/i.test(String(p.display_name||p.manager_name||p.team_name||'').trim()));
  const submitted=new Set(humans.filter(hasValidPrediction).map(p=>String(p.user_id)));
  const missing=new Map();
  for(const p of humans){
    const id=String(p.user_id);
    if(!submitted.has(id)&&!missing.has(id))missing.set(id,p);
  }
  return [...missing.values()].sort((a,b)=>
    String(a.display_name||a.manager_name||a.team_name||'').localeCompare(
      String(b.display_name||b.manager_name||b.team_name||''),'en-GB'));
}

const missingEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderMissingPredictions(rows){
  const missing=missingPredictions(rows);
  if(!missing.length)return '';
  return '<section class="plpMissingGroup" aria-label="No prediction submitted">'+
    '<div class="plpMissingHeading"><span>No prediction submitted</span><span>'+missing.length+'</span></div>'+
    missing.map(p=>{
      const name=p.display_name||p.manager_name||p.team_name||'Player';
      const secondary=p.team_name&&p.team_name!==name?p.team_name:'';
      return '<div class="plpMissingRow"><div class="plpMissingName"><b>'+missingEsc(name)+'</b>'+
        (secondary?'<small>'+missingEsc(secondary)+'</small>':'')+'</div><strong>0 pts</strong></div>';
    }).join('')+'</section>';
}
