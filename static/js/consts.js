// 共用常數：玩家色票（色相＋形狀＋符號三重辨識）、證物名稱、場景尺度
export const PLAYER_STYLES = [
  { color: 0xf28c28, css: '#f28c28', shape: 'circle',   glyph: '●', cname: '橙' },
  { color: 0x1fb5a8, css: '#1fb5a8', shape: 'triangle', glyph: '▲', cname: '青' },
  { color: 0xd6477f, css: '#d6477f', shape: 'square',   glyph: '■', cname: '洋紅' },
  { color: 0xe6cf3a, css: '#e6cf3a', shape: 'diamond',  glyph: '◆', cname: '黃' },
];
// pair_id 0..7 對應 images/front_1..8.png；字母＋簡短描述，讓非視覺資訊等義
export const PAIRS = [
  { letter: 'A', name: '黑帽少女' }, { letter: 'B', name: '國語課本' },
  { letter: 'C', name: '綠髮少女' }, { letter: 'D', name: '數學藍髮' },
  { letter: 'E', name: '墨鏡鈔票' }, { letter: 'F', name: '護目鏡' },
  { letter: 'G', name: '機密檔案' }, { letter: 'H', name: '愛心筆記' },
];
export const pairText = (id) => `證物${PAIRS[id].letter}「${PAIRS[id].name}」`;

// 場景單位：1 = 一個卡槽寬
export const SLOT = 1.0;
export const CARD = 0.88;
export const CARD_T = 0.05;
export const PLATFORM_T = 0.25;
export const FONT = '"Microsoft JhengHei","Noto Sans TC","PingFang TC",sans-serif';

export const cardXZ = (i) => ({ x: (i % 4 - 1.5) * SLOT, z: (Math.floor(i / 4) - 1.5) * SLOT });

// 座位：2 人左右各一；3～4 人兩側各 1～2 席
export function seatLayout(n) {
  const L = -4.5, R = 4.5;
  if (n === 2) return [{ x: L, z: 0, side: -1 }, { x: R, z: 0, side: 1 }];
  if (n === 3) return [{ x: L, z: -1.15, side: -1 }, { x: R, z: -1.15, side: 1 }, { x: L, z: 1.15, side: -1 }];
  return [{ x: L, z: -1.15, side: -1 }, { x: R, z: -1.15, side: 1 }, { x: L, z: 1.15, side: -1 }, { x: R, z: 1.15, side: 1 }];
}
