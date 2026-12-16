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
const SAVE='river-four',names=['白桃','长岛','橘子','可乐','夜航','阿七','方糖','青柠','海盐','北辰','鲨鱼','闪电'];
const safeGet=(k,session=false)=>{try{return (session?sessionStorage:localStorage).getItem(k)}catch{return null}};
function save(k,v,session=false){try{const storage=session?sessionStorage:localStorage;if(v==null)storage.removeItem(k);else storage.setItem(k,v)}catch{}}
const randomName=()=>names[Math.floor(Math.random()*names.length)]+(10+Math.floor(Math.random()*90));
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
$('rules').onclick=()=>dialog('玩法说明','<p>2–4 人无限注德州，筹码仅用于娱乐。每人两张底牌，从底牌和五张公共牌里选最强的五张。</p><p>按钮 D 每手顺时针移动。小盲、大盲先下盲注，翻牌前由大盲的下一位先行动。单挑时庄家下小盲，翻牌后由大盲先行动。</p><p>翻牌、转牌、河牌依次发出 3、1、1 张。每轮可以过牌、跟注、加注、全下或弃牌。加注数字为本轮下注总额。超时能过牌则过牌，否则弃牌。</p><p>多人全下按投入分池，同牌力平分，余筹按庄家左侧起顺时针分配。筹码归零会在下一手自动补至起始筹码。</p><h3>牌型由强到弱</h3>'+['皇家同花顺|A♠ K♠ Q♠ J♠ 10♠','同花顺|9♥ 8♥ 7♥ 6♥ 5♥','四条|8♠ 8♥ 8♣ 8♦ K♣','葫芦|K♥ K♦ K♠ 4♥ 4♠','同花|A♣ J♣ 8♣ 4♣ 2♣','顺子|6♣ 5♥ 4♠ 3♦ 2♠','三条|7♥ 7♠ 7♦ A♣ 2♥','两对|Q♦ Q♥ 9♣ 9♦ 6♣','一对|J♠ J♦ A♣ 6♣ 3♠','高牌|A♠ Q♥ 9♥ 5♣ 3♦'].map(v=>'<div class="item">'+v.replace('|','<span>')+'</span></div>').join(''));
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
 $('enter').innerHTML=(join?'加入房间':'创建好友房')+icon('arrow');
}
$('name').value=safeGet('riverName')||randomName();
$('dice').onclick=()=>$('name').value=randomName();
$('createTab').onclick=()=>mode(false);
$('joinTab').onclick=()=>{mode(true);$('code').focus()};
$('code').oninput=()=>{$('code').value=$('code').value.replace(/\D/g,'')};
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
 const name=$('name').value.trim();
 try{
  if(previous){const data=await post('state',previous);seat({...previous,state:data.state})}
  else{
   if(!name)throw Error('请填写昵称');
   const data=await post(join&&!practice?'join':'create',{name,practice,code:$('code').value,stack:+$('stack').value,blind:+$('blind').value,seconds:+$('seconds').value});
   save('riverName',name);seat(data);
  }
 }catch(e){
  if(previous&&[401,404].includes(e.status)){save(SAVE,null,true);if(safeGet(SAVE)===JSON.stringify(previous))save(SAVE,null);resume()}
  notify(e.message);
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
$('exit').onclick=()=>ask('离开牌桌？','离开后座位和筹码会被释放。临时切换页面请保留此标签。','确认离桌',()=>command('leave'),true);
document.addEventListener('visibilitychange',()=>{if(auth&&document.visibilityState==='visible')watch()});
window.addEventListener('online',()=>{if(auth)watch()});
window.addEventListener('pageshow',e=>{if(auth && e.persisted)watch()});
function update(s){
 if(state&&s.rev<state.rev)return;
 offset=s.now-Date.now();
 if(state?.rev===s.rev)return;
 const g=s.game,prev=state?.game;
 if(g?.legal&&!prev?.legal){beep(620);beep(885,.18,.09)}
 else if(g?.stage==='done'&&prev?.stage!=='done'){beep(415);beep(523,.14,.08);beep(622,.22,.16)}
 else if(g&&prev?.stage!==g.stage)beep(350,.08);
 if($('modal').open&&$('modal').dataset.type==='confirm'&&s.game?.toAct!==prev?.toAct)$('modal').close();
 const streetChanged=s.hand!==state?.hand||g?.stage!==prev?.stage;
 state=s;draw(streetChanged);
}
function card(c,animate=false){
 if(!c)return '<div class="card back"></div>';
 const v=c[0]==='T'?'10':c[0],s=suits[c[1]];
 return '<div class="card '+('hd'.includes(c[1])?'red ':'')+(animate?'deal':'')+'"><b>'+v+'</b><span>'+s+'</span></div>';
}
function chair(i,pos){
 const s=state,g=s.game,p=s.seats[i],me=i===s.you,raw=g?.players[i],gp=raw&&p?.name===raw.name?raw:null;
 if(!p && g && g.stage!=='done')return '<div class="chair pos'+pos+' empty">'+(raw?'已离桌':'空位')+'</div>';
 if(!p)return '<button class="chair pos'+pos+' empty" data-do="invite"><i>'+icon('plus')+'</i>邀请好友</button>';
 const acting=g?.toAct===i,won=gp&&g?.result?.winners.find(w=>w.seat===i);
 let badges='';
 if(gp){if(i===g.dealer)badges+='<b class="dealer">D</b>';if(i===g.sb||i===g.bb)badges+='<b class="blind">'+(i===g.sb?'SB':'BB')+'</b>'}
 const last=!p.online?'已离线':!g?(s.host===i?'房主':'已入座'):!gp?'等待下一手':won?'赢得 '+fmt(won.amount):gp.folded?'已弃牌':acting?('行动中'+(gp.bet?' · '+fmt(gp.bet):'')):gp.allIn?'全下':gp.last||'';
 const cards=gp?'<div class="hole">'+(gp.cards.length?gp.cards.map(c=>card(c)).join(''):card()+card())+'</div>':'';
 return '<div class="chair pos'+pos+(acting?' acting':'')+(gp?.folded?' folded':'')+(won?' winner':'')+'">'+
 cards+'<div class="seatInfo"><div class="avatar av'+i+'">'+['♠','♥','♣','♦'][i]+'</div><div class="who"><div class="nickname">'+esc(p.name)+(me?' <small>我</small>':'')+'</div><strong>'+fmt(p.stack)+'</strong></div><div class="badges">'+badges+'</div></div>'+
 '<div class="last">'+esc(last)+'</div></div>';
}
const btn=(id,txt,cls='gold')=>'<button data-do="'+id+'" class="'+cls+'">'+txt+'</button>';
function draw(animate){
 const s=state,g=s.game,host=s.you===s.host,players=s.seats.filter(p=>p?.online).length;
 $('roomHead').innerHTML=s.practice?'<span>单人练习</span>':'<button data-do="invite">房间 <b>'+s.code+'</b>'+icon('copy')+'</button>';
 $('history').hidden=!g;
 $('roomInfo').innerHTML='<span>'+(s.hand?'第 '+s.hand+' 手':'等待开局')+'</span><span>盲注 '+s.blind+' / '+s.blind*2+'</span><span>'+s.seconds+' 秒</span>';
 const chairs=[0,1,2,3].map(pos=>chair((s.you+pos)%4,pos)).join('');
 $('chairs').innerHTML=chairs;
 if(!g){
  $('center').innerHTML='<div class="roomLabel">房间号</div><button class="number" data-do="copy">'+s.code+icon('copy')+'</button><div class="waitText">'+players+' / 4 人已入座</div>';
 }else{
  let board='';
  for(let j=0;j<5;j++)board+=g.board[j]?card(g.board[j],animate&&(g.stage==='flop'||g.stage==='done'||j===g.board.length-1)):'<div class="card blank"></div>';
  $('center').innerHTML='<div class="pot"><i class="chip"></i> 底池 <b>'+fmt(g.pot)+'</b></div><div class="board">'+board+'</div><div class="stage">'+stages[g.stage]+'</div>';
 }
 const next=btn('start',s.hand?'下一手':'开始发牌');
 let html='';
 if(!g){
   html='<div class="row wait">'+btn('invite',icon('copy')+' 邀请好友','soft')+(host?(players>=2?next:'<button class="gold" disabled>等待好友入座</button>'):'<span>等待房主发牌</span>')+'</div>';
 }else if(g.result){
   const names=g.result.winners.map(w=>esc(g.players[w.seat].name)+' · '+esc(w.hand)+' +'+fmt(w.amount)).join('　');
   html='<div class="summary"><div><b>'+names+'</b><small>'+(s.seats.some(p=>p&&p.stack===0)?'下手自动为零筹码玩家补码':'已结算 · 查看牌局记录了解详情')+'</small></div>'+(host?(players>=2?next:btn('invite','邀请好友')):'<span>等待房主发牌</span>')+'</div>';
 }else{
   const l=g.legal,me=g.players[s.you];
   html='<div class="turn"><div>'+(l?'<b>轮到你了</b>':'等待 '+esc(g.players[g.toAct].name)+' 行动')+'</div><span id="clock"></span><div>'+(me?.folded?'本手已弃牌':g.handName||'当前下注 '+fmt(g.currentBet))+'</div></div><div class="timeLine"><div id="timeLeft"></div></div>';
   if(l){
    html+='<div class="acts">'+btn('fold','弃牌','fold')+btn(l.check?'check':'call',l.check?'过牌':(l.call===me.stack?'全下跟注 ':'跟注 ')+fmt(l.call),'soft')+(l.raise?btn('bet',g.currentBet?'加注':'下注'):'')+(l.allin&&l.raise?btn('allin','全下','soft push'):'')+'</div>';
    if(l.raise){
     html+='<div id="raiseBox" hidden><div class="row shortcuts">'+['最小','½ 底池','底池','全下'].map((t,i)=>btn('set'+i,t,'size')).join('')+'</div><div class="row amount"><input id="range" type="range" aria-label="选择下注额" min="'+l.min+'" max="'+l.max+'" value="'+l.min+'"><input aria-label="本轮下注总额" id="amount" type="number" min="'+l.min+'" max="'+l.max+'" value="'+l.min+'"></div><div class="row">'+btn('cancelBet','返回','soft')+btn('raise','加注至 '+fmt(l.min))+'</div></div>';
    }
   }else html+='<div class="watchText">'+(!me?'本手旁观 · 下一手自动入座':me.folded?'等待下一手':me.allIn?'已全下，等待结算':'本轮已投入 '+fmt(me.bet))+'</div>';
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
 if(a==='start')return command('start');
 if(!l)return;
 if(a==='bet'||a==='cancelBet'){
   $('raiseBox').hidden=a!=='bet';document.querySelector('.acts').hidden=a==='bet';$('dock').classList.toggle('sizing',a==='bet');return;
 }
 if(a.startsWith('set'))return setAmount([l.min,g.currentBet+(g.pot+l.call)/2,g.currentBet+g.pot+l.call,l.max][+a[3]]);
 const amount=a==='raise'?+$('amount').value:undefined;
 const rev=state.rev;
 const send=()=>{if(state.rev!==rev)return notify('牌局已更新');command('action',{action:a,amount})};
 if(a==='allin'||amount===l.max||(a==='call'&&l.call===g.players[state.you].stack))return ask('确认全下？','将投入剩余的 '+fmt(g.players[state.you].stack)+' 筹码。','全下',send);
 if(a==='fold'&&l.check)return ask('可以免费过牌','当前无需跟注，确定要弃牌吗？','弃牌',send,true);
 send();
});
soundIcon();
const code=new URLSearchParams(location.search).get('room');
const invited=/^\d{6}$/.test(code||'');
mode(invited);if(invited)$('code').value=code;
resume();
let saved;try{saved=JSON.parse(safeGet(SAVE,true))}catch{}
if(saved&&(!invited||saved.code===code))enter(false,saved);
