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
const able = p => active(p) && p.stack > 0;

function log(g, message) {
  g.log.push(message);
  if (g.log.length > 128) g.log.shift();
}

function commit(g, p, chips) {
  p.stack -= chips;
  p.bet += chips;
  p.total += chips;
  p.allIn = p.stack === 0;
  g.pot += chips;
}

function start(seats, previousDealer = -1, smallBlind = 5) {
  if (!Array.isArray(seats) || seats.length !== 4 ||
      !Number.isInteger(previousDealer) || previousDealer < -1 || previousDealer > 3 ||
      !Number.isSafeInteger(smallBlind) || smallBlind <= 0 || smallBlind > Number.MAX_SAFE_INTEGER / 8) {
    throw new Error('座位或盲注设置有误');
  }
  const players = Array.from(seats, (p, seat) => {
    if (!p || p.stack === 0) return null;
    if (typeof p.name !== 'string' || !Number.isSafeInteger(p.stack) ||
        p.stack <= 0 || p.stack > Number.MAX_SAFE_INTEGER / 8) throw new Error('玩家或筹码有误');
    return { seat, name: p.name, stack: p.stack, cards: [], bet: 0, total: 0,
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
    log: [], result: null, deck: shuffle()
  };
  for (let n = 0; n < 2; n++) {
    for (const seat of clockwise(dealer)) {
      if (players[seat]) players[seat].cards.push(g.deck.pop());
    }
  }
  for (const i of [sb, bb]) {
    const p = players[i];
    commit(g, p, Math.min(p.stack, i === bb ? g.bigBlind : smallBlind));
    p.last = (i === bb ? '大盲 ' : '小盲 ') + p.bet + (p.allIn ? ' · 全下' : '');
    log(g, p.name + ' ' + p.last);
  }
  advance(g, bb);
  return g;
}

function legal(g, seat) {
  if (!Number.isInteger(seat) || seat < 0 || seat !== g.toAct || g.stage === 'done') return null;
  const p = g.players[seat];
  const call = Math.min(p.stack, Math.max(0, g.currentBet - p.bet));
  const max = p.stack + p.bet;
  const min = Math.min(max, g.currentBet + g.lastRaise);
  // Several short shoves may cumulatively reopen action. A blind isn't a voluntary bet.
  const open = g.acted[seat] === null || g.currentBet - g.acted[seat] >= g.lastRaise;
  const raise = open && max > g.currentBet && g.players.some(q => q !== p && able(q));
  return { check: call === 0, call, min, max, raise, allin: raise || call === p.stack };
}

function act(g, seat, action, amount) {
  const l = legal(g, seat);
  if (!l) throw new Error('现在不轮到你行动');
  const p = g.players[seat];
  if (action === 'allin') {
    if (!l.allin) throw new Error('本轮不能全下');
    action = l.max <= g.currentBet ? 'call' : 'raise';
    amount = l.max;
  }
  switch (action) {
    case 'fold':
      p.folded = true;
      p.last = '弃牌';
      break;
    case 'check':
      if (!l.check) throw new Error('需要跟注，不能过牌');
      p.last = '过牌';
      break;
    case 'call':
      if (!l.call) throw new Error('无需跟注，请过牌');
      commit(g, p, l.call);
      p.last = (p.allIn ? '全下跟注 ' : '跟注 ') + l.call;
      break;
    case 'raise': {
      if (!l.raise) throw new Error('本轮不能再加注');
      if (!Number.isSafeInteger(amount) || amount < l.min || amount > l.max) {
        throw new Error('下注总额应在 ' + l.min + ' 到 ' + l.max + ' 之间');
      }
      const increment = amount - g.currentBet;
      commit(g, p, amount - p.bet);
      p.last = (p.allIn ? '全下至 ' : g.currentBet ? '加注至 ' : '下注 ') + amount;
      g.lastRaise = Math.max(g.lastRaise, increment);
      g.currentBet = amount;
      break;
    }
    default: throw new Error('无效操作');
  }
  log(g, p.name + ' ' + p.last);
  g.acted[seat] = g.currentBet;
  advance(g, seat);
  return g;
}

function returnExcess(g) {
  const [high, second] = g.players.filter(Boolean).sort((a, b) => b.bet - a.bet);
  const excess = high.bet - second.bet;
  if (excess <= 0) return;
  high.bet -= excess;
  high.total -= excess;
  high.stack += excess;
  high.allIn = false;
  g.pot -= excess;
  log(g, '退还 ' + high.name + ' 未被跟注的 ' + excess);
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
        return;
      }
    }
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
  const caps = [...new Set(live.map(p => p.total))].sort((a, b) => a - b);
  let prev = 0;
  for (const cap of caps) {
    const amount = g.players.reduce((t, p) => t + (p ? Math.max(0, Math.min(cap, p.total) - prev) : 0), 0);
    prev = cap;
    if (!amount) continue;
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
  const winners = Array.from(paid, ([seat, amount]) => ({
    seat, amount, hand: ranks.get(g.players[seat]).name
  }));
  g.result = { showdown, winners, pots };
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
    board: g.board.slice(), log: g.log.slice(), result: g.result ? structuredClone(g.result) : null,
    legal: legal(g, seat), handName: me && g.board.length >= 3 ? evaluate([...me.cards, ...g.board]).name : ''
  };
}

module.exports = { start, act, legal, view, evaluate };
