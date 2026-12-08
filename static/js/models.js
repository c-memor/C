// 程序化模型與材質：全部由組合幾何＋Canvas 材質生成，不依賴外部素材。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PLAYER_STYLES, CARD, CARD_T, FONT, PLATFORM_T } from './consts.js';

const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.05, ...o });
const shadowOn = (o, cast = true, recv = true) => { o.traverse((m) => { if (m.isMesh) { m.castShadow = cast; m.receiveShadow = recv; } }); return o; };
export { shadowOn };

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

// ---------- 2D 符號（Canvas 與 3D 共用同一套形狀） ----------
export function drawGlyph(ctx, kind, cx, cy, r, fill, stroke) {
  ctx.beginPath();
  if (kind === 'circle') ctx.arc(cx, cy, r, 0, Math.PI * 2);
  else if (kind === 'triangle') { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.95, cy + r * 0.8); ctx.lineTo(cx - r * 0.95, cy + r * 0.8); ctx.closePath(); }
  else if (kind === 'square') ctx.rect(cx - r * 0.85, cy - r * 0.85, r * 1.7, r * 1.7);
  else { ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r, cy); ctx.closePath(); }
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = Math.max(2, r * 0.18); ctx.stroke(); }
}
export function shapeOf(kind, r = 0.5) {
  const s = new THREE.Shape();
  if (kind === 'circle') s.absarc(0, 0, r, 0, Math.PI * 2);
  else if (kind === 'triangle') { s.moveTo(0, r); s.lineTo(r * 0.95, -r * 0.8); s.lineTo(-r * 0.95, -r * 0.8); s.closePath(); }
  else if (kind === 'square') { const h = r * 0.85; s.moveTo(-h, -h); s.lineTo(h, -h); s.lineTo(h, h); s.lineTo(-h, h); s.closePath(); }
  else { s.moveTo(0, r); s.lineTo(r, 0); s.lineTo(0, -r); s.lineTo(-r, 0); s.closePath(); }
  return s;
}
// 倒角擠出的形狀，躺在 XZ 平面（朝上）
export function glyphMesh(kind, r, depth, color) {
  const g = new THREE.ExtrudeGeometry(shapeOf(kind, r), { depth, bevelEnabled: true, bevelSize: depth * 0.25, bevelThickness: depth * 0.25, bevelSegments: 2, curveSegments: 18 });
  g.rotateX(-Math.PI / 2);
  return new THREE.Mesh(g, mat(color, { roughness: 0.45 }));
}

// ---------- 材質 ----------
export function oakTexture() {
  const [c, x] = canvas(512, 512);
  x.fillStyle = '#4a3322'; x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) {
    const y = Math.random() * 512, a = 0.04 + Math.random() * 0.09;
    x.strokeStyle = Math.random() < 0.5 ? `rgba(20,10,4,${a})` : `rgba(140,95,55,${a * 0.8})`;
    x.lineWidth = 0.6 + Math.random() * 1.8;
    x.beginPath(); x.moveTo(0, y);
    for (let px = 0; px <= 512; px += 64) x.lineTo(px, y + Math.sin(px * 0.02 + i) * 3);
    x.stroke();
  }
  const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  return t;
}

export function cardBackTexture(num) {
  const [c, x] = canvas(256, 256);
  const g = x.createLinearGradient(0, 0, 256, 256); g.addColorStop(0, '#67809a'); g.addColorStop(1, '#4d6277');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = 5; x.strokeRect(10, 10, 236, 236);
  x.setLineDash([7, 6]); x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 2; x.strokeRect(22, 22, 212, 212); x.setLineDash([]);
  // 放大鏡浮水印
  x.strokeStyle = 'rgba(255,255,255,.2)'; x.lineWidth = 14; x.beginPath(); x.arc(138, 140, 46, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.moveTo(171, 173); x.lineTo(208, 212); x.stroke();
  x.fillStyle = 'rgba(255,255,255,.35)'; x.font = `bold 20px ${FONT}`; x.textAlign = 'center'; x.fillText('證物', 128, 232);
  // 紙標籤（格號）
  x.save(); x.translate(18, 18); x.rotate(-0.04);
  x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(4, 5, 104, 70);
  x.fillStyle = '#ece1c6'; x.fillRect(0, 0, 104, 70);
  x.fillStyle = '#c9b98f'; x.fillRect(0, 0, 104, 8);
  x.fillStyle = '#2a2118'; x.font = `bold 46px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(String(num), 52, 42);
  x.restore();
  return tex(c);
}

// 正面：圖 + 格號小標籤 + （配對後）持有者符號
export function drawCardFace(canvasEl, img, num, ownerIdx = null) {
  const x = canvasEl.getContext('2d');
  x.clearRect(0, 0, 256, 256);
  if (img) x.drawImage(img, 0, 0, 256, 256);
  x.fillStyle = 'rgba(236,225,198,.95)'; x.fillRect(0, 0, 74, 46);
  x.fillStyle = '#2a2118'; x.font = `bold 32px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(num), 37, 25);
  if (ownerIdx !== null) {
    const st = PLAYER_STYLES[ownerIdx];
    x.fillStyle = 'rgba(20,20,28,.85)'; x.fillRect(190, 0, 66, 56);
    drawGlyph(x, st.shape, 223, 28, 19, st.css, '#fff');
  }
}
export function makeFaceCanvas() { const c = document.createElement('canvas'); c.width = c.height = 256; return c; }

