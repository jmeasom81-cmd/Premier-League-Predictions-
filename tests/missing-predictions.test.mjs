import fs from 'node:fs';
import assert from 'node:assert/strict';
const source=fs.readFileSync('prediction-outcomes.js','utf8');
const m=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const p=(user_id,display_name,home_score=null,away_score=null,extras={})=>({user_id,display_name,team_name:display_name+' FC',home_score,away_score,...extras});
const rows=[p('1','Jack'),p('2','Jack Root'),p('3','Chris'),p('4','Casey'),p('5','Keith',0,0),p('6','Zach',2,1),p('7','Bella',null,1),p('8','Visitor',null,null,{role:'visitor'}),p('9','Inactive',null,null,{status:'inactive'}),p('10','Dupe'),p('10','Dupe',1,1),p('11','<script>alert(1)</script>'),{entrant_type:'ai',entrant_id:'ai',home_score:null,away_score:null}];
assert.deepEqual(m.missingPredictions(rows).map(x=>x.user_id).sort(),['1','11','2','7']);
let html=m.renderMissingPredictions(rows);
assert.equal((html.match(/0 pts/g)||[]).length,4);
assert.ok(html.includes('Jack Root')&&html.includes('>Jack<')&&!html.includes('Chris')&&!html.includes('Casey')&&!html.includes('<script>'));
assert.equal(m.renderMissingPredictions([p('5','Keith',0,0)]),'');
assert.equal(m.renderMissingPredictions(undefined),'');
for(const bad of [null,'',undefined,NaN,-1,1.5,Infinity,true])assert.equal(m.hasValidPrediction(p('x','X',bad,1)),false,String(bad));
assert.equal(m.hasValidPrediction(p('x','X',1,1,{has_prediction:false})),false);
assert.equal(m.hasValidPrediction(p('x','X',0,0)),true);
assert.ok(m.renderJokerBadge(p('x','X',0,0,{christmas_joker:true})).includes('JOKER'));
const all=fs.readFileSync('index.html','utf8');assert.ok(all.includes('.plpMissingName{min-width:0;overflow-wrap:anywhere}')&&all.includes('2026.12.29-missing-picks'));
for(const f of ['matchday-centre.js','completed-match-centre.js','match-hub.js','results-smooth-detail.js','live-updates-scroll.js']){assert.ok(all.includes(f+'?v=20261229missing'));assert.ok(fs.readFileSync(f,'utf8').includes('renderMissingPredictions('))}
console.log('Passed: valid/invalid scores, 0–0, IDs, duplicate rows, exclusions, escaping, hidden empty section, Joker retention, release and all five integrations.');
