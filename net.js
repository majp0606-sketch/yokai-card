// 通信（PeerJS）：合言葉4桁で部屋を作る・入る
const NET = {
  peer: null, conn: null, onData: null, onClose: null,
  id: code => 'yokai-card-' + code,
  errText(e) {
    if (e && e.type === 'peer-unavailable') return '部屋が見つかりません。数字を確かめてね';
    return '通信できませんでした。電波のいい所でもう一度ためしてね';
  },
  // 部屋を作る：onCode(合言葉) → 友達が来たら onJoin()
  host(onCode, onJoin, onErr, tries = 0) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    const peer = new Peer(NET.id(code), { debug: 0 });
    NET.peer = peer;
    peer.on('open', () => onCode(code));
    peer.on('connection', c => {
      if (NET.conn) { c.on('open', () => c.close()); return; }   // 3人目は入れない
      NET.setup(c, onJoin);
    });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); NET.host(onCode, onJoin, onErr, tries + 1); }
      else if (!NET.conn) onErr(NET.errText(e));
    });
  },
  // 部屋に入る
  join(code, onJoin, onErr) {
    const peer = new Peer({ debug: 0 });
    NET.peer = peer;
    const timer = setTimeout(() => { if (!(NET.conn && NET.conn.open)) { NET.close(); onErr(NET.errText()); } }, 15000);
    peer.on('open', () => {
      NET.setup(peer.connect(NET.id(code), { reliable: true, serialization: 'json' }), () => { clearTimeout(timer); onJoin(); });
    });
    peer.on('error', e => { clearTimeout(timer); NET.close(); onErr(NET.errText(e)); });
  },
  setup(c, onOpen) {
    NET.conn = c;
    c.on('open', onOpen);
    c.on('data', d => NET.onData && NET.onData(d));
    c.on('close', () => NET.onClose && NET.onClose());
    c.on('error', () => NET.onClose && NET.onClose());
  },
  send(m) { if (NET.conn && NET.conn.open) NET.conn.send(m); },
  close() {
    NET.onData = NET.onClose = null;
    try { NET.conn && NET.conn.close(); } catch (e) {}
    try { NET.peer && NET.peer.destroy(); } catch (e) {}
    NET.conn = NET.peer = null;
  },
};
