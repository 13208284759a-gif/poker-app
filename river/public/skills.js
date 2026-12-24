'use strict';
const skillBook={
 daye:[
  ['see','主动','看两张底牌，落后就跟到底','每手一次，不必等到自己行动。选一位未弃牌的对手，只有你能看到对方此刻的两张底牌。翻牌前看牌，等翻牌再比。翻牌后看牌，立即比当前最佳五张牌。只比一次，领先或平手可自由行动。落后则整手自动跟注、无注过牌，筹码不足时全下。即使后来反超或对方弃牌，也会跟到底。']
 ],
 lan:[
  ['offer','主动','行动时卖牌，买家各付 50','轮到你时可让对手依次决定是否买牌。有人支付 50 给你后，由你选一张底牌，仅买家可见。']
 ],
 tang:[
  ['withdraw','主动','全下被跟可退回全部下注','主动全下被跟注后，可收回这手所有下注并弃牌。买牌费不退。'],
  ['rush','被动','两手没收池，第三手必推','连续两手没赢到筹码，第三手首次行动时自动全下，无法撤回。赢得边池或平分底池也算收池。']
 ],
 man:[
  ['trust','主动','主动全下，全桌弃牌 · 整局一次','首次主动全下，其他人自动说“信任！”并弃牌。普通跟注不触发。整场限一次。'],
  ['stargaze','主动','提前看最后一张河牌 · CD 10 手','第一手即可发动。河牌发出前，只要尚未弃牌且没有其他技能待结算，就能提前私下看到第五张公共牌，不影响原发牌顺序。使用后冷却 10 手，例如第 1 手使用，第 11 手恢复，未用则一直保留。']
 ],
 zhang:[
  ['claim','主动','翻牌圈领底池的 5%','翻牌圈可领一次当前底池的 5%，向下取整，不用等自己行动。'],
  ['quiz','主动','点名答题，答错收 50','每手可随时点一名对手答题。答错或超时转给你 50，筹码不足时只扣余下可用筹码。答题期间原行动暂停。']
 ]
};
const skillHeading=(k,n)=>n?ROLES[k].second:ROLES[k].skill;
const tagline={lan:'每位买家付 50',tang:'撤回全下 · 连输必推',man:'信任 · 观星',zhang:'领 5% · 出题收 50',daye:'看两张 · 落后必跟'};
const skillText=k=>skillBook[k].map((row,n)=>'<div><b>'+skillHeading(k,n)+'</b> '+row[2]+'</div>').join('');
function roleGuide(key){
 return (key?[key]:roleList).map(k=>'<section class="guideCard" style="--accent:'+ROLES[k].color+'"><h3>'+portrait(k)+ROLES[k].name+'</h3>'+
  skillBook[k].map(([code,type,short,detail],n)=>'<div class="guideLine"><b>'+skillHeading(k,n)+'</b><em>'+type+'</em>'+(code==='stargaze'?'':'<button type="button" data-sample="'+code+'" aria-label="试听'+skillHeading(k,n)+'四川话">'+icon('music')+'试听</button>')+'</div><p>'+detail+'</p>').join('')+
  (k==='daye'?'<div class="guideLine"><em>落后时</em><button type="button" data-sample="lock" aria-label="试听跟到底四川话">'+icon('music')+'来嘛，我跟到底！</button></div>':'')+'</section>').join('')+
  (key?'':'<p>买牌、领款超时视为放弃，亮牌超时随机选一张。小唐超时保留全下。撤回时，跟注和后续加注也会退回。如果剩余底池不够支付工程款，张工退回差额。</p>');
}

