"""記憶大搜查 3D — Flask 權威伺服器。

啟動：python app.py   （預設 http://127.0.0.1:5000）
環境變數：
  MEMORY3D_ALLOW_TEST=1  允許 /api/new 帶 seed / deck（僅測試用，正式遊玩不開）
  PORT / HOST            監聽位置
"""
from __future__ import annotations

import os

from flask import Flask, jsonify, request, send_from_directory

from game.engine import Game, RuleError
from game.store import GameStore

BASE = os.path.dirname(os.path.abspath(__file__))


def create_app(allow_test: bool | None = None) -> Flask:
    app = Flask(__name__, static_folder=os.path.join(BASE, "static"), static_url_path="/static")
    app.config["ALLOW_TEST"] = (os.environ.get("MEMORY3D_ALLOW_TEST") == "1") if allow_test is None else allow_test
    app.config["JSON_AS_ASCII"] = False
    app.json.ensure_ascii = False
    store = GameStore()

    @app.after_request
    def no_cache(resp):
        if request.path.startswith("/api/") or request.path == "/":
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.errorhandler(RuleError)
    def on_rule_error(e: RuleError):
        body = {"ok": False, "error": {"code": e.code, "message": e.message}}
        gid = (request.get_json(silent=True) or {}).get("game_id") or request.args.get("game_id")
        if e.code != "no_game" and isinstance(gid, str):
            try:  # 錯誤後附上權威狀態，前端據此恢復
                body["state"] = store.get(gid).public_view()
            except RuleError:
                pass
        return jsonify(body), e.status

    def body() -> dict:
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise RuleError("bad_json", "請求內容必須是 JSON 物件")
        return data

    @app.get("/")
    def index():
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/api/health")
    def health():
        return jsonify({"ok": True})

    @app.post("/api/new")
    def api_new():
        d = body()
        seed = deck = None
        if app.config["ALLOW_TEST"]:
            seed, deck = d.get("seed"), d.get("deck")
            if seed is not None and (not isinstance(seed, int) or isinstance(seed, bool)):
                raise RuleError("bad_seed", "seed 必須是整數")
        g = store.add(Game.new(d.get("players"), seed=seed, deck=deck))
        return jsonify({"ok": True, "state": g.public_view(),
                        **({"test_seed": g.seed} if app.config["ALLOW_TEST"] else {})})

    @app.get("/api/state")
    def api_state():
        with store.lock:
            return jsonify({"ok": True, "state": store.get(request.args.get("game_id")).public_view()})

    @app.post("/api/flip")
    def api_flip():
        d = body()
        with store.lock:
            g = store.get(d.get("game_id"))
            events = g.flip(d.get("position"), d.get("actor"), d.get("version"), d.get("action_id"))
            return jsonify({"ok": True, "events": events, "state": g.public_view()})

    @app.post("/api/restart")
    def api_restart():
        d = body()
        with store.lock:
            old = store.get(d.get("game_id"))
            seed = d.get("seed") if app.config["ALLOW_TEST"] else None
            deck = d.get("deck") if app.config["ALLOW_TEST"] else None
            g = store.add(Game.new(old.names, seed=seed, deck=deck))
            return jsonify({"ok": True, "state": g.public_view()})

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "5000")), threaded=True)
