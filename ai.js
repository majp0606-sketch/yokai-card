// CPUの考え方
const AI = {
  wait: ms => new Promise(r => setTimeout(r, ms)),
  delay: 700,

  // 効果の対象を選ぶ（相手のカードなら強いもの、自分のカードならコストが高いもの）
  choose(game, p, title, options, count) {
    const score = c => (c.owner === p.id ? c.cost : game.effAtk(c) * 2 + c.hp + c.cost);
    return options.slice().sort((a, b) => score(b) - score(a)).slice(0, count);
  },

  // マナに置くカードを選ぶ（数字の合計がマナになる）
  manaCard(game, p) {
    if (p.hand.length === 0) return null;
    const total = game.manaTotal(p);
    if (total >= 8) return null;
    let best = null, bestVal = -1;
    for (const c of p.hand) {
      const rest = p.hand.filter(x => x !== c).sort((x, y) => y.cost - x.cost);
      let left = total + c.cost, val = 0, n = p.field.length;
      for (const x of rest) if (x.cost <= left && n < MAX_FIELD) { left -= x.cost; val += x.cost * 2 + x.atk + x.hp; n++; }
      val -= (c.atk + c.hp) * 0.3;
      if (val > bestVal) { bestVal = val; best = c; }
    }
    return best;
  },

  // ブロックするか決める（とどめを止めるときだけ、いちばん安いカードで）
  block(game, o, att, blockers) {
    if (o.shields.length > 0 && !(o.shields.length === 1 && has(att, 'break2'))) return null;
    return blockers.slice().sort((a, b) => a.cost - b.cost)[0];
  },

  async takeTurn(game, p = game.cpu) {
    const o = game.opp(p), W = () => AI.wait(AI.delay);
    await W();
    // 1. コストを置く
    const m = AI.manaCard(game, p);
    if (m && game.canPlaceMana(p)) { game.placeMana(p, m); await W(); }
    // 2. 召喚（コストが高い順に出せるだけ）
    for (;;) {
      if (game.over) return;
      const c = p.hand.filter(x => game.canSummon(p, x)).sort((a, b) => b.cost - a.cost)[0];
      if (!c) break;
      await game.summon(p, c); await W();
    }
    // 3. 攻撃
    for (;;) {
      if (game.over) return;
      const attackers = p.field.filter(c => game.canAttack(p, c));
      let best = null;
      for (const a of attackers) {
        const vt = game.validTargets(p);
        if (vt.shield && o.shields.length === 0) { best = { a, t: 'shield', s: 1000 }; break; }
        for (const d of vt.monsters) {
          const r = game.preview(a, d);
          let s = -1;
          if (r.defDies && !r.attDies) s = 50 + d.cost * 5;
          else if (r.defDies && r.attDies && d.cost >= a.cost) s = 20 + d.cost;
          if (s > (best ? best.s : 0)) best = { a, t: d, s };
        }
        if (vt.shield) {
          // 次の相手ターンにタダで倒されないなら、お札を攻撃
          const threat = Math.max(0, ...o.field.filter(x => !has(x, 'noAttack')).map(x => game.effAtk(x) + (has(x, 'fight') ? 1 : 0)));
          const safe = a.hp > threat || o.field.length === 0;
          const s = safe ? 30 : (o.shields.length <= 1 ? 25 : 0);
          if (s > (best ? best.s : 0)) best = { a, t: 'shield', s };
        }
      }
      if (!best) break;
      await game.attack(p, best.a, best.t); await W();
    }
  },
};
