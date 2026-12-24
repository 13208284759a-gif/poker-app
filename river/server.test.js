'use strict';

// Exercise the same HTTP API as four independent browsers, using only loopback.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('./server');
const ROLES = require('./public/roles');
const IDS = ['lan', 'tang', 'man', 'zhang'];
const STACK = 5000;
const TOTAL = 4 * STACK;

async function table(t) {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const closing = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closing;
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  async function post(path, payload, rejected = false) {
    const res = await fetch(base + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000)
    });
    const data = await res.json();
    if (rejected === true || (rejected === 'race' && !res.ok)) {
      assert.ok(res.status >= 400 && res.status < 500, path + ' must reject invalid requests');
      assert.equal(typeof data.error, 'string');
      assert.ok(data.error.length > 0);
      assert.equal(data.state, undefined);
      assert.equal(data.token, undefined);
    } else {
      assert.ok(res.ok, path + ': ' + (data.error || res.statusText));
    }
    return data;
  }
  // The client cannot set a custom nickname or override its stake.
  const creator = await post('create', { role: 'lan', name: '伪造昵称', stack: 9999999, blind: 5 });
  assert.equal(creator.state.stack, STACK);
  assert.equal(creator.state.seats[creator.state.you].name, ROLES.lan.name);
  assert.equal(creator.state.seats[creator.state.you].stack, STACK);
  const { code } = creator;
  const players = [];
  function register(joined) {
    assert.equal(joined.code, code);
    assert.equal(joined.state.code, code);
    assert.equal(typeof joined.token, 'string');
    assert.ok(joined.token && !players.some(p => p.token === joined.token));
    const seat = joined.state.you;
    assert.ok(Number.isInteger(seat) && seat >= 0 && seat < 4 && !players[seat]);
    players[seat] = { code, token: joined.token };
    return seat;
  }
  const host = register(creator);
  assert.equal(creator.state.host, host);
  const call = (seat, path, args = {}, rejected = false) =>
    post(path, { ...players[seat], ...args }, rejected);
  const state = async seat => (await call(seat, 'state')).state;
  const act = async (s, action, amount) =>
    (await call(s.game.toAct, 'action', { rev: s.rev, action, amount })).state;
  const join = async role => register(await post('join', { code, role, stack: 1, name: '伪造昵称' }));
  const fill = async () => {
    for (const role of IDS.slice(1)) await join(role);
  };
  return { post, code, players, host, state, call, act, join, fill };
}

test('Private table holds four seats and transfers host duties on exit', async t => {
  const { post, code, players, host, state, call, join } = await table(t);
  await call(host, 'start', {}, true);
  const guest = await join('tang');
  await call(guest, 'start', {}, true);
  await join('man');
  await join('zhang');
  await post('join', { code }, true);
  const full = await state(guest);
  assert.equal(full.seats.filter(Boolean).length, 4);
  assert.equal(full.host, host);
  assert.equal(full.you, guest);
  assert.equal(full.game, null);
  assert.ok(full.seats.every(p => p.online && p.stack === STACK));
  assert.deepEqual(full.seats.map(p => p.role), IDS);
  assert.deepEqual(full.seats.map(p => p.name), IDS.map(id => ROLES[id].name));
  for (const p of players) assert.ok(!JSON.stringify(full).includes(p.token));
  const fake = { code, token: 'invalid-session' };
  for (const path of ['state', 'watch', 'role', 'start', 'action', 'leave']) {
    await post(path, { ...fake, rev: full.rev, action: 'fold' }, true);
  }
  await call(host, 'leave');
  await call(host, 'state', {}, true);
  const updated = await state(guest);
  assert.equal(updated.seats.filter(Boolean).length, 3);
  assert.ok(updated.host !== host && updated.seats[updated.host]);
  const next = (await call(updated.host, 'start')).state;
  assert.equal(next.game.stage, 'preflop');
  assert.equal(next.game.players.filter(Boolean).length, 3);
});

