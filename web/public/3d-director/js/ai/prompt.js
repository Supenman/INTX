// AI 导演：系统提示词、导演脚本 JSON Schema、发给模型的场景摘要
import * as THREE from 'three';
import { S, App } from '../state.js';
import { SHOT_PRESETS } from '../shots.js';
import { MOVE_GROUPS } from '../camrig.js';
import { POSE_PRESETS } from '../poses.js';
import { PROP_CATALOG, PROP_LABEL } from '../props.js';
import { instLen } from '../character.js';
import { colorName, propLabel } from './resolve.js';
import { analyzeClip } from './motion.js';

const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const yawDeg = (y) => { let d = Math.round(THREE.MathUtils.radToDeg(y)); d = ((d + 180) % 360 + 360) % 360 - 180; return d; };

// ---------------- 导演脚本格式 ----------------
const timing = { description: '开始时间：秒数，或 "a1.end" / "a1.start" / "a2.hit"（攻击击中的瞬间）/ "a1.end+0.5" 这样引用前面的动作；不写 = 紧接上一个动作结束（react 不写 = 对应攻击击中的瞬间）', type: ['number', 'string'] };
const place = { type: 'object', description: '位置：{"near":"引用","side":"front|back|left|right","dist":米} | {"beyond":"引用","from":"引用","dist":米}（在 beyond 的另一侧，从 from 看过去）| {"ahead_of":"引用","dist":米}（在其正前方）| {"between":["引用A","引用B"]} | {"x":米,"z":米}' };
export const SCHEMA = {
  type: 'object', required: ['reply', 'actions'],
  properties: {
    reply: { type: 'string', description: '用一两句中文告诉用户你做了什么；指令有歧义时在这里提问，并让 actions 为空' },
    timeline: { type: 'string', enum: ['replace', 'append'], description: 'replace = 这份脚本就是完整时间轴（默认，修改上一版时也用 replace 并给出完整新版）；append = 接在现有时间轴后面' },
    assumptions: { type: 'array', items: { type: 'string' }, description: '你替用户做的假设（例如场景里没有沙包，所以新建了一个）' },
    cast: { type: 'array', description: '本段需要的人物/道具/机位。已存在的直接引用即可，不用写进来；写进来且已存在时只会按 place/face 挪动', items: { type: 'object', required: ['ref', 'type'], properties: {
      ref: { type: 'string', description: '引用名，后面动作和镜头用它指代，例如 "白色人物"、"沙包"、"2号相机"' },
      type: { type: 'string', enum: ['character', 'prop', 'camera'] },
      new: { type: 'boolean', description: '强制新建（场景里已有同色人物 / 同名道具，但用户要的是另一个时）' },
      name: { type: 'string', description: '新建时显示的名称（可选）' },
      color: { type: 'string', description: '人物颜色：white/red/blue/green/orange/purple/teal/pink' },
      kind: { type: 'string', description: '道具类型：box / cylinder / 或资产库类型（见 props）' },
      label: { type: 'string', description: '道具名称，例如 "沙包"' },
      size: { type: 'array', items: { type: 'number' }, description: '道具尺寸（米）：box 为 [宽,高,深]；cylinder 为 [直径,高]' },
      place, face: { type: ['string', 'number'], description: '朝向：引用名（面向它）或角度（0 = 朝 +Z）' } } } },
    actions: { type: 'array', description: '按时间顺序的人物动作', items: { type: 'object', required: ['do'], properties: {
      id: { type: 'string', description: '动作编号，如 a1，供其他动作和镜头引用' },
      actor: { type: 'string', description: '执行动作的人物引用名' },
      do: { type: 'string', enum: ['walk_to', 'run_to', 'attack', 'react', 'jump_over', 'play', 'pose', 'face', 'wait'], description: 'walk_to/run_to 走/跑到 target 或 place（同一人物可以多段）；attack 用 clip（攻击类动作）打 target，软件自动上前到出击距离、对准；react 受击/倒地，from=攻击者，软件让它在击中瞬间开始并朝远离攻击者的方向倒；jump_over 跨过 target（障碍物），软件自动助跑到起跳点；play 播放其他动作；pose 静态姿势（作为初始姿势）；face 转身面向 target；wait 停顿' },
      target: { type: 'string', description: '目标引用名（walk_to/run_to/attack/jump_over/face）' },
      from: { type: 'string', description: 'react 时的攻击者引用名' },
      place, gap: { type: 'number', description: '走到目标时与目标边缘的距离（米），默认 0.5' },
      speed: { type: ['string', 'number'], description: 'slow/walk/brisk/jog/run 或 米/秒' },
      clip: { type: 'string', description: 'attack/react/jump_over/play 的动作名，必须来自动作库清单（attack 默认 前踢，react 默认 后仰倒地，jump_over 默认 跨越跳）' },
      duration: { type: 'number', description: 'play 的总时长（秒，超过动作本身时循环）或 wait 的时长' },
      loops: { type: 'number', description: 'play 时重复次数' },
      pose: { type: 'string', description: 'pose 时的姿势名，必须来自姿势清单' },
      start: timing } } },
    shots: { type: 'array', description: '镜头（每个镜头从 start 开始切到该机位，持续到下一个镜头）', items: { type: 'object', required: ['camera', 'subject', 'shot'], properties: {
      camera: { type: 'string', description: '机位引用名，如 "1号相机"、"2号相机"（不存在会自动新建）' },
      start: timing,
      subject: { type: 'string', description: '拍摄主体（人物引用名）' },
      shot: { type: 'string', description: '景别预设 id，必须来自景别清单（倒地、蹲下时软件会按实际姿态构图，照样选特写/近景/全身即可）' },
      follow: { type: 'string', enum: ['none', 'lock', 'look', 'follow'], description: 'none 固定机位；lock 定点跟拍（像绑在人物身上，保持相对位置）；look 机位不动只转镜头；follow 平移跟随' },
      with: { type: 'string', description: '同时要拍进画面的另一个人物（双人镜头，可选；有攻击时软件会自动双人构图）' },
      frame_at: { ...timing, description: '按哪个时刻的姿态构图（可选，如 "a3.end"）；不写时软件自动判断：主体倒地 → 按躺下后的姿态，镜头里有攻击 → 按击中瞬间双人构图' },
      move: { type: 'string', description: '运镜预设 id（可选，必须来自运镜清单；与 follow 不能同时用）' },
      move_duration: { type: 'number', description: '运镜时长（秒）' } } } },
  },
};

