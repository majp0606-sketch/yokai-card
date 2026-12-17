// 画面の表示と操作
const $ = id => document.getElementById(id);
let game = null, selected = null, busy = false, logs = [];
let NAMES = null;   // 友達対戦のときの呼び名 [A, B]
const fixNames = m => NAMES ? String(m).replaceAll('\u0001A', NAMES[0]).replaceAll('\u0001B', NAMES[1]) : m;
// 操作の送り先（CPU戦と友達対戦の親はこの端末のゲームへ、子はネットへ）
const localCtl = {
  summon: card => act(() => game.summon(game.you, card)),
  mana: card => game.placeMana(game.you, card),
  attack: (a, t) => act(() => game.attack(game.you, a, t)),
  end: () => { selected = null; game.endTurn(); nextTurn(); },
};
let ctl = localCtl;

// ---- ダイアログ ----
function openModal(html) { $('modalBox').innerHTML = html; $('modal').hidden = false; }
function closeModal() { $('modal').hidden = true; $('modalBox').innerHTML = ''; }
function img(c) { return `${c.id}.jpg`; }
function cardEl(c, cls = '') {
  const d = document.createElement('div');
  d.className = 'card ' + cls;
  d.innerHTML = `<img src="${img(c)}" alt="${c.name}">`;
  return d;
}

// ---- ルール説明 ----
const RULE_HTML = `<div class="rules">
<h3>勝ち負け</h3>お札が0枚の相手に攻撃が通ったら勝ち。山札がなくて引けなかったら負け。
<h3>準備</h3>山札の上から2枚を裏向きに並べる（お札）。4枚引いて手札にする。
<h3>自分のターン</h3>①横向きのモンスターを戻して1枚引く ②手札1枚をマナに置ける（1ターン1枚、表向き） ③マナの範囲で召喚（場は3体まで） ④攻撃 ⑤ターン終了
<h3>マナ</h3>マナに置いたカードの左上の数字の合計が、毎ターン使えるマナ。使ったマナは次の自分のターンに全部戻る。
<h3>攻撃</h3>召喚したターンは攻撃できない。攻撃したら横向き。攻撃力が相手のHP以上なら倒れる。ダメージは残らない。
<h3>反撃</h3>たてのモンスターだけが反撃できる。横向き・封じられたモンスターは反撃できない。
<h3>お札</h3>お札を攻撃されたら1枚、自分の手札に加える。
<h3>ブロック</h3>お札（とどめも）を攻撃されたとき、たてのモンスター1体を墓地に送ると止められる。攻撃したカードは横向き。
<h3>封じる</h3>さかさまにする。攻撃も反撃もできない。持ち主のターンの終わりに戻る。
</div><div class="btns"><button class="btn gray" onclick="closeModal()">とじる</button></div>`;
function showRules() { openModal(`<h2>ルール</h2>${RULE_HTML}`); }

// ---- 表示 ----
function addLog(m) { logs.push(m); if (logs.length > 30) logs.shift(); renderLog(); }
function renderLog() { $('log').innerHTML = logs.slice(-2).map(m => `<div>${fixNames(m)}</div>`).join(''); }

function backs(p, n, cls = () => '') {
  return Array.from({ length: n }, (_, i) => `<img class="${cls(i)}" src="${BACK_IMG[p.deckColor]}" alt="">`).join('');
}
function zoneHtml(p, side) {
  const deckDepth = Math.min(p.deck.length, 20) / 4;
  const deck = p.deck.length ? `<img src="${BACK_IMG[p.deckColor]}" alt="" style="box-shadow:${deckDepth}px ${deckDepth}px 0 #0a0614">` : '';
  const top = p.grave[p.grave.length - 1];
  const grave = top ? `<img src="${img(top)}" alt="">` : '';
  const left = game.manaLeft(p), total = game.manaTotal(p);
  const shields = `<div class="stack shields" id="${side}Shields">${backs(p, p.shields.length)}</div>`;
  const manaCards = p.mana.map(c => `<img src="${img(c)}" alt="">`).join('');
  const mana = `<div class="manaBox"><div class="stack mana">${manaCards}</div><div class="manaNum"><b>${left}</b><small>/${total}</small></div></div>`;
  const parts = [`<div class="pile">${deck}</div>`, shields, mana, `<div class="pile grave" id="${side}Grave">${grave}</div>`];
  return (side === 'cpu' ? parts.reverse() : parts).join('');
}
function showGrave(p) {
  if (!p.grave.length) return;
  openModal(`<h2>${fixNames(p.name)}の墓地</h2><div class="pickRow" id="gr"></div><div class="btns"><button class="btn gray" onclick="closeModal()">とじる</button></div>`);
  p.grave.forEach(c => { const el = cardEl(c); el.onclick = () => showDetail(c); $('gr').appendChild(el); });
}

