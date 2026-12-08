# 記憶大搜查 3D（TUE34 C 組）

Flask 為權威、Three.js 即時渲染的翻牌記憶競賽。2～4 人、16 格 8 對；配對 +1 並可再翻，失敗蓋牌換人，全配完比分，並列為共同冠軍。

> **先讀這兩點**
> 1. 附件 zip **沒有「期中報告」檔**，只有原始程式（`memory_game.py`、`index.html`、`index-v2.html`）與圖片。規則完全以三份程式交叉核對，見 [`docs/RULES_DIFF.md`](docs/RULES_DIFF.md)；報告補上後請逐項對照。
> 2. 驗證環境是 Linux 無頭 Chromium（軟體渲染），**尚未在 Windows 實機 Chrome 驗證**。請依文末「尚未完成／待驗證」自行跑一次。

## Windows 啟動
雙擊 `run_windows.bat`（建立 `.venv`、安裝 Flask、啟動伺服器、開 Chrome 到 http://127.0.0.1:5000/）。
手動：
```
cd 3d-web
py -3 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
python app.py
```
Three.js r187（MIT）已放在 `static/vendor/three/`，**不需連網、不需付費 API**。

## 資料夾樹
```
TUE34_C/
├─ source/memory_game2_1117_final/   原始附件（未修改）
└─ 3d-web/
   ├─ app.py                   Flask 入口：/api/new /api/state /api/flip /api/restart
   ├─ game/engine.py           規則核心（對應 flip_card / check_match / next_player / update_score / check_game_over / show_winner）
   ├─ game/store.py            記憶體對局儲存（LRU、執行緒安全）
   ├─ static/
   │  ├─ index.html  css/style.css
   │  ├─ images/               原作 8 張證物圖＋卡背（與來源逐檔相同）
   │  ├─ vendor/three/         three.module.js、three.core.js、RoundedBoxGeometry.js、LICENSE
   │  └─ js/  main.js 控制器｜api.js｜hud.js HUD/文字盤面/對話框｜scene.js 場景、燈光、事件演出
   │          models.js 程序化模型｜anim.js 補間與跳過｜consts.js 色票與證物名
   ├─ tests/ test_engine.py test_api.py conftest.py e2e.py
   ├─ docs/RULES_DIFF.md  docs/TEST_RESULTS.md
   ├─ screenshots/             實機 WebGL 截圖（1280×720 與 390×844）
   ├─ requirements.txt  requirements-dev.txt  run_windows.bat
```

## 操作說明
- 滑鼠點牌、觸控輕點；或右側「證物表」4×4 文字盤面點選；或方向鍵移動游標＋Enter／空白鍵翻牌。
- 鏡頭：`1` 全景、`2` 俯視、`3` 特寫、`C` 自動運鏡開關、`S` 跳過動畫；開場約 3 秒可跳過。
- 動畫或請求進行中會鎖定重複操作；被拒絕的動作只顯示原因（如「1 號已翻開」），不播成功演出。
- 「低效能模式」減少粒子、陰影解析度與後景裝飾。
- 窄視窗（390×844）：畫面在上、控制面板可往下捲動。
- 同機輪流遊玩；本遊戲無私有資訊，故不需要交棒遮罩（見下）。

## 三個特色事件
各事件依「確認 → 突顯 → 播放 → 固定結果 → 恢復操作」進行，全由伺服器回傳的 `events` 驅動；結束、跳過或背景分頁恢復時一律對齊最新權威狀態。
1. **第一與第二張翻面**：卡片在原格翻起、保留座標。
2. **配對鎖定與續翻**：成對證物框出現雙勾，得分章移到該玩家得分牆；同一玩家繼續。
3. **失敗翻回並換手**：停 0.8 秒（來源值）後兩張翻回，交棒燈移到下一位。

## API 與權威性
- `POST /api/new {players:[名稱…]}`、`GET /api/state?game_id=`、`POST /api/flip {game_id, position, actor, version, action_id}`、`POST /api/restart {game_id}`。
- 驗證階段、行動者、牌位；`version` 過期回 409 `stale_version`、`action_id` 重送回 409 `duplicate_action`；錯誤回應附權威 `state`，前端據此恢復。
- 蓋著的牌在 payload 中**沒有** `pair_id`；牌序與種子不外送。
- 固定牌序只在啟動時設 `MEMORY3D_ALLOW_TEST=1` 才接受（測試用），正式遊玩維持隨機。
- 隱藏資訊：此遊戲所有玩家看到的資訊相同（翻開的牌人人可見），沒有私密事件，因此沒有交棒遮罩；公開檢視本來就只含牌背與已翻開牌。

## 測試命令
```
pip install -r requirements-dev.txt
python -m playwright install chromium     # 或改用本機 Chrome
python -m pytest -q tests --ignore=tests/e2e.py    # 規則 + API
python tests/e2e.py                                # 端對端：真實 WebGL、截圖到 screenshots/
```
實際結果見 [`docs/TEST_RESULTS.md`](docs/TEST_RESULTS.md)。

## 授權與素材
- Three.js r187，MIT（`static/vendor/three/LICENSE`）。
- 8 張證物圖與卡背為組員原作（來源附件 `images/`），原樣使用。
- 搜查員、卡片、得分章、檔案櫃等模型與材質皆程序化產生，無外部素材。

## 尚未完成／待驗證
- 期中報告缺漏：報告與程式是否有出入未能核對；翻錯展示 800 ms、並列＝共同冠軍、不新增時間模式、玩家名 12 字上限，皆為沿用程式的暫行值，**待組員確認**。
- 未在 Windows 實機 Chrome 與真實 GPU 驗證；沙盒軟體渲染約 8 fps，幀率與陰影／粒子上限需在實機調整。
- 觸控以 Playwright 的觸控事件模擬，未用真實手機。
- 未做：同機交棒遮罩（無隱藏資訊，不適用）、伺服器重啟後的對局保存（記憶體儲存）。
