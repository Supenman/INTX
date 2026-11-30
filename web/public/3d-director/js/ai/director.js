// AI 导演：执行导演脚本。模型只给语义，这里负责算位置、距离、时间并写入现有引擎：
// 人物 / 道具 / 机位 → 多段走位（分段 PathTrack，自动行走/跑步）→ 动作片段（攻击对位、受击联动、击退、跨越）
// → 景别 / 按姿态构图 / 跟拍 / 运镜 → 镜头切换 → 总时长。整轮改动包在一个撤销步骤里。
import * as THREE from 'three';
import { S, App, bus, markDirty } from '../state.js';
import { uid } from '../util.js';
import { PathTrack, PATH_SPEEDS } from '../path.js';
import { instLen } from '../character.js';
import { syncAutoClip } from '../pathops.js';
import { SHOT_PRESETS, applyShot } from '../shots.js';
import { MOVE_GROUPS, makeMotionKeys } from '../camrig.js';
import { POSE_PRESETS, presetPoseData } from '../poses.js';
import { PROP_CATALOG, addPropToModel } from '../props.js';
import { resolveRef, colorHex, colorIn, camNumber, colorName, COLOR_CN, propLabel } from './resolve.js';
import { analyzeClip, jumpTakeoff } from './motion.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const r1 = (v) => Math.round(v * 10) / 10;
const fmt = (t) => r1(t).toFixed(1) + 's';
const SPEED = Object.fromEntries(PATH_SPEEDS.map(([k, , v]) => [k, v]));
const ALL_SHOTS = SHOT_PRESETS.flatMap(([, l]) => l);
const ALL_MOVES = MOVE_GROUPS.flatMap(([, l]) => l);
const PROP_KINDS = new Set(PROP_CATALOG.flatMap(([, l]) => l.map(([k]) => k)));
const PROP_BY_NAME = Object.fromEntries(PROP_CATALOG.flatMap(([, l]) => l.map(([k, n]) => [n, k])));
// 常见说法 → 动作库里的名称（内置动作还会按 meta.tags 匹配，如“踹”→ 前踢、“被踢倒”→ 后仰倒地）
const CLIP_SYNONYMS = { 招手: '挥手', 打招呼: '挥手', 挥挥手: '挥手', 跳: '跳跃', 跳起: '跳跃', 起跳: '跳跃', 坐: '坐下', 坐下来: '坐下', 点点头: '点头', 摇摇头: '摇头', 待机: '待机呼吸', 站着: '待机呼吸', 呼吸: '待机呼吸', 思索: '思考', 想: '思考', 摇摆: '左右摇摆', 跳舞: '左右摇摆', 走: '行走', 跑: '跑步', 踢: '前踢', 踢一脚: '前踢', 打: '直拳', 出拳: '直拳', 倒地: '后仰倒地', 摔倒: '后仰倒地' };
// 模型偶尔不按 schema 写动作类型（结构化输出降级为普通 JSON 时）：常见写法 → [标准类型, 默认动作]
const DO_ALIAS = { kick: ['attack', '前踢'], punch: ['attack', '直拳'], hit: ['attack'], strike: ['attack'], push: ['attack', '推'], fight: ['attack'], attack_to: ['attack'], fall: ['react', '后仰倒地'], fall_down: ['react', '后仰倒地'], knockdown: ['react', '后仰倒地'], knocked_down: ['react', '后仰倒地'], get_hit: ['react', '受击'], hit_react: ['react', '受击'], reaction: ['react'],
  jump: ['jump_over'], hurdle: ['jump_over'], vault: ['jump_over'], walk: ['walk_to'], go_to: ['walk_to'], move_to: ['walk_to'], move: ['walk_to'], approach: ['walk_to'], run: ['run_to'], rush_to: ['run_to'], turn: ['face'], turn_to: ['face'], look_at: ['face'], face_to: ['face'], idle: ['wait'], pause: ['wait'], animation: ['play'], anim: ['play'], clip: ['play'] };
const CONTACT = 0.14;   // 击中时发力点到对方身体中心的距离（≈ 半个躯干厚度）

const groundY = (x, z) => { try { return App.pathEd ? App.pathEd.groundY(x, z) : 0; } catch { return 0; } };
const flat = (v) => V(v.x, 0, v.z);
function objPos(o) {
  if (o.kind === 'character') return o.obj.group.position.clone();
  if (o.kind === 'camera') return o.obj.group.position.clone();
  const b = new THREE.Box3().setFromObject(o.obj.mesh); const c = b.getCenter(V()); c.y = b.min.y; return c;
}
function objRadius(o) {
  if (o.kind === 'character') return 0.28 * (o.obj.group.scale.x || 1);
  if (o.kind === 'camera') return 0.2;
  const s = new THREE.Box3().setFromObject(o.obj.mesh).getSize(V()); return Math.max(0.1, Math.min(4, Math.max(s.x, s.z) / 2));
}
function objHeight(o) { if (o.kind === 'prop') return new THREE.Box3().setFromObject(o.obj.mesh).getSize(V()).y; if (o.kind === 'character') return 1.75 * (o.obj.group.scale.y || 1); return 0; }
function objYaw(o) {
  if (o.kind === 'character') return o.obj.group.rotation.y;
  if (o.kind === 'camera') { const d = V(0, 0, -1).applyQuaternion(o.obj.group.quaternion); return Math.atan2(d.x, d.z); }
  return o.obj.data.ry || 0;
}
const fwdOf = (yaw) => V(Math.sin(yaw), 0, Math.cos(yaw));
const leftOf = (yaw) => V(Math.cos(yaw), 0, -Math.sin(yaw));   // 人物自身的左手方向（朝 +Z 时左手在 +X）
const yawOf = (d) => Math.atan2(d.x, d.z);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------- 按姿态构图 ----------
const SIZE_OF = (id) => (/close/.test(id) ? 'close' : /near/.test(id) ? 'near' : /full/.test(id) ? 'full' : /wide/.test(id) ? 'wide' : 'mid');
const FULL_BONES = ['HeadTop_End', 'Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot', 'LeftToe_End', 'RightToe_End', 'Hips', 'LeftArm', 'RightArm'];
const FRAME_BONES = {
  close: ['HeadTop_End', 'Head', 'Neck', 'LeftShoulder', 'RightShoulder'],
  near: ['HeadTop_End', 'Head', 'LeftArm', 'RightArm', 'Spine2', 'Spine1'],
  mid: ['HeadTop_End', 'Head', 'LeftArm', 'RightArm', 'Hips', 'LeftForeArm', 'RightForeArm'],
  full: FULL_BONES, wide: FULL_BONES,
};
const FILL = { close: 0.78, near: 0.82, mid: 0.85, full: 0.86, wide: 0.55 };
const MIN_DIST = { close: 0.7, near: 0.9, mid: 1.2, full: 1.8, wide: 3 };
function bonePts(o, names) {
  if (o.bones) { o.group.updateMatrixWorld(true); return names.filter((n) => o.bones[n]).map((n) => o.bones[n].getWorldPosition(V())); }
  const b = new THREE.Box3().setFromObject(o.mesh); return [b.min.clone(), b.max.clone()];
}
// 机位方向 dir（从画面中心指向机位）固定，求能把所有点放进画面（留 fill 比例）的最近距离
function fitCamera(rig, pts, dir, fov, { fill = 0.85, pad = 0.06, minD = 1, aim = null, avoid = [], clearance = 0.5 } = {}) {
  const c = aim ? aim.clone() : new THREE.Box3().setFromPoints(pts).getCenter(V()); const d = dir.clone().normalize();
  const up0 = Math.abs(d.y) > 0.98 ? V(0, 0, 1) : V(0, 1, 0); const right = V().crossVectors(up0, d).normalize(); const up = V().crossVectors(d, right).normalize();
  const tv = Math.tan(THREE.MathUtils.degToRad(fov) / 2) * fill; const th = tv * (rig.aspect || 16 / 9); let D = minD;
  for (const p of pts) { const q = p.clone().sub(c); const z = q.dot(d); D = Math.max(D, z + (Math.abs(q.dot(up)) + pad) / tv, z + (Math.abs(q.dot(right)) + pad) / th); }
  for (const p of avoid) D = Math.max(D, p.clone().sub(c).dot(d) + clearance);   // 镜头内其他时刻身体不能撞到 / 穿过机位
  const pos = c.clone().addScaledVector(d, D); if (pos.y < 0.15) pos.y = 0.15;
  rig.group.position.copy(pos); rig.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, c, V(0, 1, 0))); rig.setFov(fov); return { pos, center: c, dist: D };
}

