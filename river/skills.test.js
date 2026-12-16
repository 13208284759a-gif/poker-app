'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { start, act, legal, view, fallback, claimAmount, canOffer } = require('./engine');

const names = { lan: '兰宝', tang: '小唐', man: 'MAN', zhang: '张工' };
function table(roles, stacks = [5000, 5000, 5000, 5000], trustUsed = false, sb = 5, dry = 0) {
  return start(Array.from({ length: 4 }, (_, i) => stacks[i] ? {
    name: names[roles[i]] || '玩家' + i, role: roles[i], stack: stacks[i]
  } : null), -1, sb, trustUsed, dry);
}
const play = (g, cmd, amount) => act(g, g.toAct, cmd, amount);
const stacks = g => g.players.map(p => p?.stack || 0);
const playFlop = g => {
  for (const a of ['call', 'call', 'call', 'check']) play(g, a);
  assert.equal(g.stage, 'flop');
};
function conserved(g, total) {
  assert.ok(g.pot >= 0);
  assert.ok(g.players.every(p => !p || (p.stack >= 0 && p.bet >= 0 && p.total >= p.bet)));
  assert.equal(stacks(g).reduce((x, y) => x + y) + (g.result ? 0 : g.pot), total);
  assert.equal(g.players.reduce((s, p) => s + (p?.total || 0), 0) - g.fee, g.pot);
  if (g.result) {
    assert.equal(g.result.winners.reduce((s, w) => s + w.amount, 0), g.pot);
    assert.equal(g.result.pots.reduce((s, p) => s + p.amount, 0), g.pot);
    assert.ok(g.result.winners.every(w => !g.players[w.seat].folded));
  }
}
function reject(g, seat, cmd, amount) {
  const before = structuredClone(g);
  assert.throws(() => act(g, seat, cmd, amount));
  assert.deepEqual(g, before);
}
function pending(g, seat, kind) {
  assert.equal(g.toAct, seat);
  assert.equal(g.pending?.kind, kind);
  assert.equal(legal(g, seat), null);
  assert.equal(view(g, seat).pending.kind, kind);
}
function texts(value) {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : [];
}

test('Lan runs a private one-card sale, then resumes the same betting turn', () => {
  const g = table(['tang', 'man', 'zhang', 'lan']);
  assert.equal(view(g, 3).canOffer, true);
  reject(g, 0, 'offer');
  play(g, 'offer');
  pending(g, 0, 'buy');
  assert.deepEqual(fallback(g), ['pass']);
  reject(g, 1, 'buy'); reject(g, 0, 'call');
  play(g, 'buy'); pending(g, 1, 'buy'); play(g, 'pass'); pending(g, 2, 'buy'); play(g, 'buy');
  pending(g, 3, 'reveal');
  assert.equal(view(g, 0).peek, null);
  assert.deepEqual(stacks(g), [4950, 4995, 4940, 5100]);
  assert.equal(g.pot, 15);
  for (const a of [-1, 2, '1', 0.5, undefined]) reject(g, 3, 'reveal', a);
  reject(g, 0, 'reveal', 0);
  play(g, 'reveal', 1);
  assert.equal(g.toAct, 3);
  assert.equal(g.pending, null);
  assert.equal(legal(g, 3).call, 10);
  assert.equal(legal(g, 3).max, 5100);
  for (const i of [0, 1, 2, -1]) {
    const snap = view(g, i);
    const paid = i === 0 || i === 2;
    assert.equal(snap.peek, paid ? g.players[3].cards[1] : null);
    assert.deepEqual(snap.players[3].cards, []);
    assert.ok(!('sale' in snap || 'peeks' in snap || 'deck' in snap));
    for (const card of g.players[3].cards) {
      if (card !== snap.peek) assert.ok(!texts(snap).some(s => s.includes(card)));
    }
  }
  assert.equal(view(g, 3).canOffer, false);
  reject(g, 3, 'offer');
  play(g, 'call'); play(g, 'raise', 25); play(g, 'call'); play(g, 'call');
  assert.equal(view(g, 3).canOffer, true);
  play(g, 'offer');
  for (let n = 0; n < 3; n++) play(g, 'pass');
  assert.equal(g.pending, null);
  assert.equal(g.toAct, 3);
  reject(g, 3, 'reveal', 0);
  play(g, 'call');
  assert.equal(g.stage, 'flop');
  assert.equal(view(g, 0).peek, g.players[3].cards[1]);
  conserved(g, 20000);
});

