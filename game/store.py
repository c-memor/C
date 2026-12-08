"""記憶體內對局儲存：有上限（LRU）、執行緒安全。"""
from __future__ import annotations

import threading
from collections import OrderedDict

from .engine import Game, RuleError

MAX_GAMES = 200


class GameStore:
    def __init__(self, max_games: int = MAX_GAMES):
        self._games: "OrderedDict[str, Game]" = OrderedDict()
        self._lock = threading.RLock()
        self._max = max_games

    def add(self, game: Game) -> Game:
        with self._lock:
            self._games[game.game_id] = game
            while len(self._games) > self._max:
                self._games.popitem(last=False)
            return game

    def get(self, game_id) -> Game:
        with self._lock:
            g = self._games.get(game_id) if isinstance(game_id, str) else None
            if g is None:
                raise RuleError("no_game", "找不到這局遊戲（可能已過期），請重新開局", 404)
            self._games.move_to_end(game_id)
            return g

    @property
    def lock(self):
        return self._lock