export const SYSTEM_PROMPT = `你是「3D导演台」里的 AI 导演助手。用户用中文描述镜头内容，你把它拆解成一份“导演脚本” JSON；软件会按脚本在 3D 场景里摆人物、走位、播动作、摆机位和切镜。

规则：
1. 只输出一个 JSON 对象，格式见 schema。不要 Markdown、代码块或解释文字。
2. 你不需要算坐标：用引用名和相对位置（near/beyond/ahead_of/between）描述，软件会算出具体位置、距离和时间。只有用户明确给出数值时才用 x/z。
3. 引用名用用户说的叫法（如“白色人物”“沙包”“2号相机”）。场景里已有的对象直接引用；没有的放进 cast 新建，并在 assumptions 里说明。
4. 动作只能使用动作库清单里的名称（clip），姿势只能用姿势清单，景别只能用景别清单的 id，运镜只能用运镜清单的 id。清单里没有合适的动作时，选最接近的，并在 assumptions 说明。
5. 默认 timeline=replace，给出完整时间轴；用户要求修改上一版（如“走慢一点”“换个机位”）时，在上一版脚本基础上修改并给出完整新版。
6. 动作默认一个接一个；同时发生的用 start 引用，如 "a1.start"、"a2.hit"。同一人物可以有多段移动和动作（走过去 → 跨过障碍 → 飞踢 → …），按顺序写即可。
7. 打斗：用 attack（打人的一方，clip 选清单里 kind=attack 的动作，target=被打的人）+ react（被打的一方，clip 选 kind=react/fall，from=攻击者）。不用自己算距离和时间：attack 会自动上前到出击距离（reach_m）并对准，react 不写 start 就在击中瞬间开始，倒地方向软件会按受击方向自动选“后仰倒地 / 前扑倒地”。“踢倒/打倒/击倒在地”= react 用倒地类动作；只是“被打一下/踉跄”= 受击。
8. 跨越障碍用 jump_over（target=障碍物），会自动助跑到起跳点。“跨过沙包踢向对面的人”= 沙包在两人之间：新建障碍物时用 {"between":["攻击者","对手"]} 或按场景坐标放在两人之间（软件也会检查，不在中间时自动挪过去）。跨越跳前进约 travel_m 米、飞踢起跳点离对方约 reach_m 米：连续动作需要足够的空间，场景里距离不够时用 cast 的 place 把人物或道具挪开，并在 assumptions 说明。
9. 镜头：第一个镜头 start 为 0；“切镜到 X 号相机”就是在对应时刻新开一个镜头（打中 / 倒地的瞬间用 "aN.hit" 或 react 的 "aN.start"）。人物走动时常用 follow=lock（定点跟拍：机位像绑在人物身上）或 look（机位不动只转镜头）。拍倒地、躺地的人照样选 front-close 等景别，软件会按躺下的实际姿态从侧面低机位构图；有攻击的镜头会自动把双方都拍进画面。
10. 坐标约定：单位米，y 向上，地面 y=0；人物朝向 0° = 朝 +Z；人物的“身后”= side:back。
11. 指令有歧义、缺少关键信息且无法合理假设时，在 reply 里提问，actions 和 shots 留空。

示例 1：用户说“白色人物走到箱子旁挥手，然后切到2号机拍正面近景”，场景里有白色人物和 1 号机，没有箱子，输出：
{"reply":"白色人物走到箱子旁挥手，挥手时切到 2 号机正面近景。","timeline":"replace","assumptions":["场景里没有箱子，在白色人物前方 3 米放了一个 0.6 米的箱子"],"cast":[{"ref":"箱子","type":"prop","kind":"box","label":"箱子","size":[0.6,0.6,0.6],"place":{"ahead_of":"白色人物","dist":3}},{"ref":"2号相机","type":"camera"}],"actions":[{"id":"a1","actor":"白色人物","do":"walk_to","target":"箱子","gap":0.4,"speed":"walk"},{"id":"a2","actor":"白色人物","do":"play","clip":"挥手"}],"shots":[{"camera":"1号相机","start":0,"subject":"白色人物","shot":"side-track","follow":"look"},{"camera":"2号相机","start":"a2.start","subject":"白色人物","shot":"front-near","follow":"none"}]}

示例 2：用户说“红色人物从白色人物身后 6 米跑过来，然后将白色人物踢倒在地，用定点跟拍”，场景里有白色、红色人物和 1 号机，输出：
{"reply":"红色人物从白色人物身后 6 米处跑过来，一脚把他踢倒在地；1 号机定点跟拍红色人物。","timeline":"replace","assumptions":["把红色人物挪到白色人物身后 6 米、面向白色人物","定点跟拍的主体是红色人物（跑过来的一方），用侧面全身"],"cast":[{"ref":"红色人物","type":"character","place":{"near":"白色人物","side":"back","dist":6},"face":"白色人物"}],"actions":[{"id":"a1","actor":"红色人物","do":"run_to","target":"白色人物","speed":"run"},{"id":"a2","actor":"红色人物","do":"attack","target":"白色人物","clip":"前踢"},{"id":"a3","actor":"白色人物","do":"react","from":"红色人物","clip":"后仰倒地"}],"shots":[{"camera":"1号相机","start":0,"subject":"红色人物","shot":"right-full","follow":"lock"}]}

示例 3：用户说“白色人物走到沙包旁，跳跃跨过沙包并腾空飞起一脚踢向对面的红色人物，切镜到2号相机拍红色人物倒地的特写”，场景里有白色、红色人物和 1 号机，没有沙包，输出：
{"reply":"白色人物助跑跨过沙包，接飞踢把对面的红色人物踢倒；击中瞬间切到 2 号机拍红色人物倒地特写。","timeline":"replace","assumptions":["场景里没有沙包，在白色人物前方 2.5 米放了一个直径 0.45 米、高 0.6 米的沙包","把红色人物挪到沙包另一侧 3 米、面向白色人物，给跨越和飞踢留出空间"],"cast":[{"ref":"沙包","type":"prop","kind":"cylinder","label":"沙包","size":[0.45,0.6],"place":{"ahead_of":"白色人物","dist":2.5}},{"ref":"红色人物","type":"character","place":{"beyond":"沙包","from":"白色人物","dist":3},"face":"白色人物"},{"ref":"2号相机","type":"camera"}],"actions":[{"id":"a1","actor":"白色人物","do":"walk_to","target":"沙包","speed":"jog"},{"id":"a2","actor":"白色人物","do":"jump_over","target":"沙包","clip":"跨越跳"},{"id":"a3","actor":"白色人物","do":"attack","target":"红色人物","clip":"飞踢"},{"id":"a4","actor":"红色人物","do":"react","from":"白色人物","clip":"后仰倒地"}],"shots":[{"camera":"1号相机","start":0,"subject":"白色人物","shot":"side-track","follow":"lock"},{"camera":"2号相机","start":"a3.hit","subject":"红色人物","shot":"front-close","follow":"none"}]}`;

