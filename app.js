const SUITS = ["S", "H", "D", "C"];
const RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
const RED_SUITS = new Set(["H", "D"]);
const STAGES = ["preflop", "flop", "turn", "river", "showdown"];
const STAGE_LABELS = {
  preflop: "翻牌前",
  flop: "翻牌圈",
  turn: "转牌圈",
  river: "河牌圈",
  showdown: "摊牌"
};

const game = {
  deck: [],
  community: [],
  players: [],
  dealerIndex: 0,
  currentPlayerIndex: 0,
  currentBet: 0,
  pot: 0,
  stage: "preflop",
  pendingRaise: false,
  raiseUsedThisRound: false,
  actingLocked: false,
  roundOver: true,
  winnerText: ""
};

const botCountSelect = document.getElementById("botCount");
const newGameBtn = document.getElementById("newGameBtn");
const playersArea = document.getElementById("playersArea");
const communityCards = document.getElementById("communityCards");
const potValue = document.getElementById("potValue");
const roundLabel = document.getElementById("roundLabel");
const statusText = document.getElementById("statusText");
const logList = document.getElementById("logList");
const callAmountEl = document.getElementById("callAmount");
const currentBetEl = document.getElementById("currentBet");
const checkBtn = document.getElementById("checkBtn");
const callBtn = document.getElementById("callBtn");
const raiseBtn = document.getElementById("raiseBtn");
const foldBtn = document.getElementById("foldBtn");

newGameBtn.addEventListener("click", startNewGame);
checkBtn.addEventListener("click", () => handlePlayerAction("check"));
callBtn.addEventListener("click", () => handlePlayerAction("call"));
raiseBtn.addEventListener("click", () => handlePlayerAction("raise"));
foldBtn.addEventListener("click", () => handlePlayerAction("fold"));

function startNewGame() {
  const botCount = Number(botCountSelect.value);
  logList.innerHTML = "";
  game.deck = shuffle(createDeck());
  game.community = [];
  game.stage = "preflop";
  game.currentBet = 0;
  game.pot = 0;
  game.pendingRaise = false;
  game.raiseUsedThisRound = false;
  game.roundOver = false;
  game.actingLocked = false;
  game.winnerText = "";

  game.players = [
    createPlayer("你", false),
    ...Array.from({ length: botCount }, (_, idx) => createPlayer(`电脑${idx + 1}`, true))
  ];

  game.dealerIndex = (game.dealerIndex + 1) % game.players.length;
  postBlinds();
  dealHoleCards();

  const firstToAct = (game.dealerIndex + 3) % game.players.length;
  game.currentPlayerIndex = firstToAct;

  addLog(`新游戏开始，本局庄家是 ${game.players[game.dealerIndex].name}。`);
  addLog(`小盲 10，大盲 20。`);
  statusText.textContent = "发牌完成，等待当前行动玩家操作。";
  render();
  runTurnLoop();
}

function createPlayer(name, isBot) {
  return {
    name,
    isBot,
    chips: 300,
    hand: [],
    folded: false,
    allIn: false,
    bet: 0,
    acted: false,
    lastAction: "等待"
  };
}

function createDeck() {
  return SUITS.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));
}