test('Long poll sees the deal; each player has a separate, private view', async t => {
  const { players, host, state, call, fill } = await table(t);
  await fill();
  const guest = (host + 1) % 4;
  const before = await state(guest);
  const pending = call(guest, 'watch', { rev: before.rev });
  // Allow the server to install the watcher before the deal. A concurrent
  // revision change must also be delivered if the request arrives late.
  await new Promise(resolve => setTimeout(resolve, 35));
  const dealt = (await call(host, 'start')).state;
  const watched = (await pending).state;
  assert.equal(watched.you, guest);
  assert.equal(watched.rev, dealt.rev);
  assert.ok(watched.rev > before.rev);
  assert.equal(watched.game.stage, 'preflop');
  const views = await Promise.all(players.map((_, i) => state(i)));
  const cards = views.flatMap((s, i) => s.game.players[i].cards);
  assert.equal(new Set(cards).size, 8);
  for (const s of [...views, watched]) {
    assert.equal(s.game.deck, undefined);
    assert.deepEqual(s.game.board, []);
    assert.equal(s.game.players[s.you].cards.length, 2);
    assert.equal(!!s.game.legal, s.you === s.game.toAct);
    for (const [seat, p] of s.game.players.entries()) {
      if (seat === s.you) continue;
      assert.deepEqual(p.cards, []);
      const json = JSON.stringify(s);
      for (const c of views[seat].game.players[seat].cards) {
        assert.ok(!json.includes(JSON.stringify(c)), 'opponent card escaped in response');
      }
    }
  }
  await call(host, 'start', {}, true);
  const actor = dealt.game.toAct;
  const cmd = { action: 'call', rev: dealt.rev };
  await call((actor + 1) % 4, 'action', { ...cmd, seat: actor }, true);
  await call(actor, 'action', { ...cmd, rev: dealt.rev - 1 }, true);
  assert.equal((await state(actor)).rev, dealt.rev);
  const moved = (await call(actor, 'action', cmd)).state;
  assert.ok(moved.rev > dealt.rev);
  await call(actor, 'action', cmd, true);
  assert.equal((await state(actor)).rev, moved.rev);
});

test('Complete hand conserves chips, protects mucked cards, and allows another deal', async t => {
  const { host, state, call, act, fill } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  const dealer = s.game.dealer;
  const folded = s.game.toAct;
  const hidden = (await state(folded)).game.players[folded].cards;
  s = await act(s, 'fold');
  const stages = new Set();
  for (let step = 0; s.game.stage !== 'done' && step < 25; step++) {
    const next = await state(s.game.toAct);
    stages.add(next.game.stage);
    assert.deepEqual(next.game.players[folded].cards, []);
    assert.equal(next.game.players.reduce((n,p) => n + p.stack, 0) + next.game.pot, TOTAL);
    s = await act(next, next.game.legal.check ? 'check' : 'call');
  }
  assert.deepEqual([...stages], ['preflop', 'flop', 'turn', 'river']);
  assert.equal(s.game.stage, 'done');
  assert.equal(s.game.result.showdown, true);
  const observed = await state((folded + 1) % 4);
  assert.deepEqual(observed.game.players[folded].cards, []);
  for (const c of hidden) assert.ok(!JSON.stringify(observed).includes(JSON.stringify(c)));
  const shown = observed.game.players.flatMap(p => p.cards);
  assert.equal(new Set([...hidden, ...shown, ...observed.game.board]).size, 13);
  assert.equal(observed.game.players.reduce((n,p) => n + p.stack, 0), TOTAL);
  assert.equal(observed.seats.reduce((n,p) => n + p.stack, 0), TOTAL);

  const priorHand = s.hand;
  s = (await call(host, 'start')).state;
  assert.equal(s.hand, priorHand + 1);
  assert.notEqual(s.game.dealer, dealer);
  assert.deepEqual(s.game.board, []);
  for (let i = 0; i < 3; i++) s = await act(s, 'fold');
  assert.equal(s.game.stage, 'done');
  assert.equal(s.game.result.showdown, false);
  assert.equal(s.game.result.winners.length, 1);
  const winner = s.game.result.winners[0].seat;
  const other = await state((winner + 1) % 4);
  assert.deepEqual(other.game.players[winner].cards, []);
  assert.equal(other.seats.reduce((n,p) => n + p.stack, 0), TOTAL);
});