test('Lan can skip the skill, and buyers with less than 50 are skipped', () => {
  const g = table([null, null, null, 'lan'], [49, 54, 60, 500]);
  play(g, 'offer');
  pending(g, 2, 'buy');
  play(g, 'buy');
  pending(g, 3, 'reveal');
  const [cmd, amount] = fallback(g);
  assert.equal(cmd, 'reveal'); assert.ok([0, 1].includes(amount));
  play(g, cmd, amount);
  assert.equal(view(g, 2).peek, g.players[3].cards[amount]);
  assert.deepEqual(stacks(g), [49, 49, 0, 550]);
  play(g, 'call'); play(g, 'call'); play(g, 'call');
  assert.equal(g.stage, 'flop');
  conserved(g, 663);
  const h = table([null, null, null, 'lan']);
  playFlop(h);
  assert.deepEqual(stacks(h), [4990, 4990, 4990, 4990]);
  assert.equal(h.pending, null);
});

test('Tang can withdraw the entire hand including earlier streets, caller gets an action again', () => {
  const g = table([null, 'tang', null, null], [500, 200, 500, 500]);
  playFlop(g);
  play(g, 'allin');
  assert.equal(g.pending, null);
  play(g, 'call');
  pending(g, 1, 'withdraw');
  assert.equal(g.pending.refund, 200);
  assert.deepEqual(fallback(g), ['keep']);
  reject(g, 2, 'withdraw'); reject(g, 1, 'check');
  play(g, 'withdraw');
  assert.equal(g.players[1].folded, true);
  assert.equal(g.players[1].total, 0);
  assert.equal(g.pot, 30);
  assert.equal(g.currentBet, 0);
  assert.equal(g.toAct, 2);
  assert.equal(legal(g, 2).check, true);
  assert.deepEqual(stacks(g), [490, 200, 490, 490]);
  reject(g, 1, 'withdraw');
  while (!g.result) play(g, 'check');
  assert.deepEqual(view(g, 2).players[1].cards, []);
  conserved(g, 1700);
});

test('Tang can keep a shove once, a raise by itself never counts as a call', () => {
  const g = table([null, null, null, 'tang'], [500, 500, 500, 100]);
  play(g, 'raise', 100);
  play(g, 'call'); pending(g, 3, 'withdraw');
  play(g, 'keep'); assert.equal(g.toAct, 1);
  play(g, 'call'); assert.equal(g.pending, null);
  play(g, 'call'); assert.equal(g.stage, 'flop');
  assert.equal(g.pot, 400);
  conserved(g, 1600);
  const h = table([null, null, null, 'tang'], [500, 500, 500, 100]);
  play(h, 'allin'); play(h, 'raise', 200);
  assert.equal(h.pending, null);
  play(h, 'fold'); play(h, 'fold');
  assert.equal(h.stage, 'done');
  assert.equal(h.result.showdown, true);
  conserved(h, 1600);
});

test('MAN wins by trust once per match for explicit shove or max raise, not an ordinary raise', () => {
  for (const cmd of ['allin', 'raise']) {
    const roles = ['lan', 'tang', 'zhang', 'man'];
    const g = table(roles);
    play(g, cmd, 5000);
    assert.equal(g.stage, 'done');
    assert.equal(g.result.showdown, false);
    assert.equal(g.trustUsed, true);
    assert.deepEqual(g.result.winners.map(w => w.seat), [3]);
    assert.equal(g.players[3].stack, 5015);
    for (const p of g.players.slice(0, 3)) {
      assert.ok(p.folded);
      assert.ok(g.log.some(s => s.includes(p.name) && s.includes('信任！')));
      assert.deepEqual(view(g, p.seat).players[3].cards, []);
    }
    conserved(g, 20000);
    const next = table(roles, stacks(g), g.trustUsed);
    play(next, 'allin');
    assert.equal(next.stage, 'preflop');
    assert.equal(next.toAct, 0);
    assert.ok(!next.players[0].folded);
    conserved(next, 20000);
  }
  const h = table([null, null, null, 'man']);
  play(h, 'raise', 4999); assert.equal(h.trustUsed, false);
});

test('MAN chooses between a regular all-in call and explicit all-in trust', () => {
  for (const cmd of ['call', 'allin']) {
    const g = table(['man', null, null, null], [100, 500, 500, 100]);
    play(g, 'allin'); play(g, cmd);
    assert.equal(g.trustUsed, cmd === 'allin');
    assert.equal(g.stage, cmd === 'allin' ? 'done' : 'preflop');
    conserved(g, 1200);
  }
});

