'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {start,act,view,legal,canStargaze}=require('./engine');
const seats=['man','lan','zhang','tang'].map(role=>({role,name:role,stack:5000}));
const deal=(n=1,ready=1)=>start(seats,-1,5,false,0,n,ready);
function nextAction(g){
 const l=legal(g,g.toAct);
 return act(g,g.toAct,l.check?'check':'call');
}
function until(g,stage){
 for(let i=0;i<40&&g.stage!==stage;i++)nextAction(g);
 assert.equal(g.stage,stage);
}
test('Stargaze predicts the genuine fifth community card from each earlier street without altering the deal',()=>{
 for(const stage of ['preflop','flop','turn']){
  const g=deal();
  until(g,stage);
  const before=structuredClone(g);
  assert.equal(canStargaze(g,0),true);
  for(const seat of [1,2,3,-1,4,'0',null])assert.throws(()=>act(g,seat,'stargaze'));
  assert.deepEqual(g,before);
  const predicted=g.deck.at(-({preflop:8,flop:4,turn:2}[stage]));
  act(g,0,'stargaze');
  assert.deepEqual(g.deck,before.deck);
  assert.deepEqual(g.players,before.players);
  assert.equal(g.toAct,before.toAct);
  assert.equal(g.pot,before.pot);
  assert.deepEqual(view(g,0).stargaze,{readyIn:10,canUse:false,card:predicted});
  for(const seat of [-1,1,2,3]){
   const v=view(g,seat);
   assert.equal(v.stargaze,null);
   assert.equal(v.board.includes(predicted),false);
   assert.deepEqual(v.events.at(-1),{id:before.events.at(-1).id+1,seat:0,stage,kind:'stargaze',amount:0,to:0});
   assert.ok(!JSON.stringify(v).includes('"'+predicted+'"'));
  }
  const used=structuredClone(g);
  assert.throws(()=>act(g,0,'stargaze'));assert.deepEqual(g,used);
  until(g,'river');
  assert.equal(g.board[4],predicted);
  assert.deepEqual(view(g,0).stargaze,{readyIn:10,canUse:false,card:predicted});
 }
});
test('First hand ready, tenth hand still cooling, eleventh ready; unused charge does not expire',()=>{
 const first=deal();
 act(first,0,'stargaze');
 for(let n=2;n<=10;n++){
  const g=deal(n,first.starReadyHand);
  assert.equal(view(g,0).stargaze.readyIn,11-n);
  assert.equal(view(g,0).stargaze.card,null);
  assert.throws(()=>act(g,0,'stargaze'));
 }
 const later=deal(11,first.starReadyHand);
 assert.equal(canStargaze(later,0),true);
 assert.equal(canStargaze(deal(29,first.starReadyHand),0),true);
 act(later,0,'stargaze');
 assert.equal(later.starReadyHand,21);
});
test('Stargaze cannot be used after a fold, on the river, or while another skill is pending',()=>{
 const f=deal();nextAction(f);act(f,0,'fold');
 assert.throws(()=>act(f,0,'stargaze'));
 const g=deal();until(g,'river');
 assert.throws(()=>act(g,0,'stargaze'));
 const p=deal();
 act(p,2,'quiz',0);
 assert.throws(()=>act(p,0,'stargaze'));
 assert.equal(p.starReadyHand,1);
 act(p,0,'answer','C');
 assert.equal(canStargaze(p,0),true);
});
test('Stargaze preserves once-per-match trust',()=>{
 const g=deal();act(g,0,'stargaze');
 nextAction(g);act(g,0,'allin');
 assert.equal(g.trustUsed,true);assert.equal(g.trustSeat,0);
 assert.equal(g.stage,'done');
});
test('MAN UI has private river preview, button and cooldown; players cannot see other cards',()=>{
 const c=vm.createContext({document:{addEventListener(){}},portrait:k=>k,icon:k=>k,roleList:['lan','tang','man','zhang','daye'],btn:(id,title)=>'<button data-do="'+id+'">'+title+'</button>',cardName:x=>x});
 vm.runInContext(fs.readFileSync('public/roles.js','utf8')+'\n'+fs.readFileSync('public/skills.js','utf8')+'\n;globalThis.ui={guide:roleGuide("man"),status:statusLine}',c);
 assert.match(c.ui.guide,/观星/);
 assert.doesNotMatch(c.ui.guide,/质疑|data-sample="stargaze"/);
 const g=deal();
 const output=i=>c.ui.status({you:i,seats,game:view(g,i)});
 assert.match(output(0),/data-do="stargaze"/);
 act(g,0,'stargaze');
 const card=view(g,0).stargaze.card;
 assert.match(output(0),new RegExp('河牌 '+card));
 assert.doesNotMatch(output(1),/starPeek|data-do="stargaze"/);
 assert.doesNotMatch(output(0),/data-do="stargaze"/);
 assert.match(c.ui.status({you:0,seats,game:view(deal(2,g.starReadyHand),0)}),/CD 9/);
});
