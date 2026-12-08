// 遊戲控制器：Flask 回傳的事件 → 依固定順序（確認 → 突顯 → 播放 → 固定結果 → 恢復操作）演出。
// 規則判斷一律在伺服器；這裡只相信回傳的 events / state。
import { api } from './api.js';
import { Hud, esc, pn } from './hud.js';
import { PLAYER_STYLES, pairText } from './consts.js';

const $ = (id) => document.getElementById(id);
const hud = new Hud();
let world = null;
const G = { state: null, shown: null, busy: false, auto: true, view: 'overview', menuOpen: true, count: 2, confirmRestart: false, sequences: 0 };

// ---------- 3D 初始化（失敗時退回純文字盤面，遊戲照樣能玩） ----------
async function initWorld() {
  try {
    const { World } = await import('./scene.js');
    world = new World($('gl'));
    const imgs = await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `/static/images/front_${i + 1}.png`; })));
    world.setImages(imgs);
    window.addEventListener('resize', () => world.resize());
    new ResizeObserver(() => world.resize()).observe($('canvasBox'));
  } catch (e) {
    console.error(e); world = null; $('noGL').hidden = false;
  }
}

// ---------- 設定畫面 ----------
function renderNameInputs() {
  const box = $('nameInputs'), old = [...box.querySelectorAll('input')].map((i) => i.value);
  box.innerHTML = '';
  for (let i = 0; i < G.count; i++) {
    const row = document.createElement('div'); row.className = 'nrow';
    row.innerHTML = `<label for="pn${i}"><span style="color:${PLAYER_STYLES[i].css}">${PLAYER_STYLES[i].glyph}</span>玩家 ${i + 1}</label><input id="pn${i}" maxlength="12" placeholder="預設：玩家 ${i + 1}" autocomplete="off">`;
    row.querySelector('input').value = old[i] || '';
    box.appendChild(row);
  }
}
$('countSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-n]'); if (!b) return;
  G.count = +b.dataset.n;
  $('countSeg').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderNameInputs();
});
function showOverlay(id, on) { $(id).hidden = !on; if (id === 'setup') G.menuOpen = on; }
const anyOverlay = () => !$('setup').hidden || !$('result').hidden || !$('rules').hidden;

$('setupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const names = [...$('nameInputs').querySelectorAll('input')].map((i) => i.value);
  $('btnStart').disabled = true; $('setupErr').textContent = '';
  const r = await api.newGame(names);
  $('btnStart').disabled = false;
  if (!r.ok) { $('setupErr').textContent = r.error.message; return; }
  showOverlay('setup', false);
  await startGame(r.state, { intro: true });
});

// ---------- 開局／重開 ----------
async function startGame(st, { intro }) {
  G.sequences++;
  if (world) { world.tw.skipping = false; world.tw.finishAll(); }
  G.state = G.shown = st; G.busy = false;
  showOverlay('result', false);
  hud.clearLog(); hud.setCursor(0);
  if (world) {
    world.buildSeats(st.players.map((p) => p.name));
    world.applyState(st);
    world.cursor(0);
    world.view = 'overview'; setViewButtons('overview');
  }
  hud.render(st);
  hud.pushLog(`新局開始：${st.players.map((p) => pn(st, p.index)).join('、')}；${pn(st, st.current)} 先翻。`);
  hud.say(`新局開始，${pn(st, st.current)} 先翻第 1 張。`);
  if (world && intro) await playIntro();
  $('gl').focus({ preventScroll: true });
}
async function playIntro() {
  const end = world.poses.overview;
  const start = { ...end, dist: end.dist * 1.7, pitch: 0.32, yaw: 0.5 };
  world.rig.set(start);
  G.busy = true; hud.render(G.shown, { busy: true });
  $('btnSkipIntro').hidden = false;
  const seq = G.sequences;
  await world.camTo(end, 2600);
  $('btnSkipIntro').hidden = true;
  if (seq !== G.sequences) return;
  world.tw.skipping = false; world.rig.set(world.poses[world.view]);
  G.busy = false; hud.render(G.state);
}
$('btnSkipIntro').addEventListener('click', skipAnim);

