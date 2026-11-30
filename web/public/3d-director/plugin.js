function O() {
  const e = globalThis.InfiniteCanvasRuntime;
  if (!e)
    throw new Error("[plugin-sdk] Infinite Canvas 运行时未就绪:请在画布宿主中加载本插件");
  return e;
}
function C() {
  return O().React;
}
const P = ((...e) => C().useState(...e)), q = ((...e) => C().useEffect(...e)), W = ((...e) => C().useMemo(...e)), L = ((...e) => C().useCallback(...e)), F = ((...e) => C().useRef(...e)), Y = /* @__PURE__ */ Symbol.for("infinite-canvas.jsx.fragment");
function G(e, n, o) {
  const t = C(), i = e === Y ? t.Fragment : e, d = o === void 0 ? n : { ...n ?? {}, key: o };
  return t.createElement(i, d);
}
function r(e, n, o) {
  return G(e, n, o);
}
const b = r;
const K = "intx-3d-director", Z = "/3d-director/index.html?embed=intx";
let z = null;
function T(e) {
  return `${e.activeCamName} · ${e.fov}° · ${e.aspect} · ${e.characterCount} 角色 / ${e.cameraCount} 机位`;
}
function V(e) {
  z?.();
  const n = document.createElement("div");
  n.className = "d3s-modal-backdrop", n.setAttribute("data-canvas-no-zoom", "true");
  const o = document.createElement("div");
  o.className = "d3s-modal-header";
  const t = document.createElement("div");
  t.className = "d3s-modal-left";
  const i = document.createElement("span");
  i.className = "d3s-modal-brand", i.textContent = `3D 导演台 · ${e.title || "未命名场景"}`;
  const d = document.createElement("span");
  d.className = "d3s-modal-meta", d.textContent = "正在启动 3D WebGL 引擎…", t.append(i, d);
  const y = document.createElement("div");
  y.className = "d3s-modal-center";
  const k = document.createElement("label");
  k.className = "d3s-modal-check";
  const h = document.createElement("input");
  h.type = "checkbox", h.checked = !0, k.append(h, document.createTextNode("隐藏白模线条"));
  const S = document.createElement("label");
  S.className = "d3s-modal-check";
  const f = document.createElement("input");
  f.type = "checkbox", f.checked = !1, S.append(f, document.createTextNode("纯灰黏土人偶"));
  const v = document.createElement("select");
  v.className = "d3s-modal-select", v.title = "定格输出长边分辨率";
  for (const [g, s] of [
    ["1280", "1280px (标准)"],
    ["1536", "1536px (高清)"],
    ["1920", "1920px (1080p)"]
  ]) {
    const u = document.createElement("option");
    u.value = g, u.textContent = s, v.appendChild(u);
  }
  y.append(k, S, v);
  const E = document.createElement("div");
  E.className = "d3s-modal-right";
  const a = document.createElement("button");
  a.type = "button", a.className = "d3s-modal-btn", a.textContent = "仅保存场景", a.disabled = !0;
  const c = document.createElement("button");
  c.type = "button", c.className = "d3s-modal-btn d3s-modal-btn-primary", c.textContent = "定格输出到画布", c.disabled = !0;
  const p = document.createElement("button");
  p.type = "button", p.className = "d3s-modal-btn", p.textContent = "保存并关闭", E.append(a, c, p), o.append(t, y, E);
  const w = document.createElement("div");
  w.className = "d3s-modal-body";
  const l = document.createElement("div");
  l.className = "d3s-modal-loading", l.textContent = "正在初始化 3D 导演台（人偶 IK · 机位 · 白模场景）…";
  const m = document.createElement("iframe");
  m.className = "d3s-modal-iframe", m.src = Z, m.setAttribute("allow", "fullscreen"), w.append(l, m), n.append(o, w), document.body.appendChild(n);
  let N = !1, $ = !1, I = null;
  const M = (g, s = {}) => {
    m.contentWindow?.postMessage({ channel: K, type: g, ...s }, "*");
  }, x = () => {
    I !== null && (window.clearTimeout(I), I = null), window.removeEventListener("message", _), window.removeEventListener("keydown", R, !0), n.remove(), z === x && (z = null), e.onClose?.();
  }, A = () => {
    if (!$) {
      if ($ = !0, !N) {
        x();
        return;
      }
      d.textContent = "正在保存 3D 场景…", M("intx:save-scene", { requestId: "close" }), I = window.setTimeout(() => x(), 800);
    }
  }, R = (g) => {
    g.key === "Escape" && (g.preventDefault(), g.stopPropagation(), A());
  }, _ = (g) => {
    if (g.source !== m.contentWindow) return;
    const s = g.data;
    if (!(!s || s.channel !== K || typeof s.type != "string")) {
      if (s.type === "intx:ready") {
        M("intx:init", {
          sceneJson: e.sceneJson || null,
          title: e.title || "3D 导演台",
          locale: e.locale || navigator.language || "zh-CN",
          upstreamImageUrl: e.upstreamImageUrl || ""
        });
        return;
      }
      if (s.type === "intx:inited") {
        N = !0, l.remove(), a.disabled = !1, c.disabled = !1;
        const u = s.summary;
        u && (d.textContent = T(u));
        return;
      }
      if (s.type === "intx:captured") {
        c.disabled = !1, a.disabled = !1;
        const u = typeof s.dataUrl == "string" ? s.dataUrl : "", D = s.sceneJson || {}, U = s.summary;
        U && (d.textContent = `已定格 · ${T(U)}`), u && e.onCaptured({ dataUrl: u, sceneJson: D, summary: U }), s.requestId === "header-capture" && x();
        return;
      }
      if (s.type === "intx:scene-saved") {
        a.disabled = !1;
        const u = s.sceneJson || {}, D = s.summary;
        e.onSceneSaved(u, D), D && (d.textContent = `已保存 · ${T(D)}`), ($ || s.requestId === "close") && x();
        return;
      }
      s.type === "intx:error" && (a.disabled = !N, c.disabled = !N, d.textContent = `错误：${String(s.message || "未知错误")}`, $ && x());
    }
  };
  return a.onclick = () => {
    N && (a.disabled = !0, d.textContent = "正在保存场景…", M("intx:save-scene", { requestId: "header-save" }));
  }, c.onclick = () => {
    N && (c.disabled = !0, d.textContent = "正在渲染纯净机位帧…", M("intx:capture", {
      requestId: "header-capture",
      options: {
        longSide: Number(v.value) || 1280,
        hideLines: h.checked,
        charColor: f.checked ? "gray" : "keep"
      }
    }));
  }, p.onclick = () => A(), window.addEventListener("message", _), window.addEventListener("keydown", R, !0), z = x, x;
}
const X = `/* 3D 导演台画布节点与全屏工作台样式 */
.d3s-node {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    border-radius: 10px;
    background: #161618;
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
        radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.04), transparent 60%),
        linear-gradient(180deg, #1b1b1e 0%, #141416 100%);
}

.d3s-empty-icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 22px;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.12);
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
    border: 1px solid rgba(255, 255, 255, 0.25);
    background: #f4f4f5;
    color: #111113;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.15s ease, transform 0.12s ease;
}

.d3s-cta:hover {
    background: #ffffff;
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
    background: #f4f4f5;
    border-color: rgba(255, 255, 255, 0.25);
    color: #111113;
}

.d3s-btn-primary:hover {
    background: #ffffff;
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
    background: #f4f4f5;
    border-color: rgba(255, 255, 255, 0.25);
    color: #111113;
    font-weight: 600;
}

.d3s-modal-btn-primary:hover {
    background: #ffffff;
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
`, Q = "3d-director:stage", j = "3d-director:open", ee = "scene:";
function J({ size: e = 18 }) {
  return /* @__PURE__ */ b(
    "svg",
    {
      width: e,
      height: e,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.75",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ r("path", { d: "M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" }),
        /* @__PURE__ */ r("path", { d: "m6.2 5.3 3.1 3.9" }),
        /* @__PURE__ */ r("path", { d: "m12.4 3.4 3.1 4" }),
        /* @__PURE__ */ r("path", { d: "M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" })
      ]
    }
  );
}
function B(e) {
  const n = e.getUpstream();
  for (const o of n) {
    const t = o.metadata, i = typeof t?.content == "string" ? t.content.trim() : "";
    if (i && (o.type === "image" || i.startsWith("data:image/") || i.startsWith("blob:") || /^https?:\/\/.+\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(i)))
      return i;
  }
  return "";
}
function ne(e, n, o) {
  if (!n || !o || n <= 0 || o <= 0) return Math.round(e * 9 / 16);
  const t = o / n;
  return Math.max(200, Math.min(540, Math.round(e * t)));
}
function H(e, n) {
  const o = e.node, t = `img_3d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, i = Math.round(o.position.x + o.width + 96), d = Math.round(o.position.y), y = n ? `${n.activeCamName} (${n.fov}°, ${n.aspect})` : "3D 导演台构图";
  e.applyOps([
    {
      type: "add_node",
      id: t,
      nodeType: "image",
      title: `${o.title || "3D 导演台"} · 渲染出图`,
      position: { x: i, y: d },
      width: 360,
      height: 240,
      metadata: {
        composerContent: `严格遵循参考图的 3D 机位透视、人物动作与空间构图（${y}），渲染为电影级写实画面，自然光影与细腻材质。`
      }
    },
    {
      type: "connect_nodes",
      fromNodeId: o.id,
      toNodeId: t
    },
    {
      type: "select_nodes",
      ids: [t]
    }
  ]);
}
function te({ ctx: e }) {
  const n = e.node.metadata || {}, o = typeof n.content == "string" ? n.content : "", t = n.directorSummary, [i, d] = P(!1), [y, k] = P(!1), h = F(null), S = W(() => B(e), [e]), f = L(async () => {
    const a = e.getNode(e.node.id) || e.node, c = a.metadata || {}, p = c.directorSceneKey || `${ee}${a.id}`;
    let w = null;
    try {
      w = await e.storage.get(p) || c.directorScene || null;
    } catch {
      w = c.directorScene || null;
    }
    d(!0), h.current = V({
      title: a.title || "3D 导演台",
      sceneJson: w,
      upstreamImageUrl: B(e),
      locale: typeof document < "u" ? document.documentElement.lang || navigator.language : "zh-CN",
      onCaptured: (l) => {
        e.storage.set(p, l.sceneJson).catch(() => {
        });
        const m = ne(a.width, l.summary?.width, l.summary?.height);
        e.updateMetadata({
          content: l.dataUrl,
          naturalWidth: l.summary?.width || 1280,
          naturalHeight: l.summary?.height || 720,
          directorSceneKey: p,
          directorScene: void 0,
          directorSummary: l.summary,
          directorUpdatedAt: Date.now(),
          status: "success"
        }), Math.abs(m - a.height) >= 12 && e.updateNode({ height: m });
      },
      onSceneSaved: (l, m) => {
        e.storage.set(p, l).catch(() => {
        }), e.updateMetadata({
          directorSceneKey: p,
          directorScene: void 0,
          directorSummary: m,
          directorUpdatedAt: Date.now()
        });
      },
      onClose: () => {
        d(!1), h.current = null;
      }
    });
  }, [e]);
  q(() => {
    const a = e.on(j, (c) => {
      c === e.node.id && f();
    });
    return () => {
      a(), h.current?.();
    };
  }, [e, f]);
  const v = L(
    (a) => {
      a.stopPropagation(), !(!o || !e.saveAsset) && (e.saveAsset({
        kind: "image",
        title: `${e.node.title || "3D 导演台"}${t?.activeCamName ? ` · ${t.activeCamName}` : ""}`,
        url: o,
        tags: ["3D导演台", t?.aspect || "16:9"],
        source: "3d-director"
      }), k(!0), window.setTimeout(() => k(!1), 1800));
    },
    [e, o, t]
  ), E = L(
    (a) => {
      a.stopPropagation(), H(e, t);
    },
    [e, t]
  );
  return /* @__PURE__ */ r(
    "div",
    {
      className: `d3s-node${e.isSelected ? " is-selected" : ""}`,
      onDoubleClick: (a) => {
        a.stopPropagation(), f();
      },
      children: o ? /* @__PURE__ */ b("div", { className: "d3s-preview-wrap", children: [
        /* @__PURE__ */ r("img", { className: "d3s-preview-img", src: o, alt: e.node.title || "3D 导演台定格帧", draggable: !1 }),
        /* @__PURE__ */ b("div", { className: "d3s-badge-row", children: [
          /* @__PURE__ */ b("span", { className: "d3s-badge", children: [
            /* @__PURE__ */ r(J, { size: 12 }),
            /* @__PURE__ */ r("span", { children: t ? `${t.activeCamName} · ${t.fov}° · ${t.aspect}` : "3D 导演台" })
          ] }),
          t ? /* @__PURE__ */ b("span", { className: "d3s-badge", children: [
            t.characterCount,
            " 角色 · ",
            t.cameraCount,
            " 机位"
          ] }) : null
        ] }),
        /* @__PURE__ */ b("div", { className: "d3s-hover-bar", children: [
          /* @__PURE__ */ b("div", { className: "d3s-hover-actions", children: [
            /* @__PURE__ */ r(
              "button",
              {
                type: "button",
                className: "d3s-btn d3s-btn-primary",
                onClick: (a) => {
                  a.stopPropagation(), f();
                },
                children: i ? "编辑中…" : "继续编辑"
              }
            ),
            /* @__PURE__ */ r("button", { type: "button", className: "d3s-btn", onClick: E, children: "连线生图" })
          ] }),
          e.saveAsset ? /* @__PURE__ */ r("button", { type: "button", className: "d3s-btn", onClick: v, children: y ? "已入库" : "存资产" }) : null
        ] })
      ] }) : /* @__PURE__ */ b("div", { className: "d3s-empty", children: [
        /* @__PURE__ */ r("div", { className: "d3s-empty-icon", children: /* @__PURE__ */ r(J, { size: 20 }) }),
        /* @__PURE__ */ r("div", { className: "d3s-empty-title", children: "3D 导演台" }),
        /* @__PURE__ */ r("div", { className: "d3s-empty-sub", children: "全屏搭建 3D 场景、人偶 IK 摆姿与多机位构图，定格输出参考帧并直接连线下游生图/生视频。" }),
        /* @__PURE__ */ b("div", { className: "d3s-pills", children: [
          /* @__PURE__ */ r("span", { className: "d3s-pill", children: "人偶 IK 摆姿" }),
          /* @__PURE__ */ r("span", { className: "d3s-pill", children: "多机位 / 时间轴" }),
          /* @__PURE__ */ r("span", { className: "d3s-pill", children: "白模道具库" }),
          S ? /* @__PURE__ */ r("span", { className: "d3s-pill d3s-pill-accent", children: "已接入上游参考图" }) : null
        ] }),
        /* @__PURE__ */ r(
          "button",
          {
            type: "button",
            className: "d3s-cta",
            onClick: (a) => {
              a.stopPropagation(), f();
            },
            children: i ? "导演台已打开…" : "打开 3D 导演台"
          }
        )
      ] })
    }
  );
}
const oe = {
  id: "3d-director",
  name: "3D 导演台 (3DStudio)",
  version: "1.0.0",
  description: "基于开源 3DStudio 的三维分镜与人偶摆姿导演台：全屏 WebGL 编辑、机位定格输出、直接连线下游生图/生视频",
  css: X,
  nodes: [
    {
      type: Q,
      title: "3D 导演台",
      icon: "clapperboard",
      description: "三维人偶摆姿、多机位运镜与白模场景导演台，定格帧可直接连线下游生图/生视频",
      defaultSize: { width: 420, height: 260 },
      defaultMetadata: {
        status: "idle"
      },
      minimapColor: "#52525b",
      showInCreateMenu: !0,
      hasSourceHandle: !0,
      hidePanel: !0,
      keepAspectRatio: (e) => !!e.metadata?.content,
      resource: (e) => {
        const n = typeof e.metadata?.content == "string" ? e.metadata.content : "";
        return n ? { kind: "image", url: n } : null;
      },
      Content: te,
      onDoubleClick: (e) => (e.emit(j, e.node.id), !0),
      toolbar: (e) => {
        const n = e.node.metadata || {}, o = typeof n.content == "string" && n.content.length > 0, t = [
          {
            id: "open-studio",
            title: "打开全屏 3D 导演台编辑器",
            label: o ? "编辑场景" : "打开导演台",
            icon: "clapperboard",
            onClick: () => e.emit(j, e.node.id)
          }
        ];
        return o && (t.push({
          id: "spawn-image",
          title: "在右侧创建已连线的下游生图节点",
          label: "连线生图",
          icon: "sparkles",
          onClick: () => H(e, n.directorSummary)
        }), e.saveAsset && t.push({
          id: "save-asset",
          title: "将当前定格帧保存到个人资产库",
          label: "存入资产库",
          icon: "folder-plus",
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
  oe as default
};
