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