test('Zhang gets exactly floor(5%) once on the flop, including off-turn, leaving the action in place', () => {
  const g = table([null, null, null, 'zhang']);
  reject(g, 3, 'claim');
  playFlop(g);
  play(g, 'raise', 27);
  assert.equal(g.pot, 67);
  assert.equal(g.toAct, 2);
  const l = legal(g, 2);
  assert.equal(view(g, 3).claim, 3);
  reject(g, 2, 'claim');
  act(g, 3, 'claim');
  assert.equal(g.toAct, 2); assert.deepEqual(legal(g, 2), l);
  assert.equal(g.pot, 64);
  assert.equal(g.players[3].stack, 4993);
  reject(g, 3, 'claim');
  play(g, 'fold'); play(g, 'call'); play(g, 'call');
  assert.equal(g.stage, 'turn');
  while (!g.result) play(g, 'check');
  conserved(g, 20000);
  const h = table([null, null, null, 'zhang'], stacks(g));
  playFlop(h); act(h, 3, 'claim'); assert.equal(h.fee, 2);
});

test('no Zhang claims on small pots, after fold, after the flop or during another skill', () => {
  const roles = [null, 'lan', null, 'zhang'];
  const g = table(roles, undefined, false, 1);
  playFlop(g);
  assert.equal(g.pot, 8);
  reject(g, 3, 'claim');
  play(g, 'raise', 12);
  assert.equal(view(g, 3).claim, 1);
  play(g, 'call'); play(g, 'fold'); reject(g, 3, 'claim');
  const h = table(roles);
  playFlop(h);
  play(h, 'offer');
  assert.equal(view(h, 3).claim, 0);
  reject(h, 3, 'claim');
  while (h.pending) play(h, 'pass');
  for (let n = 0; n < 4; n++) play(h, 'check');
  assert.equal(h.stage, 'turn');
  reject(h, 3, 'claim');
});

test('all-in runout pauses at flop for Zhang exactly once, including side pots and a split', () => {
  for (const cmd of ['claim', 'pass']) {
    const g = table(['zhang', null, null, null], [100, 200, 300, 400]);
    // A royal flush on the board forces split pots. Cards are private until the claim decision.
    g.players.forEach((p, i) => { p.cards = [(2 + i) + 's', (2 + i) + 'h']; });
    g.deck = ['2c', 'Ad', 'Kd', 'Qd', '3c', 'Jd', '4c', 'Td'].reverse();
    play(g, 'allin'); play(g, 'call'); play(g, 'call'); play(g, 'call');
    pending(g, 0, 'dividend');
    assert.deepEqual(fallback(g), ['pass']);
    assert.equal(g.stage, 'flop');
    assert.equal(g.board.length, 3);
    assert.equal(g.pot, 900);
    assert.equal(view(g, 0).claim, 45);
    assert.deepEqual(view(g, 0).players[1].cards, []);
    reject(g, 1, 'pass'); reject(g, 0, 'check');
    play(g, cmd);
    assert.equal(g.stage, 'done');
    assert.equal(g.board.length, 5);
    assert.equal(g.pending, null);
    assert.equal(g.pot, cmd === 'claim' ? 855 : 900);
    assert.deepEqual(g.result.pots.map(p => p.amount), cmd === 'claim' ? [380, 285, 190] : [400, 300, 200]);
    assert.deepEqual(stacks(g), cmd === 'claim' ? [140, 190, 285, 385] : [100, 200, 300, 400]);
    reject(g, 0, 'claim');
    conserved(g, 1000);
  }
});

test('withdrawal after a large provisional dividend and a sale must never overdraw the pot', () => {
  const g = table(['man', 'tang', 'lan', 'zhang'], [5000, 5000, 5000, 11]);
  playFlop(g); play(g, 'allin'); act(g, 3, 'claim'); play(g, 'offer');
  while (g.pending?.kind === 'buy') play(g, g.toAct === 3 ? 'buy' : 'pass');
  if (g.pending?.kind === 'reveal') play(g, 'reveal', 0);
  play(g, 'call'); pending(g, 1, 'withdraw');
  play(g, 'withdraw');
  assert.equal(g.players[1].stack, 5000);
  assert.equal(g.players[1].folded, true);
  conserved(g, 15011);
});