test('Invalid raises do not advance the turn; simultaneous actions apply only once', async t => {
  const { host, state, call, act, fill } = await table(t);
  await fill();
  const deal = (await call(host, 'start')).state;
  const actor = deal.game.toAct;
  const { game, rev } = await state(actor);
  const raise = { rev, action: 'raise', amount: game.legal.min };
  for (const amount of [game.legal.min - 1, game.legal.max + 1, 25.5, -10, null]) {
    await call(actor, 'action', { ...raise, amount }, true);
  }
  assert.equal((await state(actor)).rev, rev);
  const responses = await Promise.all([
    call(actor, 'action', raise, 'race'), call(actor, 'action', raise, 'race')
  ]);
  assert.equal(responses.filter(r => r.state).length, 1);
  assert.equal(responses.filter(r => r.error).length, 1);
  let s = await state(actor);
  assert.equal(s.game.currentBet, raise.amount);
  assert.equal(s.game.players[actor].bet, raise.amount);
  assert.notEqual(s.game.toAct, actor);
  for (let step = 0; step < 3; step++) s = await act(s, 'fold');
  assert.equal(s.game.stage, 'done');
  assert.equal(s.game.board.length, 0);
  assert.equal(s.game.result.showdown, false);
  assert.equal(s.game.result.winners.length, 1);
  assert.equal(s.game.result.winners[0].seat, actor);
  assert.equal(s.game.result.winners[0].amount, s.game.pot);
  assert.equal(s.seats.reduce((n,p) => n + p.stack, 0), TOTAL);
});

test('Leaving during a hand revokes the session and closes the seat for the match', async t => {
  const { code, post, host, state, call, act, fill } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  const departing = s.game.toAct;
  const hidden = (await state(departing)).game.players[departing].cards;
  const role = s.seats[departing].role;
  const waiting = call(departing, 'watch', { rev: s.rev }, true);
  await call(departing, 'leave');
  await waiting;
  await post('join', { code, role }, true);
  await call(departing, 'state', {}, true);
  const observer = (departing + 1) % 4;
  s = await state(observer);
  assert.ok(s.game.players[departing].folded);
  assert.equal(s.seats[departing], null);
  for (let step = 0; s.game.stage !== 'done' && step < 20; step++) {
    const next = await state(s.game.toAct);
    s = await act(next, next.game.legal.check ? 'check' : 'call');
  }
  assert.equal(s.game.stage, 'done');
  await post('join', { code, role }, true);
  await post('join', { code }, true);
  await post('roles', { code }, true);
  await call(observer, 'role', { role }, true);
  await call(departing, 'state', {}, true);
  const snapshot = await state(observer);
  assert.deepEqual(snapshot.game.players[departing].cards, []);
  for (const c of hidden) assert.ok(!JSON.stringify(snapshot).includes(JSON.stringify(c)));
  assert.equal(snapshot.seats.filter(Boolean).length, 3);
  const inPlay = (await call(snapshot.host, 'start')).state;
  assert.equal(inPlay.hand, 2);
  assert.equal(inPlay.game.players[departing], null);
  assert.equal(inPlay.game.players.filter(Boolean).length, 3);
});