// ---------- 證物卡（有厚度、獨立翻軸） ----------
const CHECK = [[-0.52, 0.02], [-0.38, 0.16], [-0.14, -0.08], [0.40, 0.46], [0.54, 0.32], [-0.14, -0.36]];
function checkGeom(s) {
  const sh = new THREE.Shape(CHECK.map(([a, b]) => new THREE.Vector2(a * s, b * s)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  return g;
}

export function buildCard(pos, backTex, faceTex) {
  const root = new THREE.Group();
  root.userData.pos = pos;
  const slot = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.03, 1.0, 2, 0.015), mat(0x2a1d13, { roughness: 0.9 }));
  slot.position.y = 0.012; slot.receiveShadow = true; root.add(slot);

  const pivot = new THREE.Group(); pivot.position.y = 0.065; root.add(pivot);
  const body = new THREE.Mesh(new RoundedBoxGeometry(CARD, CARD_T, CARD, 3, 0.02), mat(0xcfd6de, { roughness: 0.55 }));
  const back = new THREE.Mesh(new THREE.PlaneGeometry(CARD - 0.04, CARD - 0.04), mat(0xffffff, { map: backTex, roughness: 0.6 }));
  back.rotation.x = -Math.PI / 2; back.position.y = CARD_T / 2 + 0.002;
  // 正面材質一開始沒有任何貼圖：蓋牌時記憶體裡也沒有牌面
  const faceMat = mat(0xffffff, { map: faceTex, roughness: 0.5 });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(CARD - 0.04, CARD - 0.04), faceMat);
  front.rotation.x = Math.PI / 2; front.position.y = -CARD_T / 2 - 0.002;
  pivot.add(body, back, front);
  shadowOn(pivot);
  back.castShadow = front.castShadow = false;

  // 突顯框（作用對象）與鍵盤游標
  const mkFrame = (size, w, color, opacity, y) => {
    const g = new THREE.Group();
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    for (const [sx, sz, bw, bh] of [[0, -1, size, w], [0, 1, size, w], [-1, 0, w, size], [1, 0, w, size]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.012, bh), m); b.position.set(sx * size / 2, 0, sz * size / 2); g.add(b);
    }
    g.position.y = y; g.visible = false; g.userData.mat = m; return g;
  };
  const glow = mkFrame(0.98, 0.07, 0xfff2b0, 0.95, 0.075); root.add(glow);
  const cursor = mkFrame(1.02, 0.045, 0x7dd3fc, 0.95, 0.08); root.add(cursor);
  const reject = mkFrame(0.98, 0.07, 0xff5d5d, 0.95, 0.085); root.add(reject);

  // 配對鎖定：持有者色框 + 雙勾
  const lock = new THREE.Group(); lock.visible = false; root.add(lock);
  const hit = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  hit.rotation.x = -Math.PI / 2; hit.position.y = 0.09; hit.userData.pos = pos; root.add(hit);

  return { root, pivot, faceMat, glow, cursor, reject, lock, hit, built: false };
}

export function buildLock(ownerIdx) {
  const st = PLAYER_STYLES[ownerIdx];
  const g = new THREE.Group();
  const frameMat = mat(st.color, { roughness: 0.35, metalness: 0.3, emissive: st.color, emissiveIntensity: 0.25 });
  const S = 0.98, w = 0.06;
  for (const [x, z, bw, bd] of [[0, -S / 2, S, w], [0, S / 2, S, w], [-S / 2, 0, w, S - w], [S / 2, 0, w, S - w]]) {
    const b = new THREE.Mesh(new RoundedBoxGeometry(bw, 0.07, bd, 2, 0.02), frameMat); b.position.set(x, 0.07, z); g.add(b);
  }
  const checkMat = mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.3 });
  for (let i = 0; i < 2; i++) {
    const c = new THREE.Mesh(checkGeom(0.26), checkMat);
    c.position.set(0.26 + i * 0.14 - 0.07, 0.12, 0.31 - i * 0.07); c.castShadow = true; g.add(c);
  }
  return g;
}

