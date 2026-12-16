'use strict';

// Exercise the same HTTP API as four independent browsers, using only loopback.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createServer } = require('./server');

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
  const creator = await post('create', { name: '青松', stack: 1000, blind: 5 });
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
  const join = async name => register(await post('join', { code, name }));
  const fill = async () => {
    for (const name of ['云杉', '春山', '清风']) await join(name);
  };
  return { post, code, players, host, state, call, act, join, fill };
}

test('Private table holds four seats and transfers host duties on exit', async t => {
  const { post, code, players, host, state, call, join } = await table(t);
  await call(host, 'start', {}, true);
  const guest = await join('云杉');
  await call(guest, 'start', {}, true);
  await join('春山');
  await join('清风');
  await post('join', { code, name: '迟到者' }, true);
  const full = await state(guest);
  assert.equal(full.seats.filter(Boolean).length, 4);
  assert.equal(full.host, host);
  assert.equal(full.you, guest);
  assert.equal(full.game, null);
  assert.ok(full.seats.every(p => p.online && p.stack === 1000));
  for (const p of players) assert.ok(!JSON.stringify(full).includes(p.token));
  const fake = { code, token: 'invalid-session' };
  for (const path of ['state', 'watch', 'start', 'action', 'leave']) {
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
    assert.equal(next.game.players.reduce((n,p) => n + p.stack, 0) + next.game.pot, 4000);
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
  assert.equal(observed.game.players.reduce((n,p) => n + p.stack, 0), 4000);
  assert.equal(observed.seats.reduce((n,p) => n + p.stack, 0), 4000);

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
  assert.equal(other.seats.reduce((n,p) => n + p.stack, 0), 4000);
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
  for (let step = 0; step < 4; step++) {
    s = await act(s, 'allin');
  }
  assert.equal(s.game.stage, 'done');
  assert.equal(s.game.board.length, 5);
  assert.equal(s.game.result.winners.reduce((n,w) => n + w.amount, 0), 4000);
  assert.equal(s.seats.reduce((n,p) => n + p.stack, 0), 4000);
});

test('Replacement occupant cannot inherit cards, private hand rank, or an old session', async t => {
  const { code, post, host, state, call, act, fill } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  const departing = s.game.toAct;
  const hidden = (await state(departing)).game.players[departing].cards;
  const waiting = call(departing, 'watch', { rev: s.rev }, true);
  await call(departing, 'leave');
  await waiting;
  await post('join', { code, name: '候补' }, true);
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
  const fresh = await post('join', { code, name: '候补' });
  assert.equal(fresh.state.you, departing);
  assert.equal(fresh.state.seats[departing].stack, 1000);
  assert.equal(fresh.state.seats.reduce((n,p) => n + p.stack, 0), 4000);
  for (const snapshot of [fresh.state, (await post('state', { code, token: fresh.token })).state]) {
    assert.equal(snapshot.game.handName, '');
    assert.deepEqual(snapshot.game.players[departing].cards, []);
    for (const c of hidden) assert.ok(!JSON.stringify(snapshot).includes(JSON.stringify(c)));
  }
  await call(departing, 'state', {}, true);
});

test('Leaving after an uncontested win does not reveal unshown cards to the new seat', async t => {
  const { code, post, host, call, act, fill, state } = await table(t);
  await fill();
  let s = (await call(host, 'start')).state;
  for (let i = 0; i < 3; i++) s = await act(s, 'fold');
  const winner = s.game.result.winners[0].seat;
  const hidden = (await state(winner)).game.players[winner].cards;
  await call(winner, 'leave');
  const fresh = await post('join', { code, name: '候补' });
  assert.equal(fresh.state.you, winner);
  for (const p of fresh.state.game.players) assert.deepEqual(p.cards, []);
  for (const c of hidden) assert.ok(!JSON.stringify(fresh.state).includes(JSON.stringify(c)));
  await call(winner, 'state', {}, true);
});