function shuffle(deck) {
  const copy = [...deck];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function drawCard() {
  return game.deck.pop();
}

function dealHoleCards() {
  for (let i = 0; i < 2; i += 1) {
    game.players.forEach((player) => {
      player.hand.push(drawCard());
    });
  }
}

function postBlinds() {
  const smallBlindIndex = (game.dealerIndex + 1) % game.players.length;
  const bigBlindIndex = (game.dealerIndex + 2) % game.players.length;
  putChips(game.players[smallBlindIndex], 10);
  putChips(game.players[bigBlindIndex], 20);
  game.currentBet = 20;
}

function putChips(player, amount) {
  const actual = Math.min(player.chips, amount);
  player.chips -= actual;
  player.bet += actual;
  game.pot += actual;
  if (player.chips === 0) {
    player.allIn = true;
  }
  return actual;
}

function runTurnLoop() {
  if (game.roundOver || game.actingLocked) {
    return;
  }

  if (checkForInstantWinner()) {
    return;
  }

  if (isBettingRoundComplete()) {
    advanceStage();
    return;
  }

  const player = game.players[game.currentPlayerIndex];
  if (!player || player.folded || player.allIn) {
    player.acted = true;
    advanceToNextPlayer();
    runTurnLoop();
    return;
  }

  render();

  if (player.isBot) {
    game.actingLocked = true;
    setTimeout(() => {
      const action = decideBotAction(player);
      applyAction(player, action.type, action.amount);
      game.actingLocked = false;
      advanceToNextPlayer();
      runTurnLoop();
    }, 700);
  } else {
    statusText.textContent = `${player.name}行动中，请选择操作。`;
    updateActionButtons();
  }
}

function handlePlayerAction(actionType) {
  const player = game.players[game.currentPlayerIndex];
  if (!player || player.isBot || game.roundOver || game.actingLocked) {
    return;
  }

  const callAmount = Math.max(0, game.currentBet - player.bet);
  if (actionType === "check" && callAmount > 0) {
    addLog("当前不能直接过牌，请选择跟注、加注或弃牌。");
    return;
  }

  if (actionType === "call" && callAmount === 0) {
    actionType = "check";
  }

  if (actionType === "raise" && (game.raiseUsedThisRound || player.chips <= callAmount)) {
    addLog("当前无法加注，请尝试跟注或过牌。");
    return;
  }

  applyAction(player, actionType);
  advanceToNextPlayer();
  runTurnLoop();
}

function applyAction(player, actionType, customAmount = null) {
  const callAmount = Math.max(0, game.currentBet - player.bet);

  switch (actionType) {
    case "fold":
      player.folded = true;
      player.acted = true;
      player.lastAction = "弃牌";
      addLog(`${player.name} 选择弃牌。`);
      break;
    case "check":
      player.acted = true;
      player.lastAction = "过牌";
      addLog(`${player.name} 过牌。`);
      break;
    case "call": {
      const paid = putChips(player, customAmount ?? callAmount);
      player.acted = true;
      player.lastAction = paid === 0 ? "过牌" : `跟注 ${paid}`;
      addLog(paid === 0 ? `${player.name} 过牌。` : `${player.name} 跟注 ${paid}。`);
      break;
    }
    case "raise": {
      const raiseAmount = customAmount ?? callAmount + 20;
      const paid = putChips(player, raiseAmount);
      game.currentBet = player.bet;
      game.raiseUsedThisRound = true;
      resetActedForOthers(player.name);
      player.acted = true;
      player.lastAction = `加注到 ${player.bet}`;
      addLog(`${player.name} 加注到 ${player.bet}。`);
      if (paid < raiseAmount) {
        player.allIn = true;
      }
      break;
    }
    default:
      break;
  }

  render();
}

function resetActedForOthers(excludedName) {
  game.players.forEach((player) => {
    if (!player.folded && player.name !== excludedName && !player.allIn) {
      player.acted = false;
    }
  });
}

function decideBotAction(player) {
  const callAmount = Math.max(0, game.currentBet - player.bet);
  const strength = estimateStrength(player);
  const canRaise = !game.raiseUsedThisRound && player.chips > callAmount + 20;

  if (strength < 0.26 && callAmount >= 20) {
    return { type: "fold" };
  }
  if (strength > 0.73 && canRaise) {
    return { type: "raise", amount: callAmount + 20 };
  }
  if (callAmount === 0) {
    return { type: "check" };
  }
  if (strength > 0.34 || callAmount <= 10) {
    return { type: "call", amount: callAmount };
  }
  return { type: "fold" };
}

function estimateStrength(player) {
  const cards = [...player.hand, ...game.community];
  if (cards.length < 5) {
    const ranks = player.hand.map((card) => RANKS.indexOf(card.rank));
    const pair = player.hand[0].rank === player.hand[1].rank;
    const suited = player.hand[0].suit === player.hand[1].suit;
    const high = Math.max(...ranks) / 12;
    const gap = Math.abs(ranks[0] - ranks[1]);
    let score = 0.2 + high * 0.45;
    if (pair) score += 0.28;
    if (suited) score += 0.08;
    if (gap <= 2) score += 0.08;
    return Math.min(score, 0.95);
  }

  const best = evaluateSevenCards(cards);
  return best.category / 8 + best.tiebreak[0] / 100;
}

function isBettingRoundComplete() {
  const active = game.players.filter((player) => !player.folded);
  const actionable = active.filter((player) => !player.allIn);
  if (actionable.length <= 1) {
    return true;
  }

  return actionable.every((player) => player.acted && player.bet === game.currentBet);
}

function advanceToNextPlayer() {
  for (let i = 1; i <= game.players.length; i += 1) {
    const nextIndex = (game.currentPlayerIndex + i) % game.players.length;
    const nextPlayer = game.players[nextIndex];
    if (!nextPlayer.folded && !nextPlayer.allIn) {
      game.currentPlayerIndex = nextIndex;
      return;
    }
  }
}

function advanceStage() {
  resetBetsForNextRound();

  if (game.stage === "preflop") {
    game.community.push(drawCard(), drawCard(), drawCard());
    game.stage = "flop";
    addLog("进入翻牌圈。");
    statusText.textContent = "翻牌已发出，新一轮下注开始。";
  } else if (game.stage === "flop") {
    game.community.push(drawCard());
    game.stage = "turn";
    addLog("进入转牌圈。");
    statusText.textContent = "转牌已发出，新一轮下注开始。";
  } else if (game.stage === "turn") {
    game.community.push(drawCard());
    game.stage = "river";
    addLog("进入河牌圈。");
    statusText.textContent = "河牌已发出，进入最后一轮下注。";
  } else if (game.stage === "river") {
    game.stage = "showdown";
    settleShowdown();
    return;
  }

  game.currentPlayerIndex = (game.dealerIndex + 1) % game.players.length;
  runTurnLoop();
}

function resetBetsForNextRound() {
  game.currentBet = 0;
  game.raiseUsedThisRound = false;
  game.players.forEach((player) => {
    player.bet = 0;
    player.acted = player.folded || player.allIn;
    if (!player.folded) {
      player.lastAction = "等待";
    }
  });
}

function checkForInstantWinner() {
  const active = game.players.filter((player) => !player.folded);
  if (active.length === 1) {
    const [winner] = active;
    winner.chips += game.pot;
    game.winnerText = `${winner.name} 因其他玩家弃牌，赢得底池 ${game.pot}。`;
    addLog(game.winnerText);
    game.pot = 0;
    game.roundOver = true;
    statusText.textContent = game.winnerText;
    render();
    return true;
  }
  return false;
}

function settleShowdown() {
  const contenders = game.players.filter((player) => !player.folded);
  const results = contenders.map((player) => ({
    player,
    result: evaluateSevenCards([...player.hand, ...game.community])
  }));

  results.sort(compareEvaluationsDesc);
  const best = results[0].result;
  const winners = results.filter(({ result }) => compareEvaluation(result, best) === 0);
  const share = Math.floor(game.pot / winners.length);

  winners.forEach(({ player }) => {
    player.chips += share;
  });

  const winnerNames = winners.map(({ player }) => player.name).join("、");
  const rankName = best.label;
  game.winnerText = `${winnerNames} 以 ${rankName} 赢得底池 ${game.pot}。`;
  addLog(game.winnerText);
  game.pot = 0;
  game.roundOver = true;
  statusText.textContent = game.winnerText;
  render(true);
}

function compareEvaluationsDesc(a, b) {
  return compareEvaluation(b.result ?? b, a.result ?? a);
}

function compareEvaluation(a, b) {
  if (a.category !== b.category) {
    return a.category - b.category;
  }
  const len = Math.max(a.tiebreak.length, b.tiebreak.length);
  for (let i = 0; i < len; i += 1) {
    const av = a.tiebreak[i] ?? 0;
    const bv = b.tiebreak[i] ?? 0;
    if (av !== bv) {
      return av - bv;
    }
  }
  return 0;
}

function evaluateSevenCards(cards) {
  const combos = getCombinations(cards, 5);
  let best = null;
  combos.forEach((combo) => {
    const score = evaluateFiveCards(combo);
    if (!best || compareEvaluation(score, best) > 0) {
      best = score;
    }
  });
  return best;
}

function getCombinations(cards, size) {
  const output = [];
  const current = [];

  function walk(start) {
    if (current.length === size) {
      output.push([...current]);
      return;
    }
    for (let i = start; i < cards.length; i += 1) {
      current.push(cards[i]);
      walk(i + 1);
      current.pop();
    }
  }

  walk(0);
  return output;
}

function evaluateFiveCards(cards) {
  const values = cards
    .map((card) => RANKS.indexOf(card.rank) + 2)
    .sort((a, b) => b - a);

  const suits = cards.map((card) => card.suit);
  const flush = suits.every((suit) => suit === suits[0]);

  const counts = {};
  values.forEach((value) => {
    counts[value] = (counts[value] || 0) + 1;
  });

  const groups = Object.entries(counts)
    .map(([value, count]) => ({ value: Number(value), count }))
    .sort((a, b) => b.count - a.count || b.value - a.value);

  const unique = [...new Set(values)];
  let straight = false;
  let straightHigh = unique[0];
  if (unique.length === 5) {
    if (unique[0] - unique[4] === 4) {
      straight = true;
      straightHigh = unique[0];
    } else if (JSON.stringify(unique) === JSON.stringify([14, 5, 4, 3, 2])) {
      straight = true;
      straightHigh = 5;
    }
  }

  if (flush && straight) {
    return {
      category: 8,
      tiebreak: [straightHigh],
      label: straightHigh === 14 ? "皇家同花顺" : "同花顺"
    };
  }

  if (groups[0].count === 4) {
    return {
      category: 7,
      tiebreak: [groups[0].value, groups[1].value],
      label: "四条"
    };
  }

  if (groups[0].count === 3 && groups[1].count === 2) {
    return {
      category: 6,
      tiebreak: [groups[0].value, groups[1].value],
      label: "葫芦"
    };
  }

  if (flush) {
    return {
      category: 5,
      tiebreak: values,
      label: "同花"
    };
  }

  if (straight) {
    return {
      category: 4,
      tiebreak: [straightHigh],
      label: "顺子"
    };
  }

  if (groups[0].count === 3) {
    return {
      category: 3,
      tiebreak: [groups[0].value, ...groups.slice(1).map((group) => group.value)],
      label: "三条"
    };
  }

  if (groups[0].count === 2 && groups[1].count === 2) {
    const kickers = groups.slice(2).map((group) => group.value);
    return {
      category: 2,
      tiebreak: [groups[0].value, groups[1].value, ...kickers],
      label: "两对"
    };
  }

  if (groups[0].count === 2) {
    return {
      category: 1,
      tiebreak: [groups[0].value, ...groups.slice(1).map((group) => group.value)],
      label: "一对"
    };
  }

  return {
    category: 0,
    tiebreak: values,
    label: "高牌"
  };
}

function render(showAllHands = false) {
  potValue.textContent = game.pot;
  roundLabel.textContent = STAGE_LABELS[game.stage] ?? "等待开始";
  currentBetEl.textContent = game.currentBet;
  const currentPlayer = game.players[game.currentPlayerIndex];
  const human = game.players[0];
  const callAmount = human ? Math.max(0, game.currentBet - human.bet) : 0;
  callAmountEl.textContent = callAmount;

  communityCards.innerHTML = "";
  game.community.forEach((card) => communityCards.appendChild(renderCard(card)));
  while (communityCards.children.length < 5) {
    communityCards.appendChild(renderEmptyCard());
  }

  playersArea.innerHTML = "";
  game.players.forEach((player, index) => {
    const card = document.createElement("article");
    card.className = "player-card";
    if (player.folded) card.classList.add("folded");
    if (index === game.currentPlayerIndex && !game.roundOver) card.classList.add("highlight");

    const reveal = !player.isBot || showAllHands || game.roundOver;
    const best = game.community.length === 5 && !player.folded
      ? evaluateSevenCards([...player.hand, ...game.community]).label
      : "未成牌";

    card.innerHTML = `
      <div class="player-header">
        <div>
          <h3 class="player-name">${player.name}</h3>
          <div class="player-meta">${player.isBot ? "电脑玩家" : "真人玩家"}</div>
        </div>
        <div class="player-meta">${player.lastAction}</div>
      </div>
      <div class="chip-row">
        <div class="chip">筹码 ${player.chips}</div>
        <div class="chip">本轮下注 ${player.bet}</div>
        <div class="chip">${player.folded ? "已弃牌" : best}</div>
      </div>
      <div class="card-row player-hand"></div>
      ${game.roundOver && game.winnerText.includes(player.name) ? '<p class="winner-banner">本局获胜</p>' : ""}
    `;

    const handRow = card.querySelector(".player-hand");
    player.hand.forEach((handCard) => {
      handRow.appendChild(reveal ? renderCard(handCard) : renderBackCard());
    });

    playersArea.appendChild(card);
  });

  updateActionButtons();
}

function updateActionButtons() {
  const player = game.players[0];
  const isHumanTurn = game.players[game.currentPlayerIndex] === player && !game.roundOver && !game.actingLocked;
  const callAmount = player ? Math.max(0, game.currentBet - player.bet) : 0;

  checkBtn.disabled = !isHumanTurn || callAmount > 0;
  callBtn.disabled = !isHumanTurn || callAmount === 0;
  raiseBtn.disabled = !isHumanTurn || game.raiseUsedThisRound || player.chips <= callAmount;
  foldBtn.disabled = !isHumanTurn;
}

function renderCard(card) {
  const div = document.createElement("div");
  div.className = `card ${RED_SUITS.has(card.suit) ? "red" : ""}`;
  div.innerHTML = `
    <div class="card-rank">${card.rank}</div>
    <div class="card-suit">${SUIT_SYMBOL[card.suit]}</div>
  `;
  return div;
}

function renderBackCard() {
  const div = document.createElement("div");
  div.className = "card back";
  div.innerHTML = `
    <div class="card-rank">?</div>
    <div class="card-suit">★</div>
  `;
  return div;
}

function renderEmptyCard() {
  const div = document.createElement("div");
  div.className = "card back";
  div.style.opacity = "0.35";
  div.innerHTML = `
    <div class="card-rank">•</div>
    <div class="card-suit">•</div>
  `;
  return div;
}

function addLog(text) {
  const item = document.createElement("div");
  item.className = "log-item";
  item.textContent = text;
  logList.prepend(item);
}

render();
