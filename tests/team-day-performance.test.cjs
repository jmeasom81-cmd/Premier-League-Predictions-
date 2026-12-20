const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
let source=fs.readFileSync('matchday-centre.js','utf8').replace(/^import .*$/gm,'');
source=source.slice(0,source.indexOf('\nmc3Css();\nwindow.openPLP'));
const context=vm.createContext({console,Date,Intl});
vm.runInContext(source+'\nthis.api={mc3TeamRows,mc3TeamMatchHtml,mc3Projection,mc3ProjectedTable};',context);
const {mc3TeamRows,mc3TeamMatchHtml,mc3Projection,mc3ProjectedTable}=context.api;
const now=Date.parse('2026-12-20T15:30:00Z');
const fixture=(id,kickoff_at,props={})=>({fixture_id:id,home_team:'Home',away_team:'Away',kickoff_at,submitted:true,sealed:false,home_score:2,away_score:1,...props});
const today=[
 fixture('old','2026-12-20T12:00Z',{result_home_score:2,result_away_score:1}),
 fixture('live','2026-12-20T15:00Z'),
 fixture('sealed','2026-12-20T17:30Z',{sealed:true,home_score:9,away_score:8}),
 fixture('missing','2026-12-20T18:00Z',{submitted:false}),
 fixture('tomorrow','2026-12-21T15:00Z'),
 fixture('missed','2026-12-20T12:30Z',{submitted:false,result_home_score:1,result_away_score:0}),
 fixture('locked','2026-12-20T16:00Z')
];
const data={rows:[{phase:'live',home_score:3,away_score:1,appFixture:{fixture_id:'live',result_home_score:null,predictions:[{user_id:'a',home_score:2,away_score:1}]}}],standings:[{entrant_id:'a',total_points:20,team_name:'Test'}]};
let rows=mc3TeamRows(today,data,now);
assert.equal(rows.length,5);
assert.equal(rows.find(x=>x.f.fixture_id==='old').pts,3);
assert.equal(rows.find(x=>x.f.fixture_id==='live').pts,1);
assert.match(mc3TeamMatchHtml(rows.find(x=>x.f.fixture_id==='live')),/3 points no longer possible/);
assert.match(mc3TeamMatchHtml(rows.find(x=>x.f.fixture_id==='sealed')),/Sealed/);
assert.doesNotMatch(mc3TeamMatchHtml(rows.find(x=>x.f.fixture_id==='sealed')),/9 – 8/);
assert.equal(rows.find(x=>x.f.fixture_id==='locked').pts,null);
assert.match(mc3TeamMatchHtml(rows.find(x=>x.f.fixture_id==='missed')),/No prediction/);
assert.equal(mc3Projection(data).projected[0].projected_points,21);
assert.match(mc3ProjectedTable(data),/data-mc3-team="a"/);
data.rows[0].home_score=2;
rows=mc3TeamRows(today,data,now);
assert.equal(rows.find(x=>x.f.fixture_id==='live').pts,3);
assert.equal(mc3Projection(data).projected[0].projected_points,23);
const summer=Date.parse('2027-07-01T00:30:00+01:00');
assert.equal(mc3TeamRows([fixture('uk','2027-06-30T23:15Z'),fixture('prev','2027-06-30T22:59Z')],{},summer).length,1);
console.log('PASS: today-only UK date (including BST), upcoming submission filter, sealed score masking, confirmed/provisional scoring, live updates, no-pick rows and team controls.');
