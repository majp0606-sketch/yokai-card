// ルールの処理（画面には触らない）
const MAX_FIELD = 3;
const START_SHIELDS = 2;
const START_HAND = 4;

let uidSeq = 0;
function makeCard(base, owner) {
  return Object.assign({}, base, { uid: ++uidSeq, owner, tags: base.tags || [], fx: base.fx || {},
    tapped: false, sealed: false, fresh: false });
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const has = (c, t) => c.tags.includes(t);

class Game {
  // hooks: { choose(player, title, options, count) -> Promise<array>, log(msg), update(), end(winner) }
  constructor(youDeck, hooks) {
    this.hooks = hooks;
    const cpuDeck = youDeck === 'blue' ? 'black' : 'blue';
    this.players = [this.makePlayer('you', youDeck), this.makePlayer('cpu', cpuDeck)];
    this.turn = 0;
    this.current = Math.random() < 0.5 ? 0 : 1;
    this.firstPlayer = this.current;
    this.over = false;
  }
  makePlayer(id, deck) {
    const p = { id, deckColor: deck, name: id === 'you' ? 'あなた' : 'CPU',
      deck: shuffle(CARD_DATA[deck].map(c => makeCard(c, id))), hand: [], field: [], grave: [], shields: [], mana: [],
      manaPlaced: false, manaUsed: 0 };
    for (let i = 0; i < START_SHIELDS; i++) p.shields.push(p.deck.pop());
    for (let i = 0; i < START_HAND; i++) p.hand.push(p.deck.pop());
    return p;
  }
  get you() { return this.players[0]; }
  get cpu() { return this.players[1]; }
  cur() { return this.players[this.current]; }
  opp(p) { return p === this.players[0] ? this.players[1] : this.players[0]; }
  log(m) { this.hooks.log && this.hooks.log(m); }
  upd() { this.hooks.update && this.hooks.update(); }

  // ---- ターン ----
  async startTurn() {
    const p = this.cur();
    this.turn++;
    p.field.forEach(c => { c.tapped = false; c.fresh = false; });
    p.manaPlaced = false; p.manaUsed = 0;
    const skipDraw = this.turn === 1;
    if (!skipDraw) {
      if (p.deck.length === 0) { this.log(`${p.name}は山札がなくて引けない！`); return this.finish(this.opp(p)); }
      p.hand.push(p.deck.pop());
    }
    this.log(`${p.name}のターン${skipDraw ? '（先攻は1ターン目に引かない）' : ''}`);
    this.upd();
  }
  endTurn() {
    if (this.over) return;
    const p = this.cur();
    p.field.forEach(c => { c.sealed = false; });
    this.current = 1 - this.current;
    this.upd();
  }
  finish(winner) {
    if (this.over) return;
    this.over = true; this.upd();
    this.hooks.end && this.hooks.end(winner);
  }

  // ---- コストと召喚 ----
  manaTotal(p) { return p.mana.reduce((s, c) => s + c.cost, 0); }
  manaLeft(p) { return this.manaTotal(p) - p.manaUsed; }
  canPlaceMana(p) { return !this.over && p === this.cur() && !p.manaPlaced && p.hand.length > 0; }
  placeMana(p, card) {
    if (!this.canPlaceMana(p)) return false;
    p.hand.splice(p.hand.indexOf(card), 1);
    p.mana.push(card); p.manaPlaced = true;
    this.log(`${p.name}は${card.name}をマナに置いた（マナ${this.manaTotal(p)}）`);
    this.upd(); return true;
  }
  canSummon(p, card) {
    return !this.over && p === this.cur() && p.hand.includes(card) && p.field.length < MAX_FIELD && card.cost <= this.manaLeft(p);
  }
  async summon(p, card) {
    if (!this.canSummon(p, card)) return false;
    p.hand.splice(p.hand.indexOf(card), 1);
    p.manaUsed += card.cost;
    card.tapped = false; card.sealed = false; card.fresh = true;
    p.field.push(card);
    this.log(`${p.name}は${card.name}を召喚`);
    this.upd();
    if (card.fx.summon) await this.runEffect(p, card, card.fx.summon);
    this.upd(); return true;
  }

  // ---- 攻撃 ----
  canAttack(p, c) {
    return !this.over && p === this.cur() && p.field.includes(c) && !c.tapped && !c.sealed && !has(c, 'noAttack') && (!c.fresh || has(c, 'haste'));
  }
  validTargets(p) {
    const o = this.opp(p);
    const taunts = o.field.filter(c => has(c, 'taunt'));
    const mons = (taunts.length ? taunts : o.field).filter(c => !has(c, 'stealth'));
    return { monsters: mons, shield: taunts.length === 0 };
  }
  effAtk(c) {
    const p = this.players.find(x => x.id === c.owner); const o = this.opp(p);
    let a = c.atk;
    if (has(c, 'ally') && p.field.length > 1) a += 1;
    if (has(c, 'outnumber') && o.field.length > p.field.length) a += 2;
    return a;
  }
  canCounter(c) { return !c.tapped && !c.sealed; }
  // 戦闘の予想（AIと画面表示で使う）
  preview(att, def) {
    const counter = this.canCounter(def);
    let a = this.effAtk(att) + (has(att, 'fight') ? 1 : 0) - (counter && has(def, 'weaken') ? 1 : 0);
    let d = counter ? this.effAtk(def) + (has(def, 'fight') ? 1 : 0) - (has(att, 'weaken') ? 1 : 0) : 0;
    a = Math.max(0, a); d = Math.max(0, d);
    return { counter, a, d, defDies: a >= def.hp, attDies: counter && d >= att.hp };
  }
  async attack(p, att, target) {
    if (!this.canAttack(p, att)) return false;
    const o = this.opp(p); const vt = this.validTargets(p);
    if (target === 'shield') {
      if (!vt.shield) return false;
      att.tapped = true;
      const blockers = o.field.filter(c => this.canCounter(c));
      if (blockers.length && this.hooks.block) {
        const b = await this.hooks.block(o, att, blockers);
        if (b && blockers.includes(b)) {
          this.log(`${b.name}がブロック！`);
          await this.destroy(b, `${b.name}は墓地へ`);
          this.upd(); return true;
        }
      }
      if (o.shields.length === 0) { this.log(`${att.name}の直接攻撃！`); this.upd(); return this.finish(p); }
      const n = Math.min(has(att, 'break2') ? 2 : 1, o.shields.length);
      for (let i = 0; i < n; i++) o.hand.push(o.shields.pop());
      this.log(`${att.name}が${o.name}のお札を${n}枚めくった（残り${o.shields.length}）`);
      this.upd(); return true;
    }
    if (!vt.monsters.includes(target)) return false;
    const r = this.preview(att, target);
    att.tapped = true;
    let msg = `${att.name}（${r.a}）→ ${target.name}（HP${target.hp}）`;
    msg += r.counter ? `、反撃${r.d}` : '、反撃できない';
    this.log(msg);
    this.upd();
    if (r.defDies) await this.destroy(target, `${target.name}が倒れた`);
    if (r.attDies) await this.destroy(att, `${att.name}が倒れた`);
    this.upd(); return true;
  }
  async destroy(c, msg) {
    const p = this.players.find(x => x.id === c.owner);
    const i = p.field.indexOf(c); if (i < 0) return;
    p.field.splice(i, 1);
    c.tapped = false; c.sealed = false; c.fresh = false;
    p.grave.push(c);
    this.log(msg || `${c.name}が倒れた`);
    this.upd();
    if (c.fx.death) await this.runEffect(p, c, c.fx.death);
  }

  // ---- 効果 ----
  draw(p, n) {
    let k = 0;
    for (let i = 0; i < n && p.deck.length; i++) { p.hand.push(p.deck.pop()); k++; }
    if (k) this.log(`${p.name}はカードを${k}枚引いた`);
  }
  async pick(p, title, options, count) {
    if (!options.length) return [];
    count = Math.min(count, options.length);
    const r = await this.hooks.choose(p, title, options, count);
    return r.slice(0, count);
  }
  async runEffect(p, src, e) {
    if (this.over) return;
    const o = this.opp(p);
    switch (e.type) {
      case 'draw': this.draw(p, e.n); break;
      case 'seal': {
        const opts = o.field.filter(c => !c.sealed);
        const sel = await this.pick(p, `${src.name}：封じる相手を選んでください`, opts, e.n);
        sel.forEach(c => { c.sealed = true; this.log(`${c.name}を封じた`); });
        break; }
      case 'destroyIf': {
        const opts = o.field.filter(c => e.cond === 'atkLE' ? this.effAtk(c) <= e.v : c.hp <= e.v);
        const sel = await this.pick(p, `${src.name}：倒す相手を選んでください`, opts, 1);
        for (const c of sel) await this.destroy(c, `${src.name}の効果で${c.name}が倒れた`);
        break; }
      case 'destroyAllHp1': {
        const list = o.field.filter(c => c.hp === 1);
        if (!list.length) this.log(`${src.name}：HP1の相手はいない`);
        for (const c of list) await this.destroy(c, `${src.name}の効果で${c.name}が倒れた`);
        break; }
      case 'destroyTopAtk': {
        if (!o.field.length) break;
        const top = Math.max(...o.field.map(c => this.effAtk(c)));
        const sel = await this.pick(p, `${src.name}：倒す相手を選んでください`, o.field.filter(c => this.effAtk(c) === top), 1);
        for (const c of sel) await this.destroy(c, `${src.name}の効果で${c.name}が倒れた`);
        break; }
      case 'bounce': {
        const sel = await this.pick(p, `${src.name}：手札に戻す相手を選んでください`, o.field.slice(), 1);
        sel.forEach(c => { o.field.splice(o.field.indexOf(c), 1); c.tapped = c.sealed = false; o.hand.push(c); this.log(`${c.name}を${o.name}の手札に戻した`); });
        break; }
      case 'returnGrave': {
        const sel = await this.pick(p, `${src.name}：手札に戻すカードを選んでください`, p.grave.filter(c => c !== src), 1);
        sel.forEach(c => { p.grave.splice(p.grave.indexOf(c), 1); p.hand.push(c); this.log(`${c.name}を墓地から手札に戻した`); });
        break; }
      case 'addShield':
        if (p.deck.length) { p.shields.push(p.deck.pop()); this.log(`${p.name}のお札が1枚増えた（${p.shields.length}枚）`); }
        break;
      case 'discardRandom':
        if (o.hand.length) { const c = o.hand.splice(Math.floor(Math.random() * o.hand.length), 1)[0]; o.grave.push(c); this.log(`${o.name}は${c.name}を捨てた`); }
        break;
      case 'discardChoose': {
        const sel = await this.pick(p, `${src.name}：捨てさせるカードを選んでください`, o.hand.slice(), 1);
        sel.forEach(c => { o.hand.splice(o.hand.indexOf(c), 1); o.grave.push(c); this.log(`${o.name}は${c.name}を捨てた`); });
        break; }
    }
    this.upd();
  }
}
if (typeof module !== 'undefined') module.exports = { Game, MAX_FIELD };
