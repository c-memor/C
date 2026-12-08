"""記憶大搜查 — 規則核心（與 Flask / 介面完全無關，可單獨測試）。

對應原作 memory_game.py 的函式：
  initialize_cards -> new_game()          （16 張 = 8 個 pair_id 各兩張，洗牌）
  create_players   -> new_game(names)     （2～4 人，空白姓名補「玩家N」）
  flip_card        -> Game.flip()         （點已翻開／已配對的牌 = 非法；兩張之後結算）
  check_match      -> Game._resolve()     （配對 +1 分且「同一人繼續」；失敗蓋回並換人）
  update_score     -> Game._resolve()
  next_player      -> Game._resolve()
  check_game_over  -> Game.is_over()
  show_winner      -> Game.winners()      （最高分全部並列為共同冠軍）

權威原則：所有結果（含洗牌、分數、輪序、勝負）只在這裡決定。
公開檢視 public_view() 只含「已翻開／已配對」牌面，蓋著的牌絕不輸出 pair_id。
"""
from __future__ import annotations

import random
import uuid
from dataclasses import dataclass, field
from typing import Optional

PAIR_COUNT = 8
CARD_COUNT = PAIR_COUNT * 2
MIN_PLAYERS = 2
MAX_PLAYERS = 4
NAME_MAX = 12
# 原作：Python root.after(800, ...)、HTML setTimeout(checkMatch, 800) — 兩份程式一致。
REVEAL_MS = 800

PHASE_FIRST = "await_first"
PHASE_SECOND = "await_second"
PHASE_OVER = "finished"


class RuleError(Exception):
    """被拒絕的動作；code 給前端做穩定判斷，message 給玩家看（繁體中文）。"""

    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


def clean_names(names) -> list[str]:
    if not isinstance(names, (list, tuple)):
        raise RuleError("bad_players", "玩家名單格式錯誤")
    if not (MIN_PLAYERS <= len(names) <= MAX_PLAYERS):
        raise RuleError("bad_player_count", f"玩家人數須為 {MIN_PLAYERS}～{MAX_PLAYERS} 人")
    out = []
    for i, n in enumerate(names):
        if n is not None and not isinstance(n, str):
            raise RuleError("bad_players", "玩家姓名必須是文字")
        n = (n or "").strip()[:NAME_MAX]
        out.append(n if n else f"玩家 {i + 1}")  # v2 HTML 預設格式
    return out


