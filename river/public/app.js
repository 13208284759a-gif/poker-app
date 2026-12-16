'use strict';
const $=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>Number(n).toLocaleString('en-US');
const paths={
 help:'<circle cx="12" cy="12" r="9.5"/><path d="M9 9a3 3 0 1 1 4 2.83c-.8.32-1 .8-1 1.8M12 17h.01"/>',
 log:'<path d="M4 3h16v18H4zM8 8h8M8 12h8M8 16h5"/>',
 exit:'<path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
 music:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12"/>',
 mute:'<path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6"/>',
 people:'<circle cx="9" cy="8" r="3"/><path d="M2 19v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m0-14a3 3 0 0 1 0 6m1 2a5 5 0 0 1 5 5v1"/>',
 user:'<circle cx="12" cy="7" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>',
 dice:'<rect x="3" y="3" width="18" height="18" rx="4" transform="rotate(12 12 12)"/><path stroke-width="3" d="M9 7.5h.01M12 12h.01M15 16.5h.01"/>',
 bot:'<rect x="3" y="7" width="18" height="13" rx="4"/><path d="M12 3v4M9 12v2m6-2v2M1 13h2m18 0h2"/>',
 arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="3"/><path d="M15 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2"/>',
 plus:'<path d="M12 4v16M4 12h16"/>',time:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>'
};
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths[k]+'</svg>';
document.querySelectorAll('[data-icon]').forEach(n=>n.innerHTML=icon(n.dataset.icon));
const SAVE='river-four-roles';
const roleList=Object.keys(ROLES);
const portrait=role=>'<img src="/'+role+'.svg" alt="">';
let role='lan',taken=[],lookupId=0;
const safeGet=(k,session=false)=>{try{return (session?sessionStorage:localStorage).getItem(k)}catch{return null}};
function save(k,v,session=false){try{const storage=session?sessionStorage:localStorage;if(v==null)storage.removeItem(k);else storage.setItem(k,v)}catch{}}
let join=false,state=null,auth=null,watcher=null,submitting=false,timer,offset=0,sound=safeGet('riverSound')!=='off',audio;
const stages={preflop:'翻牌前',flop:'翻牌',turn:'转牌',river:'河牌',done:'本手结算'};
const suits={s:'♠',h:'♥',c:'♣',d:'♦'};
function soundIcon(){$('sound').innerHTML=icon(sound?'music':'mute');$('sound').setAttribute('aria-pressed',sound)}
function enableAudio(){try{if(sound){audio=audio||new AudioContext();audio.resume()}}catch{}}
function beep(freq=520,len=.12,delay=0){
 if(!sound||!audio)return;
 const o=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime+delay;
 o.type='sine';o.frequency.value=freq;gain.gain.setValueAtTime(.065,t);gain.gain.exponentialRampToValueAtTime(.001,t+len);
 o.connect(gain).connect(audio.destination);o.start(t);o.stop(t+len);
}
function notify(msg){clearTimeout(timer);$('toast').textContent=msg;$('toast').className='show';timer=setTimeout(()=>$('toast').className='',3000)}
function dialog(title,html,type='info'){
 $('modal').dataset.type=type;$('modal').querySelector('h2').textContent=title;$('content').innerHTML=html;
 if(!$('modal').open)$('modal').showModal();
}
function ask(title,info,ok,fn,red=false){
 dialog(title,'<p>'+esc(info)+'</p><div class="row confirm"><button id="cancel" class="soft">取消</button><button id="ok" class="'+(red?'danger':'gold')+'">'+ok+'</button></div>','confirm');
 $('cancel').onclick=()=>$('modal').close();$('ok').onclick=()=>{$('modal').close();fn()};
}
$('close').onclick=()=>$('modal').close();
$('modal').onclick=e=>{if(e.target===$('modal')){const b=e.target.getBoundingClientRect();if(e.clientX<b.x||e.clientX>b.right||e.clientY<b.y||e.clientY>b.bottom)e.target.close()}};
$('sound').onclick=()=>{sound=!sound;save('riverSound',sound?'on':'off');enableAudio();soundIcon();beep()};
$('rules').onclick=()=>dialog('玩法说明',roleGuide()+'<h3>牌桌规则</h3><p>2–4 人无限注德州，筹码仅用于娱乐。每人两张底牌，从底牌和五张公共牌里选最强的五张。</p><p>按钮 D 每手顺时针移动。小盲、大盲先下盲注，翻牌前由大盲的下一位先行动。单挑时庄家下小盲，翻牌后由大盲先行动。</p><p>翻牌、转牌、河牌依次发出 3、1、1 张。每轮可以过牌、跟注、加注、全下或弃牌。加注数字为本轮下注总额。超时能过牌则过牌，否则弃牌。</p><p>多人全下按投入分池，同牌力平分，余筹按庄家左侧起顺时针分配。每人 5,000 筹码，不能补码。归零后淘汰，最后一位持有筹码的玩家获胜。</p><h3>牌型由强到弱</h3>'+['皇家同花顺|A♠ K♠ Q♠ J♠ 10♠','同花顺|9♥ 8♥ 7♥ 6♥ 5♥','四条|8♠ 8♥ 8♣ 8♦ K♣','葫芦|K♥ K♦ K♠ 4♥ 4♠','同花|A♣ J♣ 8♣ 4♣ 2♣','顺子|6♣ 5♥ 4♠ 3♦ 2♠','三条|7♥ 7♠ 7♦ A♣ 2♥','两对|Q♦ Q♥ 9♣ 9♦ 6♣','一对|J♠ J♦ A♣ 6♣ 3♠','高牌|A♠ Q♥ 9♥ 5♣ 3♦'].map(v=>'<div class="item">'+v.replace('|','<span>')+'</span></div>').join(''));
$('history').onclick=()=>{
 const g=state.game;dialog('第 '+state.hand+' 手 · 牌局记录',g?g.log.map(s=>'<div class="item">'+esc(s)+'</div>').join('')+(g.result?.pots.map((p,i)=>'<p>'+(i?'边池 '+i:'主池')+' · '+fmt(p.amount)+' → '+p.winners.map(k=>esc(g.players[k].name)).join('、')+'</p>').join('')||''):'<p>等待房主发牌</p>');
 $('modal').scrollTop=$('modal').scrollHeight;
};
function mode(isJoin){
 join=isJoin;
 for(const [id,sel] of [['createTab',!join],['joinTab',join]]){
  $(id).classList.toggle('selected',sel);$(id).setAttribute('aria-pressed',String(sel));
 }
 $('settings').hidden=join;$('joinField').hidden=!join;$('code').required=join;$('code').disabled=!join;
 taken=[];renderPicker();if(join)loadAvailability();else lookupId++;
 $('enter').innerHTML=(join?'加入房间':'创建好友房')+icon('arrow');
}

