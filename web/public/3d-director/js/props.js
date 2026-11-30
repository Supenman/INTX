// 白模资产库：程序化道具/建筑（移植自 JPAI 3D GUIDE 的 25 个程序化白模，尺寸为真实米制），
// 烘焙成白模“贴合体块”（单一网格 + 轮廓线 + 俯视占地），与场景图生成的白模一样可选中、移动、旋转、缩放、碰撞
import * as THREE from 'three';
import { footprintPolys } from './whitebox/geom2d.js';
import { uid } from './util.js';

export const PROP_CATALOG = [
  ['建筑', [['house', '独栋房屋'], ['apartment', '公寓楼'], ['shop', '临街商铺'], ['warehouse', '仓库厂房'], ['pavilion', '亭阁 / 门楼'], ['temple', '柱廊神庙'], ['archway', '拱门'], ['wall', '墙体'], ['tower', '塔楼']]],
  ['道路', [['road', '直线街道'], ['intersection', '十字路口'], ['sidewalk', '人行道'], ['bridge', '拱桥'], ['stairs', '台阶楼梯'], ['tunnel', '隧道入口'], ['barrier', '道路护栏'], ['platform', '平台 / 舞台']]],
  ['家具', [['table', '桌子'], ['chair', '椅子'], ['sofa', '沙发'], ['bed', '床'], ['cabinet', '柜体'], ['desk', '办公桌'], ['door', '门框']]],
  ['城市', [['streetlight', '路灯'], ['fence', '围栏'], ['tree', '树木'], ['bush', '灌木'], ['bench', '长椅'], ['car', '轿车'], ['bus', '公交车'], ['waterwheel', '水车']]],
  ['基础', [['cube', '方块'], ['sphere', '球体'], ['cylinder', '圆柱'], ['cone', '圆锥'], ['ramp', '斜坡']]],
];
export const PROP_LABEL = Object.fromEntries(PROP_CATALOG.flatMap(([, l]) => l));

// ---- 构造工具（与 JPAI 原实现同名同参，便于对照） ----
const addMesh = (g, geo, pos, scale = [1, 1, 1], rot = [0, 0, 0]) => { const m = new THREE.Mesh(geo); m.position.set(...pos); m.scale.set(...scale); m.rotation.set(...rot); g.add(m); return m; };
const box = (g, size, pos, rot = [0, 0, 0]) => addMesh(g, new THREE.BoxGeometry(...size), pos, [1, 1, 1], rot);
const cylinder = (g, r, hgt, pos, seg = 16) => addMesh(g, new THREE.CylinderGeometry(r, r, hgt, seg), pos);
const windowGrid = (g, floors, cols, w, hgt, z) => { for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) { const x = ((c + 0.5) / cols - 0.5) * w * 0.82; const y = 0.45 + f * (hgt / floors) + hgt / floors * 0.34; box(g, [w / cols * 0.45, hgt / floors * 0.38, 0.06], [x, y, z]); } };
const hipRoof = (g, r, hgt, y, sz = 0.8) => { const m = addMesh(g, new THREE.ConeGeometry(r, hgt, 4), [0, y, 0]); m.rotation.y = Math.PI / 4; m.scale.z = sz; return m; };

