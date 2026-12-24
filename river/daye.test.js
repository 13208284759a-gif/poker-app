'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { start, act, view } = require('./engine');
const { createServer } = require('./server');
const roles = require('./public/roles');

// Daye is the big blind. Tang flops a pair, Daye overtakes with a straight on the turn.
function deal(target = 'tang', stack = 5000) {
  const g = start(['lan', target, 'daye', 'zhang'].map((role, i) =>
    ({ role, name: roles[role].name, stack: i === 2 ? stack : 5000 })));
  const cards = [['3h','4h'], ['Qs','7d'], ['Tc','6c'], ['Ks','5c']];
  g.players.forEach((p,i) => { p.cards = cards[i]; });
  g.deck = ['2d','8c','9s','Qh','3s','Jd','4s','2c'].reverse();
  return g;
}
const move = (g, action, amount) => act(g, g.toAct, action, amount);
const insight = g => view(g, 2).insight;
function flop(g) {
  for (const a of ['call','call','call','check']) move(g,a);
  assert.equal(g.stage,'flop');
}
function reject(g, seat, target) {
  const before = structuredClone(g);
  assert.throws(() => act(g,seat,'see',target));
  assert.deepEqual(g,before);
}

test('Only Daye can inspect one active opponent, once per hand', () => {
  const g = deal();
  for (const i of [-1,0,1,3]) {
    assert.deepEqual(view(g,i).seeTargets,[]);
    reject(g,i,2);
  }
  for (const i of [2,'1',true,1.5,-1,4,null,undefined]) reject(g,2,i);
  move(g,'fold');
  reject(g,2,3);
  assert.deepEqual(view(g,2).seeTargets.sort(),[0,1]);
  act(g,2,'see',0);
  assert.deepEqual(view(g,2).seeTargets,[]);
  reject(g,2,1);
  move(g,'fold'); move(g,'fold');
  assert.equal(g.stage,'done');
  reject(g,2,0);
  const h = start([g.players[0], null, g.players[2], null]);
  assert.equal(insight(h),null);
  assert.deepEqual(view(h,2).seeTargets,[0]);
  reject(h,2,1);
  const f = deal();
  move(f,'raise',20); move(f,'call'); move(f,'call'); move(f,'fold');
  reject(f,2,1);
});

test('Preflop inspection is private and does not force a preflop call', () => {
  const g = deal();
  act(g,2,'see',1);
  assert.equal(g.toAct,3);
  assert.equal(g.pot,15);
  const info = insight(g);
  assert.equal(info.stage,'preflop');
  assert.equal(info.target,1);
  assert.equal(info.result,'waiting');
  assert.equal(info.locked,false);
  assert.deepEqual(info.cards,['Qs','7d']);
  info.cards.pop();
  assert.deepEqual(insight(g).cards,['Qs','7d']);
  for (const i of [-1,0,1,3]) {
    const s = view(g,i);
    assert.equal(s.insight,null);
    assert.deepEqual(s.events.at(-1),{id:3,seat:2,stage:'preflop',kind:'see',amount:0,to:1});
    if (i !== 1) assert.doesNotMatch(JSON.stringify(s),/Qs|7d/);
  }
  move(g,'raise',30); move(g,'call'); move(g,'call');
  assert.equal(g.toAct,2);
  move(g,'fold');
  assert.equal(g.stage,'flop');
  assert.ok(g.players[2].folded);
  assert.ok(!insight(g)?.locked);
});

test('A flop lock survives a folded target and a better hand; all later calls and checks are automatic', () => {
  const g = deal();
  act(g,2,'see',1);
  flop(g);
  assert.equal(insight(g).result,'behind');
  assert.equal(insight(g).locked,true);
  move(g,'check');
  assert.equal(g.toAct,3);
  move(g,'raise',20); move(g,'call'); move(g,'fold');
  assert.equal(g.stage,'turn');
  assert.equal(view(g,2).handName,'顺子');
  assert.equal(g.toAct,3);
  assert.throws(() => act(g,2,'fold'));
  move(g,'raise',40); move(g,'call');
  assert.equal(g.stage,'river');
  assert.ok(insight(g).locked);
  move(g,'raise',80); move(g,'fold');
  assert.equal(g.stage,'done');
  assert.deepEqual(g.events.filter(e => e.seat === 2 && e.stage !== 'preflop')
    .map(e => [e.kind,e.amount]), [['check',0],['call',20],['check',0],['call',40],['check',0],['call',80]]);
  assert.equal(g.players[2].total,150);
  assert.equal(g.players.reduce((n,p) => n + p.stack,0),20000);
  assert.deepEqual(view(g,0).players[1].cards,[]);
});

test('The delayed comparison runs exactly once on the flop, even if the target has already folded', () => {
  const g = deal();
  act(g,2,'see',1);
  move(g,'call'); move(g,'call'); move(g,'fold'); move(g,'check');
  assert.equal(insight(g).result,'behind');
  assert.equal(g.toAct,3);
  assert.equal(g.events.at(-1).stage,'flop');
  assert.equal(g.events.at(-1).seat,2);

  const h = deal();
  [h.players[1].cards,h.players[2].cards] = [h.players[2].cards,h.players[1].cards];
  act(h,2,'see',1);
  flop(h);
  assert.equal(insight(h).result,'ahead');
  for (let j = 0; j < 4; j++) move(h,'check');
  assert.equal(view(h,1).handName,'顺子');
  assert.equal(insight(h).result,'ahead');
  move(h,'raise',20);
  assert.equal(h.toAct,2);
  move(h,'fold');
});

