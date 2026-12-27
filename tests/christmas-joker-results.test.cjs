const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('index.html','utf8');
const code=source.slice(source.indexOf('// Read-only results returned'),source.indexOf('function tablePage()'));
const ctx=vm.createContext({esc:s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))});
vm.runInContext(code,ctx);
const nearMiss={fixture_id:'id',kind:'human',name:'Sample player',team_name:'Sample team',home_team:'Home club',away_team:'Away club',predicted_home:0,predicted_away:3,actual_home:0,actual_away:4,valid:true,points:2,bonus:1};
test('One-goal near miss, official point and bonus values',()=>{
 assert.equal(ctx.jokerRowStatus(nearMiss).label,'One goal off · correct outcome');
 const html=ctx.jokerResultsHtml([nearMiss]);
 assert.match(html,/0–3/); assert.match(html,/0–4/); assert.match(html,/2 pts/); assert.match(html,/\+1 bonus/);
 assert.match(html,/already included in the league table/);
});
test('all result statuses, including no selection and wrong outcome near miss',()=>{
 assert.equal(ctx.jokerRowStatus({...nearMiss,points:6,predicted_away:4}).label,'Exact score');
 assert.equal(ctx.jokerRowStatus({...nearMiss,points:0,predicted_home:4,predicted_away:4,actual_home:3}).label,'One goal off · wrong outcome');
 assert.equal(ctx.jokerRowStatus({...nearMiss,fixture_id:null}).label,'No Joker selected');
 assert.equal(ctx.jokerRowStatus({...nearMiss,valid:false}).label,'Selection not eligible for bonus');
 assert.equal(ctx.jokerRowStatus({...nearMiss,predicted_home:null}).label,'No saved prediction');
 assert.equal(ctx.jokerRowStatus({...nearMiss,actual_away:null}).label,'Awaiting final result');
});
test('zero score retained, names escaped, collapsed default and explicit open state',()=>{
 const r={...nearMiss,name:'<script>',predicted_home:0,predicted_away:0,points:0,bonus:0};
 assert.match(ctx.jokerResultsHtml([r]),/&lt;script&gt;/);
 assert.match(ctx.jokerResultsHtml([r]),/0–0/);
 assert.match(ctx.jokerResultsHtml([r]),/class="jokerResults" >/);
 assert.match(ctx.jokerResultsHtml([r],true),/class="jokerResults" open>/);
});
test('server-hidden response removes the section while refresh preserves open state',async()=>{
 let response={visible:true,rows:[nearMiss]};
 const slot={isConnected:true,innerHTML:'',querySelector:()=>({open:true})};
 Object.assign(ctx,{document:{getElementById:()=>slot},currentUserId:()=> 'user',membership:{league_id:'league'},sb:{rpc:async()=>({data:response})}});
 await ctx.mountChristmasJokerResults(false);
 assert.match(slot.innerHTML,/class="jokerResults" open>/);
 response={visible:false,rows:[]};
 await ctx.mountChristmasJokerResults(true);
 assert.equal(slot.innerHTML,'');
});
