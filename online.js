// 友達対戦：親の端末でゲームを動かし、子の端末は画面を映して操作を送る
const OL = {
  mode: null,          // 'host'（部屋を作った人）| 'guest'（入った人）| null
  pending: {}, reqId: 0, queue: Promise.resolve(), dirtyTimer: null,

  // ---- メニュー ----
  menu() {
    openModal(`<h2>友達と対戦</h2><div class="txt" style="text-align:center">スマホどうしで対戦できます</div>
      <div class="btns"><button class="btn" id="olMake">部屋を作る</button><button class="btn" id="olJoin">部屋に入る</button></div>
      <div class="btns"><button class="btn gray" onclick="closeModal()">とじる</button></div>`);
    $('olMake').onclick = OL.makeMenu; $('olJoin').onclick = OL.joinMenu;
  },
  makeMenu() {
    openModal(`<h2>使うデッキは？</h2><div class="decks small">
      <button class="deckBtn blue" data-d="blue"><img src="b19.jpg" alt=""><span>青紫「妖怪」</span></button>
      <button class="deckBtn black" data-d="black"><img src="k19.jpg" alt=""><span>黒「怨霊」</span></button></div>
      <div class="btns"><button class="btn gray" onclick="closeModal()">やめる</button></div>`);
    document.querySelectorAll('[data-d]').forEach(b => b.onclick = () => OL.make(b.dataset.d));
  },
  make(deck) {
    OL.lock(`<h2>部屋を作っています…</h2>`);
    NET.host(code => {
      OL.code = code;
      OL.lock(`<h2>合言葉</h2><div class="code">${code}</div><div class="txt" style="text-align:center">友達に伝えて「部屋に入る」で入れてもらってね<br>待っています…</div>`);
    }, () => {
      OL.mode = 'host'; OL.listen();
      $('modal').dataset.lock = ''; closeModal();
      startGame(deck, true); OL.flush();
    }, OL.fail);
  },
  joinMenu() {
    openModal(`<h2>合言葉を入れてね</h2><input id="olCode" class="codeIn" type="tel" inputmode="numeric" maxlength="4" placeholder="0000">
      <div class="btns"><button class="btn" id="olGo">入る</button><button class="btn gray" onclick="closeModal()">やめる</button></div>`);
    const inp = $('olCode'); inp.focus();
    $('olGo').onclick = () => {
      const code = inp.value.replace(/\D/g, '');
      if (code.length !== 4) { inp.focus(); return; }
      OL.lock(`<h2>つないでいます…</h2>`);
      NET.join(code, () => { OL.mode = 'guest'; logs = []; game = null; OL.listen(); OL.lock(`<h2>つながった！</h2><div class="txt" style="text-align:center">始まるのを待っています…</div>`); }, OL.fail);
    };
  },
  // とじられない画面（キャンセルだけできる）
  lock(html) {
    $('modal').dataset.lock = '1';
    openModal(html + `<div class="btns"><button class="btn gray" id="olCancel">やめる</button></div>`);
    $('olCancel').onclick = () => { OL.close(); closeModal(); };
  },
  fail(msg) {
    OL.close();
    openModal(`<h2>${msg}</h2><div class="btns"><button class="btn gray" onclick="closeModal()">とじる</button></div>`);
  },
  close() { NET.close(); OL.mode = null; OL.pending = {}; $('modal').dataset.lock = ''; },

  listen() {
    NET.onData = d => OL.mode === 'host' ? OL.hostData(d) : OL.guestData(d);
    NET.onClose = () => {
      if (!OL.mode) return;
      const playing = game && !game.over;
      OL.close();
      if (playing) {
        busy = true; render();
        openModal(`<h2>接続が切れました</h2><div class="btns"><button class="btn" onclick="closeModal();backToStart()">もどる</button></div>`);
      } else if (!game) closeModal();
    };
  },
  send(m) { NET.send(m); },

  // ===== 親（ゲームを動かす側） =====
  card(c) { return Object.assign({}, c, { owner: c.owner === 'you' ? 'cpu' : 'you' }); },
  snapshot() {   // 子から見た向きにする（手札・山札・お札の中身は見せない）
    const P = (p, self) => ({
      id: p.id === 'you' ? 'cpu' : 'you', deckColor: p.deckColor, name: p.name,
      deck: p.deck.length, shields: p.shields.length, hand: self ? p.hand.map(OL.card) : p.hand.length,
      field: p.field.map(OL.card), grave: p.grave.map(OL.card), mana: p.mana.map(OL.card),
      manaPlaced: p.manaPlaced, manaUsed: p.manaUsed,
    });
    return { players: [P(game.cpu, true), P(game.you, false)], current: 1 - game.current, turn: game.turn, over: game.over };
  },
  dirty() { if (!OL.dirtyTimer) OL.dirtyTimer = setTimeout(OL.flush, 0); },
  flush() { clearTimeout(OL.dirtyTimer); OL.dirtyTimer = null; if (game && OL.mode === 'host') OL.send({ t: 'state', s: OL.snapshot() }); },
  ask(kind, data) {
    OL.flush();
    const id = ++OL.reqId;
    return new Promise(res => { OL.pending[id] = res; OL.send(Object.assign({ t: 'ask', id, kind }, data)); });
  },
  async askChoose(title, options, count) {
    const uids = await OL.ask('choose', { title, opts: options.map(OL.card), count });
    return options.filter(c => (uids || []).includes(c.uid));
  },
  async askBlock(att, blockers) {
    const uid = await OL.ask('block', { att: OL.card(att), opts: blockers.map(OL.card) });
    return blockers.find(c => c.uid === uid) || null;
  },
  sendEnd(hostWon) { OL.flush(); OL.send({ t: 'end', hostWon }); },
  hostData(d) {
    if (d.t === 'ans') { const r = OL.pending[d.id]; delete OL.pending[d.id]; if (r) r(d.v); return; }
    if (d.t === 'act') OL.queue = OL.queue.then(() => OL.doAct(d)).catch(e => console.error(e));
  },
  async doAct(d) {
    const g = game, p = g && g.cpu;
    if (g && !g.over && g.cur() === p) {
      const find = (list, u) => list.find(c => c.uid === u);
      if (d.a === 'summon') { const c = find(p.hand, d.u); if (c) await g.summon(p, c); }
      else if (d.a === 'mana') { const c = find(p.hand, d.u); if (c) g.placeMana(p, c); }
      else if (d.a === 'attack') {
        const a = find(p.field, d.u), t = d.target === 'shield' ? 'shield' : find(g.you.field, d.target);
        if (a && t) await g.attack(p, a, t);
      } else if (d.a === 'end') { g.endTurn(); await nextTurn(); }
    }
    OL.flush(); OL.send({ t: 'ack' });
  },

  // ===== 子（画面を映す側） =====
  mirror(s) {
    const g = Object.create(Game.prototype);
    const fill = v => Array.isArray(v) ? v : Array(v).fill(0);
    g.hooks = {}; g.turn = s.turn; g.current = s.current; g.over = s.over;
    g.players = s.players.map(p => Object.assign({}, p, { deck: fill(p.deck), shields: fill(p.shields), hand: fill(p.hand) }));
    return g;
  },
  netCtl: {
    summon: c => OL.guestAct({ a: 'summon', u: c.uid }),
    mana: c => OL.guestAct({ a: 'mana', u: c.uid }),
    attack: (a, t) => OL.guestAct({ a: 'attack', u: a.uid, target: t === 'shield' ? 'shield' : t.uid }),
    end: () => OL.guestAct({ a: 'end' }),
  },
  guestAct(m) { busy = true; selected = null; render(); OL.send(Object.assign({ t: 'act' }, m)); },
  async guestData(d) {
    if (d.t === 'state') {
      const first = !game;
      const selUid = selected && selected.uid;
      game = OL.mirror(d.s);
      selected = selUid ? game.you.field.find(c => c.uid === selUid) || null : null;
      if (first) {
        busy = false; NAMES = ['あいて', 'あなた']; ctl = OL.netCtl; renderLog();
        $('modal').dataset.lock = ''; closeModal();
        $('start').hidden = true; $('game').hidden = false;
      }
      render();
    } else if (d.t === 'log') addLog(d.m);
    else if (d.t === 'ack') { busy = false; render(); }
    else if (d.t === 'ask') {
      let v;
      if (d.kind === 'choose') v = (await humanChoose(game.you, d.title, d.opts, d.count)).map(c => c.uid);
      else { const b = await humanBlock(game.you, d.att, d.opts); v = b ? b.uid : null; }
      OL.send({ t: 'ans', id: d.id, v });
    } else if (d.t === 'end') { busy = true; render(); showResult(!d.hostWon); }
  },
};
$('friendBtn').onclick = OL.menu;
