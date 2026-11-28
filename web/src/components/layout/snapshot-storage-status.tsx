import { App, Button } from "antd";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useShallow } from "zustand/react/shallow";
import { useStore } from "zustand";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";
import { useAssetStore } from "@/stores/use-asset-store";

/** 只订阅三类元数据的共同状态字段，项目/素材 store 的结构差异不进入组件。 */
const selectStatus = (state: { hydrated: boolean; loadError: string | null; persistence: { dirty: boolean; saving: boolean; error: { message: string } | null; loadState: string } }) => ({
    hydrated: state.hydrated, loadError: state.loadError, dirty: state.persistence.dirty, saving: state.persistence.saving, error: state.persistence.error, loadState: state.persistence.loadState,
});

/** 订阅实际存储状态；重试只操作本地保存，不调用厂商。 */
export function SnapshotStorageStatus({ kind, compact = false }: { kind: "projects" | "assets"; compact?: boolean }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const canvas = useStore(useCanvasStore, useShallow(selectStatus));
    const assets = useStore(useAssetStore, useShallow(selectStatus));
    const status = kind === "projects" ? canvas : assets;
    const editorDirty = useCanvasStore((state) => kind === "projects" && state.editorDirty);
    const error = status.loadError || status.error?.message;
    const retry = async () => {
        const store = kind === "projects" ? useCanvasStore : useAssetStore;
        try {
            const state = store.getState();
            await (status.hydrated ? state.retrySave() : state.load());
        } catch (failure) { message.error(failure instanceof Error ? failure.message : t("storage.failed")); }
    };
    // 状态点由组件自己带：同一个组件在画布顶栏、项目列表、资产页共 6 处复用，
    // 之前各地各写各的外壳，列表页那处就成了「一行裸文字」。颜色语义固定为
    // 绿=已落盘 / 黄=进行中或有未保存改动 / 红=失败。
    const isPending = !status.hydrated || status.saving || status.dirty || editorDirty || status.loadState === "loading";
    const statusLabel = error || t(!status.hydrated ? "storage.loading" : status.saving ? "storage.saving" : status.dirty || editorDirty ? "storage.unsaved" : "storage.saved");
    if (compact) {
        return (
            <div role="status" className="flex items-center gap-1.5 text-xs" title={statusLabel}>
                {error ? (
                    <button
                        type="button"
                        onClick={() => void retry()}
                        aria-label={statusLabel}
                        className="grid size-6 cursor-pointer place-items-center rounded-full text-destructive transition hover:bg-destructive/15"
                    >
                        <AlertCircle className="size-3.5" />
                    </button>
                ) : isPending ? (
                    <span className="grid size-6 place-items-center text-[var(--status-warning)]" aria-label={statusLabel}>
                        <Loader2 className="size-3.5 animate-spin" />
                    </span>
                ) : (
                    <span className="grid size-6 place-items-center text-muted-foreground/80" aria-label={statusLabel}>
                        <CheckCircle2 className="size-3.5" />
                    </span>
                )}
            </div>
        );
    }
    const tone = error ? "bg-red-500" : isPending ? "bg-amber-500" : "bg-emerald-500";
    return (
        <div role="status" className="flex min-w-0 items-center gap-2 text-xs" title={error || undefined}>
            <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${tone}`} />
            <span className="truncate">{error || t(!status.hydrated ? "storage.loading" : status.saving ? "storage.saving" : status.dirty || editorDirty ? "storage.unsaved" : "storage.saved")}</span>
            {error ? <Button type="text" size="small" disabled={status.saving || status.loadState === "loading"} onClick={() => void retry()}>{t(status.hydrated ? "storage.retrySave" : "storage.reload")}</Button> : null}
        </div>
    );
}
