// 3D 世界：場景、燈光、座席、卡牌、攝影機視角。只負責「畫」與「補間」，不做任何規則判斷。
import * as THREE from 'three';
import { Tweens, CameraRig, ease, lerpPose } from './anim.js';
import { PLAYER_STYLES, SLOT, PLATFORM_T, cardXZ, seatLayout } from './consts.js';
import * as M from './models.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export class World {
  constructor(canvasEl) {
    this.canvasEl = canvasEl;
    this.tw = new Tweens();
    this.lowPerf = false;
    this.images = [];            // pair_id -> HTMLImageElement
    this.cards = [];
    this.seats = [];
    this.view = 'overview';
    this.viewState = [];         // 供檢查：每張牌目前畫面上的狀態
    this.renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x12151c);
    this.scene.fog = new THREE.Fog(0x12151c, 15, 34);
    this.camera = new THREE.PerspectiveCamera(40, 1.6, 0.1, 80);
    this.rig = new CameraRig(this.camera);
    this._buildStatic();
    this.setLowPerf(false);
    this.resize();
    this.raycaster = new THREE.Raycaster();
    this.clock0 = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------- 靜態場景 ----------
  _buildStatic() {
    const s = this.scene;
    // 光：主光左前上方、偏冷環境光、鏡頭對側柔和輪廓光
    this.hemi = new THREE.HemisphereLight(0x9fb7ff, 0x2a2018, 0.75); s.add(this.hemi);
    this.key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    this.key.position.set(-7, 10, 7); this.key.castShadow = true;
    Object.assign(this.key.shadow.camera, { left: -8, right: 8, top: 6, bottom: -6, near: 1, far: 30 });
    this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.02;
    s.add(this.key);
    this.rim = new THREE.DirectionalLight(0x8fb4ff, 0.9); this.rim.position.set(6, 5, -8); s.add(this.rim);

    // 地面與牆（低飽和、低對比，壓出景深）
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshStandardMaterial({ color: 0x1b1f27, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -PLATFORM_T; floor.receiveShadow = true; s.add(floor);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 10), new THREE.MeshStandardMaterial({ color: 0x232833, roughness: 1 }));
    wall.position.set(0, 4, -6.8); s.add(wall);

    // 桌面：深色橡木，有厚度（0.25）
    const table = new THREE.Mesh(new (RoundedBoxGeometry)(6.8, PLATFORM_T, 4.9, 3, 0.05),
      new THREE.MeshStandardMaterial({ map: M.oakTexture(), roughness: 0.7, color: 0xc4a58c }));
    table.position.y = -PLATFORM_T / 2; table.receiveShadow = table.castShadow = true; s.add(table);
    // 桌面中央的墊板，讓 4×4 卡格更易讀
    const mat = new THREE.Mesh(new (RoundedBoxGeometry)(4.5, 0.02, 4.5, 2, 0.01), new THREE.MeshStandardMaterial({ color: 0x1f2a24, roughness: 0.95 }));
    mat.position.y = 0.01; mat.receiveShadow = true; s.add(mat);

    // 背景：檔案櫃（矮於桌邊視線）、旗布、掛燈、浮塵
    this.cabinets = M.buildCabinets(); this.cabinets.position.set(0, -PLATFORM_T, -5.4); s.add(this.cabinets);
    this.banner = M.buildBanner(); this.banner.position.set(0, 2.6, -6.6); s.add(this.banner);
    this.lamp = M.buildLamp(); this.lamp.position.set(0, 2.4, 0); s.add(this.lamp);
    this.lampLight = new THREE.SpotLight(0xffe2a0, 25, 9, 0.5, 0.6, 1.6);
    this.lampLight.position.set(0, 0, 0); this.lampLight.target.position.set(0, -2.4, 0);
    this.lamp.add(this.lampLight, this.lampLight.target);
    this.dust = null;

    // 卡牌 16 張（一次建好；之後只換貼圖與姿態）
    this.cardGroup = new THREE.Group(); s.add(this.cardGroup);
    for (let i = 0; i < 16; i++) {
      const back = M.cardBackTexture(i + 1);
      const faceCanvas = M.makeFaceCanvas();
      const faceTex = new THREE.CanvasTexture(faceCanvas); faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = 4;
      const c = M.buildCard(i, back, null);
      c.faceCanvas = faceCanvas; c.faceTex = faceTex;
      const { x, z } = cardXZ(i); c.root.position.set(x, 0, z);
      this.cardGroup.add(c.root); this.cards.push(c);
      this.viewState.push({ up: false, owner: null, pair: null });
    }
    this.seatGroup = new THREE.Group(); s.add(this.seatGroup);
  }

  setImages(imgs) { this.images = imgs; }

  // ---------- 座席（依人數重建） ----------
  buildSeats(names) {
    while (this.seatGroup.children.length) this.seatGroup.remove(this.seatGroup.children[0]);
    this.seats = [];
    const lay = seatLayout(names.length);
    names.forEach((name, i) => {
      const L = lay[i], st = PLAYER_STYLES[i];
      const g = new THREE.Group(); g.position.set(L.x, 0, L.z); this.seatGroup.add(g);
      const plat = M.buildPlatform(2.0, names.length === 2 ? 2.6 : 2.0); g.add(plat);
      // 腳下色環＝行動中提示（非只靠顏色：另有交棒燈與行動中文字）
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 40), new THREE.MeshBasicMaterial({ color: st.color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      const det = M.buildDetective(i); det.position.set(-L.side * -0.55, 0, names.length === 2 ? -0.5 : 0); det.userData.baseYaw = L.side < 0 ? Math.PI / 2 : -Math.PI / 2; det.rotation.y = det.userData.baseYaw;
      ring.position.set(det.position.x, 0.012, det.position.z);
      const rack = M.buildRack(i); rack.position.set(-L.side * 0.45, 0, names.length === 2 ? 0.55 : 0.55); rack.rotation.y = 0;
      const board = M.buildScoreBoard(i); board.position.set(-L.side * 0.0, 0.95, -0.82 - (names.length === 2 ? 0.28 : 0));
      board.scale.setScalar(1.3); g.add(ring, det, rack, board);
      // 腳下接觸陰影
      const blob = new THREE.Mesh(new THREE.CircleGeometry(0.3, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
      blob.rotation.x = -Math.PI / 2; blob.position.set(det.position.x, 0.008, det.position.z); g.add(blob);
      this.seats.push({ g, det, rack, board, ring, wx: L.x, wz: L.z, seals: [], idle: Math.random() * 6, name, yaw: det.userData.baseYaw });
      board.userData.update(name, 0, false);
    });
    this.names = names;
    this.refit();
  }

  // ---------- 視角 ----------
  _box(kind) {
    const a = this.camera.aspect;
    const k = THREE.MathUtils.clamp((a - 0.7) / 0.8, 0, 1);
    const hx = THREE.MathUtils.lerp(3.1, 5.6, k), hz = THREE.MathUtils.lerp(2.5, 3.0, k);
    return new THREE.Box3(new THREE.Vector3(-hx, 0, -hz), new THREE.Vector3(hx, kind === 'top' ? 0.1 : 1.3, hz));
  }
  refit() {
    this.poses = {
      overview: this.rig.fit(this._box('overview'), this.camera.aspect < 0.9 ? 58 : 45, 0, 1.06),
      top: this.rig.fit(this._box('top'), 87, 0, 1.06),
      close: this.rig.fit(new THREE.Box3(new THREE.Vector3(-2.3, 0, -2.3), new THREE.Vector3(2.3, 0.4, 2.3)), 62, 0, 1.08),
    };
    if (!this.camBusy) this.rig.set(this.poses[this.view] || this.poses.overview);
  }
  focusPose(positions) {
    const box = new THREE.Box3();
    positions.forEach((p) => { const { x, z } = cardXZ(p); box.expandByPoint(new THREE.Vector3(x - 0.5, 0, z - 0.5)); box.expandByPoint(new THREE.Vector3(x + 0.5, 0.6, z + 0.5)); });
    const c = box.getCenter(new THREE.Vector3());
    const mn = new THREE.Vector3(c.x - 1.9, 0, c.z - 1.3), mx = new THREE.Vector3(c.x + 1.9, 0.6, c.z + 1.3);
    box.expandByPoint(mn); box.expandByPoint(mx);
    const p = this.rig.fit(box, 58, 0, 1.08);
    if (p.dist > this.poses.overview.dist) return this.poses.overview;
    return p;
  }
  // 以 ms 緩入緩出移到某姿態；回傳 Promise
  camTo(pose, ms = 400) {
    const from = { ...this.rig.pose }, token = (this._camToken = (this._camToken || 0) + 1);
    this.camBusy = true;
    // 較新的運鏡會取代舊的（玩家手動切視角優先於自動運鏡）
    return this.tw.tween(ms, (k) => { if (token !== this._camToken) return; this.rig.set(lerpPose(from, pose, k)); if (k >= 1) this.camBusy = false; }, ease.inOut);
  }
  setView(name, ms = 400) { this.view = name; return this.camTo(this.poses[name], ms); }

  resize() {
    const el = this.canvasEl.parentElement, w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.renderer.setPixelRatio(this.lowPerf ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.poses || this.seats.length) this.refit();
  }

  setLowPerf(on) {
    this.lowPerf = on;
    const sz = on ? 512 : 2048;
    this.key.shadow.mapSize.set(sz, sz);
    if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; }
    if (this.dust) { this.scene.remove(this.dust); this.dust.geometry.dispose(); }
    this.dust = M.buildDust(on ? 20 : 90); this.scene.add(this.dust);
    this.cabinets.visible = !on;          // 先減後景裝飾，保留操作輪廓與文字
    this.lamp.userData.cone.visible = !on;
    this.renderer.setPixelRatio(on ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    if (this.canvasEl.parentElement) this.resize();
  }

  // ---------- 牌的姿態（瞬間或補間） ----------
  setFace(pos, pairId, owner = null) {
    const c = this.cards[pos];
    M.drawCardFace(c.faceCanvas, this.images[pairId], pos + 1, owner);
    c.faceMat.map = c.faceTex; c.faceTex.needsUpdate = true; c.faceMat.needsUpdate = true;
    this.viewState[pos].pair = pairId; this.viewState[pos].owner = owner;
  }
  clearFace(pos) {
    const c = this.cards[pos];
    c.faceMat.map = null; c.faceMat.needsUpdate = true;
    this.viewState[pos].pair = null; this.viewState[pos].owner = null;
  }
  setUpInstant(pos, up) {
    const c = this.cards[pos];
    c.pivot.rotation.x = up ? Math.PI : 0; c.pivot.position.y = 0.065;
    this.viewState[pos].up = up;
  }
  flip(pos, up, ms = 520) {
    const c = this.cards[pos];
    this.viewState[pos].up = up;
    return this.tw.tween(ms, (k) => {
      c.pivot.rotation.x = Math.PI * (up ? k : 1 - k);
      c.pivot.position.y = 0.065 + Math.sin(Math.PI * k) * 0.52;
    }, ease.inOut);
  }
  glow(pos, on) { this.cards[pos].glow.visible = on; }
  cursor(pos) { this.cards.forEach((c, i) => { c.cursor.visible = i === pos; }); }
  shake(pos, ms = 380) {
    const c = this.cards[pos]; c.reject.visible = true;
    return this.tw.tween(ms, (k) => { c.root.position.x = cardXZ(pos).x + Math.sin(k * Math.PI * 6) * 0.04 * (1 - k); if (k >= 1) { c.reject.visible = false; c.root.position.x = cardXZ(pos).x; } }, ease.lin);
  }
  lock(pos, owner, animate = true) {
    const c = this.cards[pos];
    while (c.lock.children.length) c.lock.remove(c.lock.children[0]);
    if (owner === null) { c.lock.visible = false; return Promise.resolve(); }
    const l = M.buildLock(owner); c.lock.add(l); c.lock.visible = true;
    if (!animate) { l.scale.setScalar(1); return Promise.resolve(); }
    return this.tw.tween(320, (k) => { l.scale.setScalar(1.35 - 0.35 * k); l.position.y = (1 - k) * 0.25; l.children.forEach((m) => { if (m.material) m.material.opacity = 1; }); }, ease.out);
  }

  // ---------- 座席演出 ----------
  seatWorld(p, local) { const s = this.seats[p]; return local.clone().add(new THREE.Vector3(s.wx, 0, s.wz)).add(new THREE.Vector3(s.rack.position.x, 0, s.rack.position.z)); }
  async flySeal(p, fromPositions, slotIdx, ms = 620) {
    const s = this.seats[p], seal = M.buildSeal(p);
    const a = fromPositions.map(cardXZ); const from = new THREE.Vector3((a[0].x + a[1].x) / 2, 0.5, (a[0].z + a[1].z) / 2);
    const slot = s.rack.userData.slots[Math.min(slotIdx, 7)];
    const to = new THREE.Vector3(s.wx + s.rack.position.x + slot.x, slot.y, s.wz + s.rack.position.z + slot.z);
    seal.position.copy(from); seal.scale.setScalar(1.6); this.scene.add(seal);
    await this.tw.tween(ms, (k) => {
      seal.position.lerpVectors(from, to, k); seal.position.y += Math.sin(Math.PI * k) * 1.1;
      seal.scale.setScalar(1.6 - 0.6 * k); seal.rotation.y = k * Math.PI * 2;
    }, ease.inOut);
    this.scene.remove(seal);
    seal.rotation.y = 0; seal.scale.setScalar(1);
    seal.position.set(s.rack.position.x + slot.x, slot.y, s.rack.position.z + slot.z);
    s.g.add(seal); s.seals.push(seal);   // 落位後掛到座席群組
  }
  resetSeals(p, count) {
    const s = this.seats[p];
    s.seals.forEach((x) => x.parent && x.parent.remove(x)); s.seals = [];
    for (let i = 0; i < count; i++) {
      const seal = M.buildSeal(p), slot = s.rack.userData.slots[Math.min(i, 7)];
      seal.position.set(s.rack.position.x + slot.x, slot.y, s.rack.position.z + slot.z); s.g.add(seal); s.seals.push(seal);
    }
  }
  setBoard(p, score, active) { this.seats[p].board.userData.update(this.seats[p].name, score, active); }
  setActiveRings(cur) { this.seats.forEach((s, i) => { s.ring.material.opacity = i === cur ? 0.95 : 0; s.active = i === cur; }); }

  lampPos(p) { const s = this.seats[p]; return new THREE.Vector3(s.wx + s.det.position.x, 2.3, s.wz + s.det.position.z); }
  snapLamp(p) { if (p === null || p === undefined) { this.lamp.visible = false; return; } this.lamp.visible = true; this.lamp.position.copy(this.lampPos(p)); this.lampTarget = p; }
  moveLamp(to, ms = 650) {
    this.lamp.visible = true;
    const from = this.lamp.position.clone(), end = this.lampPos(to);
    this.lampTarget = to;
    return this.tw.tween(ms, (k) => { this.lamp.position.lerpVectors(from, end, k); this.lamp.position.y += Math.sin(Math.PI * k) * 0.6; }, ease.inOut);
  }
  async point(p, pos, ms = 300) {
    const s = this.seats[p], { x, z } = cardXZ(pos);
    const target = Math.atan2(x - (s.wx + s.det.position.x), z - (s.wz + s.det.position.z));
    const from = s.det.rotation.y, arm = s.det.userData.arms[1];
    await this.tw.tween(ms, (k) => { s.det.rotation.y = from + (target - from) * 0.55 * k; arm.rotation.x = -1.25 * k; }, ease.out);
    s.armUp = true;
  }
  async relax(p, ms = 260) {
    const s = this.seats[p], arm = s.det.userData.arms[1], y0 = s.det.rotation.y, a0 = arm.rotation.x;
    await this.tw.tween(ms, (k) => { s.det.rotation.y = y0 + (s.det.userData.baseYaw - y0) * k; arm.rotation.x = a0 * (1 - k); }, ease.inOut);
    s.armUp = false;
  }
  relaxAllInstant() { this.seats.forEach((s) => { s.det.rotation.y = s.det.userData.baseYaw; s.det.userData.arms[1].rotation.x = 0; s.armUp = false; }); }

  hop(p, times = 3, ms = 380) {
    const d = this.seats[p].det;
    return this.tw.tween(ms * times, (k) => { d.position.y = Math.abs(Math.sin(k * Math.PI * times)) * 0.22; if (k >= 1) d.position.y = 0; }, ease.lin);
  }
  confetti(color, n = 70) {
    if (this.lowPerf) n = 20;
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { pos.set([(Math.random() - 0.5) * 3, 3 + Math.random(), (Math.random() - 0.5) * 2], i * 3); vel.push(-0.5 - Math.random() * 1.2); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.09, transparent: true, opacity: 1, depthWrite: false }));
    this.scene.add(pts);
    return this.tw.tween(1800, (k) => {
      const a = geo.attributes.position; for (let i = 0; i < n; i++) a.setY(i, Math.max(0.05, a.getY(i) + vel[i] * 0.016)); a.needsUpdate = true;
      pts.material.opacity = 1 - k * k; if (k >= 1) { this.scene.remove(pts); geo.dispose(); }
    }, ease.lin);
  }

  // ---------- 權威狀態一次對齊（跳過動畫、回到前景、重連都走這裡） ----------
  applyState(st) {
    this.tw.finishAll();
    st.cards.forEach((c) => {
      const p = c.pos;
      this.cards[p].root.position.x = cardXZ(p).x;
      this.glow(p, false); this.cards[p].reject.visible = false;
      if (c.state === 'down') { this.setUpInstant(p, false); this.clearFace(p); this.lock(p, null, false); }
      else { this.setFace(p, c.pair_id, c.state === 'matched' ? c.owner : null); this.setUpInstant(p, true); this.lock(p, c.state === 'matched' ? c.owner : null, false); }
    });
    st.players.forEach((pl, i) => { this.resetSeals(i, pl.score); this.setBoard(i, pl.score, st.current === i); });
    this.setActiveRings(st.current);
    const lampFor = st.current !== null ? st.current : (st.winners[0] ?? 0);
    this.snapLamp(lampFor);
    this.relaxAllInstant();
  }
  // 畫面上實際呈現的狀態（供自動化驗證與前後端一致性檢查）
  cardStates() {
    return this.cards.map((c, i) => ({
      pos: i, up: Math.abs(c.pivot.rotation.x - Math.PI) < 0.01 && this.viewState[i].up,
      down: Math.abs(c.pivot.rotation.x) < 0.01 && !this.viewState[i].up,
      pair: this.viewState[i].pair, locked: c.lock.visible, owner: this.viewState[i].owner,
      hasFaceTexture: !!c.faceMat.map,
    }));
  }
  sealCounts() { return this.seats.map((s) => s.seals.length); }

  // ---------- 點選 ----------
  pick(clientX, clientY) {
    const r = this.canvasEl.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.cards.map((c) => c.hit), false);
    return hits.length ? hits[0].object.userData.pos : null;
  }
  // 牌中心的螢幕座標（供測試點擊）
  screenOf(pos) {
    const { x, z } = cardXZ(pos); const v = new THREE.Vector3(x, 0.08, z).project(this.camera);
    const r = this.canvasEl.getBoundingClientRect();
    return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
  }

  // ---------- 主迴圈 ----------
  loop(now) {
    requestAnimationFrame(this.loop);
    this.tw.update(now);
    const t = (now - this.clock0) / 1000;
    this.seats.forEach((s) => {
      const u = s.det.userData, a = t * 1.6 + s.idle;
      u.torso.position.y = 0.27 + Math.sin(a) * 0.008;
      u.head.rotation.y = Math.sin(a * 0.5) * 0.12; u.head.position.y = 0.67 + Math.sin(a) * 0.008;
      u.arms[0].rotation.z = -0.25 - Math.sin(a) * 0.03; u.legs.forEach((l, i) => { l.rotation.x = 0; });
      if (!s.armUp && s.active) u.arms[1].rotation.x = -0.5 + Math.sin(a * 1.3) * 0.06;   // 行動中：舉著放大鏡待命
      else if (!s.armUp) u.arms[1].rotation.x = 0;
    });
    const pulse = 0.55 + 0.45 * Math.sin(t * 6);
    this.cards.forEach((c) => { if (c.glow.visible) c.glow.userData.mat.opacity = 0.5 + 0.5 * pulse; });
    this.lamp.userData.bulbMat.color.setHSL(0.12, 1, 0.78 + 0.05 * Math.sin(t * 3));
    if (!this.lowPerf) { this.banner.userData.wave(t); this.dust.userData.tick(t); }
    this.renderer.render(this.scene, this.camera);
  }
}
