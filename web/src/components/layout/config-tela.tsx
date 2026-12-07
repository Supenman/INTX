import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Alert, Button, Select, theme } from "antd";
import { CheckCircle2, ChevronDown, CircleAlert, Film, FolderOpen, RefreshCw, SlidersHorizontal } from "lucide-react";

import { checkTela, type TelaCheck, type TelaFileRole, type TelaOptions } from "@/services/api/tela";
import { ConfigTelaProfiles } from "./config-tela-profiles";
import { useConfigStore } from "@/stores/use-config-store";

const modelRoles: { key: TelaFileRole | "referenceCheckpoint"; label: string; hint: string }[] = [
    { key: "checkpoint", label: "FL2VA 主模型", hint: "H3 首尾帧主权重，支持此版本 Tela 的 INT8 ConvRot 或 Sfumato INT4。" },
    { key: "referenceCheckpoint", label: "Ref2VA 主模型", hint: "H3 多参考主权重，可使用参考图片、视频和音频。" },
    { key: "textEncoder", label: "文本编码器", hint: "H3 专用 Qwen3-VL 32B INT8 ConvRot。" },
    { key: "videoVae", label: "视频 VAE", hint: "选择同时包含视频编码器和解码器的 H3 Video VAE。" },
    { key: "audioVae", label: "音频 VAE", hint: "选择 H3 Audio VAE（FP32）。" },
];
type PathKey = TelaFileRole | "referenceCheckpoint" | "ffmpegDir" | "cacheDir";

