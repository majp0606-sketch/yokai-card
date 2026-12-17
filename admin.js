// 管理画面：アクセス数・プレイ中の試合・観戦
const $ = id => document.getElementById(id);
const DECK = { blue: '青紫', black: '黒' };
const ALIVE = 2 * 60e3;          // 2分以内に更新がある試合をプレイ中とみなす
firebase.initializeApp(FB_CONFIG);
const db = firebase.database(), auth = firebase.auth();
let games = {}, watching = null, offs = [];

$('loginBtn').onclick = () => auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(e => $('msg').textContent = 'ログインできませんでした');
$('logoutBtn').onclick = () => auth.signOut();
$('backBtn').onclick = () => { watching = null; showList(); };

auth.onAuthStateChanged(u => {
  offs.forEach(f => f()); offs = [];
  if (!u) { $('login').hidden = false; $('main').hidden = $('watch').hidden = true; return; }
  const ref = (path, fn) => { const r = db.ref(path); r.on('value', s => fn(s.val()), () => { $('msg').textContent = 'このアカウントでは見られません'; auth.signOut(); }); offs.push(() => r.off()); };
  ref('stats', v => { $('sTotal').textContent = (v && v.total) || 0; $('sToday').textContent = (v && v.days && v.days[today()]) || 0; });
  ref('online', v => {
    const now = Date.now(), old = now - 24 * 3600e3;
    $('sOnline').textContent = Object.values(v || {}).filter(t => t > now - 70e3).length;
    Object.entries(v || {}).forEach(([k, t]) => { if (t < old) db.ref('online/' + k).remove(); });   // 古い記録のそうじ
  });
  ref('games', v => {
    games = v || {};
    const old = Date.now() - 24 * 3600e3;
    Object.entries(games).forEach(([k, g]) => { if (g.t < old) db.ref('games/' + k).remove(); });
    watching ? showWatch() : showList();
  });
  $('login').hidden = true; showList();
});
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

function showList() {
  $('main').hidden = false; $('watch').hidden = true;
  const now = Date.now();
  const live = Object.entries(games).filter(([, g]) => !g.over && g.t > now - ALIVE).sort((a, b) => b[1].t - a[1].t);
  const box = $('games'); box.innerHTML = live.length ? '' : '<p class="none">なし</p>';
  live.forEach(([k, g]) => {
    const b = document.createElement('button');
    b.className = 'game ' + (g.kind === 'room' ? 'room' : '');
    const ps = g.players || [];
    b.innerHTML = `<span><span class="tag">${g.kind === 'room' ? '友達 ' + g.code : 'CPU戦'}</span>${ps.map(p => DECK[p.deck]).join(' vs ')}</span><small>${g.turn}ターン目</small>`;
    b.onclick = () => { watching = k; showWatch(); };
    box.appendChild(b);
  });
}

function showWatch() {
  const g = games[watching];
  $('main').hidden = true; $('watch').hidden = false;
  if (!g) { $('wTitle').textContent = '終わりました'; $('board').innerHTML = ''; return; }
  $('wTitle').textContent = `${g.kind === 'room' ? '友達対戦 ' + g.code : 'CPU戦'}　${g.turn}ターン目${g.over ? '（終了）' : ''}`;
  const im = (id, cls = '') => `<img class="${cls}" src="${id}.jpg" alt="">`;
  const side = (p, i) => `<div class="side ${g.current === i && !g.over ? 'cur' : ''}">
    <h3>${p.name}（${DECK[p.deck]}）<small>マナ ${p.left}/${p.total}・お札 ${p.shields}・山札 ${p.deckN}・墓地 ${(p.grave || []).length}</small></h3>
    <div class="row"><label>手札</label>${(p.hand || []).map(id => im(id)).join('')}</div>
    <div class="row field"><label>場</label>${(p.field || []).map(c => im(c.id, (c.t ? 't ' : '') + (c.s ? 's' : ''))).join('')}</div>
    <div class="row"><label>マナ</label>${(p.mana || []).map(id => im(id)).join('')}</div></div>`;
  const ps = g.players || [];
  $('board').innerHTML = (ps[1] ? side(ps[1], 1) : '') + `<div class="log">${(g.log || []).map(m => `<div>${m}</div>`).join('')}</div>` + (ps[0] ? side(ps[0], 0) : '');
}
setInterval(() => { if (!watching && !$('main').hidden) showList(); }, 15000);
