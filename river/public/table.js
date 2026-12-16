'use strict';

// One feed per hand. The server publishes actions, never the contents of a peek.
// Track IDs instead of inferring bets from stack changes or parsing Chinese logs.
const tableFX = (() => {
 const skills = { see:'daye',decision:'daye',offer:'lan', withdraw:'tang', trust:'man', claim:'zhang',rush:'tang',doubt:'man',quiz:'zhang',right:'zhang',wrong:'zhang' };
 const moves = {
  see:['精准扶贫','sight'],
  rush:['突发恶疾','allin'],doubt:['质疑','win'],quiz:['出题','claim'],right:['答对了','call'],wrong:['答错','withdraw'],
  sb:['小盲','blind'],bb:['大盲','blind'],check:['过牌','check'],fold:['弃牌','fold'],
  bet:['下注','bet'],raise:['加注','raise'],call:['跟注','call'],allin:['全下','allin'],
  buy:['买牌','sale'],pass:['不买','blind'],offer:['50买牌','sale'],reveal:['已亮牌','sale'],
  withdraw:['撤回弃牌','withdraw'],refund:['退回','refund'],keep:['保留全下','allin'],
  claim:['工程款','claim'],trust:['信任！','win'],win:['赢得','win']
 };
 const symbols = {
  sight:'<path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  raise:'<path d="m5 12 7-7 7 7m-14 7 7-7 7 7"/>',
  bet:'<ellipse cx="12" cy="7" rx="8" ry="3"/><path d="M4 7v9c0 4.5 16 4.5 16 0V7M4 11.5c0 4.5 16 4.5 16 0"/>',
  call:'<path d="m3 12 6 6L21 6"/>',
  check:'<path d="m5 6 6 6-6 6m8-12 6 6-6 6"/>',
  fold:'<path d="m6 6 12 12M18 6 6 18"/>',
  allin:'<path d="M14 2 4 14h7l-1 8 10-12h-7Z" fill="currentColor" stroke-width="1"/>',
  sale:'<rect x="5" y="3" width="14" height="18" rx="2" transform="rotate(12 12 12)"/><path d="m12 9 2 3-2 3-2-3Z"/>',
  withdraw:'<path d="M3 10h12a5 5 0 0 1 0 10h-4M9 4l-6 6 6 6"/>',
  win:'<path d="m3 7 5 4 4-7 4 7 5-4-3 10H6Zm4 14h10" fill="currentColor"/>'
 };
 const seat = i => document.querySelector('.chair[data-seat="'+i+'"]');
 const motionOK = () => !matchMedia('(prefers-reduced-motion: reduce)').matches && !document.hidden;
 const svg = key => '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">'+symbols[key]+'</svg>';
 const amount = e => {
  if(!e.amount||['reveal','withdraw'].includes(e.kind))return '';
  return (['raise','claim','win','refund'].includes(e.kind)?'+':['buy','wrong'].includes(e.kind)?'−':'')+fmt(e.amount);
 };
 function describe(e){
  const label=e.isCall?'全下跟注':moves[e.kind][0];
  if(e.kind==='see')return '发动精准扶贫';
  if(e.kind==='rush')return '突发恶疾 · 强制全下';
  if(e.kind==='doubt')return '质疑 · 换 A';
  if(e.kind==='quiz')return '发动买锅盔谜题';
  if(e.kind==='withdraw')return '撤回 '+fmt(e.amount)+' 并弃牌';
  if(e.kind==='reveal')return '向 '+e.amount+' 位买家亮牌';
  if(e.kind==='offer')return '发动 50买牌';
  if(e.kind==='trust')return '发动信任！ 全桌弃牌';
  const to=e.kind==='raise'||(e.to>e.amount&&(['call','allin'].includes(e.kind)));
  return label+' '+amount(e)+(to?' · 本轮至 '+fmt(e.to):'');
 }
 function tag(e,fresh,previous){
  const [label,tone]=moves[e.kind];
  const mark={refund:'withdraw',claim:'bet'}[tone]||tone;
  const n=amount(e),title=describe(e);
  const caption=e.isCall?'全下跟注':label;
  const wide=e.isCall||e.to>=1000||e.amount>=10000;
  return '<span class="moveTag tone-'+tone+(wide?' wideMove':'')+(fresh?' moved':'')+(previous?' carry':'')+'" data-kind="'+e.kind+'" title="'+title+'" aria-label="'+title+'">'+
   (symbols[mark]&&!e.isCall?svg(mark):'')+'<span>'+caption+'</span>'+
   (n?'<b>'+n+'</b>':'')+(e.kind==='raise'?'<small>至 '+fmt(e.to)+'</small>':'')+'</span>';
 }
 let latest=0,clearBanner,clearTags,focus,carry,temporary=new Map(),followUps=[];
 function reset(){
  clearTimeout(clearBanner);clearTimeout(clearTags);latest=0;
  followUps.forEach(clearTimeout);followUps=[];voices.stop();
  temporary.clear();focus=carry=null;
  for(const id of ['motion','special','playByPlay'])$(id).replaceChildren();
 }
 const visible = (e,now) => (temporary.get(e.id)||0)>now;
 function paint(s,fresh=new Set()){
  const g=s.game,now=performance.now(),events=g.events;
  const table=g.stage==='done'?events.at(-1)?.stage:g.stage;
  const pausedSale=['buy','reveal'].includes(g.pending?.kind);
  const offer=pausedSale?events.findLast(e=>e.kind==='offer'):null;
  g.players.forEach((p,i)=>{
   const chair=seat(i);
   if(!chair||!p)return;
   const slot=chair.querySelector('.tagSlot'),win=g.result?.winners.find(w=>w.seat===i);
   let e=events.findLast(x=>{
    if(x.seat!==i)return false;
    if(x.kind==='withdraw'||x.kind==='fold')return true;
    if(['buy','pass','reveal','offer'].includes(x.kind))return offer?x.id>=offer.id:visible(x,now);
    if(['claim','rush','doubt','quiz','right','wrong','see'].includes(x.kind))return visible(x,now);
    if(x.kind==='keep')return false;
    if(x.kind==='allin'&&p.allIn)return true;
    return x.stage===table||(x.id===carry&&visible(x,now));
   });
   if(g.trustSeat!=null&&i!==g.trustSeat)e={kind:'fold'};
   else if(win)e={kind:'win',amount:win.amount,id:events.at(-1)?.id};
   else if(p.folded&&e?.kind!=='withdraw')e={kind:'fold',id:e?.id};
   else if(!e&&p.allIn)e={kind:'allin'};
   const prior=e&&e.stage!==table&&e.id===carry&&e.kind!=='allin'&&!p.folded;
   const key=e?[e.id,e.kind,!!prior].join('/'):'idle';
   if(slot.dataset.key!==key){
    slot.dataset.key=key;
    slot.innerHTML=e?tag(e,fresh.has(e.id),prior):'';
   }
   if(chair.classList.contains('acting')&&!chair.querySelector('.thinking')){
    chair.querySelector('.avatar').insertAdjacentHTML('beforeend','<span class="thinking" aria-label="行动中"><i></i><i></i><i></i></span>');
   }
  });
  clearTimeout(clearTags);
  for(const [key,deadline] of temporary)if(deadline<=now)temporary.delete(key);
  if(temporary.size)clearTags=setTimeout(()=>paint(s),Math.min(...temporary.values())-now+16);
 }

 // The nameplate stays outside the betting controls and the community cards.
 function spotlight(e,s){
  const role=skills[e.kind],r=ROLES[role],quizAnswer=['right','wrong'].includes(e.kind);
  const title=({rush:'突发恶疾',doubt:'质疑',quiz:'买锅盔谜题',right:'答对了',wrong:'答错了'})[e.kind]||r.skill;
  const who=quizAnswer?s.game.players[e.seat].name:r.name;
  const info=s.game.insight;
  const verdict=info?.judged?stages[info.judged]+({behind:'落后 · 自动跟到底',tie:'平手 · 自由行动',ahead:'领先 · 自由行动'})[info.result]:'';
  const copy={
   decision:verdict,see:verdict||'查看'+s.game.players[e.to]?.name+'的两张底牌',
   rush:'诶呀 我难得想了，推了',doubt:'我日嘛，这牌你打这么多？',
   quiz:'请 '+s.game.players[e.to]?.name+' 来答题',right:'筹码不变 · 继续牌局',wrong:'支付 '+fmt(e.amount)+' 给张工',
   offer:'每人 50 · 依次决定是否买牌',withdraw:'撤回 '+fmt(e.amount)+' 筹码 · 弃牌',
   trust:'全桌弃牌 · 收下底池 '+fmt(s.game.pot),claim:'从底池领取 +'+fmt(e.amount)+' 筹码'
  }[e.kind];
  const iconName={see:'sight',decision:'sight',rush:'allin',doubt:'sale',quiz:'bet',right:'call',wrong:'fold',offer:'sale',withdraw:'withdraw',trust:'win',claim:'bet'}[e.kind];
  const panel=$('special');
  panel.innerHTML='<div class="skillBurst" data-cue="'+e.kind+'" data-role="'+role+'" style="--tone:'+r.color+'">'+
   '<div class="impactLines"></div><div class="ribbon"></div>'+
   '<div class="heroMedal">'+portrait(quizAnswer?s.seats[e.seat]?.role||role:role)+'</div>'+
   '<div class="callText"><strong><span>'+who+'</span> '+title+'</strong><small>'+copy+'</small></div>'+
   '<div class="sigil">'+svg(iconName)+'</div></div>';
  clearTimeout(clearBanner);
  if(focus)seat(focus.seat)?.classList.remove('casting');
  focus=e;
  clearBanner=setTimeout(()=>{
   panel.replaceChildren();seat(e.seat)?.classList.remove('casting');focus=null;
  },2550);
  if(motionOK()){
   const chord={see:[440,659,880],decision:info?.locked?[587,392]:[523,659],rush:[290,390],doubt:[623,465],quiz:[460,600],right:[600,780],wrong:[360,260],offer:[740,988],withdraw:[620,415],claim:[784,987,1175],trust:[392,587,784]}[e.kind];
   chord.forEach((note,j)=>beep(note,.15,j*.082));
  }
 }
 function center(el){
  if(!el)return null;
  const box=el.getBoundingClientRect(),frame=$('motion').getBoundingClientRect();
  return {x:box.left+box.width/2-frame.left,y:box.top+box.height/2-frame.top};
 }
 function fly(from,to,count,style='coin',delay=0){
  const a=center(from),b=center(to);
  if(!a||!b)return;
  for(let n=0;n<count;n++){
   const f=document.createElement('i');
   f.className='piece '+style;
   $('motion').append(f);
   const h=Math.min(48,Math.hypot(b.x-a.x,b.y-a.y)*.19);
   const frame=(x,y,r,k,opacity)=>({transform:'translate('+x+'px,'+y+'px) rotate('+r+'deg) scale('+k+')',opacity});
   const swing=(n%3-1)*9;
   const flight=f.animate([
    frame(a.x,a.y,0,.22,0),
    frame(a.x*.87+b.x*.13,a.y*.87+b.y*.13-h*.45,20,.9,1),
    frame((a.x+b.x)/2+swing,(a.y+b.y)/2-h+swing,style==='cardFlight'?55:130,1.16,1),
    frame(a.x*.12+b.x*.88,a.y*.12+b.y*.88-h*.35,style==='cardFlight'?98:300,1,1),
    frame(b.x,b.y,360,.4,0)
   ],{duration:style==='coin'?475:680,delay:delay+n*62,easing:'cubic-bezier(.26,.56,.42,1)',fill:'both'});
   flight.onfinish=flight.oncancel=()=>f.remove();
  }
 }
 function accent(e,s){
  const chair=seat(e.seat),source=chair?.querySelector('.avatar'),pot=document.querySelector('.pot .chip');
  if(!source)return;
  if(['call','raise','bet','sb','bb','allin'].includes(e.kind))
   fly(source,pot,e.kind==='allin'?6:['raise','bet'].includes(e.kind)?4:2);
  if(e.kind==='buy')fly(source,seat(s.game.pending?.owner??s.game.toAct)?.querySelector('.avatar'),2,'blueCoin');
  if(e.kind==='reveal'&&s.game.peek&&s.game.events.findLast(x=>x.seat===s.you)?.kind==='buy'){
   chair.querySelector('.hole .card')?.animate([{transform:'rotateY(90deg) rotate(-8deg)'},{transform:'rotateY(0) rotate(-8deg)'}],{duration:460});
  }
  if(e.kind==='wrong'&&e.amount)fly(source,seat(e.to)?.querySelector('.avatar'),4,'violetCoin');
  if(!skills[e.kind])return;
  if(e.kind==='see'){
   const hole=seat(e.to)?.querySelector('.hole');
   fly(hole,source,2,'cardFlight');
   hole?.animate([{filter:'brightness(1)'},{filter:'drop-shadow(0 0 15px #51ffb9) brightness(1.4)'},{filter:'brightness(1)'}],{duration:980});
   if(s.you===e.seat)document.querySelectorAll('#skillArea .readPair b').forEach((el,j)=>el.animate([
    {transform:'perspective(170px) rotateY(86deg)',opacity:0},{transform:'perspective(170px) rotateY(-10deg)',opacity:1,offset:.75},{transform:'none'}
   ],{duration:490,delay:j*115,fill:'backwards'}));
  }
  if(e.kind==='doubt'){
   chair.querySelectorAll('.hole .card').forEach((el,j)=>el.animate([
    {filter:'brightness(1)'},{filter:'brightness(1.6)',transform:'perspective(300px) rotateY(87deg) translateY(-6px)'},
    {filter:'brightness(1)'}],{duration:630,delay:j*65}));
  }
  const role=skills[e.kind],a=center(source);
  const halo=document.createElement('div');halo.className='halo '+role;
  halo.style.cssText='--tone:'+ROLES[role].color+';left:'+a.x+'px;top:'+a.y+'px';
  halo.innerHTML='<i></i><i></i><i></i>';
  $('motion').append(halo);setTimeout(()=>halo.remove(),1700);
  if(e.kind==='withdraw'||e.kind==='claim')fly(pot,source,6,e.kind==='claim'?'violetCoin':'amberCoin',120);
  if(e.kind==='trust')fly(pot,source,7,'winCoin',620);
  if(e.kind==='offer'){
   s.game.players.forEach((p,i)=>{
    if(p&&i!==e.seat&&!p.folded&&!p.allIn&&p.stack>=50)
     fly(source,seat(i)?.querySelector('.avatar'),1,'cardFlight',i*85);
   });
  }
 }
 function sync(s,old){
  const g=s.game;
  if(!g||!g.events?.length){reset();return}
  const newHand=old?.code!==s.code||old?.hand!==s.hand;
  if(newHand)reset();
  const events=g.events;
  // Rejoining a room restores badges without replaying earlier animations.
  const recent=old&&!document.hidden?events.filter(e=>e.id>latest):[];
  const fresh=new Set(recent.map(e=>e.id));
  latest=events.at(-1).id;
  const now=performance.now();
  const previousStage=g.stage!==old?.game?.stage&&g.stage!=='done'&&!newHand;
  if(previousStage){
   const last=recent.findLast(e=>e.stage!==g.stage);
   if(last){carry=last.id;temporary.set(last.id,now+2700)}
  }
  for(const e of recent){
   if(['buy','pass','offer','reveal','claim','rush','doubt','quiz','right','wrong','see'].includes(e.kind))temporary.set(e.id,now+3000);
  }
  const moments=recent.filter(e=>skills[e.kind]);
  // This private banner is composed only on Daye's device, outside public history.
  const judged=!newHand&&g.insight?.judged&&!old?.game?.insight?.judged&&!g.result&&!document.hidden;
  if(judged&&!moments.some(e=>e.kind==='see'))moments.push({kind:'decision',seat:s.you});
  const major=moments.at(-1);
  function glow(){
   if(focus){
    const c=seat(focus.seat);
    if(c){c.style.setProperty('--tone',ROLES[skills[focus.kind]].color);c.classList.add('casting')}
   }
  }
  if(major){
   followUps.forEach(clearTimeout);followUps=[];
   spotlight(moments[0],s);
   // A forced shove can itself trigger MAN. Both lines must get screen time.
   moments.slice(1).forEach((e,i)=>followUps.push(setTimeout(()=>{
    spotlight(e,s);glow();
   },(i+1)*2320)));
  }
  voices.sync(judged&&g.insight.locked?[...recent,{kind:'lock'}]:recent);
  glow();
  const closing=events.findLast(e=>!['refund','sb'].includes(e.kind))||events.at(-1);
  const prefix=g.stage!=='done'&&g.stage!==closing.stage?stages[closing.stage]+' · ':'';
  const note=prefix+g.players[closing.seat]?.name+'　'+describe(closing);
  if($('playByPlay').textContent!==note)$('playByPlay').textContent=note;
  paint(s,fresh);
  document.querySelectorAll('.bubble').forEach((b,i)=>{
   if(major?.kind==='trust'){b.classList.add('speak');b.style.setProperty('--wait',(.18+i*.17)+'s')}
  });
  if(motionOK()&&Element.prototype.animate)for(const e of recent.slice(-5))accent(e,s);
 }
 return {sync,reset};
})();
