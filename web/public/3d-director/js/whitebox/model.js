// 白模场景对象：基本体（盒/圆柱）+ 贴合轮廓的实体块（piece）+ 深度起伏壳，黏土材质 + 轮廓线
// 大块几何数据（顶点/索引/线条/占地多边形）放在 geos 注册表里，体块数据只引用 id，撤销/重做快照保持轻量
import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { uid } from '../util.js';

export const STYLE = { clay: '#dcdcd8', clayWall: '#e6e6e2', clayFloor: '#cfcfcb', line: '#2b2f38', lineWidth: 1.4, relief: '#d3d3cf', detail: '#2b2f38' };
const mats = {};
export function getMats() {
  if (mats.ok) return mats; mats.ok = true;
  const mk = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...extra });
  mats.object = mk(STYLE.clay); mats.wall = mk(STYLE.clayWall); mats.floor = mk(STYLE.clayFloor); mats.ceiling = mk(STYLE.clayWall, { emissive: new THREE.Color(STYLE.clayWall), emissiveIntensity: 0.35 }); mats.relief = mk(STYLE.relief, { side: THREE.DoubleSide });
  mats.piece = mk(STYLE.clay, { flatShading: true, side: THREE.DoubleSide, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  mats.pieceWall = mk(STYLE.clayWall, { flatShading: true, side: THREE.DoubleSide, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  mats.pieceSmooth = mk(STYLE.clay, { side: THREE.DoubleSide, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  mats.pieceSmoothWall = mk(STYLE.clayWall, { side: THREE.DoubleSide, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 });
  mats.line = new LineMaterial({ color: new THREE.Color(STYLE.line), linewidth: STYLE.lineWidth, worldUnits: false, resolution: new THREE.Vector2(1280, 720) });
  mats.detail = new LineMaterial({ color: new THREE.Color(STYLE.line), linewidth: Math.max(0.6, STYLE.lineWidth * 0.75), worldUnits: false, resolution: new THREE.Vector2(1280, 720), transparent: true, opacity: 0.8 });
  mats.sel = new LineMaterial({ color: new THREE.Color('#1677ff'), linewidth: 2.4, worldUnits: false, resolution: new THREE.Vector2(1280, 720), depthTest: false, transparent: true });
  mats.selFill = new THREE.MeshBasicMaterial({ color: '#1677ff', transparent: true, opacity: 0.12, depthWrite: false });
  return mats;
}
export function setLineResolution(w, h) { const m = getMats(); m.line.resolution.set(w, h); m.sel.resolution.set(w, h); m.detail.resolution.set(w, h); }
export function applyStyle(s) {
  Object.assign(STYLE, s); const m = getMats(); m.object.color.set(STYLE.clay); m.wall.color.set(STYLE.clayWall); m.ceiling.color.set(STYLE.clayWall); m.ceiling.emissive.set(STYLE.clayWall); m.floor.color.set(STYLE.clayFloor); m.relief.color.set(STYLE.relief);
  m.piece.color.set(STYLE.clay); m.pieceWall.color.set(STYLE.clayWall); m.pieceSmooth.color.set(STYLE.clay); m.pieceSmoothWall.color.set(STYLE.clayWall); m.line.color.set(STYLE.line); m.line.linewidth = STYLE.lineWidth; m.detail.color.set(STYLE.line); m.detail.linewidth = Math.max(0.6, STYLE.lineWidth * 0.75);
}

function edgesOf(geo, angle = 25) { const e = new THREE.EdgesGeometry(geo, angle); const g = new LineSegmentsGeometry().fromEdgesGeometry(e); e.dispose(); return g; }
const b64enc = (arr) => { const u8 = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const b64dec = (s, T) => { const bin = atob(s); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new T(u8.buffer); };

export class WhiteboxModel {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'Whitebox'; this.group.userData.whitebox = this;
    this.primGroup = new THREE.Group(); this.reliefGroup = new THREE.Group(); this.group.add(this.primGroup, this.reliefGroup);
    this.prims = new Map(); // id -> {data, mesh}
    this.geos = new Map();  // geoId -> {pos, idx, lines, foot, yr, _geo, _lgeo}
    this.camera = null; this.image = null; this.info = {}; this.showDetail = true;
  }
  get layers0() { return this.group; }
  clear() { for (const p of this.prims.values()) this.removePrim(p.data.id, true); this.prims.clear(); this.clearRelief(); for (const g of this.geos.values()) { g._geo?.dispose(); g._lgeo?.dispose(); } this.geos.clear(); }
  clearRelief() { while (this.reliefGroup.children.length) { const c = this.reliefGroup.children.pop(); c.geometry?.dispose(); } }
  // ---------- 几何注册表 ----------
  addGeo(id, g) { this.geos.set(id, { ...g }); return id; }
  geoMesh(id) { const g = this.geos.get(id); if (!g || !g.pos) return null; if (!g._geo) { const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); bg.setIndex(new THREE.BufferAttribute(g.idx, 1)); if (g.smooth) bg.computeVertexNormals(); bg.computeBoundingBox(); bg.computeBoundingSphere(); g._geo = bg; } return g._geo; }
  geoLines(id) { const g = this.geos.get(id); if (!g || !g.lines || !g.lines.length) return null; if (!g._lgeo) { const lg = new LineSegmentsGeometry(); lg.setPositions(g.lines); g._lgeo = lg; } return g._lgeo; }
  // ---------- 体块 ----------
  addPrim(d) {
    d.id = d.id || uid('wb'); const m = getMats(); let mesh;
    if (d.type === 'piece') {
      const geo = this.geoMesh(d.geo) || new THREE.BoxGeometry(0.2, 0.2, 0.2); const smooth = !!this.geos.get(d.geo)?.smooth; mesh = new THREE.Mesh(geo, d.kind === 'wall' ? (smooth ? m.pieceSmoothWall : m.pieceWall) : (smooth ? m.pieceSmooth : m.piece)); mesh.userData.shared = true;
      const lg = this.geoLines(d.geo); if (lg) { const line = new LineSegments2(lg, m.line); line.userData.noPick = true; line.userData.shared = true; mesh.add(line); }
    } else {
      let geo; if (d.type === 'cyl') geo = new THREE.CylinderGeometry(d.r, d.r, d.h, 24); else geo = new THREE.BoxGeometry(1, 1, 1);
      mesh = new THREE.Mesh(geo, m[d.kind] || m.object);
      const line = new LineSegments2(edgesOf(d.type === 'cyl' ? geo : new THREE.BoxGeometry(1, 1, 1), d.type === 'cyl' ? 40 : 25), m.line); line.userData.noPick = true; mesh.add(line);
      if (d.geo) { const lg = this.geoLines(d.geo); if (lg) { const dl = new LineSegments2(lg, m.detail); dl.userData.noPick = true; dl.userData.shared = true; dl.userData.detail = true; dl.visible = this.showDetail; mesh.add(dl); } }
    }
    mesh.userData.wbId = d.id; mesh.castShadow = d.kind !== 'floor'; mesh.receiveShadow = true;
    this.primGroup.add(mesh); this.prims.set(d.id, { data: d, mesh }); this.updatePrim(d.id); return d;
  }
  updatePrim(id) {
    const p = this.prims.get(id); if (!p) return; const d = p.data, mesh = p.mesh;
    mesh.position.set(d.c[0], d.c[1], d.c[2]); mesh.rotation.set(0, d.ry || 0, 0);
    if (d.type === 'cyl') mesh.scale.set(1, 1, 1); else mesh.scale.set(d.s[0], d.s[1], d.s[2]);
  }
  // 同步：mesh 变换 -> data
  syncFromMesh(id) {
    const p = this.prims.get(id); if (!p) return; const d = p.data, mesh = p.mesh;
    d.c = mesh.position.toArray(); d.ry = mesh.rotation.y;
    if (d.type === 'cyl') { d.r = d.r * (mesh.scale.x + mesh.scale.z) / 2; d.h = d.h * mesh.scale.y; mesh.scale.set(1, 1, 1); this.rebuildPrim(id); }
    else d.s = mesh.scale.toArray();
  }
  disposeMesh(mesh) { if (!mesh.userData.shared) mesh.geometry.dispose(); mesh.children.forEach((c) => { if (!c.userData.shared) c.geometry?.dispose(); }); }
  rebuildPrim(id) { const p = this.prims.get(id); if (!p) return; const d = p.data; const mesh = p.mesh; this.primGroup.remove(mesh); this.disposeMesh(mesh); this.prims.delete(id); this.addPrim(d); }
  removePrim(id, quiet) { const p = this.prims.get(id); if (!p) return; this.primGroup.remove(p.mesh); this.disposeMesh(p.mesh); if (!quiet) this.prims.delete(id); }
  setDetailVisible(v) { this.showDetail = v; for (const p of this.prims.values()) for (const c of p.mesh.children) if (c.userData.detail) c.visible = v; }
  ceilingY() { let y = Infinity; for (const p of this.prims.values()) if (p.data.kind === 'ceiling' && p.data.type === 'box') y = Math.min(y, p.data.c[1] - (p.data.s?.[1] || 0) / 2); return y; }
  setCeilingVisible(v) { for (const p of this.prims.values()) if ((p.data.kind === 'ceiling' || p.data.sub === 'ceiling') && p.mesh.visible !== v) p.mesh.visible = v; }
  setReliefVisible(v) { this.reliefGroup.visible = v; }
  setPrimsVisible(v) { this.primGroup.visible = v; }
  setRelief(rel, { edges = true } = {}) {
    this.clearRelief(); if (!rel) return; const m = getMats();
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(rel.verts, 3)); g.setIndex(new THREE.BufferAttribute(rel.index, 1)); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m.relief); mesh.userData.noPick = false; mesh.userData.relief = true; mesh.receiveShadow = true; this.reliefGroup.add(mesh);
    if (edges) { const e = new THREE.EdgesGeometry(g, 38); if (e.attributes.position.count) { const l = new LineSegments2(new LineSegmentsGeometry().fromEdgesGeometry(e), m.line); l.userData.noPick = true; this.reliefGroup.add(l); } e.dispose(); }
  }
  snapshotPrims() { return [...this.prims.values()].map((p) => ({ ...p.data, c: [...p.data.c], s: p.data.s ? [...p.data.s] : undefined })); }
  restorePrims(list) {
    const keep = new Set(list.map((d) => d.id));
    for (const id of [...this.prims.keys()]) if (!keep.has(id)) this.removePrim(id);
    for (const d of list) { const cur = this.prims.get(d.id); if (!cur) this.addPrim({ ...d }); else if (JSON.stringify(cur.data) !== JSON.stringify(d)) { if (cur.data.type === 'cyl' && (cur.data.r !== d.r || cur.data.h !== d.h)) { Object.assign(cur.data, d); this.rebuildPrim(d.id); } else { Object.assign(cur.data, d); this.updatePrim(d.id); } } }
  }
  // 全部可拾取网格
  pickables() { const a = []; for (const p of this.prims.values()) a.push(p.mesh); return a; }
  bounds() { const b = new THREE.Box3(); for (const p of this.prims.values()) { if (p.data.kind === 'floor' || p.data.kind === 'ceiling') continue; b.expandByObject(p.mesh); } if (b.isEmpty()) b.set(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 3, 5)); return b; }
  // ---------- 俯视占地（多边形数组）/ 高度范围（小地图、碰撞、整理共用）----------
  footprint(d) {
    const c = Math.cos(d.ry || 0), s = Math.sin(d.ry || 0); const tf = (lx, lz) => [d.c[0] + lx * c + lz * s, d.c[2] - lx * s + lz * c];
    if (d.type === 'cyl') { const out = []; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2; out.push([d.c[0] + Math.cos(a) * d.r, d.c[2] + Math.sin(a) * d.r]); } return [out]; }
    if (d.type === 'piece') { const g = this.geos.get(d.geo); if (!g || !g.foot || !g.foot.length) return []; const polys = Array.isArray(g.foot[0][0]) ? g.foot : [g.foot]; return polys.map((poly) => poly.map(([x, z]) => tf(x * d.s[0], z * d.s[2]))); }
    const hx = d.s[0] / 2, hz = d.s[2] / 2; return [[[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([x, z]) => tf(x, z))];
  }
  yRange(d) {
    if (d.type === 'cyl') return [d.c[1] - d.h / 2, d.c[1] + d.h / 2];
    if (d.type === 'piece') { const g = this.geos.get(d.geo); const yr = g?.yr || [-0.5, 0.5]; return [d.c[1] + yr[0] * d.s[1], d.c[1] + yr[1] * d.s[1]]; }
    return [d.c[1] - d.s[1] / 2, d.c[1] + d.s[1] / 2];
  }
  // ---------- 序列化 ----------
  toJSON() {
    const rel = this._rel; const used = new Set(); for (const p of this.prims.values()) if (p.data.geo) used.add(p.data.geo);
    const geos = {}; for (const id of used) { const g = this.geos.get(id); if (!g) continue; geos[id] = { pos: g.pos ? b64enc(g.pos) : null, idx: g.idx ? b64enc(g.idx) : null, idx32: g.idx ? g.idx.BYTES_PER_ELEMENT === 4 : false, lines: g.lines ? b64enc(g.lines) : null, foot: g.foot || null, yr: g.yr || null, smooth: !!g.smooth }; }
    return { v: 2, image: this.image, camera: this.camera, info: this.info, prims: [...this.prims.values()].map((p) => ({ ...p.data })), geos, relief: rel ? { gw: rel.gw, gh: rel.gh, verts: b64enc(rel.verts), index: b64enc(rel.index) } : null };
  }
  fromJSON(j, opts = {}) {
    this.clear(); this.image = j.image || null; this.camera = j.camera || null; this.info = j.info || {};
    for (const [id, g] of Object.entries(j.geos || {})) this.addGeo(id, { pos: g.pos ? b64dec(g.pos, Float32Array) : null, idx: g.idx ? b64dec(g.idx, g.idx32 ? Uint32Array : Uint16Array) : null, lines: g.lines ? b64dec(g.lines, Float32Array) : null, foot: g.foot, yr: g.yr, smooth: !!g.smooth });
    for (const d of j.prims || []) this.addPrim({ ...d });
    if (j.relief) { this._rel = { gw: j.relief.gw, gh: j.relief.gh, verts: b64dec(j.relief.verts, Float32Array), index: b64dec(j.relief.index, Uint32Array) }; this.setRelief(this._rel, opts); }
    return this;
  }
  fromBuild(res, imageInfo, opts = {}) {
    this.clear(); this.camera = { pos: res.camera.pos, rot: res.camera.rot, fovV: res.camera.fovV, fovH: res.camera.fovH, aspect: res.camera.aspect }; this.image = imageInfo || null; this.info = res.stats;
    for (const [id, g] of Object.entries(res.geos || {})) this.addGeo(id, g);
    for (const p of res.prims) { const d = { ...p }; if (d.lines) { const id = uid('gl'); this.addGeo(id, { lines: d.lines }); d.geo = id; } delete d.lines; this.addPrim(d); }
    this._rel = res.relief || null; this.setRelief(res.relief || null, opts); return this;
  }
  // 拍摄机位四元数
  cameraQuaternion() { const r = this.camera.rot; const m = new THREE.Matrix4().set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1); return new THREE.Quaternion().setFromRotationMatrix(m); }
}