function privateRead(g){
 const info=g.insight;
 if(!info)return '';
 const {target,result,cards,stage,judged,locked}=info;
 const value={behind:'落后 · 自动跟到底',ahead:'领先 · 自由行动',tie:'平手 · 自由行动'};
 const message=result==='waiting'?(g.result||g.players[info.owner].folded?'未判定':'等翻牌再比 · 可自由行动'):
   stages[judged]+(g.result?value[result].split(' · ')[0]:value[result]);
 const pair=cards.map(c=>'<b class="'+('hd'.includes(c[1])?'red':'')+'">'+cardName(c)+'</b>').join('');
 return '<div class="insight'+(locked?' locked':'')+'" aria-live="polite"><div class="readPair">'+pair+'</div>'+
  '<div><small>'+esc(g.players[target].name)+' · '+stages[stage]+'所见'+'</small><strong>'+message+'</strong></div></div>';
}
function statusLine(s){
 const k=s.seats[s.you].role,r=ROLES[k],g=s.game,p=g?.players[s.you],live=g&&p&&!g.result;
 const line=([key,type,text],n)=>{
  let action='',badge=type,used=false;
  if(g){
   if(key==='see'){
    if(g.insight){
     badge='已用';text='仅自己可见';action=privateRead(g);
    }else if(live&&g.seeTargets?.length){
     action=btn('see','选人看牌','skillButton');
     if(g.stage==='preflop')text='先看两张，翻牌落后就跟到底';
    }
   }
   if(key==='offer'&&g.canOffer)action=btn('offer','卖牌','skillButton');
   if(key==='withdraw'&&g.rush){text='本手强制全下，不可撤回';used=true}
   if(key==='rush')badge=g.rush?'强制':(g.dry||0)+'/2';
   if(key==='trust'&&g.trustUsed){badge='已用';used=true}
   if(key==='stargaze'){
    const star=g.stargaze;
    if(star?.card){
     badge='已发动';text='最后一张河牌 · 仅自己可见';
     action='<span class="starPeek '+('hd'.includes(star.card[1])?'red':'')+'" aria-label="河牌 '+cardName(star.card)+'">'+cardName(star.card)+'</span>';
    }else if(star?.readyIn>0){
     badge='CD '+star.readyIn;text='还有 '+star.readyIn+' 手恢复';used=true;
    }else if(star?.canUse){
     badge='可用';action=btn('stargaze','观星','skillButton starButton');
    }else if(star){
     badge='已就绪';text=g.pending?'等待当前技能结束':g.stage==='river'||g.result||p?.folded?'本手不可发动，机会保留':'河牌发出前可用';
    }
   }
   if(key==='claim'){
    if(g.claimed){badge='+'+fmt(g.fee);used=true}
    else if(g.claim>0&&!g.pending)action=btn('claim','领取 '+fmt(g.claim),'skillButton');
   }
   if(key==='quiz'){
    if(g.quizUsed){badge='已用';used=true}
    else if(live&&g.quizTargets?.length)action=btn('quiz','出题','skillButton');
   }
  }
  return '<div class="ability '+(used?'spent':'')+'"><button data-do="guide'+k+'" class="brief"><span><b>'+skillHeading(k,n)+'</b><em>'+badge+'</em></span><small>'+text+'</small></button>'+action+'</div>';
 };
 return '<div class="skillStrip" style="--accent:'+r.color+'">'+skillBook[k].map(line).join('')+'</div>';
}

function targets(see=false){
 const s=state,g=s.game;
 const people=see?g?.seeTargets:g?.quizTargets;
 if(!people?.length)return;
 const list=people.map(i=>{
  const p=s.seats[i];
  return '<button data-do="'+(see?'look':'target')+i+'" class="pickPerson">'+portrait(p.role)+'<strong>'+p.name+'</strong><span>'+fmt(p.stack)+' 筹码</span><b>'+(see?'看牌':'出题')+' →</b></button>';
 }).join('');
 if(see){
  const when=g.stage==='preflop'?'先看牌，等翻牌再比':'立即比较当前牌力';
  return dialog('精准扶贫','<p>每手一次，点选对手后私下看两张底牌。'+when+'。落后将自动跟到底，无法弃牌或加注。</p><div class="pickList">'+list+'</div>','seeTargets');
 }
 dialog('买锅盔谜题','<p>点一名对手答题。答错收 50，每手一次。</p><div class="pickList">'+list+'</div>','targets');
}
function renderQuiz(s){
 const el=$('riddle'),g=s.game;
 if(g?.pending?.kind!=='quiz'){
  if(el.open)el.close();
  el.replaceChildren();return;
 }
 const mine=g.toAct===s.you,player=g.players[g.toAct];
 if($('modal').open)$('modal').close();
 const buttons=['不欠','欠我1个','锐角'].map((choice,i)=>{
  const letter='ABC'[i];
  return '<button data-do="answer'+letter+'" '+(mine?'':'disabled')+'><span>'+letter+'</span> '+choice+'</button>';
 }).join('');
 el.innerHTML='<div class="quizBar"><span>'+portrait('zhang')+'张工出题</span><button data-do="soundQuiz" aria-label="切换声音">'+icon(sound?'music':'mute')+'</button><b id="clock"></b></div>'+
  '<div class="timeLine"><div id="timeLeft"></div></div><div class="bun" aria-hidden="true"><i></i></div>'+
  '<h2 id="quizTitle">买锅盔谜题</h2><div class="invited">'+(mine?'轮到你答题':'等待 '+player.name+' 答题')+'</div>'+
  '<p>如果一个锅盔5元，我给了老板10元，老板找了我5元，请问老板还欠我几个锅盔？</p>'+
  '<div class="answers">'+buttons+'</div><small>答错或超时付张工 50 筹码 · 原行动已暂停</small>'+
  (g.seeTargets?.length?btn('see','精准扶贫 · 选人看牌','skillButton quizSee'):privateRead(g));
 if(!el.open)el.showModal();
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-sample]');
 if(!b)return;
 if(!sound)$('sound').click();
 enableAudio();voices.sample(b.dataset.sample);
});
