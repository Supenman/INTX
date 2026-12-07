import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { readFile } from "@tauri-apps/plugin-fs";
import { Alert, Button, Input, Select } from "antd";
import { nanoid } from "nanoid";

import { useSaveFile } from "@/hooks/use-save-file";
import { checkTela, type TelaCheck, type TelaProfile } from "@/services/api/tela";
import { useConfigStore } from "@/stores/use-config-store";

type Draft = Omit<TelaProfile, "ready">;
const emptyDraft: Draft = { id: "", name: "", mode: "frames", preset: "" };
const modes = [
    { value: "frames", label: "FL2VA · 文生视频／首尾帧" },
    { value: "reference", label: "Ref2VA · 图片、视频和音频参考" },
];

export function ConfigTelaProfiles() {
    const config = useConfigStore((state) => state.config);
    const saveProfiles = useConfigStore((state) => state.saveTelaProfiles);
    const saveFile = useSaveFile();
    const profiles = config.telaProfiles ?? [];
    const [draft, setDraft] = useState<Draft>(emptyDraft);
    const [report, setReport] = useState<TelaCheck>();
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    function edit(update: Partial<Draft>) {
        setDraft((current) => ({ ...current, ...update }));
        setReport(undefined);
        setError("");
    }

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError("");
        try {
            await action();
        } catch (reason) {
            setError(String(reason));
        } finally {
            setBusy(false);
        }
    }

    async function inspect(save: boolean) {
        if (!config.telaModelsDir) return;
        if (save && !draft.name.trim()) throw new Error("请填写预设名称");
        const result = await checkTela(config.telaModelsDir, {
            ...config.telaOptions, mode: draft.mode, preset: draft.preset,
        });
        setReport(result);
        if (save) {
            const next = { ...draft, id: draft.id || `preset-${nanoid()}`, name: draft.name.trim(), ready: result.ready };
            saveProfiles(draft.id ? profiles.map((profile) => profile.id === next.id ? next : profile) : [...profiles, next]);
            setDraft(next);
        }
    }

    return (
        <section className="min-w-0 space-y-3 rounded-xl border border-border/70 bg-[var(--surface-card)] p-4 sm:p-5" aria-labelledby="tela-preset-title">
            <div>
                <h2 id="tela-preset-title" className="text-base font-semibold">生成预设</h2>
                <p className="mt-1 text-sm text-muted-foreground">保存采样器、步数、LoRA 等设置，在画布的模型菜单中复用。参数按 Tela 原生格式每行填写一项。</p>
            </div>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <Select aria-label="编辑 Tela 预设" disabled={busy} value={draft.id} options={[
                    { value: "", label: "新建预设" },
                    ...profiles.map(({ id, name, ready }) => ({ value: id, label: ready ? name : `${name}（未就绪）` })),
                ]} onChange={(id: string) => {
                    edit(profiles.find((profile) => profile.id === id) ?? emptyDraft);
                }} />
                <Select aria-label="Tela 生成模式" disabled={busy} value={draft.mode} options={modes} onChange={(mode: Draft["mode"]) => edit({ mode })} />
            </div>
            <Input aria-label="Tela 预设名称" placeholder="预设名称" disabled={busy} value={draft.name} onChange={(event) => edit({ name: event.target.value })} />
            <Input.TextArea aria-label="Tela 原生参数" className="font-mono" autoSize={{ minRows: 5, maxRows: 14 }}
                disabled={busy} value={draft.preset} onChange={(event) => edit({ preset: event.target.value })}
                placeholder={"sampler=euler\nseed=42\nvram-budget=auto"} />
            <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void run(async () => {
                    const path = await open({ filters: [{ name: "Tela 预设", extensions: ["txt", "conf"] }] });
                    if (path) edit({ preset: new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)) });
                })}>导入 Tela 预设</Button>
                <Button disabled={busy || !draft.preset} onClick={() => {
                    const name = draft.name.trim().replace(/[<>:"/\\|?*]/g, "-") || "tela-preset";
                    void saveFile(draft.preset, `${name}.txt`);
                }}>导出预设</Button>
                <Button disabled={busy} onClick={() => void run(() => inspect(false))}>检查预设</Button>
                <Button type="primary" disabled={busy || !draft.name.trim()} onClick={() => void run(() => inspect(true))}>保存预设</Button>
            </div>
            {error && <Alert type="error" message={error} />}
            {report && <div className="space-y-2 break-all text-sm">
                <p>{report.ready ? "模型与环境检查通过，渲染参数由 Tela 在生成时验证。" : "预设尚未就绪，请检查以下项目。"}</p>
                {report.problems.map((problem) => <p key={problem}>{problem}</p>)}
                <ul className="space-y-1 text-muted-foreground">
                    {report.files.map((file) => <li key={file.role}>{({ checkpoint: "主模型", textEncoder: "文本编码器", videoVae: "视频 VAE 解码器", videoVaeEncoder: "视频 VAE 编码器", audioVae: "音频 VAE" })[file.role]} · {file.problem ? `${file.problem} · ` : ""}{file.path}</li>)}
                </ul>
                {report.arguments && report.arguments.length > 0 && <details>
                    <summary className="cursor-pointer">将传给 Tela 的预设参数</summary>
                    <pre className="whitespace-pre-wrap break-all">{report.arguments.join("\n")}</pre>
                </details>}
            </div>}
        </section>
    );
}