test('No refill after a win and no takeover of the departing winner’s session', async t => {
  const { code, post, host, call, act, fill, state } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  for (let i = 0; i < 3; i++) s = await act(s, 'fold');
  const winner = s.game.result.winners[0].seat;
  const hidden = (await state(winner)).game.players[winner].cards;
  const observer = (winner + 1) % 4;
  const role = s.seats[winner].role;
  await call(winner, 'leave');
  await post('join', { code, role }, true);
  await call(winner, 'state', {}, true);
  const fresh = await state(observer);
  assert.equal(fresh.seats[winner], null);
  assert.deepEqual(fresh.game.players[winner].cards, []);
  for (const c of hidden) assert.ok(!JSON.stringify(fresh).includes(JSON.stringify(c)));
  const next = (await call(fresh.host, 'start')).state;
  for (const [i,p] of next.game.players.entries()) {
    if (i !== winner) assert.equal(p.stack + p.total, s.seats[i].stack);
  }
});

test('Lobby exposes taken roles only, serializes conflicting picks and locks roles at deal', async t => {
  const { code, post, host, call, join, state } = await table(t);
  assert.deepEqual(await post('roles', { code }), { taken: ['lan'] });
  await post('join', { code, role: 'lan' }, true);
  await post('join', { code, role: 'unknown' }, true);
  await call(host, 'role', { role: 'unknown' }, true);
  const guest = await join();
  assert.deepEqual(await post('roles', { code }), { taken: ['lan', 'tang'] });
  await call(host, 'role', { role: 'tang' }, true);
  const changed = (await call(guest, 'role', { role: 'zhang' })).state;
  assert.equal(changed.seats[guest].role, 'zhang');
  assert.equal(changed.seats[guest].name, ROLES.zhang.name);
  assert.equal(changed.seats[guest].stack, STACK);
  assert.deepEqual(await post('roles', { code }), { taken: ['lan', 'zhang'] });
  const choices = await Promise.all([host, guest].map(i => call(i, 'role', { role:'man' }, 'race')));
  assert.equal(choices.filter(x => x.error).length, 1);
  const updated = await state(host);
  const picked = updated.seats.filter(Boolean).map(p => p.role);
  assert.equal(new Set(picked).size, 2);
  assert.ok(picked.includes('man'));
  const free = IDS.find(id => !picked.includes(id));
  const started = (await call(host, 'start')).state;
  await post('roles', { code }, true);
  await post('join', { code, role: free }, true);
  await call(guest, 'role', { role: free }, true);
  const reconnect = await state(guest);
  assert.equal(reconnect.rev, started.rev);
  assert.equal(reconnect.you, guest);
  assert.equal(reconnect.seats[guest].role, updated.seats[guest].role);
  assert.equal(reconnect.game.players[guest].cards.length, 2);
  assert.deepEqual(reconnect.game.players[host].cards, []);
});

test('Before the deal a released role gets a new session; last player wins after others leave', async t => {
  const { code, post, host, call, join, state } = await table(t);
  const guest = await join('zhang');
  await call(guest, 'leave');
  assert.deepEqual(await post('roles', { code }), { taken: ['lan'] });
  const fresh = await post('join', { code, role: 'zhang' });
  assert.equal(fresh.state.you, guest);
  await call(guest, 'state', {}, true);
  const headsUp = (await call(host, 'start')).state;
  if (headsUp.game.toAct === host) {
    await call(host, 'action', { rev: headsUp.rev, action: 'call' });
  }
  await post('leave', { code, token: fresh.token });
  const settled = await state(host);
  assert.equal(settled.game.stage, 'done');
  assert.equal(settled.ended.winner, ROLES.lan.name);
  await call(host, 'start', {}, true);
  await post('join', { code }, true);
});