// ---------- 得分章 ----------
export function buildSeal(ownerIdx) {
  const st = PLAYER_STYLES[ownerIdx];
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.07, 28), mat(st.color, { roughness: 0.4, metalness: 0.2 }));
  disc.position.y = 0.035;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 28), mat(0xffffff, { roughness: 0.3 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.075;
  const gl = glyphMesh(st.shape, 0.12, 0.03, 0xffffff); gl.position.y = 0.072;
  g.add(disc, rim, gl);
  return shadowOn(g);
}

// ---------- 搜查員（兩側座席；可動關節：手臂、頭、腿） ----------
export function buildDetective(idx) {
  const st = PLAYER_STYLES[idx];
  const g = new THREE.Group();
  const coat = mat(st.color, { roughness: 0.8 }), dark = mat(0x23262e, { roughness: 0.9 }), skin = mat(0xf1c9a5, { roughness: 0.7 });
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(s * 0.07, 0.27, 0);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.045, 0.27, 12), dark); leg.position.y = -0.135;
    const shoe = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.05, 0.16, 2, 0.02), mat(0x15161a)); shoe.position.set(0, -0.27, 0.03);
    hip.add(leg, shoe); g.add(hip); legs.push(hip);
  }
  const torso = new THREE.Group(); torso.position.y = 0.27; g.add(torso);
  const coatM = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.36, 20), coat); coatM.position.y = 0.18; torso.add(coatM);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.016, 8, 24), mat(0x2b1d12)); belt.rotation.x = Math.PI / 2; belt.position.y = 0.14; torso.add(belt);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 20), coat); collar.rotation.x = Math.PI / 2; collar.position.y = 0.355; torso.add(collar);
  // 胸前隊伍符號（形狀＋色）
  const badge = glyphMesh(st.shape, 0.065, 0.015, 0xffffff); badge.rotation.x = 0; badge.rotateX(Math.PI / 2); badge.position.set(0, 0.24, 0.16); torso.add(badge);
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group(); sh.position.set(s * 0.19, 0.33, 0); torso.add(sh);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.2, 4, 10), coat); arm.position.y = -0.11; sh.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), skin); hand.position.y = -0.25; sh.add(hand);
    sh.rotation.z = s * 0.25; arms.push(sh);
  }
  // 右手握放大鏡
  const lens = new THREE.Group(); lens.position.set(0, -0.27, 0.03); arms[1].add(lens);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.012, 8, 20), mat(0xd9b24a, { metalness: 0.6, roughness: 0.3 })); ring.position.set(0, 0.08, 0.02);
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.066, 20), new THREE.MeshStandardMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.35, roughness: 0.1 })); glass.position.set(0, 0.08, 0.02);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8), mat(0x3a2a1a)); handle.position.set(0, 0.0, 0.02);
  lens.add(ring, glass, handle);

  const head = new THREE.Group(); head.position.y = 0.67; g.add(head);
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.115, 20, 16), skin); head.add(face);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 8), mat(0x15161a)); e.position.set(s * 0.04, 0.015, 0.105); head.add(e); }
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.018, 28), dark); brim.position.y = 0.075; head.add(brim);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.13, 0.12, 24), dark); crown.position.y = 0.14; head.add(crown);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.133, 0.133, 0.035, 24), mat(st.color)); band.position.y = 0.1; head.add(band);
  g.userData = { legs, arms, head, torso, lens };
  return shadowOn(g);
}

// ---------- 地台（0.25 厚）＋證物架（8 格）＋得分牌 ----------
export function buildPlatform(w = 2.0, d = 2.0) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, PLATFORM_T, d, 3, 0.04), new THREE.MeshStandardMaterial({ map: oakTexture(), roughness: 0.75, color: 0xb59a86 }));
  m.position.y = -PLATFORM_T / 2; m.castShadow = m.receiveShadow = true; return m;
}

export function buildRack(idx) {
  const st = PLAYER_STYLES[idx];
  const g = new THREE.Group();
  const tray = new THREE.Mesh(new RoundedBoxGeometry(1.05, 0.09, 0.62, 3, 0.03), mat(0x30343d, { roughness: 0.6 }));
  tray.position.y = 0.045; tray.castShadow = tray.receiveShadow = true; g.add(tray);
  const slots = [];
  for (let i = 0; i < 8; i++) {
    const x = (i % 4 - 1.5) * 0.25, z = (Math.floor(i / 4) - 0.5) * 0.27;
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.012, 20), mat(0x15171c, { roughness: 1 }));
    hole.position.set(x, 0.092, z); g.add(hole);
    slots.push(new THREE.Vector3(x, 0.095, z));
  }
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.02, 0.05), mat(st.color)); strip.position.set(0, 0.095, 0.3); g.add(strip);
  g.userData.slots = slots;
  return g;
}