export function buildProp(kind) {
  const g = new THREE.Group();
  switch (kind) {
    case 'sphere': addMesh(g, new THREE.SphereGeometry(0.46, 20, 14), [0, 0.46, 0]); break;
    case 'cylinder': cylinder(g, 0.34, 0.9, [0, 0.45, 0], 24); break;
    case 'cone': addMesh(g, new THREE.ConeGeometry(0.45, 1.0, 20), [0, 0.5, 0]); break;
    case 'ramp': { const s = new THREE.Shape(); s.moveTo(-1.5, 0); s.lineTo(1.5, 0); s.lineTo(1.5, 1.0); s.closePath(); const geo = new THREE.ExtrudeGeometry(s, { depth: 2, bevelEnabled: false }); geo.translate(0, 0, -1); geo.rotateY(Math.PI / 2); addMesh(g, geo, [0, 0, 0]); break; }
    case 'house': box(g, [3.2, 2.2, 2.5], [0, 1.1, 0]); hipRoof(g, 2.25, 1.15, 2.72, 0.82); box(g, [0.65, 1.35, 0.08], [0, 0.68, 1.29]); [-0.9, 0.9].forEach((x) => box(g, [0.62, 0.72, 0.07], [x, 1.35, 1.295])); break;
    case 'pavilion': box(g, [5.2, 0.34, 3.8], [0, 0.17, 0]); [-2.02, -0.68, 0.68, 2.02].forEach((x) => [-1.28, 1.28].forEach((z) => cylinder(g, 0.12, 2.75, [x, 1.68, z], 10))); box(g, [5.45, 0.2, 4.05], [0, 3.0, 0]); hipRoof(g, 3.7, 1.05, 3.56, 0.76); box(g, [3.35, 0.16, 2.55], [0, 4.0, 0]); hipRoof(g, 2.25, 0.72, 4.42, 0.76); break;
    case 'temple': {
      box(g, [7.6, 0.34, 5.2], [0, 0.17, 0]); for (let st = 0; st < 5; st++) box(g, [7.25 - st * 0.28, 0.16, 0.58], [0, 0.08 + st * 0.16, 2.88 - st * 0.44]);
      box(g, [5.8, 3.25, 3.05], [0, 2.08, -0.72]); [-2.65, -1.33, 0, 1.33, 2.65].forEach((x) => { cylinder(g, 0.18, 3.45, [x, 2.23, 1.72], 12); box(g, [0.48, 0.16, 0.48], [x, 0.49, 1.72]); box(g, [0.5, 0.18, 0.5], [x, 3.98, 1.72]); });
      box(g, [7.35, 0.34, 4.9], [0, 4.22, 0]); box(g, [7.7, 0.22, 5.2], [0, 4.5, 0]);
      const s = new THREE.Shape(); s.moveTo(-3.55, 0); s.lineTo(3.55, 0); s.lineTo(0, 1.62); s.closePath(); const pg = new THREE.ExtrudeGeometry(s, { depth: 0.46, bevelEnabled: false }); pg.translate(0, 0, -0.23); addMesh(g, pg, [0, 4.6, 2.38]); break;
    }
    case 'archway': box(g, [1.45, 5.45, 2.6], [-2.75, 2.725, 0]); box(g, [1.45, 5.45, 2.6], [2.75, 2.725, 0]); box(g, [4.05, 1.3, 2.6], [0, 4.8, 0]); box(g, [7.65, 0.42, 2.9], [0, 5.92, 0]); box(g, [0.65, 0.65, 2.72], [-1.72, 4.12, 0], [0, 0, -0.55]); box(g, [0.65, 0.65, 2.72], [1.72, 4.12, 0], [0, 0, 0.55]); break;
    case 'apartment': box(g, [3.7, 6.2, 2.8], [0, 3.1, 0]); windowGrid(g, 5, 4, 3.7, 5.8, 1.42); box(g, [0.8, 1.55, 0.06], [0, 0.78, 1.44]); box(g, [2.7, 0.18, 1.8], [0, 6.29, 0]); break;
    case 'tower': box(g, [3.2, 9.5, 3.2], [0, 4.75, 0]); windowGrid(g, 8, 3, 3.2, 9.0, 1.62); box(g, [3.6, 0.3, 3.6], [0, 9.65, 0]); hipRoof(g, 2.6, 1.8, 10.7, 1); break;
    case 'shop': box(g, [3.7, 2.55, 2.7], [0, 1.275, 0]); box(g, [2.45, 1.25, 0.06], [-0.28, 0.87, 1.38]); box(g, [0.72, 1.8, 0.08], [1.18, 0.9, 1.39]); box(g, [3.45, 0.16, 0.78], [0, 1.82, 1.62], [-0.16, 0, 0]); box(g, [2.7, 0.55, 0.08], [0, 2.25, 1.4]); break;
    case 'warehouse': box(g, [5.6, 2.8, 4.2], [0, 1.4, 0]); hipRoof(g, 3.95, 1.1, 3.25, 0.75); box(g, [2.6, 2.3, 0.08], [0, 1.15, 2.12]); break;
    case 'road': box(g, [4.8, 0.06, 12], [0, 0.03, 0]); for (let z = -4.5; z <= 4.5; z += 2) box(g, [0.09, 0.015, 0.9], [0, 0.07, z]); [-2.22, 2.22].forEach((x) => box(g, [0.09, 0.02, 12], [x, 0.075, 0])); break;
    case 'intersection': box(g, [10, 0.06, 4.8], [0, 0.03, 0]); box(g, [4.8, 0.065, 10], [0, 0.035, 0]); for (let i = -4; i <= 4; i++) { if (Math.abs(i) < 2) continue; box(g, [0.08, 0.015, 0.9], [i, 0.075, 0]); box(g, [0.9, 0.015, 0.08], [0, 0.075, i]); } break;
    case 'sidewalk': box(g, [3, 0.18, 8], [0, 0.09, 0]); box(g, [0.18, 0.28, 8], [-1.42, 0.14, 0]); break;
    case 'platform': box(g, [6, 0.6, 4], [0, 0.3, 0]); for (let st = 0; st < 3; st++) box(g, [2.2, 0.2, 0.35], [0, 0.1 + st * 0.2, 2.0 + 0.35 * (2.5 - st)]); break;
    case 'bridge': {
      const half = 4.5, deckY = (z) => 0.55 + 1.72 * (1 - (z / half) ** 2); const el = new THREE.Shape(); for (let i = 0; i <= 28; i++) { const z = -half + 2 * half * i / 28; i ? el.lineTo(z, deckY(z)) : el.moveTo(z, deckY(z)); } el.lineTo(half, 0.08); el.lineTo(-half, 0.08); el.closePath();
      const ah = 2.22, op = new THREE.Path(); op.moveTo(-ah, 0.1); op.lineTo(ah, 0.1); for (let i = 0; i <= 24; i++) { const z = ah - 2 * ah * i / 24; op.lineTo(z, 0.12 + 1.48 * Math.sqrt(Math.max(0, 1 - (z / ah) ** 2))); } op.closePath(); el.holes.push(op);
      const bg = new THREE.ExtrudeGeometry(el, { depth: 3.35, bevelEnabled: false, curveSegments: 2 }); bg.translate(0, 0, -3.35 / 2); bg.rotateY(-Math.PI / 2); addMesh(g, bg, [0, 0, 0]);
      [-1.62, 1.62].forEach((x) => { const rp = []; for (let i = 0; i <= 16; i++) { const z = -4.25 + 8.5 * i / 16; const cy = deckY(z); if (i % 2 === 0) box(g, [0.12, 0.78, 0.12], [x, cy + 0.39, z]); rp.push(new THREE.Vector3(x, cy + 0.78, z)); } addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rp), 40, 0.07, 6, false), [0, 0, 0]); }); break;
    }
    case 'stairs': for (let st = 0; st < 10; st++) box(g, [2.6, 0.18 * (st + 1), 0.39], [0, 0.09 * (st + 1), (st - 4.5) * 0.39]); break;
    case 'tunnel': box(g, [0.7, 3.0, 3.2], [-2.15, 1.5, 0]); box(g, [0.7, 3.0, 3.2], [2.15, 1.5, 0]); box(g, [3.6, 0.65, 3.2], [0, 3.05, 0]); addMesh(g, new THREE.TorusGeometry(1.8, 0.34, 10, 24, Math.PI), [0, 2.72 - 1.2, 1.61]); break;
    case 'wall': box(g, [6, 2.8, 0.22], [0, 1.4, 0]); break;
    case 'fence': [-3, 3].forEach((x) => box(g, [0.16, 1.45, 0.16], [x, 0.725, 0])); for (let x = -2.7; x <= 2.71; x += 0.45) box(g, [0.07, 1.2, 0.07], [x, 0.65, 0]); [0.28, 1.05].forEach((y) => box(g, [6, 0.08, 0.08], [0, y, 0])); break;
    case 'barrier': box(g, [3.3, 0.38, 0.18], [0, 0.8, 0]); [-1.4, 1.4].forEach((x) => { box(g, [0.15, 1.15, 0.15], [x, 0.58, 0]); box(g, [0.72, 0.12, 0.42], [x, 0.06, 0]); }); break;
    case 'table': box(g, [2, 0.08, 1.15], [0, 0.76, 0]); [[-0.88, -0.48], [0.88, -0.48], [-0.88, 0.48], [0.88, 0.48]].forEach(([x, z]) => box(g, [0.08, 0.72, 0.08], [x, 0.36, z])); break;
    case 'desk': box(g, [1.6, 0.06, 0.75], [0, 0.74, 0]); box(g, [0.45, 0.7, 0.7], [0.55, 0.36, 0]); [[-0.74, -0.32], [-0.74, 0.32]].forEach(([x, z]) => box(g, [0.06, 0.71, 0.06], [x, 0.355, z])); box(g, [0.55, 0.36, 0.04], [-0.1, 0.95, -0.22]); break;
    case 'chair': box(g, [0.48, 0.06, 0.48], [0, 0.46, 0]); box(g, [0.48, 0.5, 0.06], [0, 0.74, -0.21]); [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]].forEach(([x, z]) => box(g, [0.05, 0.44, 0.05], [x, 0.22, z])); break;
    case 'sofa': box(g, [2.2, 0.42, 0.9], [0, 0.21, 0.05]); box(g, [2.2, 0.8, 0.26], [0, 0.4, -0.37]); [-1.0, 1.0].forEach((x) => box(g, [0.22, 0.62, 0.95], [x, 0.31, 0])); break;
    case 'bed': box(g, [1.8, 0.3, 2.1], [0, 0.15, 0]); box(g, [1.75, 0.22, 2.0], [0, 0.41, 0.03]); box(g, [1.85, 1.0, 0.12], [0, 0.5, -1.04]); [-0.45, 0.45].forEach((x) => box(g, [0.68, 0.14, 0.4], [x, 0.59, -0.75])); break;
    case 'cabinet': box(g, [1.8, 2.2, 0.6], [0, 1.1, 0]); box(g, [0.03, 2.0, 0.03], [0, 1.1, 0.31]); break;
    case 'door': box(g, [0.12, 2.2, 0.2], [-0.51, 1.1, 0]); box(g, [0.12, 2.2, 0.2], [0.51, 1.1, 0]); box(g, [1.14, 0.12, 0.2], [0, 2.26, 0]); box(g, [0.9, 2.1, 0.05], [0, 1.05, 0], [0, -0.35, 0]); break;
    case 'streetlight': cylinder(g, 0.08, 3.8, [0, 1.9, 0], 14); cylinder(g, 0.28, 0.12, [0, 0.06, 0], 14); box(g, [1.05, 0.08, 0.08], [0.45, 3.72, 0]); box(g, [0.45, 0.18, 0.28], [0.86, 3.61, 0]); break;
    case 'tree': cylinder(g, 0.18, 2.1, [0, 1.05, 0], 10); addMesh(g, new THREE.IcosahedronGeometry(1.15, 1), [0, 2.55, 0], [1, 1.18, 1]); addMesh(g, new THREE.IcosahedronGeometry(0.78, 1), [0.72, 2.35, 0], [1, 1.08, 1]); break;
    case 'bush': addMesh(g, new THREE.IcosahedronGeometry(0.6, 1), [0, 0.5, 0], [1.3, 0.85, 1]); addMesh(g, new THREE.IcosahedronGeometry(0.42, 1), [0.55, 0.38, 0.1], [1, 0.9, 1]); break;
    case 'bench': box(g, [1.6, 0.06, 0.42], [0, 0.45, 0]); box(g, [1.6, 0.36, 0.05], [0, 0.72, -0.2], [-0.15, 0, 0]); [-0.7, 0.7].forEach((x) => box(g, [0.06, 0.44, 0.4], [x, 0.22, 0])); break;
    case 'waterwheel': { addMesh(g, new THREE.TorusGeometry(1.35, 0.13, 8, 28), [0, 1.55, 0]); for (let i = 0; i < 12; i++) box(g, [2.55, 0.075, 0.09], [0, 1.55, 0], [0, 0, i * Math.PI / 12]); const hub = cylinder(g, 0.2, 0.62, [0, 1.55, 0], 14); hub.rotation.x = Math.PI / 2; [-1, 1].forEach((sd) => box(g, [0.16, 1.45, 0.16], [sd * 0.82, 0.72, 0], [0, 0, sd * -0.24])); box(g, [1.9, 0.16, 0.72], [0, 0.08, 0]); break; }
    case 'car': box(g, [1.85, 0.62, 4.3], [0, 0.6, 0]); box(g, [1.62, 0.55, 2.1], [0, 1.18, -0.2]); [[-0.88, -1.35], [0.88, -1.35], [-0.88, 1.35], [0.88, 1.35]].forEach(([x, z]) => { const w = addMesh(g, new THREE.CylinderGeometry(0.34, 0.34, 0.22, 16), [x, 0.34, z]); w.rotation.z = Math.PI / 2; }); break;
    case 'bus': box(g, [2.5, 2.6, 11], [0, 1.65, 0]); [-1.26, 1.26].forEach((x) => { for (let z = -4.2; z <= 4.21; z += 1.4) box(g, [0.05, 0.8, 1.0], [x, 2.15, z]); }); [[-1.12, -3.6], [1.12, -3.6], [-1.12, 3.6], [1.12, 3.6]].forEach(([x, z]) => { const w = addMesh(g, new THREE.CylinderGeometry(0.5, 0.5, 0.28, 16), [x, 0.5, z]); w.rotation.z = Math.PI / 2; }); break;
    case 'cube': default: box(g, [1, 1, 1], [0, 0.5, 0]); break;
  }
  return g;
}

