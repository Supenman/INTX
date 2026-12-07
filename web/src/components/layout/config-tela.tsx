import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Alert, Button, Select } from "antd";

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

    return (
        <section className="mt-5 min-w-0 space-y-3 rounded-lg border border-border p-4">
            <h2 className="text-sm font-medium">本地 Tela</h2>
            <p className="text-sm text-muted-foreground">画布模型列表提供文生视频、单首帧、首尾帧和多参考。前三种共用 FL2VA 权重，多参考使用 Ref2VA 权重。文件改名或放在其他目录时，可以逐项选择。</p>
            {models && <p className="break-all text-sm text-muted-foreground">{models}</p>}
            <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void run(async () => {
                    const directory = await open({ directory: true, defaultPath: models });
                    if (directory) await inspect(directory, options ?? {});
                })}>选择 ComfyUI 模型目录</Button>
                {models && <Button loading={busy} onClick={() => void run(() => inspect(models, options ?? {}))}>检查环境</Button>}
            </div>
            {check && (
                <Alert
                    type={check.ready && referenceCheck?.ready ? "success" : "warning"}
                    message={`FL2VA ${check.ready ? "已就绪" : "待配置"} · Ref2VA ${referenceCheck?.ready ? "已就绪" : "待配置"}`}
                    description={<div className="space-y-1">
                        {check.gpu && <p>显卡 {check.gpu}</p>}
                        {[...new Set([...check.problems, ...(referenceCheck?.problems ?? [])])].map((problem) => <p key={problem} className="break-all">{problem}</p>)}
                        {(!check.ready || !referenceCheck?.ready) && check.problems.length === 0 && !referenceCheck?.problems.length && <p>请处理下方标记的模型组件。</p>}
                    </div>}
                />
            )}
            {models && <div className="space-y-3">
                {modelRoles.map(({ key, label, hint }) => {
                    const file = key === "referenceCheckpoint"
                        ? referenceCheck?.files.find((item) => item.role === "checkpoint")
                        : check?.files.find((item) => item.role === key);
                    const encoder = key === "videoVae" ? check?.files.find((item) => item.role === "videoVaeEncoder") : undefined;
                    return (
                        <div className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-3" key={key}>
                            <div className="min-w-0 flex-1 space-y-1 text-sm">
                                <p className="font-medium">{label}</p>
                                <p className="text-muted-foreground">{hint}</p>
                                {file && <p className="break-all text-muted-foreground">{file.problem ?? "已找到，生成时由 Tela 验证兼容性"} · {file.path}</p>}
                                {encoder && (encoder.path !== file?.path || encoder.problem) && <p className="break-all text-muted-foreground">编码器 · {encoder.problem ?? "已找到"} · {encoder.path}</p>}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {key === "checkpoint" && options?.checkpoint && (
                                    <Select
                                        aria-label="主模型量化"
                                        disabled={busy}
                                        value={options.quantization ?? "auto"}
                                        options={[
                                            { value: "auto", label: "自动识别量化" },
                                            { value: "int8", label: "INT8 ConvRot" },
                                            { value: "int4", label: "Sfumato INT4" },
                                        ]}
                                        onChange={(value: "auto" | "int8" | "int4") => void run(() => inspect(models, {
                                            ...options, quantization: value === "auto" ? undefined : value,
                                        }))}
                                    />
                                )}
                                <Button disabled={busy} aria-label={`选择${label}`} onClick={() => void run(async () => {
                                    const path = await open({ defaultPath: options?.[key] ?? file?.path, filters: [{ name: "Safetensors", extensions: ["safetensors"] }] });
                                    if (path) await setPath(key, path);
                                })}>选择文件</Button>
                                {options?.[key] && <Button disabled={busy} onClick={() => void run(() => setPath(key))}>恢复自动查找</Button>}
                            </div>
                        </div>
                    );
                })}
                <div className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-3">
                    <div className="min-w-0 flex-1 space-y-1 text-sm">
                        <p className="font-medium">FFmpeg 工具</p>
                        <p className="break-all text-muted-foreground">{options?.ffmpegDir ?? "从系统 PATH 查找 ffmpeg.exe 和 ffprobe.exe。"}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button disabled={busy} onClick={() => void run(async () => {
                            const path = await open({ directory: true, defaultPath: options?.ffmpegDir });
                            if (path) await setPath("ffmpegDir", path);
                        })}>选择 FFmpeg 工具目录</Button>
                        {options?.ffmpegDir && <Button disabled={busy} onClick={() => void run(() => setPath("ffmpegDir"))}>使用系统 PATH</Button>}
                    </div>
                </div>
                <div className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-3">
                    <div className="min-w-0 flex-1 space-y-1 text-sm">
                        <p className="font-medium">Tela 缓存目录</p>
                        <p className="break-all text-muted-foreground">{options?.cacheDir ?? "使用 Tela 默认缓存目录。"}</p>
                    </div>
                    <Button disabled={busy} onClick={() => void run(async () => {
                        const path = await open({ directory: true, defaultPath: options?.cacheDir });
                        if (path) await setPath("cacheDir", path);
                    })}>选择缓存目录</Button>
                    {options?.cacheDir && <Button disabled={busy} onClick={() => void run(() => setPath("cacheDir"))}>使用默认目录</Button>}
                </div>
            </div>}
            {models && <ConfigTelaProfiles />}
        </section>
    );
}