// ---------- 翻牌 ----------
async function onPick(pos, from = 'canvas') {
  hud.setCursor(pos); world && world.cursor(pos);
  const st = G.state;
  if (!st || anyOverlay()) return;
  if (G.busy) { hud.toast('演出進行中，請稍候（可按「跳過動畫」）', true); return; }
  if (st.phase === 'finished') { hud.toast('本局已結束，請重新開局'); return; }
  if (!st.legal.includes(pos)) {          // 拒絕：只標示原因，不播成功演出
    const c = st.cards[pos];
    const why = c.state === 'matched' ? `${pos + 1} 號已配對完成，不能再翻` : `${pos + 1} 號已翻開，同一張牌不能配自己`;
    hud.toast(why, true); hud.say(`❌ ${why}`, 'bad'); world && world.shake(pos);
    return;
  }
  G.busy = true; hud.render(G.shown, { busy: true });   // 同步上鎖：快速連點只有第一下有效
  const r = await api.flip(st.game_id, pos, st.current, st.version);
  if (!r.ok) {
    hud.toast(r.error.message, true); hud.say(`❌ ${r.error.message}`, 'bad');
    let auth = r.state;
    if (!auth && r.error.code === 'network') { const s2 = await api.state(st.game_id); auth = s2.ok ? s2.state : null; }
    if (world) world.tw.skipping = false;
    if (auth) { G.state = G.shown = auth; world && world.applyState(auth); }
    G.busy = false; hud.render(G.state); return;
  }
  await playEvents(r.events, r.state);
}

function descendFrom(st) { return JSON.parse(JSON.stringify(st)); }

async function playEvents(events, st) {
  const seq = ++G.sequences, prev = G.state;
  const shown = descendFrom(prev);            // HUD 顯示用：演出時逐步推進
  G.shown = shown;
  const W = world, tw = W && W.tw;
  const base = () => W.poses[W.view];
  const live = () => seq === G.sequences;
  try {
    for (const ev of events) {
      if (!live()) return;
      if (ev.type === 'flip') {
        const who = pn(prev, ev.player), n = ev.pos + 1;
        // ① 確認動作
        hud.say(`${who} 翻第 ${ev.second ? 2 : 1} 張：${n} 號…`);
        shown.cards[ev.pos] = { pos: ev.pos, state: 'up', pair_id: ev.pair_id };
        shown.legal = shown.legal.filter((p) => p !== ev.pos); hud.render(shown, { busy: true });
        if (W) {
          // ② 突顯作用對象
          W.glow(ev.pos, true);
          const second = ev.second, other = prev.cards.find((c) => c.state === 'up');
          const targets = second && other ? [other.pos, ev.pos] : [ev.pos];
          // ③ 播放揭示（鏡頭、搜查員指向、翻面）
          await Promise.all([G.auto ? W.camTo(W.focusPose(targets), 400) : null, W.point(ev.player, ev.pos, 300)]);
          W.setFace(ev.pos, ev.pair_id); await W.flip(ev.pos, true, 520);
          W.glow(ev.pos, false);
        }
        // ④ 固定結果
        hud.say(`${who} 翻開 ${n} 號：${pairText(ev.pair_id)}`); hud.pushLog(`${who} 翻 ${n} 號 → ${pairText(ev.pair_id)}`);
        if (W && !ev.second) { await tw.sleep(120); if (G.auto) W.camTo(base(), 380); W.relax(ev.player); }
      } else if (ev.type === 'match') {
        const [a, b] = ev.pos, who = pn(prev, ev.player);
        hud.say(`✅ ${a + 1} 與 ${b + 1} 號配對成功！${who} +${ev.delta}（共 ${ev.score} 分），可繼續翻牌。`, 'good');
        if (W) {
          W.glow(a, true); W.glow(b, true); await tw.sleep(180); W.glow(a, false); W.glow(b, false);
          W.setFace(a, ev.pair_id, ev.player); W.setFace(b, ev.pair_id, ev.player);
          await Promise.all([W.lock(a, ev.player), W.lock(b, ev.player)]);       // 雙勾框
          if (G.auto) W.camTo(base(), 450);
          await W.flySeal(ev.player, [a, b], ev.score - 1, 620);                   // 得分章移到對應玩家
          W.setBoard(ev.player, ev.score, true); W.relax(ev.player);
        }
        shown.cards[a] = { pos: a, state: 'matched', pair_id: ev.pair_id, owner: ev.player };
        shown.cards[b] = { pos: b, state: 'matched', pair_id: ev.pair_id, owner: ev.player };
        shown.players[ev.player].score = ev.score; shown.matched_pairs++; hud.render(shown, { busy: true });
        hud.pushLog(`${who} 配對 ${a + 1}＆${b + 1}（${pairText(ev.pair_id)}）+1 → ${ev.score} 分${ev.keeps_turn ? '，續翻' : ''}`);
      } else if (ev.type === 'mismatch') {
        const [a, b] = ev.pos, from = pn(prev, ev.from), to = pn(prev, ev.to);
        hud.say(`❌ ${a + 1} 號（${pairText(ev.pairs[0])}）≠ ${b + 1} 號（${pairText(ev.pairs[1])}）：配對失敗，換 ${to}。`, 'bad');
        if (W) {
          await tw.sleep(ev.hold_ms);                                              // 0.8 秒展示（來源規則）
          const back = [W.flip(a, false, 450), W.flip(b, false, 450)];
          if (G.auto) W.camTo(base(), 450);
          await tw.sleep(260);
          const lamp = W.moveLamp(ev.to, 620);                                     // 交棒燈從一席移至另一席
          await Promise.all([...back, lamp]);
          W.clearFace(a); W.clearFace(b); W.relax(ev.from);
          W.setActiveRings(ev.to); W.setBoard(ev.from, shown.players[ev.from].score, false); W.setBoard(ev.to, shown.players[ev.to].score, true);
        }
        shown.cards[a] = { pos: a, state: 'down' }; shown.cards[b] = { pos: b, state: 'down' };
        shown.current = ev.to; shown.legal = shown.cards.filter((c) => c.state !== 'matched').map((c) => c.pos); hud.render(shown, { busy: true });
        hud.pushLog(`${from} 失敗（${a + 1}≠${b + 1}），換 ${to}`);
      } else if (ev.type === 'game_over') {
        hud.say('全部配對完成，結算中…', 'good');
        if (W) {
          W.setActiveRings(null);
          await (G.auto ? W.camTo(base(), 500) : tw.sleep(100));
          const win = ev.winners;
          const lampP = W.moveLamp(win[0], 600);
          await Promise.all([lampP, ...win.map((w) => W.hop(w))]);
          W.confetti(PLAYER_STYLES[win[0]].color);
          await tw.sleep(1100);                                                    // 先讓玩家看到最終棋面
        }
      }
    }
  } finally {
    if (live()) {
      if (tw) tw.skipping = false;
      // 保險：不管演出被跳過、被截斷或背景分頁暫停，最後一定對齊權威狀態
      G.state = G.shown = st; W && W.applyState(st);
      W && W.cursor(hud.cursor);
      G.busy = false; hud.render(st);
      if (st.phase === 'finished') showResult(st);
    }
  }
}

