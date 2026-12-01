import React from "react";
import { createRoot } from "react-dom/client";
import "antd/dist/reset.css";
import "streamdown/styles.css";
import "./styles/globals.css";
import { RouterProvider } from "react-router-dom";

import { AppErrorBoundary } from "@/components/layout/app-error-boundary";
import { AppProviders } from "@/components/layout/app-providers";
import { installBuiltinTools } from "@/domain";
import "@/i18n";
import { initAnalytics } from "@/lib/analytics";
import { hydrateChannelSecrets, syncChannelSecrets } from "@/lib/channel-secrets";
import { useConfigStore } from "@/stores/use-config-store";
import { router } from "@/router";

initAnalytics();
// 同步安装：解析成空的注册表会让首帧工具栏消失，必须赶在 render 之前。
installBuiltinTools();
void hydrateChannelSecrets();
useConfigStore.subscribe((state, prev) => {
    if (state.config.channels !== prev.config.channels) {
        void syncChannelSecrets(state.config.channels);
    }
});

// 桌面端禁用 WebView 默认浏览器右键菜单（返回/刷新/另存为/打印/共享/截图），
// 仅在可编辑输入框或已选中文字时保留系统复制粘贴菜单。
const EDITABLE_INPUT_TYPES = new Set(["", "text", "search", "url", "tel", "email", "password", "number"]);
document.addEventListener("contextmenu", (event) => {
    if (event.defaultPrevented) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target) {
        const editable = target.closest('textarea, input, [contenteditable="true"], .cm-content');
        if (editable instanceof HTMLTextAreaElement) return;
        if (editable instanceof HTMLInputElement && EDITABLE_INPUT_TYPES.has((editable.type || "").toLowerCase())) return;
        if (editable && !(editable instanceof HTMLInputElement)) return;
    }
    if (window.getSelection()?.toString().trim()) return;
    event.preventDefault();
});

document.body.style.fontFamily = '"SF Pro Display","SF Pro Text","PingFang SC","Microsoft YaHei","Helvetica Neue",sans-serif';

createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
        <AppErrorBoundary>
            <AppProviders>
                <RouterProvider router={router} />
            </AppProviders>
        </AppErrorBoundary>
    </React.StrictMode>,
);
