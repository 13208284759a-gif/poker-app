'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, act, legal, view, evaluate } = require('./engine');

const make = (stacks, prev = -1, sb = 5) => start(
  Array.from({ length: 4 }, (_, i) => stacks[i] ? { name: 'P' + i, stack: stacks[i] } : null), prev, sb);
const rank = cards => evaluate(cards.split(' '));
const move = (g, action, amount) => act(g, g.toAct, action, amount);
const passive = g => move(g, legal(g, g.toAct).check ? 'check' : 'call');
const stacks = g => g.players.map(p => p && p.stack);
function invalid(g, ...args) {
  const before = structuredClone(g);
  assert.throws(() => act(g, ...args));
  assert.deepEqual(g, before);
}

// Replace only private server state for deterministic showdown tests.
function rig(g, hands, board) {
  hands.forEach((c, i) => { if (c) g.players[i].cards = c.split(' '); });
  const [a, b, c, d, e] = board.split(' ');
  g.deck = ['5c', a, b, c, '6c', d, '8c', e].reverse();
  const all = [...g.deck, ...g.players.flatMap(p => p?.cards || [])];
  assert.equal(new Set(all).size, all.length);
}

test('hand hierarchy, wheel, board ties and correct kickers', () => {
  const inOrder = [
    'Ac 2d Js 4c 7h', 'Ac Ad Js 4c 7h', 'Ac Ad Jc Jd 7h', 'Ac Ad As 5d 7h',
    'Ac 2d 3s 4c 5h', 'Ac 2c Jc 4c 7c', 'Ac Ad Ah Jc Jh', 'Ac Ad As Ah Jh',
    'Ac 2c 3c 4c 5c', 'Th Jh Qh Kh Ah'
  ].map(rank);
  assert.deepEqual(inOrder.map(r => r.name),
    ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '皇家同花顺']);
  for (let i = 1; i < inOrder.length; i++) assert.ok(inOrder[i].score > inOrder[i - 1].score);
  assert.ok(rank('2c 3s 4d 5h 6c').score > rank('Ac 2s 3d 4h 5c').score);
  assert.equal(rank('Ac Ad As Kc Kd Ks Qc').score, rank('Ac Ad As Kc Kd').score);
  assert.equal(rank('Qh Qd Js Jh 3s 3c Kh').score, rank('Qh Qd Js Jh Kh').score);
  assert.equal(rank('Ac Kc Qc 9c 8c 7c 4c').score, rank('Ac Kc Qc 9c 8c').score);
  assert.ok(rank('Ac As Kd Qs 5d 4s 2d').score > rank('Ac As Kd Qs 4d 3s 2d').score);
  assert.equal(rank('As 2s 3s 4s 5s 6s 7s').score, rank('3s 4s 5s 6s 7s').score);
  assert.equal(rank('Ac 2c 3c 4c 7c 5d 6h').name, '同花');
  assert.equal(rank('Qd Ks Ac 2h 3c').name, '高牌');
  for (const cards of ['Ac 2c', 'Ac Ac 2c 6d 8s', '1d Js Th 2c 4s']) assert.throws(() => rank(cards));
});

test('unpredictably shuffled complete deck, four seats, full big blind option and postflop order', () => {
  const g = make([100, 100, 100, 100]);
  assert.deepEqual([g.dealer, g.sb, g.bb, g.toAct, g.pot], [0, 1, 2, 3, 15]);
  assert.equal(new Set([...g.deck, ...g.players.flatMap(p => p.cards)]).size, 52);
  for (const seat of [3, 0, 1]) { assert.equal(g.toAct, seat); move(g, 'call'); }
  assert.equal(g.toAct, 2);
  assert.deepEqual(legal(g, 2), { check: true, call: 0, min: 20, max: 100, raise: true, allin: true });
  move(g, 'raise', 30);
  assert.equal(legal(g, 3).min, 50);
  for (const seat of [3, 0, 1]) { assert.equal(g.toAct, seat); move(g, 'call'); }
  for (const [stage, length] of [['flop', 3], ['turn', 4], ['river', 5]]) {
    assert.equal(g.stage, stage);
    assert.equal(g.board.length, length);
    assert.equal(g.pot, 120);
    assert.equal(legal(g, 1).min, 10);
    assert.ok(view(g, 1).handName);
    for (const seat of [1, 2, 3, 0]) { assert.equal(g.toAct, seat); move(g, 'check'); }
  }
  assert.equal(g.stage, 'done');
  assert.equal(g.toAct, -1);
  assert.equal(g.deck.length, 36);
  assert.ok(g.result.showdown);
  assert.equal(g.result.pots.length, 1);
  assert.equal(stacks(g).reduce((a, b) => a + b), 400);
  invalid(g, -1, 'check');
});