function showResult(st) {
  const top = Math.max(...st.players.map((p) => p.score));
  const w = st.winners;
  $('resultText').innerHTML = w.length === 1
    ? `恭喜 <span style="color:${PLAYER_STYLES[w[0]].css}">${PLAYER_STYLES[w[0]].glyph} ${esc(st.players[w[0]].name)}</span> 以 ${top} 分獲勝！`
    : `平手！共同冠軍：${w.map((i) => `${PLAYER_STYLES[i].glyph} ${esc(st.players[i].name)}`).join('、')}（各 ${top} 分）`;
  const sorted = [...st.players].sort((a, b) => b.score - a.score);
  let rank = 0, last = null;
  $('rank').innerHTML = sorted.map((p, i) => { if (p.score !== last) { rank = i + 1; last = p.score; } return `<li style="--c:${PLAYER_STYLES[p.index].css}"><span>第 ${rank} 名</span><span>${PLAYER_STYLES[p.index].glyph} ${esc(p.name)}</span><b>${p.score} 分</b></li>`; }).join('');
  $('resultMeta').textContent = `8 對全部配完，分數合計 ${st.players.reduce((s, p) => s + p.score, 0)}；總翻牌 ${st.players.reduce((s, p) => s + p.flips, 0)} 次。`;
  showOverlay('result', true); $('btnAgain').focus();
}

// ---------- 跳過、回到前景 ----------
function skipAnim() {
  if (!world) return;
  world.tw.skipping = true; world.tw.finishAll();   // 所有補間立刻到終點；序列尾端會套用權威狀態
  if (!G.busy) { world.tw.skipping = false; }
  $('btnSkipIntro').hidden = true;
}
$('btnSkip').addEventListener('click', skipAnim);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !world) return;
  if (G.busy) skipAnim();                            // 背景暫停的演出：立即對齊
  else if (G.state) { world.applyState(G.state); world.rig.set(world.poses[world.view]); }
});