export function buildScoreBoard(idx) {
  const g = new THREE.Group();
  const [c, ctx] = canvas(512, 256);
  const t = tex(c);
  const board = new THREE.Mesh(new RoundedBoxGeometry(1.25, 0.64, 0.06, 2, 0.02), mat(0x23262e));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.17, 0.56), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
  face.position.z = 0.032;
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 10), mat(0x14151a)); post.position.y = -0.5;
  g.add(board, face, post); shadowOn(g, true, false); face.castShadow = false;
  g.userData.update = (name, score, active) => {
    const st = PLAYER_STYLES[idx];
    ctx.fillStyle = '#171a21'; ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = st.css; ctx.fillRect(0, 0, 512, 46);
    ctx.fillStyle = '#10131a'; ctx.font = `bold 30px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(`${st.glyph} ${name}`, 16, 25);
    if (active) { ctx.textAlign = 'right'; ctx.font = `bold 26px ${FONT}`; ctx.fillText('行動中', 496, 25); }
    ctx.fillStyle = '#fff'; ctx.font = `bold 130px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(String(score), 200, 152);
    ctx.font = `bold 40px ${FONT}`; ctx.fillStyle = '#c9d1dc'; ctx.textAlign = 'left'; ctx.fillText('分', 290, 168);
    for (let i = 0; i < 8; i++) { drawGlyph(ctx, st.shape, 40 + i * 62, 226, 13, i < score ? st.css : 'rgba(255,255,255,.12)', null); }
    t.needsUpdate = true;
  };
  return g;
}

// ---------- 背景：檔案櫃、牆、旗布、燈 ----------
export function buildCabinets() {
  const g = new THREE.Group();
  const body = mat(0x4a5666, { roughness: 0.6, metalness: 0.2 }), drawer = mat(0x566377, { roughness: 0.5, metalness: 0.25 }), handle = mat(0x9aa4b2, { metalness: 0.7, roughness: 0.3 });
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Group(); c.position.x = (i - 3) * 1.25;
    const b = new THREE.Mesh(new RoundedBoxGeometry(1.12, 0.78, 0.7, 2, 0.03), body); b.position.y = 0.39; c.add(b);
    for (let k = 0; k < 3; k++) {
      const d = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.22, 0.04, 2, 0.015), drawer); d.position.set(0, 0.16 + k * 0.24, 0.36); c.add(d);
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.025, 0.03), handle); h.position.set(0, 0.17 + k * 0.24, 0.395); c.add(h);
    }
    g.add(c);
  }
  return shadowOn(g);
}

export function buildBanner() {
  const [c, x] = canvas(512, 160);
  x.fillStyle = '#6b2d33'; x.fillRect(0, 0, 512, 160);
  x.strokeStyle = '#c9a65c'; x.lineWidth = 6; x.strokeRect(10, 10, 492, 140);
  x.fillStyle = '#e9d9a8'; x.font = `bold 64px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('記憶大搜查', 256, 82);
  const geo = new THREE.PlaneGeometry(4.2, 1.3, 24, 8);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.9, side: THREE.DoubleSide }));
  const base = geo.attributes.position.array.slice();
  m.userData.wave = (t) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x0 = base[i * 3], y0 = base[i * 3 + 1];
      p.setZ(i, Math.sin(x0 * 1.3 + t * 1.2) * 0.05 * (1 - (y0 + 0.65) / 1.3 * 0.2));
    }
    p.needsUpdate = true; geo.computeVertexNormals();
  };
  m.castShadow = true;
  return m;
}

export function buildLamp() {
  const g = new THREE.Group();
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.26, 24, 1, true), mat(0x2d3340, { side: THREE.DoubleSide, metalness: 0.4 }));
  shade.position.y = 0.13;
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8 });
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 12), bulbMat); bulb.position.y = 0.04;
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 3, 6), mat(0x111214)); cable.position.y = 1.65;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.5, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  cone.position.y = -0.7;
  g.add(shade, bulb, cable, cone);
  g.userData = { bulbMat, cone, shade };
  return g;
}

export function buildDust(n) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 12; pos[i * 3 + 1] = Math.random() * 4; pos[i * 3 + 2] = (Math.random() - 0.5) * 8; }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xfff1cc, size: 0.03, transparent: true, opacity: 0.3, depthWrite: false }));
  p.userData.tick = (t) => {
    const a = geo.attributes.position;
    for (let i = 0; i < n; i++) { a.setY(i, ((a.getY(i) + 0.0015 + Math.sin(t + i) * 0.0006) % 4 + 4) % 4); a.setX(i, a.getX(i) + Math.sin(t * 0.3 + i) * 0.0008); }
    a.needsUpdate = true;
  };
  return p;
}
