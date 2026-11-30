// 全屏 3D 导演台独立挂载控制器（挂载到 document.body，隔离无限画布缩放/快捷键与 WebGL 生命周期）

const CHANNEL = "intx-3d-director";
const STUDIO_ENTRY_URL = "/3d-director/index.html?embed=intx";

export type DirectorSceneSummary = {
    projectName: string;
    aspect: string;
    width: number;
    height: number;
    duration: number;
    currentTime: number;
    activeCamName: string;
    fov: number;
    cameraCount: number;
    characterCount: number;
    cutCount: number;
};

export type DirectorCapturePayload = {
    dataUrl: string;
    sceneJson: Record<string, unknown>;
    summary: DirectorSceneSummary;
};

export type DirectorModalOptions = {
    title: string;
    sceneJson?: Record<string, unknown> | null;
    upstreamImageUrl?: string;
    locale?: string;
    onCaptured: (payload: DirectorCapturePayload) => void;
    onSceneSaved: (sceneJson: Record<string, unknown>, summary: DirectorSceneSummary) => void;
    onClose?: () => void;
};

let activeCleanup: (() => void) | null = null;

function formatSummary(summary: DirectorSceneSummary): string {
    return `${summary.activeCamName} · ${summary.fov}° · ${summary.aspect} · ${summary.characterCount} 角色 / ${summary.cameraCount} 机位`;
}