@dataclass
class Game:
    game_id: str
    names: list[str]
    seed: int
    deck: list[int]                       # 位置 -> pair_id（0..7）；僅伺服器持有
    matched_by: list[Optional[int]]       # 位置 -> 配對得分玩家索引
    face_up: list[int] = field(default_factory=list)   # 目前翻開、尚未結算的位置（0 或 1 張）
    scores: list[int] = field(default_factory=list)
    flips: list[int] = field(default_factory=list)     # 各玩家翻牌次數
    current: int = 0
    version: int = 0
    last_events: list[dict] = field(default_factory=list)
    seen_actions: set = field(default_factory=set)

    # ---------- 建立 ----------
    @staticmethod
    def new(names, seed: Optional[int] = None, deck: Optional[list[int]] = None) -> "Game":
        names = clean_names(names)
        if seed is None:
            seed = random.SystemRandom().randrange(1 << 31)
        if deck is None:
            deck = list(range(PAIR_COUNT)) * 2
            random.Random(seed).shuffle(deck)
        else:  # 僅供測試：固定牌序
            if sorted(deck) != sorted(list(range(PAIR_COUNT)) * 2):
                raise RuleError("bad_deck", "固定牌序必須是 0..7 各兩張")
            deck = list(deck)
        n = len(names)
        return Game(game_id=uuid.uuid4().hex[:12], names=names, seed=seed, deck=deck,
                    matched_by=[None] * CARD_COUNT, scores=[0] * n, flips=[0] * n)

    # ---------- 查詢 ----------
    @property
    def phase(self) -> str:
        if self.is_over():
            return PHASE_OVER
        return PHASE_SECOND if self.face_up else PHASE_FIRST

    def is_over(self) -> bool:
        return all(m is not None for m in self.matched_by)

    def winners(self) -> list[int]:
        top = max(self.scores)
        return [i for i, s in enumerate(self.scores) if s == top]

    def legal_positions(self) -> list[int]:
        if self.is_over():
            return []
        return [p for p in range(CARD_COUNT)
                if self.matched_by[p] is None and p not in self.face_up]

    # ---------- 動作 ----------
    def flip(self, position, actor, version, action_id) -> list[dict]:
        """翻牌。成功回傳事件列表；失敗丟 RuleError 且不改任何狀態。"""
        if not isinstance(position, int) or isinstance(position, bool) or not (0 <= position < CARD_COUNT):
            raise RuleError("bad_position", "牌位必須是 0～15 的整數")
        if not isinstance(actor, int) or isinstance(actor, bool) or not (0 <= actor < len(self.names)):
            raise RuleError("bad_actor", "行動者無效")
        if not isinstance(action_id, str) or not (1 <= len(action_id) <= 64):
            raise RuleError("bad_action_id", "缺少動作識別碼")
        if action_id in self.seen_actions:
            raise RuleError("duplicate_action", "這個動作已處理過（重複送出）", 409)
        if version != self.version:
            raise RuleError("stale_version", "畫面已過期，已同步最新盤面", 409)
        if self.is_over():
            raise RuleError("game_over", "本局已結束，請重新開局", 409)
        if actor != self.current:
            raise RuleError("not_your_turn", f"現在是「{self.names[self.current]}」的回合", 403)
        if self.matched_by[position] is not None:
            raise RuleError("already_matched", f"{position + 1} 號已配對完成")
        if position in self.face_up:
            raise RuleError("same_card", f"{position + 1} 號已翻開（同一張牌不能配自己）")

        self.seen_actions.add(action_id)
        self.flips[actor] += 1
        events = [{"type": "flip", "pos": position, "pair_id": self.deck[position],
                   "player": actor, "second": bool(self.face_up)}]
        if not self.face_up:
            self.face_up.append(position)
        else:
            first = self.face_up.pop()
            events += self._resolve(first, position)
        self.version += 1
        self.last_events = events
        return events

    def _resolve(self, a: int, b: int) -> list[dict]:
        who = self.current
        if self.deck[a] == self.deck[b]:
            self.matched_by[a] = self.matched_by[b] = who
            self.scores[who] += 1
            ev = [{"type": "match", "pos": [a, b], "pair_id": self.deck[a], "player": who,
                   "delta": 1, "score": self.scores[who], "keeps_turn": not self.is_over()}]
            if self.is_over():
                ev.append({"type": "game_over", "winners": self.winners(), "scores": list(self.scores)})
            return ev
        frm = who
        self.current = (self.current + 1) % len(self.names)
        return [{"type": "mismatch", "pos": [a, b], "pairs": [self.deck[a], self.deck[b]],
                 "from": frm, "to": self.current, "hold_ms": REVEAL_MS}]

    # ---------- 輸出（依身分裁切） ----------
    def public_view(self) -> dict:
        cards = []
        for p in range(CARD_COUNT):
            if self.matched_by[p] is not None:
                cards.append({"pos": p, "state": "matched", "pair_id": self.deck[p], "owner": self.matched_by[p]})
            elif p in self.face_up:
                cards.append({"pos": p, "state": "up", "pair_id": self.deck[p]})
            else:  # 蓋著：沒有 pair_id 欄位，連 None 都不給
                cards.append({"pos": p, "state": "down"})
        over = self.is_over()
        return {
            "game_id": self.game_id,
            "version": self.version,
            "phase": self.phase,
            "players": [{"index": i, "name": n, "score": self.scores[i], "flips": self.flips[i]}
                        for i, n in enumerate(self.names)],
            "current": None if over else self.current,
            "cards": cards,
            "legal": self.legal_positions(),
            "matched_pairs": sum(1 for m in self.matched_by if m is not None) // 2,
            "winners": self.winners() if over else [],
            "last_events": self.last_events,
            "reveal_ms": REVEAL_MS,
        }
