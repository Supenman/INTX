function B() {
  const e = globalThis.InfiniteCanvasRuntime;
  if (!e)
    throw new Error("[plugin-sdk] Infinite Canvas 运行时未就绪:请在画布宿主中加载本插件");
  return e;
}
function N() {
  return B().React;
}
const _ = ((...e) => N().useState(...e)), H = ((...e) => N().useEffect(...e)), W = ((...e) => N().useMemo(...e)), T = ((...e) => N().useCallback(...e)), F = ((...e) => N().useRef(...e)), K = /* @__PURE__ */ Symbol.for("infinite-canvas.jsx.fragment");
function G(e, n, a) {
  const t = N(), d = e === K ? t.Fragment : e, r = a === void 0 ? n : { ...n ?? {}, key: a };
  return t.createElement(d, r);
}
function l(e, n, a) {
  return G(e, n, a);
}
const h = l;
const J = "intx-3d-director", Y = "/3d-director/index.html?embed=intx";
let M = null;
function A(e) {
  return `${e.activeCamName} · ${e.fov}° · ${e.aspect} · ${e.characterCount} 角色 / ${e.cameraCount} 机位`;
}
function V(e) {
  M?.();
  const n = document.createElement("div");
  n.className = "d3s-modal-backdrop", n.setAttribute("data-canvas-no-zoom", "true");
  const a = document.createElement("div");
  a.className = "d3s-modal-header";
  const t = document.createElement("div");
  t.className = "d3s-modal-left";
  const d = document.createElement("span");
  d.className = "d3s-modal-brand", d.textContent = `🎬 3D 导演台 · ${e.title || "未命名场景"}`;
  const r = document.createElement("span");
  r.className = "d3s-modal-meta", r.textContent = "正在启动 3D WebGL 引擎…", t.append(d, r);
  const x = document.createElement("div");
  x.className = "d3s-modal-center";
  const v = document.createElement("label");
  v.className = "d3s-modal-check";
  const f = document.createElement("input");
  f.type = "checkbox", f.checked = !0, v.append(f, document.createTextNode("隐藏白模线条"));
  const C = document.createElement("label");
  C.className = "d3s-modal-check";
  const m = document.createElement("input");
  m.type = "checkbox", m.checked = !1, C.append(m, document.createTextNode("纯灰黏土人偶"));
  const y = document.createElement("select");
  y.className = "d3s-modal-select", y.title = "定格输出长边分辨率";
  for (const [u, s] of [
    ["1280", "1280px (标准)"],
    ["1536", "1536px (高清)"],
    ["1920", "1920px (1080p)"]
  ]) {
    const p = document.createElement("option");
    p.value = u, p.textContent = s, y.appendChild(p);
  }
  x.append(v, C, y);
  const S = document.createElement("div");
  S.className = "d3s-modal-right";
  const o = document.createElement("button");
  o.type = "button", o.className = "d3s-modal-btn", o.textContent = "仅保存场景", o.disabled = !0;
  const c = document.createElement("button");
  c.type = "button", c.className = "d3s-modal-btn d3s-modal-btn-primary", c.textContent = "定格输出到画布", c.disabled = !0;
  const i = document.createElement("button");
  i.type = "button", i.className = "d3s-modal-btn", i.textContent = "保存并关闭", S.append(o, c, i), a.append(t, x, S);
  const g = document.createElement("div");
  g.className = "d3s-modal-body";
  const D = document.createElement("div");
  D.className = "d3s-modal-loading", D.textContent = "正在初始化 3D 导演台（人偶 IK · 机位 · 白模场景）…";
  const w = document.createElement("iframe");
  w.className = "d3s-modal-iframe", w.src = Y, w.setAttribute("allow", "fullscreen"), g.append(D, w), n.append(a, g), document.body.appendChild(n);
  let k = !1, $ = !1, I = null;
  const z = (u, s = {}) => {
    w.contentWindow?.postMessage({ channel: J, type: u, ...s }, "*");
  }, b = () => {
    I !== null && (window.clearTimeout(I), I = null), window.removeEventListener("message", P), window.removeEventListener("keydown", R, !0), n.remove(), M === b && (M = null), e.onClose?.();
  }, j = () => {
    if (!$) {
      if ($ = !0, !k) {
        b();
        return;
      }
      r.textContent = "正在保存 3D 场景…", z("intx:save-scene", { requestId: "close" }), I = window.setTimeout(() => b(), 800);
    }
  }, R = (u) => {
    u.key === "Escape" && (u.preventDefault(), u.stopPropagation(), j());
  }, P = (u) => {
    if (u.source !== w.contentWindow) return;
    const s = u.data;
    if (!(!s || s.channel !== J || typeof s.type != "string")) {
      if (s.type === "intx:ready") {
        z("intx:init", {
          sceneJson: e.sceneJson || null,
          title: e.title || "3D 导演台",
          locale: e.locale || navigator.language || "zh-CN",
          upstreamImageUrl: e.upstreamImageUrl || ""
        });
        return;
      }
      if (s.type === "intx:inited") {
        k = !0, D.remove(), o.disabled = !1, c.disabled = !1;
        const p = s.summary;
        p && (r.textContent = A(p));
        return;
      }
      if (s.type === "intx:captured") {
        c.disabled = !1, o.disabled = !1;
        const p = typeof s.dataUrl == "string" ? s.dataUrl : "", E = s.sceneJson || {}, U = s.summary;
        U && (r.textContent = `已定格 · ${A(U)}`), p && e.onCaptured({ dataUrl: p, sceneJson: E, summary: U }), s.requestId === "header-capture" && b();
        return;
      }
      if (s.type === "intx:scene-saved") {
        o.disabled = !1;
        const p = s.sceneJson || {}, E = s.summary;
        e.onSceneSaved(p, E), E && (r.textContent = `已保存 · ${A(E)}`), ($ || s.requestId === "close") && b();
        return;
      }
      s.type === "intx:error" && (o.disabled = !k, c.disabled = !k, r.textContent = `错误：${String(s.message || "未知错误")}`, $ && b());
    }
  };
  return o.onclick = () => {
    k && (o.disabled = !0, r.textContent = "正在保存场景…", z("intx:save-scene", { requestId: "header-save" }));
  }, c.onclick = () => {
    k && (c.disabled = !0, r.textContent = "正在渲染纯净机位帧…", z("intx:capture", {
      requestId: "header-capture",
      options: {
        longSide: Number(y.value) || 1280,
        hideLines: f.checked,
        charColor: m.checked ? "gray" : "keep"
      }
    }));
  }, i.onclick = () => j(), window.addEventListener("message", P), window.addEventListener("keydown", R, !0), M = b, b;
}
const Q = `/* 3D 导演台画布节点与全屏工作台样式 */
.d3s-node {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 10px;
    background: #13161d;
    color: #e6e8ee;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    user-select: none;
}

.d3s-empty {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 18px;
    box-sizing: border-box;
    text-align: center;
    background:
        radial-gradient(circle at 50% 0%, rgba(79, 140, 255, 0.16), transparent 60%),
        linear-gradient(180deg, #171b24 0%, #11141b 100%);
}

.d3s-empty-icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 22px;
    background: rgba(79, 140, 255, 0.14);
    border: 1px solid rgba(79, 140, 255, 0.28);
}

.d3s-empty-title {
    font-size: 14px;
    font-weight: 600;
    color: #f3f5fa;
}

.d3s-empty-sub {
    font-size: 11px;
    line-height: 1.5;
    color: rgba(230, 232, 238, 0.65);
    max-width: 280px;
}

.d3s-pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 5px;
    margin-top: 2px;
}

.d3s-pill {
    font-size: 10px;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.09);
    color: rgba(230, 232, 238, 0.78);
}

.d3s-pill-accent {
    background: rgba(79, 140, 255, 0.15);
    border-color: rgba(79, 140, 255, 0.35);
    color: #9ec0ff;
}

.d3s-cta {
    margin-top: 4px;
    padding: 7px 14px;
    border-radius: 8px;
    border: 1px solid rgba(99, 152, 255, 0.55);
    background: #3b7bff;
    color: #ffffff;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.12s ease;
}

.d3s-cta:hover {
    background: #528bff;
}

.d3s-preview-wrap {
    position: relative;
    width: 100%;
    height: 100%;
    background: #0d1016;
}

.d3s-preview-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
}

.d3s-badge-row {
    position: absolute;
    top: 8px;
    left: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    pointer-events: none;
}

.d3s-badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 500;
    background: rgba(15, 18, 25, 0.78);
    border: 1px solid rgba(255, 255, 255, 0.12);
    color: #f1f3f8;
    backdrop-filter: blur(8px);
    max-width: 68%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.d3s-hover-bar {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 8px;
    border-radius: 9px;
    background: rgba(15, 18, 25, 0.84);
    border: 1px solid rgba(255, 255, 255, 0.12);
    backdrop-filter: blur(10px);
    opacity: 0;
    transition: opacity 0.16s ease;
}

.d3s-node:hover .d3s-hover-bar,
.d3s-node.is-selected .d3s-hover-bar {
    opacity: 1;
}

.d3s-hover-actions {
    display: flex;
    align-items: center;
    gap: 6px;
}

.d3s-btn {
    padding: 4px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.08);
    color: #f3f5fa;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: background 0.14s ease;
}

.d3s-btn:hover {
    background: rgba(255, 255, 255, 0.16);
}

.d3s-btn-primary {
    background: #3b7bff;
    border-color: rgba(114, 165, 255, 0.6);
    color: #ffffff;
}

.d3s-btn-primary:hover {
    background: #528bff;
}

/* 全屏独立 3D 导演台模态层（挂载到 document.body，隔离画布变换与滚轮） */
.d3s-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9990;
    display: flex;
    flex-direction: column;
    background: #0e1117;
    color: #e6e8ee;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}

.d3s-modal-header {
    height: 46px;
    flex: 0 0 46px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 14px;
    background: #141821;
    border-bottom: 1px solid rgba(255, 255, 255, 0.09);
    box-sizing: border-box;
}

.d3s-modal-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
}

.d3s-modal-brand {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: #f5f7fc;
    white-space: nowrap;
}

.d3s-modal-meta {
    font-size: 12px;
    color: rgba(230, 232, 238, 0.65);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.d3s-modal-center {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 12px;
    color: rgba(230, 232, 238, 0.8);
}

.d3s-modal-check {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    user-select: none;
    white-space: nowrap;
}

.d3s-modal-select {
    background: #1c222e;
    color: #e6e8ee;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 6px;
    padding: 3px 7px;
    font-size: 12px;
}

.d3s-modal-right {
    display: flex;
    align-items: center;
    gap: 8px;
}

.d3s-modal-btn {
    height: 30px;
    padding: 0 12px;
    border-radius: 7px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(255, 255, 255, 0.06);
    color: #eef1f7;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.14s ease, opacity 0.14s ease;
}

.d3s-modal-btn:hover {
    background: rgba(255, 255, 255, 0.13);
}

.d3s-modal-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.d3s-modal-btn-primary {
    background: #3b7bff;
    border-color: rgba(114, 165, 255, 0.6);
    color: #ffffff;
    font-weight: 600;
}

.d3s-modal-btn-primary:hover {
    background: #528bff;
}

.d3s-modal-body {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    background: #0d1016;
}

.d3s-modal-iframe {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    background: #0d1016;
}

.d3s-modal-loading {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    background: rgba(13, 16, 22, 0.92);
    color: rgba(230, 232, 238, 0.84);
    font-size: 13px;
    z-index: 2;
}
`, X = "3d-director:stage", L = "3d-director:open";
function O(e) {
  const n = e.getUpstream();
  for (const a of n) {
    const t = a.metadata, d = typeof t?.content == "string" ? t.content.trim() : "";
    if (d && (a.type === "image" || d.startsWith("data:image/") || d.startsWith("blob:") || /^https?:\/\/.+\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(d)))
      return d;
  }
  return "";
}
function Z(e, n, a) {
  if (!n || !a || n <= 0 || a <= 0) return Math.round(e * 9 / 16);
  const t = a / n;
  return Math.max(200, Math.min(540, Math.round(e * t)));
}
function q(e, n) {
  const a = e.node, t = `img_3d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, d = Math.round(a.position.x + a.width + 96), r = Math.round(a.position.y), x = n ? `${n.activeCamName} (${n.fov}°, ${n.aspect})` : "3D 导演台构图";
  e.applyOps([
    {
      type: "add_node",
      id: t,
      nodeType: "image",
      title: `${a.title || "3D 导演台"} · 渲染出图`,
      position: { x: d, y: r },
      width: 360,
      height: 240,
      metadata: {
        composerContent: `严格遵循参考图的 3D 机位透视、人物动作与空间构图（${x}），渲染为电影级写实画面，自然光影与细腻材质。`
      }
    },
    {
      type: "connect_nodes",
      fromNodeId: a.id,
      toNodeId: t
    },
    {
      type: "select_nodes",
      ids: [t]
    }
  ]);
}
function ee({ ctx: e }) {
  const n = e.node.metadata || {}, a = typeof n.content == "string" ? n.content : "", t = n.directorSummary, [d, r] = _(!1), [x, v] = _(!1), f = F(null), C = W(() => O(e), [e]), m = T(() => {
    const o = e.getNode(e.node.id) || e.node, c = o.metadata || {};
    r(!0), f.current = V({
      title: o.title || "3D 导演台",
      sceneJson: c.directorScene || null,
      upstreamImageUrl: O(e),
      locale: typeof document < "u" ? document.documentElement.lang || navigator.language : "zh-CN",
      onCaptured: (i) => {
        const g = Z(o.width, i.summary?.width, i.summary?.height);
        e.updateMetadata({
          content: i.dataUrl,
          naturalWidth: i.summary?.width || 1280,
          naturalHeight: i.summary?.height || 720,
          directorScene: i.sceneJson,
          directorSummary: i.summary,
          directorUpdatedAt: Date.now(),
          status: "success"
        }), Math.abs(g - o.height) >= 12 && e.updateNode({ height: g });
      },
      onSceneSaved: (i, g) => {
        e.updateMetadata({
          directorScene: i,
          directorSummary: g,
          directorUpdatedAt: Date.now()
        });
      },
      onClose: () => {
        r(!1), f.current = null;
      }
    });
  }, [e]);
  H(() => {
    const o = e.on(L, (c) => {
      c === e.node.id && m();
    });
    return () => {
      o(), f.current?.();
    };
  }, [e, m]);
  const y = T(
    (o) => {
      o.stopPropagation(), !(!a || !e.saveAsset) && (e.saveAsset({
        kind: "image",
        title: `${e.node.title || "3D 导演台"}${t?.activeCamName ? ` · ${t.activeCamName}` : ""}`,
        url: a,
        tags: ["3D导演台", t?.aspect || "16:9"],
        source: "3d-director"
      }), v(!0), window.setTimeout(() => v(!1), 1800));
    },
    [e, a, t]
  ), S = T(
    (o) => {
      o.stopPropagation(), q(e, t);
    },
    [e, t]
  );
  return /* @__PURE__ */ l(
    "div",
    {
      className: `d3s-node${e.isSelected ? " is-selected" : ""}`,
      onDoubleClick: (o) => {
        o.stopPropagation(), m();
      },
      children: a ? /* @__PURE__ */ h("div", { className: "d3s-preview-wrap", children: [
        /* @__PURE__ */ l("img", { className: "d3s-preview-img", src: a, alt: e.node.title || "3D 导演台定格帧", draggable: !1 }),
        /* @__PURE__ */ h("div", { className: "d3s-badge-row", children: [
          /* @__PURE__ */ h("span", { className: "d3s-badge", children: [
            "🎬 ",
            t ? `${t.activeCamName} · ${t.fov}° · ${t.aspect}` : "3D 导演台"
          ] }),
          t ? /* @__PURE__ */ h("span", { className: "d3s-badge", children: [
            t.characterCount,
            " 角色 · ",
            t.cameraCount,
            " 机位"
          ] }) : null
        ] }),
        /* @__PURE__ */ h("div", { className: "d3s-hover-bar", children: [
          /* @__PURE__ */ h("div", { className: "d3s-hover-actions", children: [
            /* @__PURE__ */ l(
              "button",
              {
                type: "button",
                className: "d3s-btn d3s-btn-primary",
                onClick: (o) => {
                  o.stopPropagation(), m();
                },
                children: d ? "编辑中…" : "继续编辑"
              }
            ),
            /* @__PURE__ */ l("button", { type: "button", className: "d3s-btn", onClick: S, children: "连线生图" })
          ] }),
          e.saveAsset ? /* @__PURE__ */ l("button", { type: "button", className: "d3s-btn", onClick: y, children: x ? "已入库" : "存资产" }) : null
        ] })
      ] }) : /* @__PURE__ */ h("div", { className: "d3s-empty", children: [
        /* @__PURE__ */ l("div", { className: "d3s-empty-icon", children: "🎬" }),
        /* @__PURE__ */ l("div", { className: "d3s-empty-title", children: "3D 导演台" }),
        /* @__PURE__ */ l("div", { className: "d3s-empty-sub", children: "全屏搭建 3D 场景、人偶 IK 摆姿与多机位构图，定格输出高清参考帧并直接连线下游生图/生视频。" }),
        /* @__PURE__ */ h("div", { className: "d3s-pills", children: [
          /* @__PURE__ */ l("span", { className: "d3s-pill", children: "人偶 IK 摆姿" }),
          /* @__PURE__ */ l("span", { className: "d3s-pill", children: "多机位 / 时间轴" }),
          /* @__PURE__ */ l("span", { className: "d3s-pill", children: "白模道具库" }),
          C ? /* @__PURE__ */ l("span", { className: "d3s-pill d3s-pill-accent", children: "已接入上游参考图" }) : null
        ] }),
        /* @__PURE__ */ l(
          "button",
          {
            type: "button",
            className: "d3s-cta",
            onClick: (o) => {
              o.stopPropagation(), m();
            },
            children: d ? "导演台已打开…" : "打开 3D 导演台"
          }
        )
      ] })
    }
  );
}
const ne = {
  id: "3d-director",
  name: "3D 导演台 (3DStudio)",
  version: "1.0.0",
  description: "基于开源 3DStudio 的三维分镜与人偶摆姿导演台：全屏 WebGL 编辑、机位定格输出、直接连线下游生图/生视频",
  css: Q,
  nodes: [
    {
      type: X,
      title: "3D 导演台",
      icon: "🎬",
      description: "三维人偶摆姿、多机位运镜与白模场景导演台，定格帧可直接连线下游生图/生视频",
      defaultSize: { width: 420, height: 260 },
      defaultMetadata: {
        status: "idle"
      },
      minimapColor: "#3b7bff",
      showInCreateMenu: !0,
      hasSourceHandle: !0,
      hidePanel: !0,
      keepAspectRatio: (e) => !!e.metadata?.content,
      resource: (e) => {
        const n = typeof e.metadata?.content == "string" ? e.metadata.content : "";
        return n ? { kind: "image", url: n } : null;
      },
      Content: ee,
      onDoubleClick: (e) => (e.emit(L, e.node.id), !0),
      toolbar: (e) => {
        const n = e.node.metadata || {}, a = typeof n.content == "string" && n.content.length > 0, t = [
          {
            id: "open-studio",
            title: "打开全屏 3D 导演台编辑器",
            label: a ? "编辑场景" : "打开导演台",
            icon: "🎬",
            onClick: () => e.emit(L, e.node.id)
          }
        ];
        return a && (t.push({
          id: "spawn-image",
          title: "在右侧创建已连线的下游生图节点",
          label: "连线生图",
          icon: "✨",
          onClick: () => q(e, n.directorSummary)
        }), e.saveAsset && t.push({
          id: "save-asset",
          title: "将当前定格帧保存到个人资产库",
          label: "存入资产库",
          icon: "💾",
          onClick: () => {
            e.saveAsset?.({
              kind: "image",
              title: `${e.node.title || "3D 导演台"}${n.directorSummary?.activeCamName ? ` · ${n.directorSummary.activeCamName}` : ""}`,
              url: n.content,
              tags: ["3D导演台", n.directorSummary?.aspect || "16:9"],
              source: "3d-director"
            });
          }
        })), t;
      }
    }
  ]
};
export {
  ne as default
};