export function openDirectorStudioModal(options: DirectorModalOptions): () => void {
    activeCleanup?.();

    const backdrop = document.createElement("div");
    backdrop.className = "d3s-modal-backdrop";
    backdrop.setAttribute("data-canvas-no-zoom", "true");

    const header = document.createElement("div");
    header.className = "d3s-modal-header";

    const left = document.createElement("div");
    left.className = "d3s-modal-left";
    const brand = document.createElement("span");
    brand.className = "d3s-modal-brand";
    brand.textContent = `🎬 3D 导演台 · ${options.title || "未命名场景"}`;
    const metaEl = document.createElement("span");
    metaEl.className = "d3s-modal-meta";
    metaEl.textContent = "正在启动 3D WebGL 引擎…";
    left.append(brand, metaEl);

    const center = document.createElement("div");
    center.className = "d3s-modal-center";

    const hideLinesLabel = document.createElement("label");
    hideLinesLabel.className = "d3s-modal-check";
    const hideLinesInput = document.createElement("input");
    hideLinesInput.type = "checkbox";
    hideLinesInput.checked = true;
    hideLinesLabel.append(hideLinesInput, document.createTextNode("隐藏白模线条"));

    const clayLabel = document.createElement("label");
    clayLabel.className = "d3s-modal-check";
    const clayInput = document.createElement("input");
    clayInput.type = "checkbox";
    clayInput.checked = false;
    clayLabel.append(clayInput, document.createTextNode("纯灰黏土人偶"));

    const resSelect = document.createElement("select");
    resSelect.className = "d3s-modal-select";
    resSelect.title = "定格输出长边分辨率";
    for (const [val, label] of [
        ["1280", "1280px (标准)"],
        ["1536", "1536px (高清)"],
        ["1920", "1920px (1080p)"],
    ]) {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = label;
        resSelect.appendChild(opt);
    }

    center.append(hideLinesLabel, clayLabel, resSelect);

    const right = document.createElement("div");
    right.className = "d3s-modal-right";

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "d3s-modal-btn";
    saveBtn.textContent = "仅保存场景";
    saveBtn.disabled = true;

    const captureBtn = document.createElement("button");
    captureBtn.type = "button";
    captureBtn.className = "d3s-modal-btn d3s-modal-btn-primary";
    captureBtn.textContent = "定格输出到画布";
    captureBtn.disabled = true;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "d3s-modal-btn";
    closeBtn.textContent = "保存并关闭";

    right.append(saveBtn, captureBtn, closeBtn);
    header.append(left, center, right);

    const body = document.createElement("div");
    body.className = "d3s-modal-body";

    const loadingEl = document.createElement("div");
    loadingEl.className = "d3s-modal-loading";
    loadingEl.textContent = "正在初始化 3D 导演台（人偶 IK · 机位 · 白模场景）…";

    const iframe = document.createElement("iframe");
    iframe.className = "d3s-modal-iframe";
    iframe.src = STUDIO_ENTRY_URL;
    iframe.setAttribute("allow", "fullscreen");

    body.append(loadingEl, iframe);
    backdrop.append(header, body);
    document.body.appendChild(backdrop);

    let ready = false;
    let closing = false;
    let closeTimer: number | null = null;

    const postToStudio = (type: string, payload: Record<string, unknown> = {}) => {
        iframe.contentWindow?.postMessage({ channel: CHANNEL, type, ...payload }, "*");
    };

    const cleanup = () => {
        if (closeTimer !== null) {
            window.clearTimeout(closeTimer);
            closeTimer = null;
        }
        window.removeEventListener("message", onMessage);
        window.removeEventListener("keydown", onKeyDown, true);
        backdrop.remove();
        if (activeCleanup === cleanup) activeCleanup = null;
        options.onClose?.();
    };

    const requestSaveAndClose = () => {
        if (closing) return;
        closing = true;
        if (!ready) {
            cleanup();
            return;
        }
        metaEl.textContent = "正在保存 3D 场景…";
        postToStudio("intx:save-scene", { requestId: "close" });
        closeTimer = window.setTimeout(() => cleanup(), 800);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            requestSaveAndClose();
        }
    };

    const onMessage = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow) return;
        const msg = event.data as Record<string, unknown> | null;
        if (!msg || msg.channel !== CHANNEL || typeof msg.type !== "string") return;

        if (msg.type === "intx:ready") {
            postToStudio("intx:init", {
                sceneJson: options.sceneJson || null,
                title: options.title || "3D 导演台",
                locale: options.locale || navigator.language || "zh-CN",
                upstreamImageUrl: options.upstreamImageUrl || "",
            });
            return;
        }

        if (msg.type === "intx:inited") {
            ready = true;
            loadingEl.remove();
            saveBtn.disabled = false;
            captureBtn.disabled = false;
            const summary = msg.summary as DirectorSceneSummary | undefined;
            if (summary) metaEl.textContent = formatSummary(summary);
            return;
        }

        if (msg.type === "intx:captured") {
            captureBtn.disabled = false;
            saveBtn.disabled = false;
            const dataUrl = typeof msg.dataUrl === "string" ? msg.dataUrl : "";
            const sceneJson = (msg.sceneJson || {}) as Record<string, unknown>;
            const summary = msg.summary as DirectorSceneSummary;
            if (summary) metaEl.textContent = `已定格 · ${formatSummary(summary)}`;
            if (dataUrl) {
                options.onCaptured({ dataUrl, sceneJson, summary });
            }
            if (msg.requestId === "header-capture") {
                cleanup();
            }
            return;
        }

        if (msg.type === "intx:scene-saved") {
            saveBtn.disabled = false;
            const sceneJson = (msg.sceneJson || {}) as Record<string, unknown>;
            const summary = msg.summary as DirectorSceneSummary;
            options.onSceneSaved(sceneJson, summary);
            if (summary) metaEl.textContent = `已保存 · ${formatSummary(summary)}`;
            if (closing || msg.requestId === "close") {
                cleanup();
            }
            return;
        }

        if (msg.type === "intx:error") {
            saveBtn.disabled = !ready;
            captureBtn.disabled = !ready;
            metaEl.textContent = `错误：${String(msg.message || "未知错误")}`;
            if (closing) cleanup();
        }
    };

    saveBtn.onclick = () => {
        if (!ready) return;
        saveBtn.disabled = true;
        metaEl.textContent = "正在保存场景…";
        postToStudio("intx:save-scene", { requestId: "header-save" });
    };

    captureBtn.onclick = () => {
        if (!ready) return;
        captureBtn.disabled = true;
        metaEl.textContent = "正在渲染纯净机位帧…";
        postToStudio("intx:capture", {
            requestId: "header-capture",
            options: {
                longSide: Number(resSelect.value) || 1280,
                hideLines: hideLinesInput.checked,
                charColor: clayInput.checked ? "gray" : "keep",
            },
        });
    };

    closeBtn.onclick = () => requestSaveAndClose();

    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKeyDown, true);

    activeCleanup = cleanup;
    return cleanup;
}