// ---------- 視角與開關 ----------
function setViewButtons(v) { document.querySelectorAll('#camBar [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v))); }
function setView(v) { if (!world) return; G.view = v; setViewButtons(v); world.setView(v, 400); }
document.querySelectorAll('#camBar [data-view]').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
function toggleAuto() { G.auto = !G.auto; $('btnAuto').setAttribute('aria-pressed', String(G.auto)); hud.toast(G.auto ? '自動運鏡：開' : '自動運鏡：關（鏡頭固定）'); }
$('btnAuto').addEventListener('click', toggleAuto);
$('btnLow').addEventListener('click', () => { const on = $('btnLow').getAttribute('aria-pressed') !== 'true'; $('btnLow').setAttribute('aria-pressed', String(on)); world && world.setLowPerf(on); hud.toast(on ? '低效能模式：已減少陰影、粒子與背景裝飾' : '已恢復一般畫質'); });

// ---------- 規則、重開、回設定 ----------
const openRules = () => showOverlay('rules', true);
$('btnRules').addEventListener('click', openRules); $('btnRules2').addEventListener('click', openRules);
$('btnRulesClose').addEventListener('click', () => { showOverlay('rules', false); });
async function restart() {
  if (!G.state) return;
  const r = await api.restart(G.state.game_id);
  if (!r.ok) { hud.toast(r.error.message, true); return; }
  await startGame(r.state, { intro: false });
  hud.toast('已重新開局：分數歸零、牌重新洗過');
}
$('btnRestart').addEventListener('click', () => {
  if (G.state && G.state.phase !== 'finished' && G.state.matched_pairs + G.state.cards.filter((c) => c.state === 'up').length > 0 && !G.confirmRestart) {
    G.confirmRestart = true; $('btnRestart').textContent = '再按一次確認重開';
    setTimeout(() => { G.confirmRestart = false; $('btnRestart').textContent = '重新開局'; }, 3000); return;
  }
  G.confirmRestart = false; $('btnRestart').textContent = '重新開局'; restart();
});
$('btnAgain').addEventListener('click', restart);
$('btnViewBoard').addEventListener('click', () => showOverlay('result', false));
const toMenu = () => { G.sequences++; if (world) { world.tw.skipping = false; world.tw.finishAll(); } G.busy = false; showOverlay('result', false); showOverlay('setup', true); $('pn0').focus(); };
$('btnMenu').addEventListener('click', toMenu); $('btnMenu2').addEventListener('click', toMenu);

// ---------- 輸入：滑鼠／觸控／鍵盤 ----------
let down = null;
$('gl').addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
$('gl').addEventListener('pointerup', (e) => {
  if (!world || !down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8; down = null;
  if (moved) return;
  const p = world.pick(e.clientX, e.clientY); if (p !== null) onPick(p);
});
$('gl').addEventListener('pointermove', (e) => { if (world && e.pointerType === 'mouse') $('gl').style.cursor = world.pick(e.clientX, e.clientY) !== null ? 'pointer' : 'default'; });
hud.onPick = (p) => onPick(p, 'grid');

document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') { if (!$('rules').hidden) showOverlay('rules', false); return; }
  if (anyOverlay()) return;
  const k = e.key; let c = hud.cursor;
  const mv = { ArrowLeft: c % 4 > 0 ? c - 1 : c, ArrowRight: c % 4 < 3 ? c + 1 : c, ArrowUp: c >= 4 ? c - 4 : c, ArrowDown: c < 12 ? c + 4 : c };
  if (k in mv) { e.preventDefault(); hud.setCursor(mv[k]); world && world.cursor(mv[k]); [...$('textGrid').children][mv[k]].focus({ preventScroll: true }); return; }
  if ((k === 'Enter' || k === ' ') && (e.target.id === 'gl' || e.target === document.body)) { e.preventDefault(); onPick(hud.cursor, 'key'); return; }
  if (k === '1') setView('overview'); else if (k === '2') setView('top'); else if (k === '3') setView('close');
  else if (k === 'c' || k === 'C') toggleAuto(); else if (k === 's' || k === 'S') skipAnim();
});

// ---------- 啟動 ----------
renderNameInputs();
initWorld().then(() => { $('pn0').focus(); });

// 供自動化驗證：只讀的畫面快照（不提供任何改變規則的入口）
window.__memory3d = {
  get state() { return G.state; }, get busy() { return G.busy; }, get auto() { return G.auto; }, get view() { return G.view; },
  cards: () => (world ? world.cardStates() : null), seals: () => (world ? world.sealCounts() : null),
  screenOf: (p) => (world ? world.screenOf(p) : null), webgl: () => !!world, lowPerf: () => (world ? world.lowPerf : null),
  camera: () => (world ? { ...world.rig.pose, aspect: world.camera.aspect } : null),
  lampAt: () => (world ? world.lampTarget : null),
};