test('Postflop inspection uses the current best five; leading and tied hands retain the action', () => {
  const g = deal();
  flop(g);
  // No private comparison details go to bystanders, even when the result differs.
  const h = structuredClone(g);
  h.players[1].cards = ['5s','2h'];
  act(g,2,'see',1); act(h,2,'see',1);
  assert.equal(insight(g).result,'behind');
  assert.equal(insight(h).result,'ahead');
  assert.deepEqual(view(g,0),view(h,0));
  for (const stage of ['turn','river']) {
    const p = deal();
    if (stage === 'river') p.deck = ['2d','Ah','Kh','Qh','3s','Jh','4s','Th'].reverse();
    flop(p);
    for (let j = 0; j < (stage === 'turn' ? 4 : 8); j++) move(p,'check');
    move(p,'raise',20);
    act(p,2,'see',1);
    assert.equal(insight(p).result,stage === 'turn' ? 'ahead' : 'tie');
    assert.equal(insight(p).locked,false);
    assert.equal(p.toAct,2);
    move(p,'fold');
    assert.ok(p.players[2].folded);
  }
});

test('An on-turn lock calls immediately, stopping at the available stack and respecting side pots', () => {
  const g = deal('tang',25);
  flop(g);
  move(g,'raise',50);
  act(g,2,'see',1);
  assert.equal(g.toAct,3);
  assert.equal(g.players[2].stack,0);
  assert.equal(g.events.at(-1).kind,'allin');
  assert.equal(g.events.at(-1).isCall,true);
  assert.equal(g.events.at(-1).amount,15);
  move(g,'call'); move(g,'call');
  for (let j = 0; j < 6; j++) move(g,'check');
  assert.deepEqual(g.result.pots.map(p => p.amount), [100,105]);
  assert.equal(g.players.reduce((n,p) => n + p.stack,0),15025);
});

test('A quiz suspends the locked action until the answer; an automatic call still lets Tang withdraw', () => {
  const g = deal();
  flop(g);
  move(g,'allin');
  act(g,3,'quiz',2);
  assert.ok(view(g,2).seeTargets.includes(1));
  act(g,2,'see',1);
  assert.ok(insight(g).locked);
  assert.equal(g.pending.kind,'quiz');
  assert.equal(g.players[2].stack,4990);
  move(g,'answer','C');
  assert.equal(g.pending.kind,'withdraw');
  assert.equal(g.toAct,1);
  assert.equal(g.players[2].stack,0);
  move(g,'withdraw');
  assert.equal(g.players[2].stack,4990);
  assert.equal(g.toAct,3);
  assert.equal(g.events.at(-1).kind,'check');
  assert.equal(g.events.at(-1).seat,2);
  assert.ok(insight(g).locked);
});

test('Daye sees original MAN cards after a raise; MAN trust still wins', () => {
  const g = deal('man');
  g.players[2].cards = ['Kc','6c'];
  g.deck = ['2d','8c','9s','2h','3s','Jd','4s','2c','As'].reverse();
  act(g,2,'see',1);
  move(g,'raise',20); move(g,'call'); move(g,'call'); move(g,'call');
  assert.deepEqual(g.players[1].cards,['Qs','7d']);
  assert.deepEqual(insight(g).cards,['Qs','7d']);
  assert.doesNotMatch(JSON.stringify(view(g,2)),/As/);
  assert.equal(insight(g).result,'ahead');
  assert.equal(insight(g).locked,false);
  move(g,'allin');
  assert.equal(g.stage,'done');
  assert.equal(g.trustSeat,1);
  assert.ok(g.players[2].folded);
});

test('HTTP keeps four distinct seats, checks ownership and preserves the interrupted clock', async t => {
  let now = Date.now();
  t.mock.method(Date,'now',() => now);
  const server = createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const url = 'http://127.0.0.1:' + server.address().port + '/api/';
  async function post(path, body, reject = false) {
    const res = await fetch(url + path,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
    const data = await res.json();
    if (reject) assert.ok(res.status >= 400 && res.status < 500);
    else assert.ok(res.ok, data.error);
    return data;
  }
  for (const role of Object.keys(roles)) {
    const {state} = await post('create',{role,practice:true});
    assert.equal(state.seats.length,4);
    assert.equal(new Set(state.seats.map(p => p.role)).size,4);
    assert.equal(state.seats[0].role,role);
    assert.equal(state.seats.filter(p => p.bot).length,3);
  }
  const {code,token} = await post('create',{role:'daye'});
  const host = {code,token};
  const seats = [host];
  for (const role of ['lan','zhang','tang']) seats.push({code,token:(await post('join',{code,role})).token});
  await post('join',{code,role:'man'},true);
  const {state:s} = await post('start',host);
  const read = async i => (await post('state',seats[i])).state;
  const cards = (await read(1)).game.players[1].cards;
  const cmd = {rev:s.rev,action:'see',amount:1};
  await post('action',{...seats[3],...cmd},true);
  now += 3000;
  const {state:p} = await post('action',{...host,...cmd});
  assert.equal(p.deadline,s.deadline);
  assert.equal(p.game.toAct,s.game.toAct);
  assert.deepEqual(p.game.insight.cards,cards);
  assert.deepEqual((await read(0)).game.insight,p.game.insight);
  await post('action',{...host,...cmd,rev:p.rev,amount:2},true);
  const other = await read(2);
  assert.equal(other.game.insight,null);
  for (const card of cards) assert.ok(!JSON.stringify(other).includes(JSON.stringify(card)));
  for (let i = 0; i < 3; i++) {
    const state = await read(0);
    await post('action',{...seats[state.game.toAct],rev:state.rev,action:'fold'});
  }
  const next = (await post('start',host)).state;
  assert.equal(next.game.insight,null);
  await post('leave',seats[1]);
  const latest = await read(0);
  assert.ok(!latest.game.seeTargets.includes(1));
  await post('action',{...host,...cmd,rev:latest.rev},true);
});
