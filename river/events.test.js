'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { start, act, view } = require('./engine');

const table = (roles = [], stacks = [5000, 5000, 5000, 5000]) => start(
  stacks.map((stack, seat) => stack && { name: 'player_' + seat, stack, role: roles[seat] }));
const move = (g, action, amount) => act(g, g.toAct, action, amount);
const events = (g, seat = -1) => view(g, seat).events;
const last = g => events(g).at(-1);

test('public bets distinguish the raise increment, chips paid, and street total before bets reset', () => {
  const g = table();
  assert.deepEqual(events(g), [
    { id: 1, seat: 1, stage: 'preflop', kind: 'sb', amount: 5, to: 5 },
    { id: 2, seat: 2, stage: 'preflop', kind: 'bb', amount: 10, to: 10 }
  ]);
  assert.equal(last(table([], [100, 100, 3, 100])).amount, 3);
  move(g, 'raise', 60);
  move(g, 'fold');
  move(g, 'call');
  move(g, 'call');
  assert.equal(g.stage, 'flop');
  assert.deepEqual(events(g).slice(2), [
    { id: 3, seat: 3, stage: 'preflop', kind: 'raise', amount: 50, to: 60 },
    { id: 4, seat: 0, stage: 'preflop', kind: 'fold', amount: 0, to: 0 },
    { id: 5, seat: 1, stage: 'preflop', kind: 'call', amount: 55, to: 60 },
    { id: 6, seat: 2, stage: 'preflop', kind: 'call', amount: 50, to: 60 }
  ]);
  move(g, 'check');
  move(g, 'raise', 25);
  assert.deepEqual(events(g).slice(-2), [
    { id: 7, seat: 1, stage: 'flop', kind: 'check', amount: 0, to: 0 },
    { id: 8, seat: 2, stage: 'flop', kind: 'bet', amount: 25, to: 25 }
  ]);
});

test('all-in calls and raises count only newly paid chips, including instant runout', () => {
  for (const shove of ['raise', 'allin']) {
    const g = table([], [100, 90, 0, 0]);
    move(g, shove, 100);
    move(g, 'call');
    assert.equal(g.stage, 'done');
    assert.deepEqual(events(g).slice(-2), [
      { id: 3, seat: 0, stage: 'preflop', kind: 'allin', amount: 95, to: 100, isCall: false },
      { id: 4, seat: 1, stage: 'preflop', kind: 'allin', amount: 80, to: 90, isCall: true }
    ]);
  }
});

test('public sale events are identical for both card choices, buyers and non-buyers', () => {
  const g = table([null, null, null, 'lan']);
  move(g, 'offer');
  move(g, 'buy');
  move(g, 'pass');
  move(g, 'buy');
  assert.throws(() => move(g, 'reveal', 'private'));
  const other = structuredClone(g);
  move(g, 'reveal', 0);
  move(other, 'reveal', 1);
  assert.notEqual(view(g, 0).peek, view(other, 0).peek);
  assert.equal(view(g, 1).peek, null);
  assert.deepEqual(events(g).slice(2), [
    { id: 3, seat: 3, stage: 'preflop', kind: 'offer', amount: 0, to: 0 },
    { id: 4, seat: 0, stage: 'preflop', kind: 'buy', amount: 50, to: 0 },
    { id: 5, seat: 1, stage: 'preflop', kind: 'pass', amount: 0, to: 0 },
    { id: 6, seat: 2, stage: 'preflop', kind: 'buy', amount: 50, to: 0 },
    { id: 7, seat: 3, stage: 'preflop', kind: 'reveal', amount: 2, to: 0 }
  ]);
  for (let i = 0; i < 4; i++) assert.deepEqual(events(g), events(other, i));
});

test('withdrawal and refund, off-turn claim and trust are recorded once on the original street', () => {
  const g = table(['tang', 'man', 'zhang', 'lan']);
  move(g, 'call');
  move(g, 'allin');
  assert.deepEqual(last(g), { id: 4, seat: 0, stage: 'preflop', kind: 'allin', amount: 5000, to: 5000, isCall: false });
  move(g, 'call');
  const kept = structuredClone(g);
  move(kept, 'keep');
  assert.deepEqual(last(kept), { id: 6, seat: 0, stage: 'preflop', kind: 'keep', amount: 0, to: 0 });
  move(g, 'withdraw');
  assert.deepEqual(events(g).slice(-2), [
    { id: 6, seat: 0, stage: 'preflop', kind: 'withdraw', amount: 5000, to: 0 },
    { id: 7, seat: 1, stage: 'preflop', kind: 'refund', amount: 4995, to: 0 }
  ]);
  move(g, 'call');
  move(g, 'check');
  assert.equal(g.toAct, 1);
  act(g, 2, 'claim');
  assert.throws(() => act(g, 2, 'claim'));
  move(g, 'allin');
  assert.equal(g.stage, 'done');
  assert.deepEqual(events(g).slice(-3), [
    { id: 10, seat: 2, stage: 'flop', kind: 'claim', amount: 1, to: 0 },
    { id: 11, seat: 1, stage: 'flop', kind: 'allin', amount: 4990, to: 4990, isCall: false },
    { id: 12, seat: 1, stage: 'flop', kind: 'trust', amount: 0, to: 0 }
  ]);
});

test('public snapshots are isolated, bounded to 24 and use consecutive IDs per hand', () => {
  const g = table();
  for (let i = 0; i < 30; i++) move(g, 'raise', g.currentBet + 10);
  const snapshot = events(g);
  assert.deepEqual(snapshot.map(e => e.id), Array.from({ length: 24 }, (_, i) => i + 9));
  snapshot.at(-1).amount = -1;
  snapshot.pop();
  assert.throws(() => move(g, 'raise', 'rejected'));
  assert.equal(events(g).length, 24);
  assert.equal(last(g).amount, 10);
  assert.equal(last(g).id, 32);
  move(g, 'call');
  assert.equal(last(g).id, 33);
  assert.deepEqual(events(start(g.players, g.dealer)).map(e => e.id), [1, 2]);
});