export async function applyScript(script, { onStep } = {}) {
  const vp = App.vp; const rep = { changes: [], warnings: [], assumptions: [...(script.assumptions || [])].filter(Boolean).map(String) };
  const warn = (m) => rep.warnings.push(m); const note = (m) => rep.changes.push(m);
  const alias = new Map(); const replace = script.timeline !== 'append';
  const mapped = new Set(); rep.mapping = [];
  const find = (ref, want) => { if (ref == null || ref === '') return null; const r = resolveRef(ref, { alias, want }); if (r && r.ambiguous) warn(`「${ref}」对应 ${r.ambiguous} 个同色人物，已选第一个「${r.obj.name}」`);
    if (r && !alias.has(String(ref).trim()) && r.kind !== 'prop') { const nm = r.obj.name; if (nm && nm !== String(ref).trim() && !mapped.has(ref)) { mapped.add(ref); rep.mapping.push(`「${ref}」→ ${nm}`); } }
    return r; };
  const nameOf = (o) => o.obj.name || propLabel(o.obj.data) || '目标';
  App.history?.begin?.();
  try {
    App.tl.evaluate(0);
    // ---------- 时间基准 ----------
    let T0 = 0;
    if (replace) {
      for (const ch of vp.characters.values()) { ch.clips = []; ch.path = null; }
      for (const r of vp.cameras.values()) { r.keys = []; r.path = null; r.track = null; }
      S.cuts = [];
    } else {
      for (const ch of vp.characters.values()) T0 = Math.max(T0, ch.endTime); for (const r of vp.cameras.values()) for (const k of r.keys) T0 = Math.max(T0, k.t); for (const c of S.cuts) T0 = Math.max(T0, c.t + 1);
      T0 = Math.ceil(T0 * 10) / 10;
    }
    onStep && onStep('布置人物、道具和机位');
    const plans = new Map();   // 人物 id → 走位计划（见下方“动作”）
    const posNow = (o) => (o.kind === 'character' && plans.has(o.obj.id) ? plans.get(o.obj.id).pos.clone() : objPos(o));
    // ---------- 位置描述 → 坐标 ----------
    const placeAt = (spec, self) => {
      if (!spec || typeof spec !== 'object') return null;
      if (Number.isFinite(+spec.x) && Number.isFinite(+spec.z)) { const x = +spec.x, z = +spec.z; return V(x, groundY(x, z), z); }
      const dist = Number.isFinite(+spec.dist) ? +spec.dist : null;
      if (spec.between) { const [a, b] = [].concat(spec.between).map((r) => find(r)); if (!a || !b) { warn(`位置 between 找不到：${[].concat(spec.between).join('、')}`); return null; } const p = posNow(a).add(posNow(b)).multiplyScalar(0.5); p.y = groundY(p.x, p.z); return p; }
      if (spec.beyond) { const a = find(spec.beyond); const from = spec.from ? find(spec.from) : (self ? { kind: self.kind, obj: self.obj } : null); if (!a) { warn(`找不到「${spec.beyond}」`); return null; }
        const pa = posNow(a); let dir = from ? flat(pa.clone().sub(posNow(from))) : fwdOf(objYaw(a)); if (dir.lengthSq() < 1e-6) dir = V(0, 0, 1); dir.normalize(); const p = pa.addScaledVector(dir, objRadius(a) + (dist ?? 2.5)); p.y = groundY(p.x, p.z); return p; }
      if (spec.ahead_of) { const a = find(spec.ahead_of); if (!a) { warn(`找不到「${spec.ahead_of}」`); return null; } const p = posNow(a).addScaledVector(fwdOf(objYaw(a)), objRadius(a) + (dist ?? 3)); p.y = groundY(p.x, p.z); return p; }
      if (spec.near) { const a = find(spec.near); if (!a) { warn(`找不到「${spec.near}」`); return null; } const yaw = objYaw(a); const f = fwdOf(yaw), right = V(-f.z, 0, f.x);
        const dir = { front: f, back: f.clone().negate(), left: right.clone().negate(), right }[spec.side] || f; const p = posNow(a).addScaledVector(dir, objRadius(a) + (dist ?? 1.2)); p.y = groundY(p.x, p.z); return p; }
      return null;
    };
    const moveObj = (o, p) => { if (o.kind === 'character') o.obj.group.position.copy(p); else if (o.kind === 'prop') { const d = o.obj.data; const dy = d.c[1] - objPos(o).y; d.c[0] = p.x; d.c[2] = p.z; d.c[1] = p.y + dy; vp.wb.updatePrim(d.id); o.obj.mesh.position.fromArray(d.c); } };
    const faceTo = (o, f) => {
      if (f == null || f === '') return; let yaw = null;
      if (typeof f === 'number' || /^-?\d+(\.\d+)?$/.test(String(f))) yaw = THREE.MathUtils.degToRad(+f);
      else { const t = find(f); if (!t) { warn(`朝向目标「${f}」找不到`); return; } const d = flat(objPos(t).sub(objPos(o))); if (d.lengthSq() > 1e-6) yaw = Math.atan2(d.x, d.z); }
      if (yaw == null) return; if (o.kind === 'character') o.obj.group.rotation.set(0, yaw, 0); else if (o.kind === 'prop') { o.obj.data.ry = yaw; App.vp.wb.updatePrim(o.obj.data.id); }
    };
    // ---------- cast ----------
    let charCount = vp.characters.size; const created = [];
    for (const it of script.cast || []) {
      const ref = String(it.ref || it.name || it.label || '').trim(); if (!ref) continue; const type = it.type || (it.kind ? 'prop' : 'character');
      let o = it.new ? null : (find(ref, type) || (it.name ? find(it.name, type) : null));
      if (o) { alias.set(ref, o); const p = placeAt(it.place, o); if (p) { moveObj(o, p); note(`挪动「${nameOf(o)}」`); } faceTo(o, it.face); continue; }
      if (type === 'character') {
        const hex = colorHex(it.color) || colorHex(colorIn(ref)) || null; const name = it.name || ref;
        const ch = vp.addCharacter({ name, ...(hex ? { color: hex } : {}) }); App.cmd('init-character', ch); o = { kind: 'character', obj: ch }; alias.set(ref, o); created.push(o);
        const p = placeAt(it.place, o); if (p) ch.group.position.copy(p); else { const n = charCount; ch.group.position.set((n % 2 ? 1 : -1) * Math.ceil(n / 2) * 1.6, 0, 0); ch.group.position.y = groundY(ch.group.position.x, ch.group.position.z); }
        charCount++; faceTo(o, it.face); note(`新建人物「${name}」（${COLOR_CN[colorName(ch.color)] || ''}）`);
      } else if (type === 'prop') {
        const m = App.wbc.ensureModel(); const label = it.label || ref; let kind = String(it.kind || '').toLowerCase(); if (PROP_BY_NAME[it.kind]) kind = PROP_BY_NAME[it.kind];
        const p = placeAt(it.place, null) || (() => { const c = [...vp.characters.values()][0]; if (c) { const q = c.group.position.clone().addScaledVector(fwdOf(c.group.rotation.y), 3); q.y = groundY(q.x, q.z); return q; } return vp.groundAhead(-0.05, 60); })();
        const sz = (it.size || []).map(Number).filter((v) => v > 0); let d;
        if (PROP_KINDS.has(kind) && !['cube', 'cylinder'].includes(kind)) { d = addPropToModel(m, kind, p, 0); d.label = label; }
        else if (/cyl|圆柱|sandbag|沙包|barrel|桶|柱/.test(kind + label) && !/box|cube|方/.test(kind)) { const dia = sz[0] || 0.5, hh = sz[1] || sz[0] || 0.8; d = { type: 'cyl', kind: 'object', c: [p.x, p.y + hh / 2, p.z], r: dia / 2, h: hh, ry: 0, label }; m.addPrim(d); }
        else { const s = sz.length >= 3 ? sz.slice(0, 3) : sz.length === 1 ? [sz[0], sz[0], sz[0]] : [0.6, 0.6, 0.6]; d = { type: 'box', kind: 'object', c: [p.x, p.y + s[1] / 2, p.z], s, ry: 0, label }; m.addPrim(d); }
        o = { kind: 'prop', obj: m.prims.get(d.id) }; alias.set(ref, o); created.push(o); faceTo(o, it.face); note(`新建道具「${label}」`);
      } else if (type === 'camera') {
        const n = camNumber(ref) ?? camNumber(it.name || ''); const name = n != null ? `机位${n}` : (it.name || ref); const rig = vp.addCamera({ name, fov: 40 }); rig.group.position.copy(vp.camera.position); rig.group.quaternion.copy(vp.camera.quaternion);
        o = { kind: 'camera', obj: rig }; alias.set(ref, o); created.push(o); note(`新建机位「${name}」`);
      }
    }

    // ---------- 动作：多段走位 + 攻击对位 + 受击联动 + 跨越 ----------
    onStep && onStep('计算走位和动作时间');
    const times = new Map(); let prevEnd = T0; const actorEnd = new Map(); const attacks = []; const lib = App.lib;
    const resolveTime = (spec, fallback) => {
      if (spec == null || spec === '') return fallback;
      if (typeof spec === 'number' || /^\s*-?\d+(\.\d+)?\s*$/.test(String(spec))) return T0 + Math.max(0, +spec);
      const m = String(spec).trim().match(/^([\w一-龥-]+)\.(start|end|hit|land)\s*([+-]\s*\d+(?:\.\d+)?)?$/);
      if (m && times.has(m[1])) { const tt = times.get(m[1]); const base = tt[m[2]] ?? (m[2] === 'hit' ? (tt.end + tt.start) / 2 : tt.end); return Math.max(0, base + (m[3] ? +m[3].replace(/\s/g, '') : 0)); }
      warn(`无法识别的时间「${spec}」，已接在上一个动作后面`); return fallback;
    };
    const clipItems = () => [...lib.builtin.map((c) => ({ name: c.name, builtinId: c.id, tags: c.meta?.tags || [] })), ...lib.index.map((x) => ({ ...x, tags: [] }))];
    const findClip = (name) => {
      if (!name) return null; let n = String(name).trim(); const all = clipItems(); const lo = n.toLowerCase();
      const exact = all.find((x) => x.name === n) || all.find((x) => x.name.toLowerCase() === lo); if (exact) return exact;
      if (CLIP_SYNONYMS[n]) { n = CLIP_SYNONYMS[n]; const s = all.find((x) => x.name === n); if (s) return s; }
      return all.find((x) => x.tags.includes(n)) || all.find((x) => x.name.includes(n) || n.includes(x.name)) || all.find((x) => x.tags.some((g) => g.length >= 2 && (n.includes(g) || g.includes(n)))) || null;
    };
    const analysisClip = async (item) => (item.builtinId ? lib.get(item.builtinId) : (item._clip ||= await lib.instantiate(item)));   // 用于分析（不放上时间轴）
    // 每个人物的根运动计划（最后生成一条分段 PathTrack）：pts 控制点，keys 时间关键点，pos/yaw 计划到当前为止的位置和朝向
    const planOf = (ch) => {
      if (plans.has(ch.id)) return plans.get(ch.id);
      const pl = { ch, used: false, pts: [], keys: [], pos: ch.group.position.clone(), yaw: ch.group.rotation.y, idx: 0 };
      if (ch.path && ch.path.valid) { const P = ch.path; pl.pts = P.pts.map((p) => p.slice()); pl.keys = P.keys ? P.keys.map((k) => ({ ...k })) : [{ t: P.t0, i: 0, kind: 'walk' }, { t: P.t1, i: P.pts.length - 1 }]; pl.idx = P.pts.length - 1; pl.pos = V(...P.pts[pl.idx]); pl.yaw = P.yawAt(P.t1) ?? pl.yaw; pl.used = true; }
      else { pl.pts = [pl.pos.toArray()]; pl.keys = [{ t: T0, i: 0, face: pl.yaw }]; }
      plans.set(ch.id, pl); return pl;
    };
    const lastKey = (pl) => pl.keys[pl.keys.length - 1];
    const planMove = (pl, t0, t1, to, kind, face, ease) => {
      const lk = lastKey(pl); const sh = Math.max(0, lk.t - t0); t0 += sh; t1 += sh;
      if (Math.abs(lk.t - t0) < 1e-4 && lk.i === pl.idx) { lk.kind = kind; lk.face = face; if (ease) lk.ease = ease; else delete lk.ease; }
      else pl.keys.push({ t: t0, i: pl.idx, kind, face, ...(ease ? { ease } : {}) });
      const from = V(...pl.pts[pl.idx]); pl.pts.push([to.x, to.y, to.z]); pl.idx++; pl.keys.push({ t: Math.max(t1, t0 + 0.02), i: pl.idx });
      pl.pos = to.clone(); if (kind !== 'move') { const d = flat(to.clone().sub(from)); if (d.lengthSq() > 1e-6) pl.yaw = yawOf(d); } pl.used = true; return t1;
    };
    const planTurn = (pl, t, yaw) => {
      if (Math.abs(wrap(yaw - pl.yaw)) < 0.05) return; const lk = lastKey(pl); t = Math.max(t, lk.t);
      if (Math.abs(lk.t - t) < 1e-4 && lk.i === pl.idx && !['walk', 'run', 'move'].includes(lk.kind)) lk.face = yaw; else pl.keys.push({ t, i: pl.idx, face: yaw });
      pl.yaw = yaw; pl.used = true;
    };
    // 片段自带的根位移（飞踢前冲、击退、跨越…）→ 轨道上的 move 分段（朝向固定、匀速），按 0.08 秒采样后化简，误差 < 2 cm；scale 用于压缩前冲距离
    const planTravel = (pl, M, t0, { scale = 1, keepT = [], postHit = 1 } = {}) => {
      if (!M) return; const N = Math.max(4, Math.round(M.dur / 0.08)); const r0 = M.rootAt(0); const smp = [];
      for (let k = 0; k <= N; k++) { const tt = M.dur * k / N; const r = M.rootAt(tt); smp.push({ t: tt, x: (r.x - r0.x) * scale, z: (r.z - r0.z) * scale }); }
      if (postHit < 1 && M.hit != null) { const rh = M.rootAt(M.hit); const hx = (rh.x - r0.x) * scale, hz = (rh.z - r0.z) * scale; for (const s of smp) if (s.t > M.hit) { s.x = hx + (s.x - hx) * postHit; s.z = hz + (s.z - hz) * postHit; } }   // 打中人以后少往前冲，不撞进对方身体
      if (!smp.some((s) => Math.hypot(s.x, s.z) > 0.04)) return;
      let last = N; while (last > 1 && Math.hypot(smp[last - 1].x - smp[N].x, smp[last - 1].z - smp[N].z) < 0.005) last--;
      const must = new Set(keepT.map((t) => Math.round(t / M.dur * N)).filter((k) => k > 0 && k < last)); const keep = [0]; let a = 0;
      for (let b = a + 2; b <= last; b++) {
        let ok = ![...must].some((m) => m > a && m < b);
        if (ok) for (let k = a + 1; k < b; k++) { const u = (smp[k].t - smp[a].t) / (smp[b].t - smp[a].t); if (Math.hypot(smp[k].x - (smp[a].x + (smp[b].x - smp[a].x) * u), smp[k].z - (smp[a].z + (smp[b].z - smp[a].z) * u)) > 0.02) { ok = false; break; } }
        if (!ok) { keep.push(b - 1); a = b - 1; }
      }
      keep.push(last);
      const yaw = pl.yaw, f = fwdOf(yaw), l = leftOf(yaw), o = pl.pos.clone();
      for (let j = 1; j < keep.length; j++) { const A = smp[keep[j - 1]], B = smp[keep[j]]; if (Math.hypot(B.x - A.x, B.z - A.z) < 0.004) continue; const p = o.clone().addScaledVector(f, B.z).addScaledVector(l, B.x);
        p.y = o.y; if (j === keep.length - 1) { const g = groundY(p.x, p.z); if (Math.abs(g - o.y) < 0.2) p.y = g; }   // 动作中途保持起点高度（跨越时不能“踩”到障碍物顶上），落点才贴地
        planMove(pl, t0 + A.t, t0 + B.t, p, 'move', yaw); }
    };
    const planWalk = (pl, t0, to, v, kind, ease) => { const len = flat(to.clone().sub(pl.pos)).length(); if (len < 0.12) return t0; to = to.clone(); to.y = groundY(to.x, to.z); return planMove(pl, t0, t0 + Math.max(0.5, len / v + (ease === 'start' ? 0.2 : len > 1.5 ? 0.35 : 0.2)), to, kind, 'travel', ease); };
    const speedOf = (a, kind) => (typeof a.speed === 'number' ? Math.max(0.3, Math.min(10, a.speed)) : SPEED[a.speed] || (kind === 'run_to' ? SPEED.run : SPEED.walk));
    const addClip = async (ch, item, start, a, playSpeed = false) => {
      const clip = item.builtinId ? await lib.instantiate(item) : await analysisClip(item);
      const ci = { id: uid('ci'), clipId: clip.id, start, trimIn: 0, trimOut: clip.duration, speed: playSpeed && typeof a.speed === 'number' && a.speed > 0 ? a.speed : 1, inPlace: false, enabled: true };
      const one = clip.duration / ci.speed; const want = Number(a.duration) > 0 ? +a.duration : Number(a.loops) > 1 ? one * +a.loops : 0; if (want > one + 0.05) { ci.loop = true; ci.len = want; }
      ch.clips.push(ci); return ci;
    };
    const reachOf = (M) => (M && M.reach ? M.reach : { fwd: 0.8, side: 0, up: 1 });
    const hitTravel = (M) => (M && M.hit != null ? M.rootAt(M.hit).z - M.rootAt(0).z : 0);
    // 预先确定每个动作用哪个片段（走位需要知道下一个动作的出击距离）
    const acts = (script.actions || []).map((a, i) => { a = { ...(a || {}) }; let d = String(a.do || '').toLowerCase().trim(); const al = DO_ALIAS[d]; if (al) { d = al[0]; if (al[1] && !a.clip) a.clip = al[1]; } if (d === 'jump_over' && !a.target) { d = 'play'; a.clip ||= '跳跃'; } return { ...a, _id: a.id || `a${i + 1}`, _do: d }; });
    for (const a of acts) {
      if (!['attack', 'react', 'jump_over', 'play'].includes(a._do)) continue;
      const def = { attack: '前踢', react: '后仰倒地', jump_over: '跨越跳' }[a._do]; let item = findClip(a.clip || def);
      if (!item && a.clip) { warn(`动作库里没有「${a.clip}」${def ? `，用「${def}」代替` : '，已跳过（可在动作面板导入）'}`); item = def ? findClip(def) : null; }
      a._item = item; if (item) { a._src = await analysisClip(item); a._M = analyzeClip(a._src); }
      if (a._do === 'play' && a._M) {   // 模型用 play 播攻击 / 倒地 / 跨越时，按动作类型走对应逻辑
        if (a._M.kind === 'attack' && a.target) a._do = 'attack';
        else if (['fall', 'react'].includes(a._M.kind) && (a.from || a.target)) { a._do = 'react'; a.from = a.from || a.target; }
        else if (a._M.kind === 'jump_over' && a.target) a._do = 'jump_over';
      }
    }
    const nextOf = (i, ch) => acts.slice(i + 1).find((b) => b._do !== 'wait' && find(b.actor, 'character')?.obj === ch);
    // 调度检查：“跨过 X 再打 Y”要求 X 在两人之间。模型常把障碍物放在人物前方、却没注意对手在身后——
    // 这一轮新建的障碍物就挪到两人之间；障碍物是场景里原有的，就把还没有动作的对手挪到障碍物另一侧。
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i]; if (a._do !== 'jump_over' || !a._M || !a.target) continue; const actor = find(a.actor, 'character'); const X = find(a.target); if (!actor || !X || X.kind === 'camera') continue;
      const before = acts.slice(0, i).filter((b) => find(b.actor, 'character')?.obj === actor.obj); if (before.some((b) => !(['walk_to', 'run_to'].includes(b._do) && find(b.target)?.obj === X.obj))) continue;   // 之前还有别的动作，起点不好估计，不动
      const nx = nextOf(i, actor.obj); const T = nx && nx._do === 'attack' && nx._M && nx.target ? find(nx.target, 'character') : null; if (!T || T.obj === actor.obj) continue;
      const A = objPos(actor), xp = objPos(X), tp = objPos(T); const v = flat(tp.clone().sub(A)), u = flat(xp.clone().sub(A)); const dv = v.length(); if (dv < 1e-3) continue; const vn = v.clone().normalize();
      const along = u.dot(vn), side = Math.abs(u.x * vn.z - u.z * vn.x); const rX = objRadius(X); const jt = jumpTakeoff(a._M, rX, objHeight(X)); const land = Math.hypot(a._M.travel.x, a._M.travel.z) - jt.d; const need = reachOf(nx._M).fwd + CONTACT;
      if (along > jt.d * 0.6 && along < dv - land - need * 0.5 && side < Math.max(0.6, rX + 0.3)) continue;   // 已经在两人之间
      if (created.some((c) => c.obj === X.obj)) {
        const dist = Math.max(jt.d + 0.6, Math.min(4.5, dv - land - need));   // 落地点正好是飞踢 / 出招的位置
        const p = A.clone().addScaledVector(vn, dist); p.y = groundY(p.x, p.z); moveObj(X, p);
        note(`「${nameOf(X)}」原来不在「${actor.obj.name}」和「${T.obj.name}」之间，已挪到两人之间（离「${actor.obj.name}」${r1(dist)} 米），这样跨过去正好面对对手`);
      } else if (!T.obj.path && !T.obj.clips.length) {
        const un = u.lengthSq() > 1e-6 ? u.clone().normalize() : vn; const p = xp.clone().addScaledVector(un, land + need + 0.2); p.y = groundY(p.x, p.z); moveObj(T, p); const d = flat(A.clone().sub(p)); T.obj.group.rotation.set(0, yawOf(d), 0);
        note(`「${T.obj.name}」不在「${nameOf(X)}」的另一侧，已挪到对面（面向「${actor.obj.name}」），这样跨过去正好面对对手`);
      }
    }
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i]; const id = a._id; const kind = a._do;
      const act = kind === 'wait' ? null : find(a.actor, 'character');
      if (kind !== 'wait' && !act) { warn(`动作 ${id}：找不到人物「${a.actor || '（未写）'}」，已跳过`); times.set(id, { start: prevEnd, end: prevEnd }); continue; }
      const ch = act?.obj; const pl = ch ? planOf(ch) : null; const busy = ch ? Math.max(actorEnd.get(ch.id) ?? T0, lastKey(pl).t) : T0;
      let defStart = Math.max(prevEnd, busy);
      const atkFor = kind === 'react' ? (() => { const from = a.from ? find(a.from, 'character') : null; return [...attacks].reverse().find((x) => x.target === ch && (!from || x.actor === from.obj)); })() : null;
      if (atkFor) defStart = atkFor.hit;
      let start = resolveTime(a.start, defStart); if (ch && start < busy - 1e-3 && kind !== 'react') start = busy;
      if (atkFor && Math.abs(start - atkFor.hit) > 0.05 && start > atkFor.hit - 1 && start < atkFor.end + 0.6) { note(`「${ch.name}」的${a._item?.name || '受击'}对齐到击中瞬间 ${fmt(atkFor.hit)}（脚本写的是 ${fmt(start)}）`); start = atkFor.hit; }
      let end = start; const tm = { start };
      if (kind === 'walk_to' || kind === 'run_to') {
        let tp = null, label = ''; const v = speedOf(a, kind); const mk = v >= 2.3 ? 'run' : 'walk'; let ease;
        if (a.target) { const t = find(a.target); if (!t) warn(`动作 ${id}：找不到目标「${a.target}」`); else {
          label = a.target; const tc = posNow(t); const dir = flat(tc.clone().sub(pl.pos)); const dist = dir.length(); if (dist > 1e-6) dir.normalize(); else dir.copy(fwdOf(pl.yaw));
          const nx = nextOf(i, ch); const sameT = nx && nx.target && find(nx.target)?.obj === t.obj;
          if (sameT && nx._do === 'attack' && nx._M) {   // 下一个动作是打它：直接走到出腿 / 出拳的距离
            const r = reachOf(nx._M); tp = tc.clone().addScaledVector(dir, -(r.fwd + (t.kind === 'character' ? CONTACT : objRadius(t)))).addScaledVector(leftOf(yawOf(dir)), -r.side);
            if (flat(tp.clone().sub(pl.pos)).dot(dir) < 0) tp = pl.pos.clone();   // 已经在出击距离内，交给攻击动作处理
            if (hitTravel(nx._M) > 0.5) ease = 'start';   // 助跑接飞踢：不减速
          } else if (sameT && nx._do === 'jump_over' && nx._M) { tp = tc.clone().addScaledVector(dir, -jumpTakeoff(nx._M, objRadius(t), objHeight(t)).d); ease = 'start'; }
          else { const stand = objRadius(t) + (Number.isFinite(+a.gap) ? +a.gap : 0.5) + 0.25; tp = pl.pos.clone().addScaledVector(dir, Math.max(0, dist - stand)); }
        } }
        if (!tp && a.place) { tp = placeAt(a.place, act); label = '指定位置'; }
        if (tp) { const len = flat(tp.clone().sub(pl.pos)).length(); if (len < 0.12) note(`「${ch.name}」已经在${label}旁边，不需要移动`); else { end = planWalk(pl, start, tp, v, mk, ease); note(`「${ch.name}」${fmt(start)}–${fmt(end)} ${mk === 'run' ? '跑' : '走'}到${label}（${r1(len)} 米）`); } }
      } else if (kind === 'attack') {
        if (!a._src) { times.set(id, { start, end }); continue; }
        const t = a.target ? find(a.target) : null; const M = a._M; let s0 = start, scale = 1;
        if (a.target && !t) warn(`动作 ${id}：找不到攻击目标「${a.target}」`);
        if (t) {
          const tc = posNow(t); const dir = flat(tc.clone().sub(pl.pos)); if (dir.lengthSq() < 1e-6) dir.copy(fwdOf(pl.yaw)); const dist = dir.length(); dir.normalize(); const yaw = yawOf(dir); const r = reachOf(M);
          const body = t.kind === 'character' ? CONTACT : objRadius(t); const want = tc.clone().addScaledVector(dir, -(r.fwd + body)).addScaledVector(leftOf(yaw), -r.side);
          const ahead = flat(want.clone().sub(pl.pos)).dot(dir); const ht = hitTravel(M);
          if (ahead > 0.25 && ht > 0.5 && ahead < ht * 0.45) { scale = (ht + ahead) / ht; note(`「${ch.name}」的「${a._item.name}」多冲 ${r1(ahead)} 米直接打到「${nameOf(t)}」`); }   // 差一点距离：让带前冲的动作（飞踢）多冲一点，不再插一段走路
          else if (ahead > 0.25) { const off = flat(want.clone().sub(pl.pos)).length(); const run = off > 2.5 || lastKey(pl).kind === 'run'; s0 = planWalk(pl, start, want, run ? SPEED.run : SPEED.brisk, run ? 'run' : 'walk', ht > 0.5 ? 'start' : undefined); note(`「${ch.name}」先${run ? '冲' : '上前'} ${r1(off)} 米到出${/Foot/.test(M.effector || '') ? '腿' : '拳'}距离`); }
          else if (ahead < -0.25) {
            if (ht > 0.3) { scale = Math.max(0.25, Math.min(1, (dist - body - (r.fwd - ht)) / ht)); if (scale < 0.999) note(`「${ch.name}」离「${nameOf(t)}」只有 ${r1(dist)} 米，「${a._item.name}」前冲距离压缩到 ${Math.round(scale * 100)}%`); if (scale <= 0.26) warn(`「${ch.name}」离「${nameOf(t)}」太近（${r1(dist)} 米），「${a._item.name}」打击位置可能穿过对方，可以把两人拉开一点`); }
            else warn(`「${ch.name}」离「${nameOf(t)}」太近（${r1(dist)} 米），「${a._item.name}」的出击距离是 ${r1(r.fwd)} 米，画面里可能穿模`);
          }
          planTurn(pl, Math.max(s0 - 0.25, lastKey(pl).t), yawOf(flat(tc.clone().sub(pl.pos))));
        }
        await addClip(ch, a._item, s0, a); planTravel(pl, M, s0, { scale, keepT: M.hit != null ? [M.hit] : [], postHit: t && t.kind === 'character' ? 0.3 : 1 }); end = s0 + M.dur; tm.start = s0; tm.hit = s0 + (M.hit ?? M.dur * 0.4);
        if (t) attacks.push({ id, actor: ch, target: t.obj, hit: tm.hit, end });
        note(`「${ch.name}」${fmt(s0)}–${fmt(end)} ${a._item.name}${t ? `，${fmt(tm.hit)} 击中「${nameOf(t)}」` : ''}`);
      } else if (kind === 'react') {
        if (!a._src) { times.set(id, { start, end }); continue; }
        let M = a._M, item = a._item; const from = a.from ? find(a.from, 'character') : null;
        const atk = atkFor; const ap = atk ? atk.actor : from?.obj;
        if (ap) {
          const apos = plans.get(ap.id)?.pos || ap.group.position; const toA = flat(apos.clone().sub(pl.pos)); if (toA.lengthSq() < 1e-6) toA.copy(fwdOf(pl.yaw)); toA.normalize();
          const facing = fwdOf(pl.yaw).dot(toA);   // > 0：面向攻击者
          const swapTo = (knock) => { const alt = clipItems().find((x) => x.builtinId && lib.get(x.builtinId)?.meta?.kind === M.kind && lib.get(x.builtinId)?.meta?.knock === knock); if (alt) { note(`「${ch.name}」${knock === 'front' ? '是从背后被打中' : '是正面被打中'}，「${item.name}」改为「${alt.name}」`); item = alt; M = analyzeClip(lib.get(alt.builtinId)); } };
          if (M.knock === 'back' && facing < -0.3) swapTo('front'); else if (M.knock === 'front' && facing > 0.3) swapTo('back');
          if (M.knock) planTurn(pl, start, M.knock === 'front' ? yawOf(toA.clone().negate()) : yawOf(toA));   // 被击退方向 = 远离攻击者（侧对时顺势转身）
        }
        await addClip(ch, item, start, a); planTravel(pl, M, start); end = start + M.dur;
        const kb = Math.hypot(M.travel.x, M.travel.z); note(`「${ch.name}」${fmt(start)}–${fmt(end)} ${item.name}${ap ? `（被「${ap.name}」击中${kb > 0.15 ? `，击退 ${r1(kb)} 米` : ''}）` : ''}`);
      } else if (kind === 'jump_over') {
        if (!a._src) { times.set(id, { start, end }); continue; }
        const t = a.target ? find(a.target) : null; const M = a._M; let s0 = start;
        if (a.target && !t) warn(`动作 ${id}：找不到要跨越的「${a.target}」`);
        if (t) {
          const c = posNow(t); const r = objRadius(t), hgt = objHeight(t); const dir = flat(c.clone().sub(pl.pos)); if (dir.lengthSq() < 1e-6) dir.copy(fwdOf(pl.yaw)); dir.normalize(); const yaw = yawOf(dir);
          const jt = jumpTakeoff(M, r, hgt); const take = c.clone().addScaledVector(dir, -jt.d); take.y = groundY(take.x, take.z); const along = flat(take.clone().sub(pl.pos)).dot(dir);
          if (along < -0.2) {
            if (pl.keys.length === 1 && pl.idx === 0) { ch.group.position.copy(take); pl.pos = take.clone(); pl.pts[0] = take.toArray(); note(`为了给起跳留出距离，把「${ch.name}」的起始位置往后挪了 ${r1(-along)} 米`); }
            else warn(`「${ch.name}」离「${nameOf(t)}」太近，没有起跳距离，可能会碰到障碍物`);
          } else if (flat(take.clone().sub(pl.pos)).length() > 0.2) { const run = lastKey(pl).kind === 'run'; s0 = planWalk(pl, start, take, run ? SPEED.run : SPEED.brisk, run ? 'run' : 'walk', 'start'); }
          planTurn(pl, Math.max(s0 - 0.2, lastKey(pl).t), yaw);
          if (jt.clear < 0.02) warn(`「${nameOf(t)}」（高 ${r1(hgt)} 米、宽 ${r1(2 * r)} 米）对「${a._item.name}」来说太高或太宽，跨越时会碰到，可以把它改小一点`);
          // 跨越后紧接着攻击：落地点到目标要留出出击距离；目标还没有自己的动作时，把它往后挪（导演“调度”）
          const nx = nextOf(i, ch); const nt = nx && nx._do === 'attack' && nx._M && nx.target ? find(nx.target, 'character') : null;
          if (nt && !(plans.get(nt.obj.id)?.used)) {
            const land = pl.pos.clone().addScaledVector(fwdOf(yaw), M.travel.z).addScaledVector(leftOf(yaw), M.travel.x); const need = reachOf(nx._M).fwd + CONTACT;
            const cur = posNow(nt); const dd = flat(cur.clone().sub(land)).dot(dir);
            if (dd < need - 0.15 && flat(cur.clone().sub(c)).dot(dir) > 0) { const np = cur.clone().addScaledVector(dir, need - dd); np.y = groundY(np.x, np.z); nt.obj.group.position.copy(np); if (plans.has(nt.obj.id)) { const tp = plans.get(nt.obj.id); tp.pos = np.clone(); tp.pts[0] = np.toArray(); } note(`为了给跨越落地后的「${nx._item.name}」留出距离，把「${nt.obj.name}」往后挪了 ${r1(need - dd)} 米`); }
          }
        }
        await addClip(ch, a._item, s0, a); planTravel(pl, M, s0); end = s0 + M.dur; tm.start = s0; tm.land = end;
        note(`「${ch.name}」${fmt(s0)}–${fmt(end)} ${a._item.name}${t ? `跨过「${nameOf(t)}」` : ''}`);
      } else if (kind === 'play') {
        if (!a._src) { times.set(id, { start, end }); continue; }
        if (a._item.builtinId && (a._item.name === '行走' || a._item.name === '跑步')) { warn(`「${a.clip}」由走位自动添加，请用 walk_to / run_to`); times.set(id, { start, end }); continue; }
        if (a.target) { const t = find(a.target); if (t) planTurn(pl, Math.max(start - 0.25, lastKey(pl).t), yawOf(flat(posNow(t).sub(pl.pos)))); }
        const ci = await addClip(ch, a._item, start, a, true); if (ci.speed === 1 && !ci.loop) planTravel(pl, a._M, start); end = start + instLen(ci); if (a._M.hit != null) tm.hit = start + a._M.hit;
        note(`「${ch.name}」${fmt(start)}–${fmt(end)} ${a._item.name}`);
      } else if (kind === 'pose') {
        const p = POSE_PRESETS.find((x) => x.name === a.pose) || POSE_PRESETS.find((x) => a.pose && (x.name.includes(a.pose) || String(a.pose).includes(x.name)));
        if (!p) warn(`没有姿势「${a.pose}」`); else { ch.setPoseEuler(presetPoseData(p)); for (const sd of ['Left', 'Right']) ch.setHandCurl(sd, p.curl ?? 0.2); note(`「${ch.name}」静态姿势：${p.name}`); }
      } else if (kind === 'face') {
        let yaw = null; if (a.target) { const t = find(a.target); if (t) yaw = yawOf(flat(posNow(t).sub(pl.pos))); } else if (Number.isFinite(+a.yaw)) yaw = THREE.MathUtils.degToRad(+a.yaw);
        if (yaw == null) warn(`转向（${id}）找不到目标「${a.target ?? ''}」`);
        else if (!pl.used && start <= T0 + 1e-3) { ch.group.rotation.set(0, yaw, 0); pl.yaw = yaw; pl.keys[0].face = yaw; note(`「${ch.name}」面向「${a.target || a.yaw + '°'}」`); }
        else { planTurn(pl, start, yaw); end = start + 0.4; note(`「${ch.name}」${fmt(start)} 转身面向「${a.target || a.yaw + '°'}」`); }
      } else if (kind === 'wait') { end = start + (Number(a.duration) > 0 ? +a.duration : 1); }
      else warn(`不支持的动作类型「${a.do}」（${id}）`);
      tm.end = Math.max(tm.end ?? end, end); times.set(id, tm); if (ch) actorEnd.set(ch.id, Math.max(actorEnd.get(ch.id) ?? T0, tm.end)); prevEnd = tm.end;
    }
    // 生成分段轨道 + 自动步态
    for (const pl of plans.values()) {
      if (!pl.used) continue; const ch = pl.ch;
      if (pl.pts.length === 1) { const f = fwdOf(pl.keys[0].face ?? ch.group.rotation.y); pl.pts.push([pl.pts[0][0] + f.x * 0.002, pl.pts[0][1], pl.pts[0][2] + f.z * 0.002]); pl.keys.push({ t: lastKey(pl).t + 0.05, i: 1 }); }   // 只转身不移动
      if (pl.keys.length < 2) pl.keys.push({ t: lastKey(pl).t + 0.05, i: pl.idx });
      const P = new PathTrack({ pts: pl.pts, mode: 'point', ease: 'smooth', face: true, sync: true }); P.setKeys(pl.keys); ch.path = P; await syncAutoClip(ch, true);
    }

    // ---------- 镜头 ----------
    onStep && onStep('摆机位、按姿态构图、设置切镜');
    const shots = (script.shots || []).map((s, i) => ({ ...s, _i: i })); let lastShot = T0;
    for (const s of shots) { s._t = resolveTime(s.start, s._i === 0 ? T0 : lastShot); lastShot = s._t; }
    shots.sort((a, b) => a._t - b._t || a._i - b._i);
    const clipInfo = (ch) => ch.clips.filter((ci) => ci.auto !== 'path').map((ci) => { const c = lib.get(ci.clipId); const M = c ? analyzeClip(c) : null; return M ? { M, start: ci.start, end: ci.start + instLen(ci) } : null; }).filter(Boolean);
    const isDown = (x) => x.M.kind === 'fall' || /^lying/.test(x.M.endPose || '');
    const headY = (ch) => { ch.group.updateMatrixWorld(true); return ch.bones.Head.getWorldPosition(V()).y - ch.group.position.y; };
    // 这个镜头要按什么姿态构图：倒地（躺下后）/ 双人（击中瞬间）/ 指定时刻；null = 用景别预设（相对人物站姿）
    const frameFor = (s, ch, t, tEnd, size) => {
      const at = s.frame_at != null ? resolveTime(s.frame_at, t) : null; const infos = clipInfo(ch);
      const fall = infos.find((x) => isDown(x) && x.start >= t - 0.35 && x.start < tEnd);
      const w = s.with ? find(s.with) : null; const atk = attacks.find((x) => (x.actor === ch || x.target === ch) && x.hit >= t - 0.05 && x.hit < tEnd);
      const other = w ? w.obj : atk && size !== 'close' && size !== 'near' ? (atk.actor === ch ? atk.target : atk.actor) : null;
      if (other) {
        const tf = at ?? (atk ? atk.hit : t); const ts = [tf];
        for (const c of [ch, other]) if (c.clips) { const f = clipInfo(c).find((x) => isDown(x) && x.start >= tf - 0.35 && x.start < tEnd); if (f) ts.push(f.start + f.M.dur * 0.55, f.start + f.M.dur); }
        return { tf, times: ts, other };
      }
      if (fall) { const tf = at ?? fall.start + fall.M.dur; return { tf, lying: true, fall, times: size === 'close' || size === 'near' ? [tf] : [fall.start, fall.start + fall.M.dur * 0.55, tf] }; }
      if (at != null) { App.tl.evaluate(at); return { tf: at, lying: headY(ch) < 0.6, times: [at] }; }
      App.tl.evaluate(t); if (headY(ch) < 0.6) return { tf: t, lying: true, times: [t] };
      return null;
    };
    const autoFrame = (rig, preset, size, ch, fr, aimAnchor, rigid) => {
      const [, , P, T, fov] = preset; App.tl.evaluate(fr.tf); ch.group.updateMatrixWorld(true); const yaw = ch.headingYaw(fr.tf);
      const lx = P[0] - T[0], ly = P[1] - T[1], lz = P[2] - T[2]; const pd = V(lx * Math.cos(yaw) + lz * Math.sin(yaw), ly, -lx * Math.sin(yaw) + lz * Math.cos(yaw)); const pH = flat(pd).normalize();
      let dir = pd.clone().normalize();
      // 侧向：有上一个镜头时遵守 180° 轴线规则（机位和上一个镜头在动作轴线同一侧），否则按景别预设的方向
      const sideOf = (n, at) => { const ref = fr.side ? flat(fr.side.clone().sub(at)) : pH; if (n.dot(ref) < 0) n.negate(); return n; };
      if (fr.lying) {
        const head = ch.bones.Head.getWorldPosition(V()), hips = ch.bones.Hips.getWorldPosition(V()); const ax = flat(head.clone().sub(hips)); if (ax.lengthSq() < 1e-4) ax.copy(fwdOf(yaw)); ax.normalize();
        let f0 = fwdOf(yaw); if (fr.fall) { App.tl.evaluate(fr.fall.start); f0 = fwdOf(ch.group.rotation.y); App.tl.evaluate(fr.tf); }   // 倒地前面朝的方向：稍微偏这一侧，倒下的过程能看到正脸
        const n = sideOf(V(ax.z, 0, -ax.x), hips); dir = n.addScaledVector(f0, 0.25).normalize(); dir.y = size === 'close' || size === 'near' ? 0.42 : 0.62; dir.normalize();
      } else if (fr.other) {
        const op = fr.other.group ? fr.other.group.position : objPos({ kind: 'prop', obj: fr.other }); const line = flat(op.clone().sub(ch.group.position)); if (line.lengthSq() > 1e-4) {
          line.normalize(); const mid = ch.group.position.clone().add(op).multiplyScalar(0.5); const n = sideOf(V(line.z, 0, -line.x), mid); const h = n.addScaledVector(pH, fr.side ? 0 : 0.35).normalize(); const pitch = Math.max(0.06, Math.min(0.5, pd.y / Math.max(0.1, Math.hypot(pd.x, pd.z)))); dir = V(h.x, pitch, h.z).normalize(); }
      }
      const pts = []; const names = fr.lying && size !== 'close' ? FULL_BONES : FRAME_BONES[size];
      for (const ts of fr.times) { App.tl.evaluate(ts); pts.push(...bonePts(ch, fr.other ? FULL_BONES : names)); if (fr.other) pts.push(...bonePts(fr.other, FULL_BONES)); }
      const avoid = []; if (!rigid) { const a0 = Math.min(fr.t0, fr.tf), a1 = Math.max(fr.tf, ...fr.times); const near = [...vp.characters.values()].filter((c) => c.visible !== false && c.group.position.distanceTo(ch.group.position) < 6);   // 镜头内所有人（包括攻击者）都不能撞到机位
        for (let k = 0; k <= 10; k++) { App.tl.evaluate(a0 + (a1 - a0) * k / 10); for (const c of near) avoid.push(...bonePts(c, FULL_BONES)); if (fr.other && !fr.other.bones) avoid.push(...bonePts(fr.other, FULL_BONES)); } }
      App.tl.evaluate(fr.tf); const aim = aimAnchor ? ch.anchorWorld(aimAnchor, V()) : null;
      const fit = fitCamera(rig, pts, dir, fov, { fill: fr.other ? 0.86 : FILL[size], minD: MIN_DIST[size] * (fr.lying ? 0.8 : 1), aim, avoid });
      return fit;
    };
    const perCam = new Map(); const cutsAdded = []; let maxShotEnd = T0;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]; const t = s._t; const nextT = shots[i + 1]?._t; const tEnd = nextT ?? Infinity;
      const prevCam = i > 0 ? find(shots[i - 1].camera, 'camera')?.obj : null; let sidePos = null; if (prevCam) { App.tl.evaluate(t); sidePos = prevCam.group.position.clone(); }
      let cam = find(s.camera, 'camera');
      if (!cam) { const n = camNumber(s.camera); const name = n != null ? `机位${n}` : String(s.camera || `机位${vp.cameras.size + 1}`); const rig = vp.addCamera({ name, fov: 40 }); cam = { kind: 'camera', obj: rig }; alias.set(String(s.camera), cam); note(`新建机位「${name}」`); }
      const rig = cam.obj; const subj = find(s.subject, 'character');
      const pr = ALL_SHOTS.find((x) => x[0] === s.shot) || ALL_SHOTS.find((x) => x[1] === s.shot || (s.shot && (x[1].includes(s.shot) || String(s.shot).includes(x[1])))) || null;
      if (!pr) warn(`没有景别「${s.shot}」，已用正面中景`);
      const preset = pr || ALL_SHOTS.find((x) => x[0] === 'front-mid');
      const used = perCam.get(rig.id) || []; used.push(s); perCam.set(rig.id, used);
      if (subj) {
        let follow = ['lock', 'look', 'follow'].includes(s.follow) ? s.follow : 'none'; const size = SIZE_OF(preset[0]);
        let anchor = size === 'close' || size === 'near' ? 'head' : size === 'full' || size === 'wide' ? 'hips' : 'chest';
        const fr = /top|ots/.test(preset[0]) ? null : frameFor(s, subj.obj, t, tEnd, size); let extra = '';
        if (fr && fr.lying) { anchor = size === 'close' ? 'head' : 'chest'; if (fr.fall && follow === 'none' && !s.move && (size === 'close' || size === 'near')) { follow = 'look'; extra = '，镜头跟着倒地动作下摇'; } }
        if (fr && fr.other && follow !== 'lock') anchor = 'center';
        s._key = `${preset[0]}|${subj.obj.id}|${follow}|${fr ? r1(fr.tf) : ''}`; const first = used[0];
        if (used.length > 1 && s._key === first._key && !s.move) { cutsAdded.push({ id: uid('cut'), t, camId: rig.id }); maxShotEnd = Math.max(maxShotEnd, t + 1); note(`${fmt(t)} 切回「${rig.name}」`); continue; }   // 切回同一机位、同样的景别：只加切镜
        if (fr) { fr.t0 = t; if (sidePos && prevCam !== rig) fr.side = sidePos; autoFrame(rig, preset, size, subj.obj, fr, follow === 'look' || follow === 'follow' ? anchor : null, follow === 'lock' || follow === 'follow'); } else { App.tl.evaluate(t); applyShot(rig, subj.obj, preset); }
        if (used.length > 1) {
          if (used.some((x) => ['lock', 'look', 'follow'].includes(x.follow))) warn(`「${rig.name}」在多个镜头里用了不同景别，已改为固定机位逐段切换，不再跟拍`);
          if (!rig.keys.length && rig._aiFirst) rig.keys.push({ ...rig._aiFirst, t: first._t, ease: 'hold' });
          rig.track = null; rig.addKey(t, 'hold');
        } else {
          rig._aiFirst = rig.snapshotKey(t, 'hold');
          if (follow !== 'none') { rig.track = { charId: subj.obj.id, mode: follow, anchor, look: follow !== 'lock' || !!(fr && fr.lying), follow: follow === 'follow', smooth: 0.5, base: null }; if (follow === 'lock') rig.relock(subj.obj, fr ? fr.tf : t); }
          if (s.move) {
            const mv = ALL_MOVES.find((x) => x[0] === s.move) || ALL_MOVES.find((x) => x[1] === s.move);
            if (!mv) warn(`没有运镜「${s.move}」`); else if (follow === 'lock' || follow === 'follow') warn(`「${rig.name}」跟拍时不能叠加运镜「${mv[1]}」，已忽略运镜`);
            else { const dur = Number(s.move_duration) > 0 ? +s.move_duration : Math.max(1, (nextT ?? t + 3) - t); const tgt = subj.obj.anchorWorld(anchor, V()); rig.keys = makeMotionKeys(rig, mv[0], t, dur, tgt); maxShotEnd = Math.max(maxShotEnd, t + dur); note(`「${rig.name}」${mv[1]}运镜 ${fmt(t)}–${fmt(t + dur)}`); }
          }
        }
        const how = fr ? (fr.other ? `，双人构图（按 ${fmt(fr.tf)} 击中瞬间）` : fr.lying ? `，按倒地姿态构图（${fmt(fr.tf)}）` : `，按 ${fmt(fr.tf)} 的姿态构图`) : '';
        note(`${fmt(t)} 切到「${rig.name}」：${preset[1]}${follow === 'lock' ? ' · 定点跟拍' : follow === 'look' ? ' · 镜头跟随' : follow === 'follow' ? ' · 平移跟随' : ''}（主体：${subj.obj.name}${how}${extra}）`);
      } else { warn(`镜头 ${i + 1}：找不到主体「${s.subject}」，只设置了切镜`); note(`${fmt(t)} 切到「${rig.name}」`); }
      cutsAdded.push({ id: uid('cut'), t, camId: rig.id }); maxShotEnd = Math.max(maxShotEnd, t + 1);
    }
    for (const r of vp.cameras.values()) delete r._aiFirst;
    if (cutsAdded.length) {
      if (!replace) S.cuts = S.cuts.filter((c) => c.t < T0 - 1e-3);
      for (const c of cutsAdded) { const ex = S.cuts.find((x) => Math.abs(x.t - c.t) < 1e-3); if (ex) ex.camId = c.camId; else S.cuts.push(c); }
      if (!S.cuts.some((c) => c.t <= 1e-3)) S.cuts.push({ id: uid('cut'), t: 0, camId: S.activeCam || cutsAdded[0].camId });
      S.cuts.sort((a, b) => a.t - b.t); S.activeCam = S.cuts[0].camId;
    }
    // ---------- 总时长 ----------
    let endT = Math.max(prevEnd, maxShotEnd); for (const v of times.values()) endT = Math.max(endT, v.end); for (const ch of vp.characters.values()) endT = Math.max(endT, ch.endTime); for (const r of vp.cameras.values()) for (const k of r.keys) endT = Math.max(endT, k.t);
    const tail = [...times.values()].some((v) => v.end >= endT - 0.05) && attacks.length ? 1.0 : 0.5;   // 打斗 / 倒地后多留一点
    const dur = Math.max(1, Math.ceil((endT + tail) * 10) / 10);
    if (replace || dur > S.project.duration) { S.project.duration = Math.min(600, dur); note(`总时长 ${S.project.duration.toFixed(1)} 秒`); }
    App.tl.layout(); S.time = T0; App.tl.evaluate(T0);
    markDirty(); bus.emit('project-changed'); bus.emit('clips-changed'); bus.emit('paths'); bus.emit('keys-changed'); bus.emit('scene-changed'); App.tl.renderBody();
    rep.duration = S.project.duration; rep.start = T0; rep.created = created.length; rep.times = Object.fromEntries([...times].map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([a, b]) => [a, Math.round(b * 100) / 100]))]));
    return rep;
  } finally { App.history?.end?.(); }
}