test('mixed roles, short stacks and skills conserve chips and reach a settlement', () => {
  let seed = 6141879;
  const die = n => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor(seed * n / 4294967296);
  };
  const sizes = [1, 3, 5, 9, 10, 11, 15, 20, 40, 45, 49, 50, 51, 54, 55, 60, 61, 100, 250, 500, 1000, 5000];
  for (let i = 0; i < 2400; i++) {
    const chips = Array.from({ length: 4 }, () => sizes[die(sizes.length)]);
    const total = chips.reduce((x, y) => x + y);
    const roles = ['lan', 'tang', 'man', 'zhang'];
    for (let j = 3; j > 0; j--) {
      const k = die(j + 1);
      [roles[j], roles[k]] = [roles[k], roles[j]];
    }
    const g = table(roles, chips, Boolean(die(2)), [1, 5, 10, 25][die(4)], die(3));
    const z = roles.indexOf('zhang');
    let turns = 0;
    while (g.toAct !== -1) {
      assert.ok(++turns < 160);
      if (!g.quizUsed && die(5) === 0) {
        act(g, z, 'quiz', (z + 1 + die(3)) % 4);
      } else if (g.pending?.kind === 'quiz') {
        play(g, 'answer', 'ABC'[die(3)]);
      } else if (g.pending) {
        const options = { buy: ['buy', 'pass'], reveal: ['reveal', 'reveal'],
          withdraw: ['withdraw', 'keep'], dividend: ['claim', 'pass'] }[g.pending.kind];
        play(g, options[die(2)], die(2));
      } else if (claimAmount(g, z) && die(2)) {
        act(g, z, 'claim');
      } else if (canOffer(g, g.toAct) && die(2)) {
        play(g, 'offer');
      } else {
        const l = legal(g, g.toAct);
        const actions = [l.check ? 'check' : 'call', l.check ? 'check' : 'call', 'fold'];
        if (l.allin) actions.push('allin');
        if (l.raise) actions.push('raise');
        play(g, actions[die(actions.length)], l.min + die(l.max - l.min + 1));
      }
      const cards = [...g.board, ...g.players.flatMap(p => p.cards), ...g.deck];
      assert.equal(new Set(cards).size, cards.length);
      if (g.toAct !== -1 && !g.pending) {
        assert.ok(g.players[g.toAct].stack > 0 && !g.players[g.toAct].allIn && !g.players[g.toAct].folded);
      }
      conserved(g, total);
    }
    assert.equal(g.stage, 'done');
  }
});

test('Tang announces once, auto-shoves on his first betting decision and may never retract it', () => {
  const g = table(['tang','man','zhang','lan'], [100,200,300,400], false, 5, 2);
  assert.equal(g.rush, true);
  assert.equal(g.toAct, 3);
  play(g, 'offer');
  pending(g, 0, 'buy');
  play(g, 'pass'); play(g, 'pass'); play(g, 'pass');
  assert.equal(g.toAct, 3);
  play(g, 'call');
  assert.deepEqual(g.events.slice(-3).map(e => e.kind), ['rush','allin','doubt']);
  assert.equal(g.log.filter(s => s.includes('诶呀 我难得想了，推了')).length, 1);
  assert.equal(g.log.filter(s => s.includes('我日嘛，这牌你打这么多？')).length, 1);
  assert.equal(g.players[0].stack, 0);
  assert.equal(g.threat, null);
  play(g, 'call');
  assert.equal(g.toAct, 2);
  reject(g, 0, 'withdraw');
  play(g, 'fold'); play(g, 'fold');
  assert.equal(g.stage, 'done');
  assert.equal(g.dry, 0);
  conserved(g, 1000);
});

test('Tang receiving part of a split side pot resets the streak even after losing the main pot', () => {
  const g = table(['tang',null,null,null], [200,100,300,250], false, 5, 1);
  g.players[0].cards=['2h','3s'];
  g.players[1].cards=['Ad','Kh'];
  g.players[2].cards=['2s','5s'];
  g.players[3].cards=['3d','4c'];
  // The board plays for everyone except the short stack with an ace.
  g.deck=['8h','Ks','Kd','Qd','7s','Qc','8d','9c'].reverse();
  play(g, 'allin'); play(g, 'call'); play(g, 'call'); play(g, 'call');
  assert.equal(g.stage,'done');
  assert.deepEqual(g.result.pots[0].winners, [1]);
  assert.ok(g.result.pots[1].winners.includes(0));
  assert.equal(g.dry,0);
  conserved(g,850);
});