function options(current,blocked,inRoom=false){
 return roleList.map(key=>{
  const r=ROLES[key],occupied=blocked.includes(key);
  return '<button type="button" data-'+(inRoom?'switch':'role')+'="'+key+'" aria-pressed="'+(key===current)+'" '+(occupied?'disabled':'')+' style="--accent:'+r.color+'">'+portrait(key)+'<strong>'+r.name+'</strong><small>'+(occupied?'已选':r.skill)+'</small></button>'
 }).join('');
}
function renderPicker(){
 if(taken.includes(role))role=roleList.find(k=>!taken.includes(k))||role;
 $('rolePicker').innerHTML=options(role,taken);
 $('roleHint').innerHTML=taken.length===4?'本桌已满，请换一个房间。':'<b>'+ROLES[role].skill+'</b> '+skillText(role);
}
async function loadAvailability(){
 const id=++lookupId,code=$('code').value;
 if(!join||code.length!==6){taken=[];renderPicker();return}
 try{
  const reply=await post('roles',{code});
  if(id===lookupId){taken=reply.taken;renderPicker()}
 }catch(e){if(id===lookupId)notify(e.message)}
}
$('rolePicker').onclick=e=>{let b=e.target.closest('[data-role]');if(!b||b.disabled)return;role=b.dataset.role;renderPicker()};
$('createTab').onclick=()=>mode(false);
$('joinTab').onclick=()=>{mode(true);$('code').focus()};
$('code').oninput=()=>{$('code').value=$('code').value.replace(/\D/g,'');loadAvailability()};
async function post(path,body,signal){
 let res;
 try{res=await fetch('/api/'+path,{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json'},signal:signal||AbortSignal.timeout(22000)})}
 catch{throw Error('网络暂时不可用，请重试')}
 if(res.status>=500)throw Error('服务正在启动，请稍后重试');
 const data=await res.json();
 if(!res.ok)throw Object.assign(Error(data.error||'提交失败'),{status:res.status});
 return data;
}
function connect(ok){$('linkState').classList.toggle('retry',!ok);$('linkState').innerHTML='<b></b>'+(ok?'已连接':'重新连接中')}
function lobby(){
 tableFX.reset();
 if(watcher)watcher.abort();clearTimeout(timer);$('toast').className='';
 if(auth&&safeGet(SAVE)===JSON.stringify(auth))save(SAVE,null);
 save(SAVE,null,true);state=null;auth=null;submitting=false;
 $('modal').close();$('lobby').hidden=$('foot').hidden=false;
 $('room').hidden=$('roomHead').hidden=$('exit').hidden=$('history').hidden=true;
 document.body.classList.remove('ingame');document.title='河牌局 · 德州扑克';
 window.history.replaceState(null,'','/');mode(false);resume();
}
async function watch(){
 watcher?.abort();const local=new AbortController();watcher=local;
 while(auth&&!local.signal.aborted){
  const timeout=setTimeout(()=>{if(watcher===local)watch()},24000);
  try{
   const data=await post('watch',{...auth,rev:state.rev},local.signal);
   if(watcher!==local||local.signal.aborted)break;
   connect(true);update(data.state);
  }catch(e){
   if(watcher!==local||local.signal.aborted)break;
   if([401,404].includes(e.status)){lobby();notify(e.message);break}
   connect(false);await new Promise(r=>setTimeout(r,1800));
  }finally{clearTimeout(timeout)}
 }
}
function seat(data){
 auth={code:data.code,token:data.token};save(SAVE,JSON.stringify(auth),true);save(SAVE,JSON.stringify(auth));
 $('lobby').hidden=$('foot').hidden=true;$('room').hidden=$('roomHead').hidden=$('exit').hidden=false;
 document.body.classList.add('ingame');document.title=data.state.practice?'单人练习 · 河牌局':'房间 '+auth.code+' · 河牌局';
 window.history.replaceState(null,'','/');connect(true);update(data.state);watch();
}
function resume(){
 let last;try{last=JSON.parse(safeGet(SAVE))}catch{}
 $('back').hidden=!last;
 if(last){$('back').textContent='返回上一桌 · '+last.code;$('back').onclick=()=>enter(false,last)}
}
async function enter(practice=false,previous=null){
 if(submitting||state)return;
 enableAudio();submitting=true;$('enter').disabled=$('practice').disabled=true;

 try{
  if(previous){const data=await post('state',previous);seat({...previous,state:data.state})}
  else{
   if(join && !practice && taken.length===4)throw Error('本桌已满');
   const data=await post(join&&!practice?'join':'create',{role,practice,code:$('code').value,blind:+$('blind').value,seconds:+$('seconds').value});
   seat(data);
  }
 }catch(e){
  if(previous&&[401,404].includes(e.status)){save(SAVE,null,true);if(safeGet(SAVE)===JSON.stringify(previous))save(SAVE,null);resume()}
  if(join&&e.status===409)loadAvailability();notify(e.message);
 }finally{submitting=false;$('enter').disabled=$('practice').disabled=false}
}
$('entry').onsubmit=e=>{e.preventDefault();enter()};
$('practice').onclick=()=>enter(true);
async function command(path,extra={}){
 if(submitting||!auth)return;
 submitting=true;const old=auth;
 if(path==='leave')watcher?.abort();
 try{
  const data=await post(path,{...auth,rev:state.rev,...extra});
  if(auth!==old)return;
  if(path==='leave')lobby();else update(data.state);
 }catch(e){if(auth===old){notify(e.message);watch()}}
 finally{submitting=false}
}
$('exit').onclick=()=>ask('离开牌桌？','发牌后主动离桌不能再加入本局。临时切换页面请保留此标签。','确认离桌',()=>command('leave'),true);
document.addEventListener('visibilitychange',()=>{if(auth&&document.visibilityState==='visible')watch()});
window.addEventListener('online',()=>{if(auth)watch()});
window.addEventListener('pageshow',e=>{if(auth && e.persisted)watch()});
function update(s){
 if(state&&s.rev<state.rev)return;
 offset=s.now-Date.now();
 if(state?.rev===s.rev)return;
 const g=s.game,prev=state?.game;
 if(g?.toAct===s.you&&(g?.pending||prev?.toAct!==s.you)){beep(620);beep(885,.18,.09)}
 else if(g?.stage==='done'&&prev?.stage!=='done'){beep(415);beep(523,.14,.08);beep(622,.22,.16)}
 else if(g&&prev?.stage!==g.stage)beep(350,.08);
 if($('modal').open&&($('modal').dataset.type==='confirm'||(g?.toAct===s.you&&g.pending)))$('modal').close();
 const streetChanged=s.hand!==state?.hand||g?.stage!==prev?.stage;
 const old=state;
 state=s;draw(streetChanged);
 tableFX.sync(s,old);
}
function skillText(key){
 return ({
  lan:'行动前可卖牌。对手依次选择，每人付你 50，只有买家能看你指定的同一张牌。',
  tang:'主动全下被跟注，可撤回本手全部下注（含盲注）并弃牌。',
  man:'整局限一次。首次主动全下，其他人自动说“信任！”并弃牌。普通跟注不触发。',
  zhang:'翻牌圈可领取一次当前底池的 5%，向下取整。无需等到自己行动。'
 })[key];
}
function roleGuide(){
 return roleList.map(k=>'<div class="person">'+portrait(k)+'<div><b>'+ROLES[k].name+' · '+ROLES[k].skill+'</b>'+skillText(k)+'</div></div>').join('')+'<p>兰宝直接下注即跳过技能。买牌或领取超时默认放弃，亮牌超时随机选一张。小唐超时保留全下，撤回时，跟注和后续加注一并退回，其他人按原下注额继续。买牌费单独结算，不随下注撤回。</p><p>如果小唐撤回后底池不够支付工程款，张工只退回差额。撤回结果确定前，这部分筹码不能用来买牌。</p>';
}
function cardName(c){return (c[0]==='T'?'10':c[0])+suits[c[1]]}
function statusLine(s){
 const g=s.game,r=s.seats[s.you].role,hero=ROLES[r],me=g?.players[s.you],q=g?.pending;
 let info='',cta='';
 const myTurn=g?.toAct===s.you;
 if(!g)info='点击查看四人技能';
 else if(q){
   info=({buy:'兰宝发起 50买牌',reveal:'兰宝正在选牌',withdraw:'小唐考虑撤回全下',dividend:'张工可领取工程款'})[q.kind];
 }else if(g.result){
   info=g.trustSeat!=null?'MAN 发动信任！':g.notice||'本手结束';
 }else if(!me)info='本手观战';
 else if(me.folded)info='已弃牌';
 else if(r==='lan'){
   if(g.canOffer){info='直接行动可跳过';cta=btn('offer','发动 50买牌','skillButton')}
   else info=myTurn?'继续正常行动':'轮到你时可卖牌';
 }else if(r==='tang')info='主动全下被跟注后可撤回';
 else if(r==='man')info=g.trustUsed?'本局已使用':'剩余 1 次 · 主动全下触发';
 else if(r==='zhang'){
   if(g.claim>0){info='底池的 5%';cta=btn('claim','领取 '+fmt(g.claim),'skillButton')}
   else info=g.claimed?'本手已领取 '+fmt(g.fee):g.stage==='preflop'?'翻牌圈可领取底池的 5%':g.stage==='flop'?'底池未满 20':'翻牌圈已结束';
 }
 const peek=g?.peek?'<span class="peek">兰宝 <b>'+cardName(g.peek)+'</b></span>':'';
 return '<button class="myRole" data-do="guide" style="--accent:'+hero.color+'">'+portrait(r)+hero.skill+'</button><span class="skillNote">'+esc(info)+'</span>'+peek+cta;
}
function skillDock(s){
 const g=s.game,q=g.pending,own=g.toAct===s.you,p=g.players[g.toAct],me=g.players[s.you];
 let prompt,actions='';
 if(q.kind==='buy'){
   prompt=own?'花 50 看兰宝的一张底牌？':'等待'+p.name+'决定是否买牌';
   if(own)actions=btn('pass','不买','soft')+btn('buy','支付 50');
 }else if(q.kind==='reveal'){
   prompt=own?'选一张展示给 '+q.count+' 位买家':'等待兰宝选一张牌';
   if(own)actions=btn('reveal0','展示 '+cardName(me.cards[0]),'showcard')+btn('reveal1','展示 '+cardName(me.cards[1]),'showcard');
 }else if(q.kind==='withdraw'){
   prompt=own?g.players[q.caller].name+'已跟注 · 退回本手 '+fmt(q.refund)+'？':'等待小唐决定是否撤回';
   if(own)actions=btn('keep','保留全下','soft')+btn('withdraw','撤回并弃牌');
 }else if(q.kind==='dividend'){
   prompt=own?'领取工程款后继续发牌':'等待张工决定是否领取';
   if(own)actions=btn('pass','放弃','soft')+btn('claim','领取 '+fmt(g.claim));
 }
 return '<div class="decision"><strong>'+esc(prompt)+'</strong><span id="clock"></span></div><div class="timeLine"><div id="timeLeft"></div></div>'+(own?'<div class="acts">'+actions+'</div>':'<div class="watchText">技能结算中 · 暂停下注</div>');
}

function card(c,animate=false){
 if(!c)return '<div class="card back"></div>';
 const v=c[0]==='T'?'10':c[0],s=suits[c[1]];
 return '<div class="card '+('hd'.includes(c[1])?'red ':'')+(animate?'deal':'')+'"><b>'+v+'</b><span>'+s+'</span></div>';
}
function chair(i,pos){
 const s=state,g=s.game,p=s.seats[i],me=i===s.you,raw=g?.players[i],gp=raw&&p?.name===raw.name?raw:null;
 if(!p && g)return '<div class="chair pos'+pos+' empty">'+(raw?'已离桌':'空位')+'</div>';
 if(!p)return '<button class="chair pos'+pos+' empty" data-do="invite"><i>'+icon('plus')+'</i>邀请好友</button>';
 const acting=g?.toAct===i,won=gp&&g?.result?.winners.find(w=>w.seat===i);
 let badges='';
 if(gp){if(i===g.dealer)badges+='<b class="dealer">D</b>';if(i===g.sb||i===g.bb)badges+='<b class="blind">'+(i===g.sb?'SB':'BB')+'</b>'}
 const last=p.stack===0&&(!gp||g?.result)?'已淘汰':!p.online?'已离线':!g?(s.host===i?'房主':'已入座'):!gp?'等待下一手':'';
 const cards=gp?'<div class="hole">'+(gp.cards.length?gp.cards.map(c=>card(c)).join(''):p.role==='lan'&&g.peek?card(g.peek)+card():card()+card())+'</div>':'';
 return '<div data-seat="'+i+'" class="chair pos'+pos+(acting?' acting':'')+(gp?.folded?' folded':'')+(won?' winner':'')+'">'+
 cards+'<div class="seatInfo"><div class="avatar av'+i+'">'+portrait(p.role)+'</div><div class="who"><div class="nickname">'+esc(p.name)+(me?' <small>我</small>':p.bot?' <small>AI</small>':'')+'</div><strong>'+fmt(p.stack)+'</strong></div><div class="badges">'+badges+'</div><div class="tagSlot"></div></div>'+
 (gp&&g.trustSeat!=null&&i!==g.trustSeat?'<div class="bubble">信任！</div>':'')+'<div class="last">'+esc(last)+'</div></div>';
}
const btn=(id,txt,cls='gold')=>'<button data-do="'+id+'" class="'+cls+'">'+txt+'</button>';
function draw(animate){
 const s=state,g=s.game,host=s.you===s.host,players=s.seats.filter(p=>p?.online&&p.stack>0).length;
 $('roomHead').innerHTML=s.practice?'<span>单人练习</span>':s.hand?'<span>房间 '+s.code+'</span>':'<button data-do="invite">房间 <b>'+s.code+'</b>'+icon('copy')+'</button>';
 $('history').hidden=!g;
 $('roomInfo').innerHTML='<span>'+(s.hand?'第 '+s.hand+' 手':'等待开局')+'</span><span>盲注 '+s.blind+' / '+s.blind*2+'</span><span>'+s.seconds+' 秒</span>';
 const chairs=[0,1,2,3].map(pos=>chair((s.you+pos)%4,pos)).join('');
 $('chairs').innerHTML=chairs;
 $('skillArea').innerHTML=statusLine(s);
 if(!g){
  $('center').innerHTML='<div class="roomLabel">房间号</div><button class="number" data-do="copy">'+s.code+icon('copy')+'</button><div class="waitText">'+players+' / 4 人已入座</div><button class="change" data-do="change">更换角色</button>';
 }else{
  let board='';
  for(let j=0;j<5;j++)board+=g.board[j]?card(g.board[j],animate&&(g.stage==='flop'||g.stage==='done'||j===g.board.length-1)):'<div class="card blank"></div>';
  $('center').innerHTML='<div class="pot"><i class="chip"></i> 底池 <b>'+fmt(g.pot)+'</b></div><div class="board">'+board+'</div><div class="stage">'+stages[g.stage]+'</div>';
 }
 const next=btn('start',s.hand?'下一手':'开始发牌');
 let html='';
 if(!g){
   html='<p class="lockNote">首手发牌后锁定名单，请等好友到齐。</p><div class="row wait">'+btn('invite',icon('copy')+' 邀请好友','soft')+(host?(players>=2?next:'<button class="gold" disabled>等待好友入座</button>'):'<span>等待房主发牌</span>')+'</div>';
 }else if(g.pending){
   html=skillDock(s);
 }else if(g.result){
   const names=g.result.winners.map(w=>esc(g.players[w.seat].name)+' · '+esc(w.hand)+' +'+fmt(w.amount)).join('　');

   const info=s.ended?(s.ended.winner?s.ended.winner+' 赢得整局':'本局结束'):(s.seats[s.you]?.stack===0?'已淘汰 · 可留桌观战':'点击记录查看结算明细');
   html='<div class="summary"><div><b>'+names+'</b><small>'+esc(info)+'</small></div>'+(s.ended?btn('finish','返回大厅'):host?(players>=2?next:'<span>等待其他玩家重连</span>'):'<span>等待房主发牌</span>')+'</div>';
 }else{
   const l=g.legal,me=g.players[s.you];
   html='<div class="turn"><div>'+(l?'<b>轮到你了</b>':'等待 '+esc(g.players[g.toAct].name)+' 行动')+'</div><span id="clock"></span><div>'+(me?.folded?'本手已弃牌':g.handName||'当前下注 '+fmt(g.currentBet))+'</div></div><div class="timeLine"><div id="timeLeft"></div></div>';
   if(l){
    html+='<div class="acts">'+btn('fold','弃牌','fold')+btn(l.check?'check':'call',l.check?'过牌':(l.call===me.stack?'全下跟注 ':'跟注 ')+fmt(l.call),'soft')+(l.raise?btn('bet',g.currentBet?'加注':'下注'):'')+(l.allin&&(l.raise||s.seats[s.you].role==='man'&&!g.trustUsed)?btn('allin',s.seats[s.you].role==='man'&&!g.trustUsed?'全下✦':'全下','soft push'):'')+'</div>';
    if(l.raise){
     html+='<div id="raiseBox" hidden><div class="row shortcuts">'+['最小','½ 底池','底池','全下'].map((t,i)=>btn('set'+i,t,'size')).join('')+'</div><div class="row amount"><input id="range" type="range" aria-label="选择下注额" min="'+l.min+'" max="'+l.max+'" value="'+l.min+'"><input aria-label="本轮下注总额" id="amount" type="number" min="'+l.min+'" max="'+l.max+'" value="'+l.min+'"></div><div class="row">'+btn('cancelBet','返回','soft')+btn('raise','加注至 '+fmt(l.min))+'</div></div>';
    }
   }else html+='<div class="watchText">'+(!me?'本手旁观':me.folded?'等待下一手':me.allIn?'已全下，等待结算':'本轮已投入 '+fmt(me.bet))+'</div>';
 }
 $('dock').innerHTML=html;
 if($('range')){
  $('range').oninput=()=>setAmount(+$('range').value);
  $('amount').oninput=()=>{const a=+$('amount').value;$('range').value=a;labelAmount(a)};
  setAmount(g.legal.min);
 }
 clock();
}
function labelAmount(a){
 const b=document.querySelector('[data-do="raise"]'),l=state.game.legal;
 b.textContent=a===l.max?'全下 '+fmt(a):(state.game.currentBet?'加注至 ':'下注 ')+fmt(a);
 b.disabled=!Number.isSafeInteger(a)||a<l.min||a>l.max;
}
function setAmount(a){
 const l=state.game.legal;
 const v=Math.max(l.min,Math.min(l.max,Math.round(a)));
 $('range').value=$('amount').value=v;labelAmount(v);
}
function clock(){
 if(!state||!$('clock'))return;
 const left=Math.max(0,state.deadline-Date.now()-offset);
 $('clock').textContent=state.seats[state.game.toAct]?.bot?'思考中':Math.ceil(left/1000)+' 秒';
 $('timeLeft').style.width=Math.min(100,left/(state.seconds*10))+'%';
 $('timeLeft').classList.toggle('low',left<6500);
 const avatar=document.querySelector('.acting .avatar');
 if(avatar)avatar.style.setProperty('--remaining',Math.min(1,left/(state.seconds*1000))+'turn');
}
setInterval(clock,200);
async function copy(invite){
 const code=state.code,url=location.origin+'/?room='+code;
 const text=invite?'来河牌局打德州，房间号 '+code+'\n'+url:code;
 try{await navigator.clipboard.writeText(text);notify(invite?'邀请链接和房间号已复制':'房间号已复制')}
 catch{dialog('邀请好友','<p>复制房间链接发给朋友</p><input id="shareUrl" class="wide" readonly><p>房间号 '+code+'</p>');$('shareUrl').value=url;$('shareUrl').select()}
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-do]');if(!b||!state)return;
 const a=b.dataset.do,g=state.game,l=g?.legal;enableAudio();
 if(a==='invite'||a==='copy')return copy(a==='invite');
 if(a==='finish')return command('leave');
 if(a==='change'){
  const me=state.seats[state.you];
  dialog('更换角色','<div id="switcher">'+options(me.role,state.seats.filter(p=>p&&p.role!==me.role).map(p=>p.role),true)+'</div><p>只能选择空闲角色，开局后锁定。</p>');
  $('switcher').onclick=e=>{const el=e.target.closest('[data-switch]');if(!el||el.disabled)return;$('modal').close();command('role',{role:el.dataset.switch})};
  return;
 }
 if(a==='guide')return dialog('角色技能',roleGuide());
 if(a==='start')return command('start');
 if(['claim','withdraw','keep','offer','pass','buy'].includes(a))return command('action',{action:a});
 if(a==='reveal0'||a==='reveal1')return command('action',{action:'reveal',amount:+a.slice(-1)});
 if(!l)return;
 if(a==='bet'||a==='cancelBet'){
   $('raiseBox').hidden=a!=='bet';document.querySelector('.acts').hidden=a==='bet';$('dock').classList.toggle('sizing',a==='bet');return;
 }
 if(a.startsWith('set'))return setAmount([l.min,g.currentBet+(g.pot+l.call)/2,g.currentBet+g.pot+l.call,l.max][+a[3]]);
 const amount=a==='raise'?+$('amount').value:undefined;
 const rev=state.rev;
 const send=()=>{if(state.rev!==rev)return notify('牌局已更新');command('action',{action:a,amount})};
 if(a==='allin'||amount===l.max||(a==='call'&&l.call===g.players[state.you].stack)){
  const key=state.seats[state.you].role;
  let tip='将投入剩余的 '+fmt(g.players[state.you].stack)+' 筹码。';
  if(a!=='call'&&key==='man'&&!g.trustUsed)tip+='将使用本局唯一一次“信任！”，其他玩家全部弃牌。';
  if(a==='call'&&key==='man'&&!g.trustUsed)tip+='这是跟注，不会发动“信任！”。';
  if(a!=='call'&&key==='tang')tip+='有人跟注后，你可以撤回本手所有下注并弃牌。';
  return ask('确认全下？',tip,'全下',send);
 }
 if(a==='fold'&&l.check)return ask('可以免费过牌','当前无需跟注，确定要弃牌吗？','弃牌',send,true);
 send();
});
soundIcon();
const code=new URLSearchParams(location.search).get('room');
const invited=/^\d{6}$/.test(code||'');
if(invited)$('code').value=code;mode(invited);
resume();
let saved;try{saved=JSON.parse(safeGet(SAVE,true))}catch{}
if(saved&&(!invited||saved.code===code))enter(false,saved);
