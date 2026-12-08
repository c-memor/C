// 與 Flask 溝通。永不丟例外：網路錯誤也包成 {ok:false,error:{code:'network'}}。
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);

async function call(url, opt) {
  try {
    const r = await fetch(url, opt);
    const j = await r.json().catch(() => null);
    if (!j) return { ok: false, error: { code: 'bad_response', message: '伺服器回應格式錯誤' } };
    return j;
  } catch (e) {
    return { ok: false, error: { code: 'network', message: '連不上伺服器，請確認 Flask 仍在執行' } };
  }
}
const post = (url, body) => call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export const api = {
  newGame: (players, extra = {}) => post('/api/new', { players, ...extra }),
  state: (gameId) => call(`/api/state?game_id=${encodeURIComponent(gameId)}`),
  flip: (gameId, position, actor, version, actionId = uid()) => post('/api/flip', { game_id: gameId, position, actor, version, action_id: actionId }),
  restart: (gameId) => post('/api/restart', { game_id: gameId }),
};
