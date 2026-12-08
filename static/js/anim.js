// 補間引擎＋攝影機導演。所有演出共用同一條時間軸，所以「跳過」可一次對齊。
import * as THREE from 'three';

export const ease = {
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  out: (t) => 1 - Math.pow(1 - t, 3),
  lin: (t) => t,
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class Tweens {
  constructor() { this.list = new Set(); this.skipping = false; this.speed = 1; }
  tween(ms, fn, e = ease.inOut) {
    if (this.skipping || ms <= 0) { fn(1); return Promise.resolve(); }
    return new Promise((res) => this.list.add({ t0: null, dur: ms / this.speed, fn, e, res }));
  }
  sleep(ms) { return this.tween(ms, () => {}, ease.lin); }
  update(now) {
    for (const tw of [...this.list]) {
      if (tw.t0 === null) tw.t0 = now;
      const k = clamp01((now - tw.t0) / tw.dur);
      tw.fn(tw.e(k));
      if (k >= 1) { this.list.delete(tw); tw.res(); }
    }
  }
  finishAll() {
    for (const tw of [...this.list]) { tw.fn(1); this.list.delete(tw); tw.res(); }
  }
  get running() { return this.list.size > 0; }
}

export class CameraRig {
  constructor(camera) {
    this.cam = camera;
    this.pose = { tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0.78, dist: 14 };
    this._tmp = new THREE.PerspectiveCamera();
  }
  apply(p = this.pose) {
    const cp = Math.cos(p.pitch);
    this.cam.position.set(p.tx + p.dist * Math.sin(p.yaw) * cp, p.ty + p.dist * Math.sin(p.pitch), p.tz + p.dist * Math.cos(p.yaw) * cp);
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(p.tx, p.ty, p.tz);
    this.cam.updateMatrixWorld();
  }
  set(p) { this.pose = { ...p }; this.apply(); }
  // 以包圍盒取景：找最小距離使 8 個角落都落在 NDC ±(1/margin) 內，並把畫面中心對齊投影範圍
  fit(box, pitchDeg, yawDeg, margin = 1.08) {
    const c = box.getCenter(new THREE.Vector3());
    const cam = this._tmp;
    cam.fov = this.cam.fov; cam.aspect = this.cam.aspect; cam.near = 0.1; cam.far = 200; cam.updateProjectionMatrix();
    const pitch = THREE.MathUtils.degToRad(pitchDeg), yaw = THREE.MathUtils.degToRad(yawDeg);
    const pts = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
    const t = c.clone();
    let dist = 12;
    const rig = new CameraRig(cam);
    const ext = (d) => {
      rig.apply({ tx: t.x, ty: t.y, tz: t.z, yaw, pitch, dist: d });
      let mnx = 9, mxx = -9, mny = 9, mxy = -9, behind = false;
      for (const p of pts) {
        const v = p.clone().applyMatrix4(cam.matrixWorldInverse);
        if (v.z > -0.2) behind = true;
        v.applyMatrix4(cam.projectionMatrix);
        mnx = Math.min(mnx, v.x); mxx = Math.max(mxx, v.x); mny = Math.min(mny, v.y); mxy = Math.max(mxy, v.y);
      }
      return { mnx, mxx, mny, mxy, behind };
    };
    for (let it = 0; it < 3; it++) {
      let lo = 1.5, hi = 90;
      for (let k = 0; k < 28; k++) {
        const m = (lo + hi) / 2, e = ext(m);
        const big = e.behind || Math.max(Math.abs(e.mnx), Math.abs(e.mxx), Math.abs(e.mny), Math.abs(e.mxy)) > 1 / margin;
        if (big) lo = m; else hi = m;
      }
      dist = hi;
      const e = ext(dist);
      const th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * dist;
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      t.addScaledVector(right, ((e.mnx + e.mxx) / 2) * th * cam.aspect);
      t.addScaledVector(up, ((e.mny + e.mxy) / 2) * th);
    }
    return { tx: t.x, ty: t.y, tz: t.z, yaw, pitch, dist };
  }
}

export function lerpPose(a, b, k) {
  const o = {};
  for (const key in a) o[key] = a[key] + (b[key] - a[key]) * k;
  return o;
}