test('Zhang can interrupt another seat exactly once, and the answer resumes its remaining clock', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { host, call, act, fill, state } = await table(t);
  await fill();
  const start = (await call(host, 'start')).state;
  const before = await act(start, 'call');
  assert.equal(before.game.toAct, 0);
  assert.deepEqual(before.game.quizTargets.slice().sort(), [0, 1, 2]);
  for (const i of [0, 1, 2]) assert.deepEqual((await state(i)).game.quizTargets, []);
  const quiz = { action: 'quiz', amount: 1, rev: before.rev };
  await call(2, 'action', quiz, true);
  await call(3, 'action', { ...quiz, amount: 3 }, true);
  now += 4000;
  const remaining = before.deadline - now;
  const asked = (await call(3, 'action', quiz)).state;
  assert.equal(asked.game.pending.kind, 'quiz');
  assert.equal(asked.game.pending.owner, 3);
  assert.equal(asked.game.toAct, 1);
  assert.equal(asked.game.quizUsed, true);
  assert.deepEqual(asked.game.quizTargets, []);
  const answer = { action: 'answer', amount: 'A', rev: asked.rev };
  await call(0, 'action', answer, true);
  await call(1, 'action', { ...answer, amount: 'D' }, true);
  await call(1, 'action', { action: 'fold', rev: asked.rev }, true);
  now += 6000;
  const resumed = (await call(1, 'action', answer)).state;
  assert.equal(resumed.game.pending, null);
  assert.equal(resumed.game.toAct, before.game.toAct);
  assert.equal(resumed.deadline - now, remaining);
  assert.equal(resumed.game.pot, before.game.pot);
  assert.equal(resumed.seats[1].stack, before.seats[1].stack - 50);
  assert.equal(resumed.seats[3].stack, before.seats[3].stack + 50);
  assert.equal(resumed.game.events.at(-1).kind, 'wrong');
  await call(1, 'action', answer, true);
  await call(3, 'action', { ...quiz, rev: resumed.rev }, true);
  assert.equal((await state(3)).rev, resumed.rev);
});

test('A quiz during a card sale preserves the buyer prompt; C costs nothing and B transfers 50', async t => {
  const { host, call, act, fill } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  s = await act(s, 'call');
  s = await act(s, 'offer');
  assert.equal(s.game.pending.kind, 'buy');
  const before = s;
  s = (await call(3, 'action', { action: 'quiz', amount: 2, rev: s.rev })).state;
  s = await act(s, 'answer', 'C');
  assert.equal(s.game.events.at(-1).kind, 'right');
  assert.deepEqual(s.game.pending, before.game.pending);
  assert.equal(s.game.toAct, before.game.toAct);
  assert.deepEqual(s.seats, before.seats);
  while (s.game.pending?.kind === 'buy') s = await act(s, 'pass');
  for (let i = 0; i < 3; i++) s = await act(s, 'fold');
  assert.equal(s.game.stage, 'done');
  s = (await call(host, 'start')).state;
  assert.equal(s.game.quizUsed, false);
  const stacks = s.seats.map(p => p.stack);
  s = (await call(3, 'action', { action: 'quiz', amount: 0, rev: s.rev })).state;
  s = await act(s, 'answer', 'B');
  assert.equal(s.game.events.at(-1).kind, 'wrong');
  assert.equal(s.seats[0].stack, stacks[0] - 50);
  assert.equal(s.seats[3].stack, stacks[3] + 50);
});

test('Two losing deals force Tang to shove at the first opportunity with no withdrawal on a call', async t => {
  const { host, call, act, fill, state } = await table(t);
  await fill();
  for (let hand = 1; hand <= 2; hand++) {
    let s = (await call(host, 'start')).state;
    assert.equal(s.game.dry, hand - 1);
    assert.equal(s.game.rush, false);
    for (let i = 0; i < 3; i++) s = await act(s, 'fold');
    assert.equal(s.game.stage, 'done');
    assert.ok(s.game.result.winners.every(w => w.seat !== 1));
    assert.equal(s.game.dry, hand);
    assert.equal((await state(1)).game.dry, hand);
  }
  // With the button at seat 2, seat 1 opens preflop; the server must already have acted.
  let s = (await call(host, 'start')).state;
  assert.equal(s.game.rush, true);
  assert.equal(s.game.players[1].allIn, true);
  assert.equal(s.game.players[1].stack, 0);
  assert.equal(s.game.toAct, 2);
  assert.deepEqual(s.game.events.filter(e => e.seat === 1).map(e => e.kind), ['rush', 'allin']);
  s = await act(s, 'call');
  assert.equal(s.game.pending, null);
  await call(1, 'action', { action: 'withdraw', rev: s.rev }, true);
  s = await act(s, 'fold');
  s = await act(s, 'fold');
  assert.equal(s.game.stage, 'done');
  assert.equal(s.game.dry, 0);
  assert.equal(s.seats.reduce((sum, p) => sum + p.stack, 0), TOTAL);
});