// ---------------- 清单 ----------------
export function catalog() {
  const lib = App.lib; const actions = [];
  for (const c of lib.builtin) {
    const it = { name: c.name, category: '内置', seconds: r1(c.duration) }; if (c.meta?.loop || ['行走', '跑步', '待机呼吸', '摇头', '左右摇摆'].includes(c.name)) it.loop = true;
    const m = c.meta || {}; if (m.kind) it.kind = m.kind; if (m.tags?.length) it.also = m.tags.filter((x) => /[\u4e00-\u9fa5]/.test(x) && x !== c.name).slice(0, 4).join('/');
    if (m.kind && m.kind !== 'lying') { try { const M = analyzeClip(c); if (M?.hit != null) { it.hit_s = r2(M.hit); it.reach_m = r1(M.reach.fwd + 0.14); } const tr = Math.hypot(M.travel.x, M.travel.z); if (tr > 0.3) it.travel_m = r1(tr); } catch { /* 分析失败不影响清单 */ } }
    actions.push(it);
  }
  for (const it of lib.index) actions.push({ name: it.name, category: it.category });
  return {
    actions, note_actions: '行走/跑步由 walk_to/run_to 自动添加，不要再用 play 播放；kind：attack 攻击（hit_s 击中时刻，reach_m 出击距离）/ react 受击 / fall 倒地 / lying 躺地 / getup 起身 / jump_over 跨越（travel_m 前进距离）/ crouch 蹲下；also 是同义说法',
    poses: POSE_PRESETS.map((p) => p.name),
    shots: SHOT_PRESETS.flatMap(([g, l]) => l.map(([id, name]) => `${id}=${name}`)),
    moves: MOVE_GROUPS.flatMap(([g, l]) => l.map(([id, name]) => `${id}=${name}`)),
    props: PROP_CATALOG.flatMap(([g, l]) => l.map(([id, name]) => `${id}=${name}`)),
    speeds: 'slow=0.95 walk=1.35 brisk=1.8 jog=2.6 run=3.6（米/秒）',
  };
}