function render() {
  if (!game) return;
  const y = game.you, c = game.cpu, myTurn = game.cur() === y && !game.over;
  $('cpuHand').innerHTML = backs(c, c.hand.length);
  $('cpuZone').innerHTML = zoneHtml(c, 'cpu');
  $('youZone').innerHTML = zoneHtml(y, 'you');
  $('cpuGrave').onclick = () => showGrave(c);
  $('youGrave').onclick = () => showGrave(y);
  $('cpuShields').onclick = () => { if (selected && game.validTargets(y).shield) doAttack('shield'); };
  $('endBtn').disabled = !myTurn || busy;
  $('endBtn').textContent = myTurn ? 'ターン終了' : (NAMES ? 'あいての番' : 'CPUの番');

  const targets = selected ? game.validTargets(y) : null;
  $('cpuShields').classList.toggle('target', !!(targets && targets.shield));

  renderField($('cpuField'), c, (card) => {
    if (targets && targets.monsters.includes(card)) return doAttack(card);
    showDetail(card);
  }, card => targets && targets.monsters.includes(card) ? 'target' : '');

  renderField($('youField'), y, (card) => {
    if (myTurn && !busy && game.canAttack(y, card)) { selected = selected === card ? null : card; return render(); }
    showDetail(card);
  }, card => (selected === card ? 'sel' : (myTurn && !busy && game.canAttack(y, card) ? 'can' : '')));

  const h = $('hand'); h.innerHTML = '';
  y.hand.forEach(card => {
    const el = cardEl(card, myTurn && game.canSummon(y, card) ? 'can' : '');
    el.onclick = () => handMenu(card);
    h.appendChild(el);
  });
}
function renderField(box, p, onTap, extra) {
  box.innerHTML = '';
  p.field.forEach(card => {
    const slot = document.createElement('div'); slot.className = 'slot';
    const cls = [card.tapped ? 'tapped' : '', card.sealed ? 'sealed' : '', extra(card)].join(' ');
    const el = cardEl(card, cls);
    const ea = game.effAtk(card);
    if (ea !== card.atk) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = `攻撃力${ea}`; el.appendChild(b); }
    el.onclick = () => onTap(card);
    slot.appendChild(el); box.appendChild(slot);
  });
}

// ---- 詳細と手札メニュー ----
function showDetail(card) {
  const st = [card.tapped ? '横向き（攻撃済み・反撃できない）' : '', card.sealed ? '封じられている' : ''].filter(Boolean).join('／');
  openModal(`<img class="big" src="${img(card)}" alt=""><div class="txt">${card.name}　コスト${card.cost}・攻撃力${card.atk}・HP${card.hp}<br>${card.text}${st ? '<br>' + st : ''}</div>
  <div class="btns"><button class="btn gray" onclick="closeModal()">とじる</button></div>`);
}
function handMenu(card) {
  const y = game.you, myTurn = game.cur() === y && !game.over && !busy;
  const canS = myTurn && game.canSummon(y, card), canM = myTurn && game.canPlaceMana(y);
  let why = '';
  if (myTurn && !canS) why = y.field.length >= MAX_FIELD ? '場がいっぱい（3体まで）' : `マナが足りない（残り${game.manaLeft(y)}）`;
  openModal(`<img class="big" src="${img(card)}" alt=""><div class="txt">${card.text}${why ? '<br>' + why : ''}</div>
  <div class="btns">
   <button class="btn" id="mSummon" ${canS ? '' : 'disabled'}>召喚</button>
   <button class="btn" id="mMana" ${canM ? '' : 'disabled'}>マナに置く（+${card.cost}）</button>
   <button class="btn gray" onclick="closeModal()">とじる</button></div>`);
  $('mSummon').onclick = () => { closeModal(); ctl.summon(card); };
  $('mMana').onclick = () => { closeModal(); ctl.mana(card); };
}

// ---- 操作 ----
async function act(fn) { busy = true; selected = null; render(); await fn(); busy = false; render(); }
function doAttack(target) { const a = selected; selected = null; ctl.attack(a, target); }

