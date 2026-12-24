'use strict';
const http = require('node:http');
const { readFileSync } = require('node:fs');
const { randomBytes, randomInt } = require('node:crypto');
const { start, act, view, legal, evaluate, fallback, canOffer, claimAmount, quizTargets, seeTargets, canStargaze } = require('./engine');
const ROLES = require('./public/roles');
const STACK = 5000, roles=Object.keys(ROLES);
const assets = new Map(Object.entries({
  '/skills.js':'skills.js','/skills.css':'skills.css','/voice.js':'voice.js','/chuan.mp3':'chuan.mp3',
  '/table.js':'table.js','/table.css':'table.css',
  '/':'index.html','/roles.js':'roles.js',...Object.fromEntries(roles.map(k=>['/'+k+'.svg',k+'.svg'])), '/app.js':'app.js', '/style.css':'style.css', '/deal.svg':'deal.svg', '/mark.svg':'mark.svg'
}));
const types = {mp3:'audio/mpeg',html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
function send(res,body,status=200){
 if(res.writableEnded || res.destroyed)return;
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
 res.end(JSON.stringify(body));
}
function player(role,bot=false){
 if(!roles.includes(role))fail('请选择角色');
 const name=ROLES[role].name;
 return {name,role,stack:STACK,bot,online:true,seen:Date.now(),key:randomBytes(24).toString('hex'),left:false};
}
const live=r=>r.game && r.game.stage!=='done';
const eligible=p=>p && !p.left && p.online;
const playing=p=>p&&!p.left&&p.stack>0;
function endState(r){
 if(!r.hand||live(r))return null;
 const remaining=r.seats.filter(playing);
 if(remaining.length>1 && (!r.practice||remaining.some(human)))return null;
 return {winner:remaining.length===1?remaining[0].name:null};
}
const human=p=>p && !p.left && !p.bot;
function snapshot(r,you){
 const game=r.game?view(r.game,you):null;
 if(game)game.quizTargets=game.quizTargets.filter(i=>!r.seats[i]?.left);
 if(game)game.seeTargets=game.seeTargets.filter(i=>!r.seats[i]?.left);
 // A new occupant must never inherit a previous seat's cards.
 if(game && r.dealt[you]!==r.seats[you].key){
   game.handName='';game.insight=game.peek=game.stargaze=null;game.seeTargets=[];
   if(game.players[you] && (!game.result?.showdown||game.players[you].folded))game.players[you].cards=[];
 }
 return {code:r.code,you,host:r.host,hand:r.hand,rev:r.rev,practice:r.practice,blind:r.blind,stack:r.stack,
  ended:endState(r),seats:r.seats.map((p,i)=>p&&!p.left?{name:p.name,role:p.role,stack:live(r)&&game.players[i]?game.players[i].stack:p.stack,online:p.online,bot:p.bot}:null),
  game,deadline:r.deadline,now:Date.now(),seconds:r.seconds};
}
function publish(r){
 r.rev++;
 for(const finish of Array.from(r.waiting))finish();
}
function elect(r){
 let host=r.seats.findIndex(p=>human(p)&&p.online&&p.stack>0);
 if(host<0)host=r.seats.findIndex(p=>human(p)&&p.online);
 if(host<0)host=r.seats.findIndex(human);
 r.host=host;
}
function advance(r,keepClock=false){
 r.trustUsed=r.game.trustUsed;
 r.starReadyHand=r.game.starReadyHand;
 const priorDeadline=r.deadline;
 const now=Date.now();
 if(r.game.suspended&&!r.quizClock){
   // Freeze the interrupted decision, including a buy, reveal, or withdrawal.
   r.quizClock={...r.game.suspended,stage:r.game.stage,remaining:Math.max(0,priorDeadline-now)};
 }
 while(live(r)&&r.seats[r.game.toAct]?.left){
   const i=r.game.toAct;
   act(r.game,i,...(r.game.pending?fallback(r.game):['fold']));
 }
 r.deadline=0;
 const resume=r.game.suspended?null:r.quizClock;
 if(resume)r.quizClock=null;
 if(live(r)){
   const p=r.seats[r.game.toAct];
   if(resume&&resume.seat===r.game.toAct&&resume.pending===r.game.pending&&resume.stage===r.game.stage){
     r.deadline=now+resume.remaining;
   }else if(keepClock&&priorDeadline)r.deadline=priorDeadline;
   else r.deadline=now+(p.bot?(r.game.pending?.kind==='quiz'?5000:randomInt(740,1420)):r.seconds*1000);
 }else{
   r.dry=r.game.dry;
   r.game.players.forEach((gp,i)=>{if(gp && r.seats[i])r.seats[i].stack=gp.stack});
   r.seats=r.seats.map(p=>p?.left?null:p);
   if(!playing(r.seats[r.host]))elect(r);
 }
 publish(r);
}
function next(r,i){
 if(i!==r.host)fail('请等待房主发牌');
 if(live(r))fail('本手尚未结束');
 if(endState(r))fail('本局已经结束，请另开新房');
 if(r.seats.filter(p=>eligible(p)&&playing(p)).length<2)fail('至少两人在线才能发牌');
 const seats=r.seats.map(p=>{
   if(!eligible(p)||!playing(p))return null;
   return {name:p.name,role:p.role,stack:p.stack};
 });
 r.dealt=r.seats.map((p,i)=>seats[i]?p.key:null);
 r.game=start(seats,r.dealer,r.blind,!!r.trustUsed,r.dry,r.hand+1,r.starReadyHand);
 r.dealer=r.game.dealer;
 r.hand++;
 advance(r);
}
function botTurn(g,i,seats){
 const l=legal(g,i),p=g.players[i],r=randomInt(100);
 if(g.pending){
  switch(g.pending.kind){
   case 'quiz':return act(g,i,'answer',r<52?'C':r<76?'A':'B');
   case 'reveal':return act(g,i,'reveal',randomInt(2));
   case 'withdraw':return act(g,i,r<68?'withdraw':'keep');
   case 'buy':return act(g,i,r<57?'buy':'pass');
   case 'dividend':return act(g,i,'claim');
  }
 }
 if(claimAmount(g,i))return act(g,i,'claim');
 if(p.role==='daye'&&!g.insight&&r<(g.stage==='preflop'?24:65)){
   const targets=seeTargets(g,i).filter(j=>!seats[j].left);
   if(targets.length)return act(g,i,'see',targets[randomInt(targets.length)]);
 }
 if(p.role==='zhang'&&!g.quizUsed&&r<31){
   const targets=quizTargets(g,i).filter(j=>!seats[j].left);
   if(targets.length)return act(g,i,'quiz',targets[randomInt(targets.length)]);
 }
 if(canOffer(g,i)&&r<26)return act(g,i,'offer');
 if(g.stage==='turn'&&canStargaze(g,i))return act(g,i,'stargaze');
 if(p.role==='man'&&!g.trustUsed&&l.raise&&r<5)return act(g,i,'allin');
 if(p.role==='tang'&&l.raise&&r<6)return act(g,i,'allin');
 const [a,b]=p.cards;
 const rank=c=>'23456789TJQKA'.indexOf(c[0])+2;
 const knownRiver=g.stage==='turn'&&g.starPeek?.owner===i?[g.starPeek.card]:[];
 const strength=g.board.length?Math.floor(evaluate([...p.cards,...g.board,...knownRiver]).score/15**5)
    :(rank(a)===rank(b)?2:(rank(a)+rank(b)>=22||a[1]===b[1]?1:0));
 const expensive=l.call>Math.max(g.bigBlind*3,g.pot*.23);
 if(l.raise && g.currentBet<g.bigBlind*8 && r<(strength>=2?30:strength?11:4)) {
   act(g,i,'raise',Math.max(l.min,Math.min(l.max,g.currentBet+Math.max(g.bigBlind*2,Math.round(g.pot*.5)))));
 }else if(l.check)act(g,i,'check');
 else if(r<(strength>=2?96:strength?(expensive?65:94):expensive?23:74))act(g,i,'call');
 else act(g,i,'fold');
}
function tick(r,now){
 if(!live(r)||now<r.deadline)return;
 const i=r.game.toAct;
 if(r.seats[i].bot) botTurn(r.game,i,r.seats);
 else act(r.game,i,...fallback(r.game));
 advance(r);
}
function createServer(){
 const rooms=new Map(),limits=new Map(),cache=new Map();
 function take(ip,cost){
  const now=Date.now(),q=limits.get(ip)||{time:now,left:140};
  q.left=Math.min(140,q.left+(now-q.time)*.02);q.time=now;limits.set(ip,q);
  if(q.left<cost)fail('操作太频繁，请稍后重试',429);
  q.left-=cost;
 }
 function remove(r){
   rooms.delete(r.code);r.seats.fill(null);publish(r);
 }
 function api(path,b,res){
  const now=Date.now();
  if(path==='create'){
   if(rooms.size>=500)fail('牌桌已满，请稍后再试');
   const {blind=5,seconds=30,practice=false}=b;
   const stack=STACK;
   if(![1,2,5,10,25,50].includes(blind)||![15,30,60].includes(seconds)||typeof practice!=='boolean')fail('设置有误');
   const p=player(b.role??roles[0]);
   let code;do{code=String(randomInt(100000,1000000))}while(rooms.has(code));
   const r={code,practice,hand:0,host:0,rev:1,game:null,dealer:-1,deadline:0,seen:now,seconds,stack,blind,
    seats:[p,null,null,null],waiting:new Set(),starReadyHand:1};
   if(practice){
    const pool=roles.filter(k=>k!==p.role);
    for(let i=1;i<r.seats.length;i++)r.seats[i]=player(pool.splice(randomInt(pool.length),1)[0],true);
    next(r,0);
   }
   rooms.set(code,r);
   return send(res,{code,token:p.key,state:snapshot(r,0)});
  }
  const code=String(b.code||'');
  const r=rooms.get(code);
  if(!r || (['join','roles'].includes(path)&&r.practice))fail('找不到房间，请核对房间号或重新建房',404);
  tick(r,now);
  if(path==='join'||path==='roles'){
   if(r.hand)fail('牌局已开始，不能中途补位。原玩家请从原设备返回',409);
   const taken=r.seats.filter(Boolean).map(p=>p.role);
   if(path==='roles')return send(res,{taken});
   if(taken.includes(b.role))fail('这个角色已有人选择，请换一个',409);
   const i=r.seats.indexOf(null);
   if(i<0)fail('本桌已满 4 人');
   const p=player(b.role??roles.find(k=>!taken.includes(k)));
   r.seats[i]=p;
   if(!eligible(r.seats[r.host]))elect(r);
   r.seen=now;publish(r);
   return send(res,{code,token:p.key,state:snapshot(r,i)});
  }
  const i=r.seats.findIndex(p=>human(p)&&p.key===b.token);
  if(i<0)fail('座位已释放，请重新加入',401);
  const p=r.seats[i];
  p.seen=r.seen=now;
  if(!p.online){p.online=true;if(!eligible(r.seats[r.host])||(!live(r)&&!playing(r.seats[r.host])))elect(r);publish(r)}
  if(path==='leave'){
    // A player cannot forfeit a committed hand to escape the bet or reset a skill.
    p.left=true;p.online=false;
    if(r.host===i)elect(r);
    if(!r.seats.some(human))remove(r);
    else if(live(r)&&i===r.game.toAct)advance(r);
    else{if(!live(r))r.seats[i]=null;publish(r)}
    return send(res,{ok:true});
  }
  if(path==='watch' && b.rev===r.rev){
    if(r.waiting.size>=12)fail('连接数过多，请关闭重复页面',429);
    const clean=()=>{clearTimeout(timeout);r.waiting.delete(finish)};
    const finish=()=>{
     clean();
     if(r.seats[i]!==p||p.left)return send(res,{error:'座位已释放'},401);
     send(res,{state:snapshot(r,i)});
    };
    const timeout=setTimeout(finish,13500);
    res.once('close',clean);
    r.waiting.add(finish);
    return;
  }
  if(path==='role'){
    if(r.hand)fail('开局后不能再换角色');
    if(!roles.includes(b.role)||r.seats.some(x=>x!==p&&x?.role===b.role))fail('请选择空闲角色',409);
    p.role=b.role;p.name=ROLES[b.role].name;publish(r);
  }else if(path==='start'){
    if(b.rev!=null&&b.rev!==r.rev)fail('房间已更新，请重试',409);
    next(r,i);
  }else if(path==='action'){
    if(!live(r)||b.rev!==r.rev)fail('牌局已更新，请重新确认',409);
    const {toAct,pending,stage}=r.game;
    const independent=b.action==='claim'&&!pending||b.action==='see'||b.action==='stargaze';
    if(b.action==='quiz'||b.action==='see'){
      if(!Number.isInteger(b.amount)||!r.seats[b.amount]||r.seats[b.amount].left)fail('请选择仍在牌桌的玩家');
    }else if(i!==r.game.toAct&&!independent)fail('还没轮到你');
    try{act(r.game,i,b.action,b.amount)}catch(e){fail(e.message)}
    advance(r,independent&&r.game.toAct===toAct&&r.game.pending===pending&&r.game.stage===stage);
  }else if(path!=='state'&&path!=='watch')fail('无效操作');
  send(res,{state:snapshot(r,i)});
 }
 const server=http.createServer(async(req,res)=>{
  try{
   res.setHeader('X-Content-Type-Options','nosniff');
   res.setHeader('Referrer-Policy','no-referrer');
   res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
   const path=req.url.split('?')[0];
   if(req.method==='GET'||req.method==='HEAD'){
    if(path==='/healthz')return send(res,{ok:true,version:'river-four-7'});
    const asset=assets.get(path);
    if(!asset)fail('未找到',404);
    if(!cache.has(path))cache.set(path,readFileSync(__dirname+'/public/'+asset));
    res.writeHead(200,{'Content-Type':types[asset.split('.').pop()]+'; charset=utf-8','Cache-Control':'no-cache'});
    return res.end(cache.get(path));
   }
   if(req.method!=='POST'||!path.startsWith('/api/'))fail('未找到',404);
   if(req.headers['content-type']?.split(';')[0]!=='application/json'||req.headers['sec-fetch-site']==='cross-site')fail('请求格式错误',403);
   const route=path.slice(5);
   const ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress).split(',').pop().trim();
   take(ip,route==='create'?15:route==='join'?6:1);
   const chunks=[];let size=0;
   for await(const data of req){size+=data.length;if(size>2048)fail('请求过长',413);chunks.push(data)}
   let b;try{b=JSON.parse(Buffer.concat(chunks).toString())}catch{fail('请求格式错误')}
   if(!b||typeof b!=='object'||Array.isArray(b))fail('请求格式错误');
   api(route,b,res);
  }catch(e){if(!e.status)console.error('HTTP error',e.message); send(res,{error:e.status?e.message:'服务暂时不可用'},e.status||500)}
 });
 let last=0;
 const loop=setInterval(()=>{
   const now=Date.now(),sweep=now-last>2500;
   if(sweep)last=now;
   for(const r of rooms.values()){
    if(sweep&&now-r.seen>20*60*1000){remove(r);continue}
    if(sweep){
     let changed=false;
     r.seats.forEach((p,i)=>{
       if(!human(p))return;
       if(p.online&&now-p.seen>39000){p.online=false;changed=true}
       if(!r.hand&&now-p.seen>180000){r.seats[i]=null;changed=true}
     });
     if(changed){if(!eligible(r.seats[r.host]))elect(r);publish(r)}
    }
    tick(r,now);
   }
   if(sweep)for(const [ip,q] of limits)if(now-q.time>60000)limits.delete(ip);
 },220).unref();
 server.on('close',()=>clearInterval(loop));
 return server;
}
if(require.main===module)createServer().listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('River Four is ready'));
module.exports={createServer};