// ---------------- 场景摘要 ----------------
export function sceneSummary() {
  const vp = App.vp; const out = { project: { duration_s: r1(S.project.duration), fps: S.project.fps, aspect: S.project.aspect } };
  const t0 = S.time; App.tl.evaluate(0);   // 以第 0 秒的状态描述起始站位
  out.characters = [...vp.characters.values()].map((ch) => ({ name: ch.name, color: colorName(ch.color), x: r2(ch.group.position.x), z: r2(ch.group.position.z), facing_deg: yawDeg(ch.group.rotation.y), height_m: r2(1.75 * ch.group.scale.x),
    timeline: [...(ch.path ? [`移动轨道 ${r1(ch.path.t0)}-${r1(ch.path.t1)}s，${r1(ch.path.length)} 米`] : []), ...ch.sorted().filter((c) => c.auto !== 'path').map((c) => `${App.lib.get(c.clipId)?.name || '动作'} ${r1(c.start)}-${r1(c.start + instLen(c))}s`)] }));
  out.cameras = [...vp.cameras.values()].map((r) => { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(r.group.quaternion); return { name: r.name, x: r2(r.group.position.x), y: r2(r.group.position.y), z: r2(r.group.position.z), look_dir: [r2(d.x), r2(d.y), r2(d.z)], focal_mm: Math.round(r.focalLength), active: r.id === S.activeCam, tracking: r.track ? `${r.trackMode}:${vp.characters.get(r.track.charId)?.name || ''}` : undefined }; });
  out.cuts = [...S.cuts].sort((a, b) => a.t - b.t).map((c) => `${r1(c.t)}s→${vp.cameras.get(c.camId)?.name || '?'}`);
  const props = []; let unnamed = 0;
  if (vp.wb) for (const p of vp.wb.prims.values()) { const d = p.data; if (d.kind === 'floor' || d.kind === 'ceiling' || d.kind === 'wall') continue; const label = propLabel(d); if (!label) { unnamed++; continue; }
    const b = new THREE.Box3().setFromObject(p.mesh); const sz = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()); props.push({ name: label, x: r2(c.x), z: r2(c.z), size_m: [r1(sz.x), r1(sz.y), r1(sz.z)] }); }
  out.props = props; if (unnamed) out.unnamed_blocks = `${unnamed} 个未命名体块（照片生成的白模，无法按名称引用）`;
  if (vp.wb && vp.wb.camera) { const b = vp.wb.bounds(); const s = b.getSize(new THREE.Vector3()); out.environment = { from_photo: vp.wb.image?.name || '场景图', kind: vp.wb.info?.kind === 'outdoor' ? '室外' : '室内', extent_m: [r1(s.x), r1(s.y), r1(s.z)] }; }
  App.tl.evaluate(t0); return out;
}

export function userMessage(text, lastScript) {
  return `【当前场景】\n${JSON.stringify(sceneSummary())}\n\n【可用清单】\n${JSON.stringify(catalog())}\n\n${lastScript ? `【上一版导演脚本】\n${JSON.stringify(lastScript)}\n\n` : ''}【用户指令】\n${text}`;
}
export { PROP_LABEL };