// 効果の対象を選ぶ（あなた用）
function humanChoose(p, title, options, count) {
  return new Promise(resolve => {
    const chosen = new Set();
    openModal(`<h2>${title}</h2><div class="pickRow" id="pickRow"></div>
      <div class="btns"><button class="btn" id="pickOk" disabled>決定</button></div>`);
    options.forEach(c => {
      const el = cardEl(c); el.onclick = () => {
        if (chosen.has(c)) chosen.delete(c); else if (chosen.size < count) chosen.add(c);
        el.classList.toggle('on', chosen.has(c));
        $('pickOk').disabled = chosen.size !== count;
      };
      $('pickRow').appendChild(el);
    });
    $('pickOk').onclick = () => { closeModal(); resolve([...chosen]); };
  });
}

// ブロックするか選ぶ（あなた用）
function humanBlock(o, att, blockers) {
  return new Promise(resolve => {
    openModal(`<h2>${att.name}がお札を攻撃！<br>ブロックしますか？</h2><div class="txt" style="text-align:center">選んだカードは墓地へ</div><div class="pickRow" id="pickRow"></div>
      <div class="btns"><button class="btn gray" id="noBlock">ブロックしない</button></div>`);
    blockers.forEach(c => { const el = cardEl(c); el.onclick = () => { closeModal(); resolve(c); }; $('pickRow').appendChild(el); });
    $('noBlock').onclick = () => { closeModal(); resolve(null); };
  });
}

// ---- 進行 ----
async function nextTurn() {
  if (game.over) return;
  await game.startTurn();
  if (game.over) return;
  if (game.cur() === game.cpu) {
    if (OL.mode === 'host') { busy = false; render(); return; }   // 友達の操作を待つ
    busy = true; render();
    await AI.takeTurn(game);
    if (game.over) return;
    game.endTurn(); busy = false;
    return nextTurn();
  }
  busy = false; render();
}
$('endBtn').onclick = () => { if (busy || !game || game.over || game.cur() !== game.you) return; ctl.end(); };

function startGame(deck, online = false) {
  logs = []; selected = null; busy = false; ctl = localCtl;
  NAMES = online ? ['あなた', 'あいて'] : null;
  game = new Game(deck, {
    log: m => { addLog(m); if (online) OL.send({ t: 'log', m }); },
    update: () => { render(); TRACK.dirty(); if (online) OL.dirty(); },
    block: (o, att, bl) => o.id === 'you' ? humanBlock(o, att, bl)
      : online ? OL.askBlock(att, bl) : Promise.resolve(AI.block(game, o, att, bl)),
    choose: (p, t, o, n) => p.id === 'you' ? humanChoose(p, t, o, n)
      : online ? OL.askChoose(t, o, n) : Promise.resolve(AI.choose(game, p, t, o, n)),
    end: winner => {
      busy = true; render();
      TRACK.push();
      if (online) OL.sendEnd(winner.id === 'you');
      showResult(winner.id === 'you');
    },
  });
  if (online) { game.you.name = '\u0001A'; game.cpu.name = '\u0001B'; }
  $('start').hidden = true; $('game').hidden = false;
  game.log(online ? `\u0001A：${DECK_NAME[deck]}　\u0001B：${DECK_NAME[game.cpu.deckColor]}` : `あなた：${DECK_NAME[deck]}　CPU：${DECK_NAME[game.cpu.deckColor]}`);
  game.log(game.current === 0 ? (online ? '\u0001Aが先攻' : 'あなたが先攻') : (online ? '\u0001Bが先攻' : 'CPUが先攻'));
  TRACK.start(online ? 'room' : 'cpu', online ? OL.code : null);
  nextTurn();
}
function showResult(win) {
  setTimeout(() => openModal(`<div class="result">${win ? '勝ち！' : '負け…'}</div>
    <div class="btns"><button class="btn" onclick="closeModal();backToStart()">もどる</button></div>`), 600);
}
function backToStart() { if (OL.mode !== 'guest') TRACK.stop(); OL.close(); NAMES = null; ctl = localCtl; game = null; $('game').hidden = true; $('start').hidden = false; }

document.querySelectorAll('.deckBtn').forEach(b => b.onclick = () => startGame(b.dataset.deck));
$('ruleBtn').onclick = showRules; $('ruleBtn0').onclick = showRules;
$('modal').onclick = e => { if (e.target.id === 'modal' && !$('pickRow') && !$('modal').dataset.lock) closeModal(); };
