// 記録：アクセス数・開いている人・試合の様子をFirebaseに送る（画面には何も出さない）
const TRACK = {
  sid: Math.random().toString(36).slice(2, 10),
  key: null, kind: null, code: null, timer: null, last: 0,
  send(path, val, method = 'PUT') {
    if (!FB_CONFIG.databaseURL) return;
    fetch(`${FB_CONFIG.databaseURL}/${path}.json`, { method, body: JSON.stringify(val), keepalive: true }).catch(() => {});
  },
  today() { return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); },
  visit() {
    const inc = { '.sv': { increment: 1 } };
    TRACK.send('stats', { total: inc, ['days/' + TRACK.today()]: inc }, 'PATCH');
    TRACK.beat(); setInterval(TRACK.beat, 30000);
  },
  beat() { TRACK.send('online/' + TRACK.sid, { '.sv': 'timestamp' }); },

  // 試合（CPU戦と、友達対戦の部屋主の端末から送る）
  start(kind, code) {
    TRACK.kind = kind; TRACK.code = code || null;
    TRACK.key = (kind === 'cpu' ? 'cpu-' : 'room-' + code + '-') + TRACK.sid + '-' + Date.now().toString(36);
    TRACK.push();
  },
  dirty() {
    if (!TRACK.key || TRACK.timer) return;
    TRACK.timer = setTimeout(TRACK.push, Math.max(0, 1000 - (Date.now() - TRACK.last)));
  },
  push() {
    clearTimeout(TRACK.timer); TRACK.timer = null;
    if (!TRACK.key || !game || !game.players) return;
    TRACK.last = Date.now();
    const nm = TRACK.kind === 'cpu' ? { 'あなた': 'プレイヤー', 'CPU': 'CPU' } : { '\u0001A': '部屋主', '\u0001B': '参加者' };
    const fix = m => String(m).replaceAll('\u0001A', '部屋主').replaceAll('\u0001B', '参加者');
    const C = c => ({ id: c.id, n: c.name, t: c.tapped ? 1 : 0, s: c.sealed ? 1 : 0 });
    const P = p => ({ name: nm[p.name] || p.name, deck: p.deckColor, left: game.manaLeft(p), total: game.manaTotal(p),
      shields: p.shields.length, deckN: p.deck.length, hand: p.hand.map(c => c.id), field: p.field.map(C),
      grave: p.grave.map(c => c.id), mana: p.mana.map(c => c.id) });
    TRACK.send('games/' + TRACK.key, {
      kind: TRACK.kind, code: TRACK.code, t: { '.sv': 'timestamp' }, turn: game.turn, current: game.current,
      over: !!game.over, players: game.players.map(P), log: logs.slice(-8).map(fix),
    });
  },
  stop() { if (TRACK.key) { TRACK.push(); TRACK.key = null; } },
};
TRACK.visit();