test('Only a qualifying opponent increment can cause doubt, using a real undealt ace', () => {
  for(const [hand,deck,after] of [
    [['Kh','5c'],['2h','Ac','4d'],['Kh','Ac']],
    [['Ah','5c'],['2h','Ac','4d'],['Ah','Ac']],
    [['Ah','Ad'],['2h','Ac','4d'],['Ah','Ad']],
    [['Kh','5c'],['2h','7s','4d'],['Kh','5c']]
  ]){
    const g=table(['man',null,null,null]);
    g.players[0].cards=hand.slice();
    g.deck=deck.slice();
    const before=[...g.players[0].cards,...g.deck].sort();
    play(g,'raise',20);
    assert.equal(g.doubtUsed,true);
    assert.deepEqual(g.players[0].cards,after);
    assert.deepEqual([...g.players[0].cards,...g.deck].sort(),before);
    assert.deepEqual(view(g,1).players[0].cards,[]);
    assert.deepEqual(g.events.at(-1),{id:4,kind:'doubt',seat:0,amount:0,to:0,stage:'preflop'});
    play(g,'call');play(g,'raise',100);
    assert.equal(g.events.filter(x=>x.kind==='doubt').length,1);
  }
  const h=table([null,null,null,'man']);
  play(h,'raise',20);
  assert.equal(h.doubtUsed,false);
  const f=table([null,null,null,'man']);
  play(f,'fold');play(f,'allin');
  assert.equal(f.doubtUsed,false);
});

test('Zhang may ask after folding, target a folded seat and receive no more than the stack', () => {
  const g=table([null,null,null,'zhang'],[13,500,500,500]);
  play(g,'fold');play(g,'fold');
  const prev=g.toAct;
  for(const target of [3,null,'0',true,-1,4])reject(g,3,'quiz',target);
  reject(g,2,'quiz',0);
  act(g,3,'quiz',0);
  pending(g,0,'quiz');
  assert.deepEqual(view(g,1).pending,{kind:'quiz',owner:3});
  assert.ok(!('suspended' in view(g,0)));
  assert.deepEqual(fallback(g),['answer','A']);
  reject(g,0,'answer','no');reject(g,3,'quiz',1);
  play(g,...fallback(g));
  assert.equal(g.toAct,prev);
  assert.equal(g.players[0].stack,0);
  assert.equal(g.players[3].stack,513);
  assert.equal(g.events.at(-1).amount,13);
  reject(g,3,'quiz',0);
  play(g,'fold');reject(g,3,'quiz',0);
  conserved(g,1513);
});

test('Quiz cannot derail paid reveals, buy order, withdrawals, dividends or exhausted actors', () => {
  const roles=['tang','man','zhang','lan'];
  const g=table(roles,[90,500,500,500]);
  play(g,'offer');
  act(g,2,'quiz',0);play(g,'answer','B');
  pending(g,1,'buy'); // first buyer can no longer afford the 50
  play(g,'buy');play(g,'pass');
  pending(g,3,'reveal');
  play(g,'reveal',0);
  assert.equal(view(g,1).peek,g.players[3].cards[0]);
  assert.equal(view(g,0).peek,null);
  conserved(g,1590);

  const h=table(roles,[100,100,100,20]);
  play(h,'offer');play(h,'buy');play(h,'pass');play(h,'pass');
  pending(h,3,'reveal');
  act(h,2,'quiz',3);play(h,'answer','A');
  pending(h,3,'reveal');play(h,'reveal',1);
  assert.equal(view(h,0).peek,h.players[3].cards[1]);
  assert.equal(h.players[3].stack,20);
  conserved(h,320);

  const w=table(roles);
  play(w,'call');play(w,'allin');play(w,'call');
  pending(w,0,'withdraw');
  act(w,2,'quiz',3);play(w,'answer','A');
  pending(w,0,'withdraw');play(w,'withdraw');
  assert.equal(w.players[0].stack,5000);
  assert.equal(w.players[3].stack,4940);
  conserved(w,20000);

  const d=table([null,null,'zhang',null]);
  play(d,'allin');play(d,'call');play(d,'call');play(d,'call');
  pending(d,2,'dividend');act(d,2,'quiz',1);play(d,'answer','C');
  pending(d,2,'dividend');play(d,'claim');
  assert.equal(d.stage,'done');conserved(d,20000);

  const e=table(roles,[100,100,100,30]);
  act(e,2,'quiz',3);play(e,'answer','B');
  assert.equal(e.players[3].allIn,true);
  assert.equal(e.toAct,0);
  conserved(e,330);
});
