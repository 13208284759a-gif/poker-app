'use strict';
const http = require('node:http');
const { readFileSync } = require('node:fs');
const { randomBytes, randomInt } = require('node:crypto');
const { start, act, view, legal, evaluate } = require('./engine');
const assets = new Map(Object.entries({
  '/':'index.html', '/app.js':'app.js', '/style.css':'style.css', '/deal.svg':'deal.svg', '/mark.svg':'mark.svg'
}));
const types = {html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};
function fail(message,status=400){throw Object.assign(new Error(message),{status})}
function send(res,body,status=200){
 if(res.writableEnded || res.destroyed)return;
 res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});
 res.end(JSON.stringify(body));
}
function player(name,stack,bot=false){
 return {name,stack,bot,online:true,seen:Date.now(),key:randomBytes(24).toString('hex'),left:false};
}
const live=r=>r.game && r.game.stage!=='done';
const eligible=p=>p && !p.left && p.online;
const human=p=>p && !p.left && !p.bot;
function snapshot(r,you){
 const game=r.game?view(r.game,you):null;
 // A new occupant must never inherit a previous seat's cards.
 if(game && r.dealt[you]!==r.seats[you].key){
   game.handName=''; if(game.players[you] && (!game.result?.showdown||game.players[you].folded))game.players[you].cards=[];
 }
 return {code:r.code,you,host:r.host,hand:r.hand,rev:r.rev,practice:r.practice,blind:r.blind,stack:r.stack,
  seats:r.seats.map((p,i)=>p&&!p.left?{name:p.name,stack:live(r)&&game.players[i]?game.players[i].stack:p.stack,online:p.online,bot:p.bot}:null),
  game,deadline:r.deadline,now:Date.now(),seconds:r.seconds};
}
function publish(r){
 r.rev++;
 for(const finish of Array.from(r.waiting))finish();
}
function elect(r){
 let host=r.seats.findIndex(p=>human(p)&&p.online);
 if(host<0)host=r.seats.findIndex(human);
 r.host=host;
}
function advance(r){
 while(live(r)&&r.seats[r.game.toAct]?.left){
   const i=r.game.toAct;
   act(r.game,i,'fold');
 }
 r.deadline=0;
 if(live(r)){
   const p=r.seats[r.game.toAct];
   r.deadline=Date.now()+(p.bot?randomInt(730,1300):r.seconds*1000);
 }else{
   r.game.players.forEach((gp,i)=>{if(gp && r.seats[i])r.seats[i].stack=gp.stack});
   r.seats=r.seats.map(p=>p?.left?null:p);
 }
 publish(r);
}
function next(r,i){
 if(i!==r.host)fail('请等待房主发牌');
 if(live(r))fail('本手尚未结束');
 if(r.seats.filter(eligible).length<2)fail('至少两人在线才能发牌');
 const seats=r.seats.map(p=>{
   if(!eligible(p))return null;
   if(p.stack===0)p.stack=r.stack;
   return {name:p.name,stack:p.stack};
 });
 r.dealt=r.seats.map((p,i)=>seats[i]?p.key:null);
 r.game=start(seats,r.dealer,r.blind);
 r.dealer=r.game.dealer;
 r.hand++;
 advance(r);
}
function botTurn(g,i){
 const l=legal(g,i),p=g.players[i],r=randomInt(100);
 const [a,b]=p.cards;
 const rank=c=>'23456789TJQKA'.indexOf(c[0])+2;
 const strength=g.board.length?Math.floor(evaluate([...p.cards,...g.board]).score/15**5)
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
 if(r.seats[i].bot) botTurn(r.game,i);
 else act(r.game,i,legal(r.game,i).check?'check':'fold');
 advance(r);
}
function normalize(name){
 if(typeof name!=='string')fail('请填写昵称');
 name=name.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').trim();
 if(!name||[...name].length>10)fail('昵称需要 1–10 个字');
 return name;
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
   const {stack=1000,blind=5,seconds=30,practice=false}=b;
   if(![500,1000,2000,5000,10000].includes(stack)||![1,2,5,10,25,50].includes(blind)||![15,30,60].includes(seconds)||typeof practice!=='boolean')fail('设置有误');
   const p=player(normalize(b.name),stack);
   let code;do{code=String(randomInt(100000,1000000))}while(rooms.has(code));
   const r={code,practice,hand:0,host:0,rev:1,game:null,dealer:-1,deadline:0,seen:now,seconds,stack,blind,
    seats:[p,null,null,null],waiting:new Set()};
   if(practice){
    ['阿森','小满','老周'].forEach((n,i)=>{r.seats[i+1]=player(n+'·AI',stack,true)});
    next(r,0);
   }
   rooms.set(code,r);
   return send(res,{code,token:p.key,state:snapshot(r,0)});
  }
  const code=String(b.code||'');
  const r=rooms.get(code);
  if(!r || (path==='join'&&r.practice))fail('找不到房间，请核对房间号或重新建房',404);
  tick(r,now);
  if(path==='join'){
   const name=normalize(b.name);
   if(live(r))fail('本手正在进行，请在结算后加入',409);
   if(r.seats.some(p=>p?.name===name))fail('昵称已使用，请换一个');
   const i=r.seats.indexOf(null);
   if(i<0)fail('本桌已满 4 人');
   const p=player(name,r.stack);
   r.seats[i]=p;
   if(!eligible(r.seats[r.host]))elect(r);
   r.seen=now;publish(r);
   return send(res,{code,token:p.key,state:snapshot(r,i)});
  }
  const i=r.seats.findIndex(p=>human(p)&&p.key===b.token);
  if(i<0)fail('座位已释放，请重新加入',401);
  const p=r.seats[i];
  p.seen=r.seen=now;
  if(!p.online){p.online=true;if(!eligible(r.seats[r.host]))elect(r);publish(r)}
  if(path==='leave'){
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
  if(path==='start'){
    if(b.rev!=null&&b.rev!==r.rev)fail('房间已更新，请重试',409);
    next(r,i);
  }else if(path==='action'){
    if(!live(r)||b.rev!==r.rev)fail('牌局已更新，请重新确认',409);
    if(i!==r.game.toAct)fail('还没轮到你');
    try{act(r.game,i,b.action,b.amount)}catch(e){fail(e.message)}
    advance(r);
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
    if(path==='/healthz')return send(res,{ok:true,version:'river-four-1'});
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
       if(!live(r)&&now-p.seen>180000){r.seats[i]=null;changed=true}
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