test('heads up button posts SB, acts first preflop, then last; skipped seats and rotation', () => {
  const g = make([0, 100, 0, 100], 1);
  assert.deepEqual([g.dealer, g.sb, g.bb, g.toAct], [3, 3, 1, 3]);
  assert.equal(legal(g, 3).call, 5);
  move(g, 'call'); move(g, 'check');
  assert.deepEqual([g.stage, g.toAct], ['flop', 1]);
  move(g, 'check'); move(g, 'raise', 15);
  assert.equal(legal(g, 1).min, 30);
  move(g, 'fold');
  assert.deepEqual(stacks(g), [null, 90, null, 110]);
  assert.equal(g.pot, 20);
  assert.equal(g.result.showdown, false);
  assert.equal(g.board.length, 3);
  assert.equal(start(g.players, g.dealer, 5).dealer, 1);
});

test('rejected commands cannot change state, consume cards or advance turns', () => {
  const g = make([100, 100, 100, 100]);
  for (const args of [[1, 'fold'], [3, 'check'], ['3', 'fold'], [3, 'bogus']]) invalid(g, ...args);
  for (const n of ['20', 19, 20.1, 101, NaN, Infinity, null, -1, undefined]) invalid(g, 3, 'raise', n);
  move(g, 'call'); move(g, 'call'); move(g, 'call');
  invalid(g, 2, 'call');
  assert.equal(legal(g, 1), null);
  assert.throws(() => make([5]));
  assert.throws(() => make([5, 5], -1, 0));
});

test('before showdown no other hole cards or undealt cards are visible; folds stay private', () => {
  const g = make([100, 100, 100, 100]);
  const snap = view(g, 3);
  assert.equal('deck' in snap, false);
  assert.deepEqual(snap.players.map(p => p.cards.length), [0, 0, 0, 2]);
  assert.ok(snap.legal);
  assert.equal(view(g, 0).legal, null);
  assert.deepEqual(view(g, null).players.map(p => p.cards.length), [0, 0, 0, 0]);
  snap.players[3].cards.pop(); snap.log.length = 0;
  assert.equal(g.players[3].cards.length, 2);
  assert.equal(g.log.length, 2);
  move(g, 'fold'); move(g, 'allin'); move(g, 'call'); move(g, 'fold');
  assert.deepEqual(view(g, 0).players.map(p => p.cards.length), [2, 2, 0, 0]);
  assert.deepEqual(view(g, 2).players.map(p => p.cards.length), [2, 2, 2, 0]);
  const h = make([100, 100]);
  move(h, 'fold');
  assert.deepEqual(view(h, 0).players[1].cards, []);
  assert.equal(h.result.showdown, false);
});

test('one short shove does not reopen, but cumulative short shoves can', () => {
  const g = make([40, 100, 100, 100]);
  move(g, 'raise', 30);
  assert.equal(legal(g, 0).min, 40);
  move(g, 'allin');
  assert.equal(legal(g, 1).min, 60);
  move(g, 'call'); move(g, 'fold');
  assert.equal(g.toAct, 3);
  assert.deepEqual(legal(g, 3), { check: false, call: 10, min: 60, max: 100, raise: false, allin: false });
  invalid(g, 3, 'allin');
  invalid(g, 3, 'raise', 80);
  move(g, 'call');
  assert.equal(g.stage, 'flop');

  const h = make([40, 50, 100, 100]);
  move(h, 'raise', 30); move(h, 'allin'); move(h, 'allin'); move(h, 'call');
  assert.equal(h.toAct, 3);
  assert.equal(legal(h, 3).raise, true);
  assert.equal(legal(h, 3).min, 70);
});

