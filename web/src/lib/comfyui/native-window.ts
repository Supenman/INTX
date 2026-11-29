import { isDesktopApp } from "@/lib/runtime/capabilities";
import { normalizeComfyBaseUrl } from "@/services/api/comfyui-direct";
import { useComfySyncStore } from "@/stores/use-comfy-sync-store";

/** 打开独立原生 ComfyUI 桌面子窗口（浏览器模式回退新标签页），并自动激活双向同步监听。 */
export async function openNativeComfyWindow(baseUrl?: string, title = "ComfyUI Native"): Promise<void> {
    const url = normalizeComfyBaseUrl(baseUrl);
    useComfySyncStore.getState().setSyncActive(true);
    if (isDesktopApp()) {
        const { invoke } = await import("@tauri-apps/api/core");
        await invoke("open_comfy_window", { url, title });
        return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
}
