'use strict';

const { randomInt } = require('node:crypto');
const RANKS = '23456789TJQKA';
const DECK = [...'cdhs'].flatMap(s => [...RANKS].map(r => r + s));
const HANDS = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '皇家同花顺'];
const ORDER = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];

function shuffle() {
  const deck = DECK.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// A base-15 hand key sorts first by class, then by every relevant kicker.
function rank(type, ...values) {
  let score = type;
  for (let i = 0; i < 5; i++) score = score * 15 + (values[i] || 0);
  return { name: HANDS[type], score };
}

function straight(distinct) {
  let run = 0;
  for (let r = 14; r >= 1; --r) {
    run = distinct.has(r === 1 ? 14 : r) ? run + 1 : 0;
    if (run === 5) return r + 4;
  }
  return 0;
}

function evaluate(cards) {
  if (!Array.isArray(cards) || cards.length < 5 || cards.length > 7 ||
      new Set(cards).size !== cards.length || !cards.every(c => DECK.includes(c))) {
    throw new Error('需要 5 到 7 张不重复的有效牌');
  }
  const counts = Array(15).fill(0);
  const suits = { c: [], d: [], h: [], s: [] };
  for (const card of cards) {
    const n = RANKS.indexOf(card[0]) + 2;
    counts[n]++;
    suits[card[1]].push(n);
  }
  const ranks = ORDER.filter(r => counts[r]);
  const flush = Object.values(suits).find(group => group.length >= 5);
  if (flush) {
    const high = straight(new Set(flush));
    if (high) return rank(high === 14 ? 9 : 8, high);
    // A flush and full house (or quads) cannot coexist in seven cards.
    return rank(5, ...flush.sort((a, b) => b - a));
  }
  const quad = ranks.find(r => counts[r] === 4);
  if (quad) return rank(7, quad, ranks.find(r => r !== quad));
  const trip = ranks.find(r => counts[r] === 3);
  const pairs = ranks.filter(r => counts[r] >= 2 && r !== trip);
  if (trip && pairs.length) return rank(6, trip, pairs[0]);
  const high = straight(new Set(ranks));
  if (high) return rank(4, high);
  if (trip) return rank(3, trip, ...ranks.filter(r => r !== trip).slice(0, 2));
  const [a, b] = pairs;
  if (b) return rank(2, a, b, ranks.find(r => r !== a && r !== b));
  if (a) return rank(1, a, ...ranks.filter(r => r !== a).slice(0, 3));
  return rank(0, ...ranks);
}

const clockwise = from => [1, 2, 3, 4].map(d => (from + d) % 4);
const active = p => p && !p.folded;
const able = p => active(p) && !p.allIn && p.stack > 0;

function log(g, message) {
  g.log.push(message);
  if (g.log.length > 128) g.log.shift();
}

// Capture public actions before advance() can clear bets or settle the hand.
// Repeated snapshots share the same IDs, even when older entries roll off.
function record(g, p, kind, amount = 0, to = 0, isCall = false) {
  const id = (g.events.at(-1)?.id ?? 0) + 1;
  const event = { id, seat: p.seat, stage: g.stage, kind, amount, to };
  if (kind === 'allin') event.isCall = isCall;
  g.events.push(event);
  if (g.events.length > 24) g.events.shift();
}

function commit(g, p, chips) {
  p.stack -= chips;
  p.bet += chips;
  p.total += chips;
  p.allIn = p.stack === 0;
  g.pot += chips;
}

function start(seats, previousDealer = -1, smallBlind = 5, trustUsed = false, dry = 0, handNumber = 1, starReadyHand = 1) {
  if (!Array.isArray(seats) || seats.length !== 4 ||
      !Number.isInteger(previousDealer) || previousDealer < -1 || previousDealer > 3 ||
      !Number.isSafeInteger(smallBlind) || smallBlind <= 0 || smallBlind > Number.MAX_SAFE_INTEGER / 8) {
    throw new Error('座位或盲注设置有误');
  }
  const players = Array.from(seats, (p, seat) => {
    if (!p || p.stack === 0) return null;
    if (typeof p.name !== 'string' || !Number.isSafeInteger(p.stack) ||
        p.stack <= 0 || p.stack > Number.MAX_SAFE_INTEGER / 8) throw new Error('玩家或筹码有误');
    return { seat, role:p.role, name: p.name, stack: p.stack, cards: [], bet: 0, total: 0,
      folded: false, allIn: false, last: '' };
  });
  const count = players.filter(Boolean).length;
  if (count < 2) throw new Error('至少需要两名有筹码的玩家');
  const next = from => clockwise(from).find(i => players[i]);
  const dealer = next(previousDealer);
  const sb = count === 2 ? dealer : next(dealer);
  const bb = next(sb);
  const g = {
    players, dealer, sb, bb, stage: 'preflop', board: [], toAct: -1,
    smallBlind, bigBlind: smallBlind * 2, pot: 0, currentBet: smallBlind * 2,
    lastRaise: smallBlind * 2, acted: Array(4).fill(null),
    log: [], events: [], result: null, deck: shuffle(),
    trustUsed, trustSeat:null, fee:0,claimed:false,passed:false,offered:false,
    dry, rush:dry >= 2 && players.some(p => p?.role === 'tang'), rushed:false,
    quizUsed:false, suspended:null, insight:null,
    handNumber, starReadyHand, starPeek:null,
    pending:null, sale:null, threat:null, peeks:Array(4).fill(null),notice:'' 
  };
  for (let n = 0; n < 2; n++) {
    for (const seat of clockwise(dealer)) {
      if (players[seat]) players[seat].cards.push(g.deck.pop());
    }
  }
  for (const i of [sb, bb]) {
    const p = players[i];
    commit(g, p, Math.min(p.stack, i === bb ? g.bigBlind : smallBlind));
    record(g, p, i === bb ? 'bb' : 'sb', p.bet, p.bet);
    p.last = (i === bb ? '大盲 ' : '小盲 ') + p.bet + (p.allIn ? ' · 全下' : '');
    log(g, p.name + ' ' + p.last);
    if (p.allIn && p.role === 'tang' && g.rush) {
      announceRush(g,p);
      record(g,p,'allin',p.bet,p.bet);
    }
  }
  advance(g, bb);
  return g;
}

function legal(g, seat) {
  if (g.pending || !Number.isInteger(seat) || seat < 0 || seat !== g.toAct || g.stage === 'done') return null;
  const p = g.players[seat];
  const call = Math.min(p.stack, Math.max(0, g.currentBet - p.bet));
  const max = p.stack + p.bet;
  const min = Math.min(max, g.currentBet + g.lastRaise);
  // Several short shoves may cumulatively reopen action. A blind isn't a voluntary bet.
  const open = g.acted[seat] === null || g.currentBet - g.acted[seat] >= g.lastRaise;
  const raise = open && max > g.currentBet && g.players.some(q => q !== p && able(q));
  return { check: call === 0, call, min, max, raise, allin: raise || call === p.stack };
}

// Skill decisions suspend the betting turn. Expose only the immediate choice, never
// the server's private queues, rollback state, or the recipient list of a card.
function wait(g,kind,seat,extra={}){
 g.pending={kind,...extra};
 g.toAct=seat;
}

// Passive effects are resolved by the engine, including for disconnected seats.
function announceRush(g,p){
 g.rushed=true;
 log(g,'小唐发动「突发恶疾」');
 log(g,'小唐：诶呀 我难得想了，推了');
 record(g,p,'rush');
}
// The undealt deck is popped from the end. Count the remaining cards and burns
// without moving any cards: preflop 4+2+2, flop 2+2, turn 2.
const riverOffset = g => ({preflop:8,flop:4,turn:2})[g.stage];
function canStargaze(g,seat){
 const p=g.players[seat],offset=riverOffset(g);
 return !!(Number.isInteger(seat)&&p?.role==='man'&&active(p)&&!g.pending&&offset&&g.deck.length>=offset&&
   !g.starPeek&&g.handNumber>=g.starReadyHand);
}
function stargaze(g,seat){
 if(!canStargaze(g,seat))throw Error('观星尚未冷却完成，或不能在当前阶段发动');
 g.starPeek={owner:seat,card:g.deck.at(-riverOffset(g))};
 g.starReadyHand=g.handNumber+10;
 // The public event never includes the card. Only the owner snapshot does.
 record(g,g.players[seat],'stargaze');
 log(g,'MAN 发动「观星」');
 return g;
}

// One private snapshot; compare the actual hands on the flop.
function seeTargets(g,owner){
 const p=g.players[owner];
 if(g.insight||g.stage==='done'||!active(p)||p.role!=='daye')return [];
 return clockwise(owner).filter(i=>i!==owner&&active(g.players[i]));
}
function compareOnce(g){
 const info=g.insight;
 if(info?.result!=='waiting'||g.board.length<3)return;
 const p=g.players[info.owner];
 if(p.folded)return;
 const score=i=>evaluate([...g.players[i].cards,...g.board]).score;
 const diff=score(info.owner)-score(info.target);
 info.result=diff<0?'behind':diff>0?'ahead':'tie';
 info.locked=diff<0;
 info.judged=g.stage;
}
function see(g,owner,target){
 if(!seeTargets(g,owner).includes(target))throw Error('每手只能看一位未弃牌对手的底牌');
 const other=g.players[target];
 g.insight={owner,target,stage:g.stage,cards:other.cards.slice(),result:'waiting',locked:false};
 record(g,g.players[owner],'see',0,target);
 log(g,'大爷对'+other.name+'发动「精准扶贫」');
 compareOnce(g);
 return runForcedTurn(g);
}
function locked(g,seat){
 return g.insight?.locked&&g.insight.owner===seat;
}
// Use the ordinary call path so all-in caps, side pots and Tang's withdrawal
// apply. A pending skill choice is never mistaken for a betting action.
function runForcedTurn(g){
 if(!g.pending&&g.stage!=='done'&&locked(g,g.toAct)){
   return act(g,g.toAct,legal(g,g.toAct).check?'check':'call');
 }
 return g;
}
function quizTargets(g,owner){
 if(g.quizUsed||g.stage==='done'||g.players[owner]?.role!=='zhang')return [];
 return clockwise(owner).filter(i=>i!==owner&&g.players[i]);
}
function quiz(g,owner,target){
 if(!quizTargets(g,owner).includes(target))throw Error('每手只能向另一名同桌玩家出题一次');
 g.quizUsed=true;
 g.suspended={seat:g.toAct,pending:g.pending};
 wait(g,'quiz',target,{owner});
 record(g,g.players[owner],'quiz',0,target);
 log(g,'张工向'+g.players[target].name+'发动「买锅盔谜题」');
 return g;
}
function answer(g,p,option){
 if(!['A','B','C'].includes(option))throw Error('请从 A、B、C 中选择');
 const {owner}=g.pending, {seat,pending}=g.suspended;
 const right=option==='C',cost=right?0:Math.min(50,p.stack);
 p.stack-=cost;
 g.players[owner].stack+=cost;
 if(cost&&!p.stack&&!p.folded)p.allIn=true;
 record(g,p,right?'right':'wrong',cost,owner);
 log(g,p.name+' 选择 '+option+(right?'，答对了':'，答错，支付 '+cost+' 给张工'));
 g.toAct=seat;g.pending=pending;g.suspended=null;
 // A penalty can make a pending card purchase or betting turn impossible.
 // Leave mandatory decisions (especially a paid reveal) intact.
 if(pending?.kind==='buy'&&saleBalance(g,g.players[seat])<50)nextBuyer(g);
 else if(!pending&&cost&&!p.stack&&!p.folded)advance(g,(seat+3)%4);
}
// A paid peek cannot be undone. Reserve only the part of Zhang's fee that
// would be unfunded if Tang and the responses to his shove were refunded.
function saleBalance(g,p){
 if(p.role!=='zhang'||!g.threat||!g.fee)return p.stack;
 const t=g.threat;
 const backing=g.players.reduce((sum,q)=>{
   if(!q||q.seat===t.seat)return sum;
   return sum+q.total-Math.max(0,q.bet-t.bets[q.seat]);
 },0);
 return p.stack-Math.max(0,g.fee-backing);
}
function offerSeats(g,owner){
 return clockwise(owner).filter(i=>i!==owner&&able(g.players[i])&&saleBalance(g,g.players[i])>=50);
}
function canOffer(g,i){
 return g.stage!=='done'&&!g.pending&&g.toAct===i&&g.players[i]?.role==='lan'&&!g.offered&&offerSeats(g,i).length>0;
}
function nextBuyer(g){
 const a=g.sale;
 while(a.queue.length&&saleBalance(g,g.players[a.queue[0]])<50)a.queue.shift();
 if(a.queue.length)return wait(g,'buy',a.queue.shift(),{owner:a.owner});
 if(a.paid.length)return wait(g,'reveal',a.owner,{count:a.paid.length});
 log(g,'无人买牌，兰宝无需亮牌');
 g.pending=null;g.toAct=a.owner;g.sale=null;
 if(!able(g.players[a.owner])){g.offered=false;advance(g,a.owner)}
}
function claimAmount(g,i){
 const p=g.players[i];
 if(g.stage!=='flop'||!active(p)||p.role!=='zhang'||g.claimed||g.pending&&g.pending.kind!=='dividend')return 0;
 return Math.floor(g.pot/20);
}
function claim(g,i){
 const n=claimAmount(g,i);
 if(n<=0)throw Error('仅限翻牌圈领取一次，底池至少需要 20');
 const p=g.players[i];
 g.claimed=true;g.fee=n;g.pot-=n;p.stack+=n;
 record(g,p,'claim',n);
 log(g,'张工领取工程款 '+n+' · 底池剩余 '+g.pot);
 g.notice='张工领取工程款 +'+n;
}
function trust(g,i){
 g.trustUsed=true;g.trustSeat=i;g.threat=null;
 record(g,g.players[i],'trust');
 log(g,'MAN 发动「信任！」');
 for(const j of clockwise(i)){
   const q=g.players[j];
   if(!q||i===j)continue;
   q.folded=true;q.last='信任！';
   log(g,q.name+'：信任！');
 }
 g.notice='MAN 发动「信任！」 · 全桌弃牌';
 advance(g,i);
}
function giveBack(g,p,n){
 if(n<=0)return;
 p.total-=n;p.bet=Math.max(0,p.bet-n);p.stack+=n;
 p.allIn=false;g.pot-=n;
}
// If the entire bet funding a fee was withdrawn, only the uncovered portion of
// the fee is unwound; matched chips are always used before reversing earnings.
function coverFee(g){
 if(g.pot>=0)return;
 const z=g.players.find(p=>p?.role==='zhang');
 const n=-g.pot;
 if(!z||z.stack<n||g.fee<n)throw Error('无法退回超出底池的金额');
 g.fee-=n;z.stack-=n;g.pot+=n;
 if(!z.stack)z.allIn=true;
 log(g,'因全下撤回，张工退回未覆盖的工程款 '+n);
}
function choice(g,seat,action,amount){
 if(seat!==g.toAct)throw Error('请等待其他玩家决定');
 const p=g.players[seat],kind=g.pending.kind;
 if(kind==='quiz'){
  if(action!=='answer')throw Error('请先回答买锅盔谜题');
  answer(g,p,amount);
 }else if(kind==='buy'){
  if(!['buy','pass'].includes(action))throw Error('请选择买牌或跳过');
  if(action==='buy'){
    if(saleBalance(g,p)<50)throw Error('可用筹码不足');
    p.stack-=50;if(p.stack===0)p.allIn=true;
    const seller=g.players[g.sale.owner];
    seller.stack+=50;seller.allIn=false;g.sale.paid.push(seat);
    record(g,p,'buy',50);
    log(g,p.name+' 支付 50 给兰宝');
  }else{
    record(g,p,'pass');
    log(g,p.name+' 放弃买牌');
  }
  nextBuyer(g);
 }else if(kind==='reveal'){
  if(action!=='reveal'||![0,1].includes(amount))throw Error('请选择一张手牌');
  for(const j of g.sale.paid)g.peeks[j]=p.cards[amount];
  // The card and its index are private. Only the buyer count is public.
  record(g,p,'reveal',g.sale.paid.length);
  g.sale=null;g.pending=null;
  log(g,'兰宝已向付费玩家展示一张牌');
  g.notice='兰宝已向买家亮牌';
  if(!able(p)){g.offered=false;advance(g,seat)}
 }else if(kind==='withdraw'){
  if(action!=='withdraw'&&action!=='keep')throw Error('请确认是否撤回全下');
  const t=g.threat;g.pending=null;g.threat=null;
  if(action==='keep'){
   record(g,p,'keep');
   log(g,'小唐保留全下');advance(g,t.caller);
  }else{
   const n=p.total;
   giveBack(g,p,n);
   p.folded=true;p.last='撤回并弃牌';
   record(g,p,'withdraw',n);
   log(g,'小唐撤回本手全部下注 '+n+' 并弃牌');
   // Restore the street before the shove. A player who just called the
   // cancelled bet has a fresh choice against the original bet.
   for(const q of g.players){
    if(!q||q===p||q.folded)continue;
    const extra=q.bet-t.bets[q.seat];
    if(extra>0){
      giveBack(g,q,extra);q.last='已退回 '+extra;
      record(g,q,'refund',extra);
      log(g,q.name+' 收回失效的跟注或加注 '+extra);
    }
   }
   coverFee(g);
   g.currentBet=t.currentBet;g.lastRaise=t.lastRaise;g.acted=t.acted;
   g.notice='小唐退回 '+n+' · 本手弃牌';
   advance(g,seat);
  }
 }else if(kind==='dividend'){
   if(action==='claim')claim(g,seat);
   else if(action!=='pass')throw Error('请选择是否领取');
   g.pending=null;g.passed=true;advance(g,g.dealer);
 }else throw Error('未知技能');
 return g;
}
function fallback(g){
 const kind=g.pending?.kind;
 if(kind==='quiz')return ['answer','A'];
 if(kind==='reveal')return ['reveal',randomInt(2)];
 if(kind==='withdraw')return ['keep'];
 if(kind)return ['pass'];
 return [legal(g,g.toAct).check?'check':locked(g,g.toAct)?'call':'fold'];
}

function act(g, seat, action, amount) {
  if (action==='stargaze')return stargaze(g,seat);
  if (action==='see')return see(g,seat,amount);
  if (action==='quiz')return quiz(g,seat,amount);
  if (g.pending) return runForcedTurn(choice(g,seat,action,amount));
  if (action==='claim'){
    claim(g,seat);
    return g;
  }
  if (action==='offer'){
    if(!canOffer(g,seat))throw Error('这一回合暂时不能卖牌');
    g.offered=true;
    g.sale={owner:seat,queue:offerSeats(g,seat),paid:[]};
    record(g,g.players[seat],'offer');
    log(g,'兰宝发动「50买牌」');nextBuyer(g);return g;
  }
  const l = legal(g, seat);
  if (!l) throw new Error('现在不轮到你行动');
  if (locked(g,seat)&&action!==(l.check?'check':'call'))throw Error('精准扶贫已锁定跟注');
  const p = g.players[seat];
  const shove=action==='allin'||(action==='raise'&&amount===l.max);
  const threat=shove&&p.role==='tang'&&!g.rush&&l.raise ? {
    seat,bets:g.players.map(q=>q?.bet||0),currentBet:g.currentBet,lastRaise:g.lastRaise,acted:g.acted.slice()
  }:null;
  if (action === 'allin') {
    if (!l.allin) throw new Error('本轮不能全下');
    action = l.max <= g.currentBet ? 'call' : 'raise';
    amount = l.max;
  }
  switch (action) {
    case 'fold':
      p.folded = true;
      p.last = '弃牌';
      record(g, p, 'fold');
      break;
    case 'check':
      if (!l.check) throw new Error('需要跟注，不能过牌');
      p.last = '过牌';
      record(g, p, 'check');
      break;
    case 'call':
      if (!l.call) throw new Error('无需跟注，请过牌');
      commit(g, p, l.call);
      record(g, p, p.allIn ? 'allin' : 'call', l.call, p.bet, true);
      p.last = (p.allIn ? '全下跟注 ' : '跟注 ') + l.call;
      break;
    case 'raise': {
      if (!l.raise) throw new Error('本轮不能再加注');
      if (!Number.isSafeInteger(amount) || amount < l.min || amount > l.max) {
        throw new Error('下注总额应在 ' + l.min + ' 到 ' + l.max + ' 之间');
      }
      const increment = amount - g.currentBet;
      const paid = amount - p.bet;
      commit(g, p, paid);
      if (p.allIn) record(g, p, 'allin', paid, amount);
      else record(g, p, g.currentBet ? 'raise' : 'bet', increment, amount);
      p.last = (p.allIn ? '全下至 ' : g.currentBet ? '加注至 ' : '下注 ') + amount;
      g.lastRaise = Math.max(g.lastRaise, increment);
      g.currentBet = amount;
      break;
    }
    default: throw new Error('无效操作');
  }
  log(g, p.name + ' ' + p.last);
  g.acted[seat] = g.currentBet;
  g.offered=false;
  if(shove && p.role==='man' && !g.trustUsed){
    trust(g,seat);return g;
  }
  if(threat)g.threat=threat;
  else if(g.threat && action==='call' && seat!==g.threat.seat){
    g.threat.caller=seat;
    wait(g,'withdraw',g.threat.seat,{caller:seat,refund:g.players[g.threat.seat].total});
    log(g,p.name+' 跟注，等待小唐决定');
    return g;
  }
  advance(g, seat);
  return g;
}

function returnExcess(g) {
  const [high, second] = g.players.filter(Boolean).sort((a, b) => b.bet - a.bet);
  const excess = high.bet - second.bet;
  if (excess <= 0) return;
  // The part of an uncalled bet already paid to the engineer stays paid.
  const refund=Math.min(excess,g.pot);
  if(!refund)return;
  high.bet -= refund;
  high.total -= refund;
  high.stack += refund;
  high.allIn = false;
  g.pot -= refund;
  log(g, '退还 ' + high.name + ' 未被跟注的 ' + refund);
}

// Keep dealing if everyone is all-in. A lone stack can call or fold, never bet into an empty side pot.
function advance(g, from) {
  for (;;) {
    const live = g.players.filter(active);
    const ableCount = live.filter(able).length;
    if (ableCount <= 1) g.currentBet = Math.max(...live.map(p => p.bet));
    if (live.length > 1) {
      const next = clockwise(from).find(i => {
        const p = g.players[i];
        return able(p) && (p.bet < g.currentBet || (ableCount > 1 && g.acted[i] === null));
      });
      if (next !== undefined) {
        g.toAct = next;
        if(g.rush&&!g.rushed&&g.players[next].role==='tang'){
          announceRush(g,g.players[next]);
          // With only shorter opponents already all in, the excess is
          // uncallable. Commit the effective stack without creating a side pot.
          const l=legal(g,next);
          return act(g,next,l.allin?'allin':'call');
        }
        return runForcedTurn(g);
      }
    }
    if(g.stage==='flop'&&live.length>1&&!g.passed&&ableCount<=1){
      const engineer=live.find(p=>claimAmount(g,p.seat)>0);
      if(engineer){wait(g,'dividend',engineer.seat);return}
    }
    g.threat=null;
    returnExcess(g);
    g.currentBet = 0;
    g.acted.fill(null);
    g.lastRaise = g.bigBlind;
    for (const p of g.players) if (p) p.bet = 0;
    if (live.length === 1 || g.stage === 'river') return settle(g, live);
    g.deck.pop(); // burn
    const [stage, title, n] = {
      preflop: ['flop', '翻牌', 3], flop: ['turn', '转牌', 1], turn: ['river', '河牌', 1]
    }[g.stage];
    g.stage = stage;
    for (let i = 0; i < n; i++) g.board.push(g.deck.pop());
    if(stage==='flop')compareOnce(g);
    log(g, title + ' · 底池 ' + g.pot);
    for (const p of live) if (!p.allIn) p.last = '';
    from = g.dealer;
  }
}

function settle(g, live) {
  g.toAct = -1;
  g.stage = 'done';
  const showdown = live.length > 1;
  const ranks = new Map(live.map(p => [p, showdown
    ? evaluate([...p.cards, ...g.board]) : { score: 0, name: '无人跟注' }]));
  const pots = [];
  const paid = new Map();
  // Only live stack caps create side pots. Dead chips still count in every layer they reached.
  // The net pot excludes the flop fee. Apportion it across gross layers
  // by cumulative integer ratios to prevent rounding losses in split pots.
  const gross=g.players.reduce((v,p)=>v+(p?.total||0),0);
  let covered=0,distributed=0;
  const caps = [...new Set(live.map(p => p.total))].sort((a, b) => a - b);
  let prev = 0;
  for (const cap of caps) {
    const layer = g.players.reduce((t, p) => t + (p ? Math.max(0, Math.min(cap, p.total) - prev) : 0), 0);
    prev=cap;
    covered+=layer;
    const target=cap===caps.at(-1)?g.pot:Math.floor(covered*g.pot/gross);
    const amount=target-distributed;
    distributed=target;
    if (!amount && g.pot>0)continue;
    const eligible = live.filter(p => p.total >= cap);
    const best = Math.max(...eligible.map(p => ranks.get(p).score));
    const winners = clockwise(g.dealer).filter(i => {
      const p = g.players[i];
      return eligible.includes(p) && ranks.get(p).score === best;
    });
    const share = Math.floor(amount / winners.length);
    winners.forEach((i, index) => {
      const chips = share + (index < amount % winners.length ? 1 : 0);
      g.players[i].stack += chips;
      paid.set(i, (paid.get(i) || 0) + chips);
    });
    pots.push({ amount, winners });
  }
  if(!paid.size&&live.length===1)paid.set(live[0].seat,0);
  const winners = Array.from(paid, ([seat, amount]) => ({
    seat, amount, hand: ranks.get(g.players[seat]).name
  }));
  g.result = { showdown, winners, pots };
  const tang=g.players.find(p=>p?.role==='tang');
  if(tang){
    const collected=winners.some(w=>w.seat===tang.seat&&w.amount>0);
    g.dry=g.rush||collected?0:Math.min(2,g.dry+1);
  }
  for (const w of winners) {
    log(g, g.players[w.seat].name + ' 赢得 ' + w.amount + ' · ' + w.hand);
  }
}

function view(g, seat) {
  const me = Number.isInteger(seat) && g.players[seat];
  const players = g.players.map((p, i) => {
    if (!p) return null;
    const show = i === seat || (g.result?.showdown && !p.folded);
    const { name, stack, bet, total, folded, allIn, last } = p;
    return { seat: i, name, stack, bet, total, folded, allIn, last, cards: show ? p.cards.slice() : [] };
  });
  const { dealer, sb, bb, toAct, stage, pot, currentBet, smallBlind, bigBlind, lastRaise } = g;
  return {
    players, dealer, sb, bb, toAct, stage, pot, currentBet, smallBlind, bigBlind, lastRaise,
    events: g.events.map(event => ({ ...event })),
    seeTargets:seeTargets(g,seat),
    stargaze:me?.role==='man'?{readyIn:Math.max(0,g.starReadyHand-g.handNumber),canUse:canStargaze(g,seat),card:g.starPeek?.owner===seat?g.starPeek.card:null}:null,
    insight:me&&g.insight?.owner===seat?structuredClone(g.insight):null,
    dry:g.dry,rush:g.rush,quizUsed:g.quizUsed,quizTargets:quizTargets(g,seat),
    pending:g.pending?{...g.pending}:null,canOffer:canOffer(g,seat),
    claim:claimAmount(g,seat),claimed:g.claimed,fee:g.fee,trustUsed:g.trustUsed,trustSeat:g.trustSeat,
    peek:g.peeks[seat]||null,notice:g.notice,
    board: g.board.slice(), log: g.log.slice(), result: g.result ? structuredClone(g.result) : null,
    legal: legal(g, seat), handName: me && g.board.length >= 3 ? evaluate([...me.cards, ...g.board]).name : ''
  };
}

module.exports = { start, act, legal, view, evaluate, fallback, canOffer, claimAmount, quizTargets, seeTargets, canStargaze };