// 烘焙：合并为一个网格（局部坐标，底面 y=0），提取轮廓线与俯视占地
export function bakeProp(kind) {
  const g = buildProp(kind); g.updateMatrixWorld(true); const pos = [], idx = [], lines = [];
  g.traverse((o) => {
    if (!o.isMesh) return; const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); const base = pos.length / 3; const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) pos.push(P.getX(i), P.getY(i), P.getZ(i));
    if (geo.index) for (let i = 0; i < geo.index.count; i++) idx.push(base + geo.index.getX(i)); else for (let i = 0; i < P.count; i++) idx.push(base + i);
    const e = new THREE.EdgesGeometry(geo, 30); const ep = e.attributes.position; for (let i = 0; i < ep.count; i++) lines.push(ep.getX(i), ep.getY(i), ep.getZ(i)); e.dispose(); geo.dispose(); o.geometry.dispose();
  });
  let y0 = Infinity, y1 = -Infinity; for (let i = 1; i < pos.length; i += 3) { y0 = Math.min(y0, pos[i]); y1 = Math.max(y1, pos[i]); }
  const V = new Float32Array(pos), I = new Uint32Array(idx); const foot = footprintPolys(V, I, 0.08);
  return { pos: V, idx: I, lines: new Float32Array(lines), foot, yr: [y0, y1] };
}
// 放入白模场景
export function addPropToModel(model, kind, at, ry = 0) {
  const geoId = uid('prop'); const g = bakeProp(kind); model.addGeo(geoId, g);
  const d = { type: 'piece', kind: kind === 'wall' ? 'wall' : 'object', sub: 'prop', prop: kind, geo: geoId, c: [at.x, at.y, at.z], s: [1, 1, 1], ry, hb: -g.yr[0] };
  model.addPrim(d); return d;
}