test('short blind still requires full bring-in when two stacks can bet, no dry side pot otherwise', () => {
  const g = make([100, 100, 3]);
  assert.equal(legal(g, 0).call, 10);
  move(g, 'fold');
  assert.equal(g.stage, 'done');
  assert.equal(g.pot, 6);
  assert.equal(g.board.length, 5);
  const h = make([100, 7]);
  assert.deepEqual(legal(h, 0), { check: false, call: 2, min: 17, max: 100, allin: false, raise: false });
  invalid(h, 0, 'allin');
  move(h, 'call');
  assert.equal(h.pot, 14);
  assert.equal(h.board.length, 5);
  const j = make([3, 100]);
  assert.equal(j.stage, 'done');
  assert.equal(j.pot, 6);
  assert.equal(j.board.length, 5);
});

test('four all-ins resolve main pot, two side pots and an uncalled overage', () => {
  const g = make([20, 50, 75, 120]);
  rig(g, ['As Ah', 'Ks Kh', 'Qs Qh', 'Js Jh'], '2s 4d 7c 9h Td');
  move(g, 'allin'); move(g, 'call'); move(g, 'allin'); move(g, 'call');
  assert.equal(g.pot, 220);
  assert.deepEqual(g.result.pots, [
    { amount: 80, winners: [0] }, { amount: 90, winners: [1] }, { amount: 50, winners: [2] }
  ]);
  assert.deepEqual(stacks(g), [80, 90, 50, 45]);
  assert.deepEqual(g.result.winners.map(w => w.hand), ['一对', '一对', '一对']);
});

test('folded money stays in pot, tied board awards odd chip clockwise from dealer', () => {
  const g = make([100, 100, 100, 100]);
  rig(g, ['2s 2h', '3s 3h', '4s 4h', '5s 5h'], 'Ad Kd Qd Jd Td');
  move(g, 'fold'); move(g, 'call'); move(g, 'fold'); move(g, 'check');
  while (g.toAct !== -1) passive(g);
  assert.deepEqual(g.result.pots, [{ amount: 25, winners: [2, 0] }]);
  assert.deepEqual(stacks(g), [102, 95, 103, 100]);
  assert.equal(g.result.winners[0].hand, '皇家同花顺');
});

test('stack conservation, progress and legal actions across randomized small and unequal stacks', () => {
  let x = 927153;
  const roll = n => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor(x * n / 4294967296);
  };
  for (let i = 0; i < 2000; i++) {
    const before = [1 + roll(150), 1 + roll(150), roll(150), roll(150)];
    const total = before.reduce((a, b) => a + b);
    const g = make(before, roll(4), 1 + roll(20));
    let turns = 0;
    while (g.toAct !== -1) {
      assert.ok(++turns < 100);
      const l = legal(g, g.toAct);
      const actions = [l.check ? 'check' : 'call', 'fold'];
      if (l.allin) actions.push('allin');
      if (l.raise) actions.push('raise');
      move(g, actions[roll(actions.length)], l.min + roll(l.max - l.min + 1));
      assert.ok(g.players.every(p => !p || p.stack >= 0));
      const held = stacks(g).reduce((a, b) => a + (b || 0), 0);
      assert.equal(held + (g.result ? 0 : g.pot), total);
    }
    assert.equal(g.pot, g.result.winners.reduce((a, w) => a + w.amount, 0));
    assert.equal(g.pot, g.result.pots.reduce((a, p) => a + p.amount, 0));
    assert.ok(g.result.winners.every(w => !g.players[w.seat].folded));
    assert.equal(g.stage, 'done');
    if (g.result.showdown) assert.equal(g.board.length, 5);
  }
});
