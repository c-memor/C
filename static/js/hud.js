// HUD：只負責 DOM。輸入是「目前顯示用的狀態」，輸出是玩家看得到的文字。
import { PLAYER_STYLES, pairText, FONT } from './consts.js';

const $ = (id) => document.getElementById(id);
export const pn = (st, i) => `${PLAYER_STYLES[i].glyph} ${st.players[i].name}`;

export const RULES_HTML = `
<h3>怎麼玩</h3>
<ul>
 <li>2～4 位玩家輪流；桌上 16 張證物卡（8 對）全部蓋著，編號 1～16（由左而右、由上而下）。</li>
 <li>輪到你時先翻第 1 張，再翻第 2 張。兩張相同＝<b>配對成功：+1 分，而且同一人可以再翻</b>；不同＝兩張蓋回並<b>換下一位</b>（失敗牌面展示 0.8 秒）。</li>
 <li>同一張牌不能點兩次；已翻開或已配對的牌不能再點。</li>
 <li>8 對全部配完即結算，分數最高者獲勝；<b>同分則並列共同冠軍</b>。</li>
</ul>
<h3>操作</h3>
<ul>
 <li>滑鼠／觸控：點 3D 桌上的牌，或點右側「證物表」的格子。</li>
 <li>鍵盤：<kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> 移動游標（藍框），<kbd>Enter</kbd> 或 <kbd>空白鍵</kbd> 翻牌。</li>
 <li><kbd>1</kbd> 全景 · <kbd>2</kbd> 俯視 · <kbd>3</kbd> 特寫 · <kbd>C</kbd> 自動運鏡開關 · <kbd>S</kbd> 跳過動畫。</li>
 <li>演出進行中（或等待伺服器回應時）會鎖定重複操作；伺服器也會拒絕重送與過期的動作。</li>
</ul>
<h3>版本與來源說明</h3>
<p>規則依據本組原作：<code>memory_game.py</code>（Tkinter 版）為主，<code>index.html</code>／<code>index-v2.html</code> 為網頁版對照，三者核心規則一致。
v2 另有「自訂姓名（最多 12 字）」「窄螢幕縮小卡面」，已採用。<b>注意：</b>附件內沒有期中報告檔，報告與程式是否有出入尚未核對（見 docs/RULES_DIFF.md「待組員確認」）。本遊戲沒有時間模式，也沒有玩家私有資訊，所以不需要交棒遮罩；蓋著的牌面只存在伺服器，網路封包與畫面都沒有。</p>
<table>
 <tr><th>項目</th><th>採用</th><th>依據</th></tr>
 <tr><td>人數</td><td>2～4</td><td>py 對話框 min2 max4；HTML 按鈕 2/3/4</td></tr>
 <tr><td>翻錯展示</td><td>0.8 秒</td><td>py <code>root.after(800)</code>、HTML <code>setTimeout(…,800)</code></td></tr>
 <tr><td>答對再翻</td><td>同一人繼續</td><td>py <code>check_match</code> 成功分支不呼叫 next_player</td></tr>
 <tr><td>平手</td><td>共同冠軍</td><td>py <code>show_winner</code>、HTML <code>showWinner</code></td></tr>
</table>`;