export function ConfigTela() {
    const { token } = theme.useToken();
    const models = useConfigStore((state) => state.config.telaModelsDir);
    const options = useConfigStore((state) => state.config.telaOptions);
    const configure = useConfigStore((state) => state.configureTela);
    const [check, setCheck] = useState<TelaCheck>();
    const [referenceCheck, setReferenceCheck] = useState<TelaCheck>();
    const [busy, setBusy] = useState(false);

    async function inspect(directory: string, next: TelaOptions, active = () => true) {
        const probe = (mode: TelaOptions["mode"]) => checkTela(directory, { ...next, mode }).catch((error: unknown): TelaCheck => ({
            ready: false, gpu: null, problems: [String(error)], files: [],
        }));
        const [frames, reference] = await Promise.all([probe("frames"), probe("reference")]);
        if (!active()) return;
        setCheck(frames);
        setReferenceCheck(reference);
        configure(directory, { frames: frames.ready, reference: reference.ready }, next);
    }

    useEffect(() => {
        if (!models) return;
        let active = true;
        setBusy(true);
        void inspect(models, options ?? {}, () => active).finally(() => { if (active) setBusy(false); });
        return () => { active = false; };
        // Path changes initiated here already call inspect with the new configuration.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        try {
            await action();
        } catch (error) {
            setCheck({ ready: false, gpu: null, problems: [String(error)], files: [] });
        } finally {
            setBusy(false);
        }
    };

    const setPath = (key: PathKey, path?: string) => {
        if (!models) return Promise.resolve();
        return inspect(models, { ...options, [key]: path, ...(key === "checkpoint" ? { quantization: undefined } : {}) });
    };

    const reports = [check, referenceCheck];
    const problems = [...new Set(reports.flatMap((report) => report?.problems ?? []))];
    const media = check?.media ?? referenceCheck?.media;
    const mediaLabel = media?.source === "bundled" ? "Tela 内置"
        : media?.source === "custom" || options?.ffmpegDir ? "自定义目录"
        : media?.source === "system" ? "系统 PATH" : "优先使用内置工具";

    return (
        <div className="min-w-0 space-y-4 pt-1">
            <section className="space-y-4 rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 sm:p-5" aria-labelledby="tela-setup-title">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-sunken)] text-foreground">
                            <Film className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                            <h2 id="tela-setup-title" className="text-base font-semibold">本地视频生成</h2>
                            <p className="mt-1 text-sm text-muted-foreground">复用 ComfyUI 的 H3 权重，在本机 NVIDIA 显卡上生成视频。</p>
                        </div>
                    </div>
                    {models && <Button loading={busy} icon={<RefreshCw className="size-4" />} onClick={() => void run(() => inspect(models, options ?? {}))}>检查环境</Button>}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-[var(--surface-sunken)] px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">ComfyUI 模型目录</div>
                        <p className="mt-1 break-all text-xs text-muted-foreground">{models ?? "选择现有的 models 文件夹"}</p>
                    </div>
                    <Button type={models ? "default" : "primary"} icon={<FolderOpen className="size-4" />} disabled={busy} onClick={() => void run(async () => {
                        const directory = await open({ directory: true, defaultPath: models });
                        if (directory) await inspect(directory, options ?? {});
                    })}>{models ? "更换目录" : "选择模型目录"}</Button>
                </div>

                {models && (
                    <div className="grid gap-2 md:grid-cols-3" aria-live="polite">
                        <div className="min-w-0 rounded-lg border border-border/60 px-3 py-2.5">
                            <div className="text-xs text-muted-foreground">NVIDIA 显卡</div>
                            <div className="mt-1 break-words text-sm font-medium">{check?.gpu ?? referenceCheck?.gpu ?? (busy ? "检查中" : "未识别")}</div>
                            <div className="mt-1 text-xs text-muted-foreground">媒体工具 · {mediaLabel}</div>
                        </div>
                        {[
                            { label: "FL2VA", detail: "文生视频 / 单首帧 / 首尾帧", report: check },
                            { label: "Ref2VA", detail: "图片、视频和音频参考", report: referenceCheck },
                        ].map(({ label, detail, report }) => (
                            <div key={label} className="min-w-0 rounded-lg border border-border/60 px-3 py-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                    <span className="text-sm font-medium">{label}</span>
                                    {report && <span className="inline-flex items-center gap-1 text-xs" style={{ color: report.ready ? token.colorSuccessText : token.colorWarningText }}>
                                        {report.ready ? <CheckCircle2 className="size-3.5" aria-hidden /> : <CircleAlert className="size-3.5" aria-hidden />}
                                        {report.ready ? "已就绪" : "待配置"}
                                    </span>}
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
                            </div>
                        ))}
                    </div>
                )}
                {problems.length > 0 && <Alert type="warning" showIcon message="环境检查发现问题" description={
                    <ul className="space-y-1">{problems.map((problem) => <li key={problem} className="break-all">{problem}</li>)}</ul>
                } />}
            </section>

            {models && <>
                <section className="rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 sm:p-5" aria-labelledby="tela-weights-title">
                    <h2 id="tela-weights-title" className="text-base font-semibold">模型权重</h2>
                    <p className="mt-1 text-sm text-muted-foreground">按目录自动查找。文件改名或存放在其他位置时，可手动选择。</p>
                    <div className="mt-4 grid gap-3 md:grid-cols-2">
                        {modelRoles.map(({ key, label, hint }) => {
                            const file = key === "referenceCheckpoint"
                                ? referenceCheck?.files.find((item) => item.role === "checkpoint")
                                : check?.files.find((item) => item.role === key);
                            const encoder = key === "videoVae" ? check?.files.find((item) => item.role === "videoVaeEncoder") : undefined;
                            return (
                                <div className="flex min-w-0 flex-col rounded-lg border border-border/60 bg-[var(--surface-sunken)] p-3" key={key}>
                                    <div className="flex flex-wrap items-baseline justify-between gap-1">
                                        <h3 className="text-sm font-medium">{label}</h3>
                                        {file && <span className="text-xs text-muted-foreground" style={file.problem || encoder?.problem ? { color: token.colorWarningText } : undefined}>
                                            {file.problem ?? encoder?.problem ?? "已找到"}
                                        </span>}
                                    </div>
                                    <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
                                    {file && <p className="mt-2 break-all font-mono text-xs text-muted-foreground">{file.path}</p>}
                                    {encoder && (encoder.path !== file?.path || encoder.problem) && <p className="mt-1 break-all font-mono text-xs text-muted-foreground">编码器 · {encoder.path}</p>}
                                    <div className="mt-auto flex flex-wrap gap-2 pt-3">
                                        <Button size="small" disabled={busy} aria-label={`选择${label}`} onClick={() => void run(async () => {
                                            const path = await open({ defaultPath: options?.[key] ?? file?.path, filters: [{ name: "Safetensors", extensions: ["safetensors"] }] });
                                            if (path) await setPath(key, path);
                                        })}>选择文件</Button>
                                        {options?.[key] && <Button size="small" type="text" disabled={busy} onClick={() => void run(() => setPath(key))}>恢复自动</Button>}
                                        {key === "checkpoint" && options?.checkpoint && (
                                            <Select size="small" aria-label="主模型量化" disabled={busy}
                                                value={options.quantization ?? "auto"}
                                                options={[
                                                    { value: "auto", label: "自动识别量化" },
                                                    { value: "int8", label: "INT8 ConvRot" },
                                                    { value: "int4", label: "Sfumato INT4" },
                                                ]}
                                                onChange={(value: "auto" | "int8" | "int4") => void run(() => inspect(models, {
                                                    ...options, quantization: value === "auto" ? undefined : value,
                                                }))} />
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </section>
                <ConfigTelaProfiles />
                <details className="group rounded-xl border border-border/70 bg-[var(--surface-card)]">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-medium sm:px-5 [&::-webkit-details-marker]:hidden">
                        <SlidersHorizontal className="size-4 text-muted-foreground" aria-hidden />
                        高级设置
                        <ChevronDown className="ml-auto size-4 text-muted-foreground group-open:rotate-180" aria-hidden />
                    </summary>
                    <div className="divide-y divide-border/60 border-t border-border/60 px-4 sm:px-5">
                        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium">FFmpeg 与 ffprobe · {mediaLabel}</p>
                                <p className="mt-1 break-all text-xs text-muted-foreground">{options?.ffmpegDir ?? media?.directory ?? "Windows 安装包随 Tela 提供媒体工具。"}</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button size="small" disabled={busy} onClick={() => void run(async () => {
                                    const path = await open({ directory: true, defaultPath: options?.ffmpegDir });
                                    if (path) await setPath("ffmpegDir", path);
                                })}>选择工具目录</Button>
                                {options?.ffmpegDir && <Button size="small" type="text" disabled={busy} onClick={() => void run(() => setPath("ffmpegDir"))}>恢复默认工具</Button>}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3 py-3">
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium">Tela 缓存目录</p>
                                <p className="mt-1 break-all text-xs text-muted-foreground">{options?.cacheDir ?? "使用 Tela 默认缓存目录"}</p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <Button size="small" disabled={busy} onClick={() => void run(async () => {
                                    const path = await open({ directory: true, defaultPath: options?.cacheDir });
                                    if (path) await setPath("cacheDir", path);
                                })}>选择缓存目录</Button>
                                {options?.cacheDir && <Button size="small" type="text" disabled={busy} onClick={() => void run(() => setPath("cacheDir"))}>使用默认目录</Button>}
                            </div>
                        </div>
                    </div>
                </details>
            </>}
        </div>
    );
}