test('MAN keeps both hole cards unchanged and private after repeated opponent raises', async t => {
  const { host, call, act, fill, state, players } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  for (const a of ['call', 'call', 'call', 'check']) s = await act(s, a);
  assert.equal(s.game.pot, 40);
  const prior = await Promise.all(players.map((_, i) => state(i)));
  s = await act(s, 'raise', 13);
  s = await act(s, 'call');
  assert.equal(s.game.pot, 66);
  s = await act(s, 'raise', 35); // +22, exactly one third of 66.
  const after = await Promise.all(players.map((_, i) => state(i)));
  const cards = after.map((v, i) => v.game.players[i].cards);
  const before = prior.map((v, i) => v.game.players[i].cards);
  assert.equal(new Set([...cards.flat(), ...s.game.board]).size, 11);
  assert.deepEqual(cards, before);
  for (const i of [0, 1, 3]) {
    assert.deepEqual(cards[i], before[i]);
    assert.deepEqual(after[i].game.players[2].cards, []);
    for (const c of cards[2]) assert.ok(!JSON.stringify(after[i]).includes(JSON.stringify(c)));
  }
  s = await act(s, 'raise', 75); // +40, another qualifying raise.
  assert.equal(s.game.events.filter(e => e.kind === 'doubt').length, 0);
  assert.deepEqual((await state(2)).game.players[2].cards, cards[2]);
});

test('Stargaze HTTP: private peek, off-turn clock preserved, recharge on hand eleven', async t=>{
 const {host,call,act,fill,state}=await table(t);
 await fill();
 let s=(await call(host,'start')).state;
 const man=2;
 assert.equal(s.hand,1);
 assert.equal((await state(man)).game.stargaze.canUse,true);
 const originalClock=s.deadline,originalTurn=s.game.toAct;
 await call(1,'action',{rev:s.rev,action:'stargaze'},true);
 let mine=(await call(man,'action',{rev:s.rev,action:'stargaze'})).state;
 const predicted=mine.game.stargaze.card;
 assert.ok(predicted);
 assert.equal(mine.deadline,originalClock);
 assert.equal(mine.game.toAct,originalTurn);
 await call(man,'action',{rev:mine.rev,action:'stargaze'},true);
 for(const i of [0,1,3]){
  const v=(await state(i)).game;
  assert.equal(v.stargaze,null);
  assert.ok(!JSON.stringify(v).includes('"'+predicted+'"'));
 }
 s=mine;
 // Call/check through the initial hand to verify the public river.
 while(s.game.stage!=='done'){
  const g=s.game;
  s=await act(s,g.players[g.toAct].bet===g.currentBet?'check':'call');
 }
 assert.equal(s.game.board[4],predicted);
 for(let n=2;n<=11;n++){
  s=(await call(host,'start')).state;
  mine=await state(man);
  assert.equal(mine.game.stargaze.readyIn,11-n);
  assert.equal(mine.game.stargaze.canUse,n===11);
  assert.equal(mine.game.stargaze.card,null);
  if(n===11){
   mine=(await call(man,'action',{rev:mine.rev,action:'stargaze'})).state;
   assert.equal(mine.game.stargaze.readyIn,10);
   break;
  }
  // All hands count, even if everybody folds early.
  while(s.game.stage!=='done'){
   const g=s.game;
   s=await act(s,g.pending?.kind==='withdraw'?'keep':g.pending?.kind==='dividend'?'pass':'fold');
  }
 }
});