export class Hud {
  constructor() {
    this.el = { turnDot: $('turnDot'), turnText: $('turnText'), phase: $('phaseText'), chips: $('scoreChips'), next: $('nextStep'), legal: $('legalText'), meta: $('metaText'), grid: $('textGrid'), last: $('lastResult'), log: $('log'), toast: $('toast') };
    this.cursor = 0; this.onPick = () => {}; this.toastT = null;
    $('rulesBody').innerHTML = RULES_HTML;
    $('versionNote').textContent = '規則依 memory_game.py；翻錯展示 0.8 秒；平手共同冠軍。';
    this.buildGrid();
  }
  buildGrid() {
    const g = this.el.grid; g.innerHTML = '';
    for (let i = 0; i < 16; i++) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.pos = i; b.setAttribute('role', 'gridcell');
      b.innerHTML = '<span class="n"></span><span class="s"></span>';
      b.addEventListener('click', () => { this.setCursor(i); this.onPick(i, 'grid'); });
      g.appendChild(b);
    }
  }
  setCursor(i) {
    this.cursor = i;
    [...this.el.grid.children].forEach((b, k) => b.classList.toggle('cur', k === i));
  }
  // st: 顯示用狀態（動畫途中可能比權威狀態略舊，結尾一定會補成權威狀態）
  render(st, { busy = false } = {}) {
    const cur = st.current, over = st.phase === 'finished';
    const faceUp = st.cards.find((c) => c.state === 'up');
    this.el.turnDot.style.background = over ? '#888' : '#' + PLAYER_STYLES[cur].color.toString(16).padStart(6, '0');
    this.el.turnText.innerHTML = over ? '搜查結束' : `輪到 <span style="color:${PLAYER_STYLES[cur].css}">${PLAYER_STYLES[cur].glyph}</span> ${esc(st.players[cur].name)}`;
    this.el.phase.textContent = over ? '' : (busy ? '演出中…' : (faceUp ? `第 2 張（已翻 ${faceUp.pos + 1} 號）` : '第 1 張'));
    this.el.chips.innerHTML = st.players.map((p, i) => {
      const ps = PLAYER_STYLES[i];
      return `<div class="chip${i === cur ? ' active' : ''}" style="border-left-color:${ps.css}" data-player="${i}"><span><span style="color:${ps.css}">${ps.glyph}</span> ${esc(p.name)}</span><b>${p.score}</b><span>分</span>${i === cur ? '<span class="tag">行動中</span>' : ''}</div>`;
    }).join('');
    const legal = st.legal;
    if (over) { this.el.next.textContent = '本局結束：可重新開局或回到設定。'; this.el.legal.textContent = '合法操作：重新開局、回到設定。'; }
    else {
      this.el.next.textContent = busy ? '演出進行中，請稍候（可按「跳過動畫」）。' :
        (faceUp ? `${pn(st, cur)}：請再翻第 2 張（不能點 ${faceUp.pos + 1} 號本身）。` : `${pn(st, cur)}：請翻第 1 張。點牌，或用方向鍵＋Enter。`);
      this.el.legal.textContent = busy ? '合法操作：（演出中暫時鎖定）' : `可翻 ${legal.length} 格：${legal.length === 16 ? '全部 1～16 號' : legal.map((p) => p + 1).join('、')}`;
    }
    this.el.meta.textContent = `已配對 ${st.matched_pairs} / 8 對 · 翻牌次數：${st.players.map((p) => `${p.name} ${p.flips}`).join('、')}`;
    [...this.el.grid.children].forEach((b, i) => {
      const c = st.cards[i];
      b.dataset.state = c.state;
      b.disabled = false; b.setAttribute('aria-disabled', String(busy || over || !legal.includes(i)));
      const n = b.querySelector('.n'), s = b.querySelector('.s');
      n.textContent = String(i + 1);
      if (c.state === 'down') { s.textContent = '蓋著'; b.style.removeProperty('--oc'); }
      else if (c.state === 'up') { s.textContent = `翻開·${pairText(c.pair_id).slice(2, 3)}`; b.style.removeProperty('--oc'); }
      else { s.textContent = `${PLAYER_STYLES[c.owner].glyph}${pairText(c.pair_id).slice(2, 3)}`; b.style.setProperty('--oc', PLAYER_STYLES[c.owner].css); }
      const sr = c.state === 'down' ? '蓋著' : c.state === 'up' ? `已翻開 ${pairText(c.pair_id)}` : `已配對 ${pairText(c.pair_id)}，歸 ${st.players[c.owner].name}`;
      b.setAttribute('aria-label', `${i + 1} 號，${sr}`);
    });
  }
  say(text, kind = '') { this.el.last.textContent = text; this.el.last.dataset.kind = kind; }
  pushLog(text) {
    const li = document.createElement('li'); li.textContent = text; this.el.log.prepend(li);
    while (this.el.log.children.length > 24) this.el.log.lastChild.remove();
  }
  clearLog() { this.el.log.innerHTML = ''; this.say('尚未翻牌'); }
  toast(text, bad = false, ms = 2200) {
    const t = this.el.toast; t.textContent = text; t.classList.toggle('bad', bad); t.classList.add('show');
    clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('show'), ms);
  }
}
export function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
