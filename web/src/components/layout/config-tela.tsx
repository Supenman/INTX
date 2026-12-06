import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { Alert, Button } from "antd";

import { checkTela, type TelaCheck } from "@/services/api/tela";
import { useConfigStore } from "@/stores/use-config-store";

export function ConfigTela() {
    const models = useConfigStore((state) => state.config.telaModelsDir);
    const configure = useConfigStore((state) => state.configureTela);
    const [check, setCheck] = useState<TelaCheck>();
    const [busy, setBusy] = useState(false);

    const inspect = async (select: boolean) => {
        setBusy(true);
        try {
            const directory = select ? await open({ directory: true, defaultPath: models }) : models;
            if (!directory) return;
            const state = await checkTela(directory);
            setCheck(state);
            configure(directory, state.ready);
        } catch (error) {
            setCheck({ ready: false, gpu: null, problems: [String(error)] });
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="mt-5 min-w-0 space-y-3 rounded-lg border border-border p-4">
            <h2 className="text-sm font-medium">本地 Tela</h2>
            <p className="text-sm text-muted-foreground">使用已有的 ComfyUI 模型在本机生成 H3 首尾帧视频。</p>
            {models && <p className="break-all text-sm text-muted-foreground">{models}</p>}
            <div className="flex flex-wrap gap-2">
                <Button disabled={busy} onClick={() => void inspect(true)}>使用已有 ComfyUI 模型</Button>
                {models && <Button loading={busy} onClick={() => void inspect(false)}>检查环境</Button>}
            </div>
            {check && (check.ready
                ? <Alert type="success" message={`本地 H3 · Tela 已就绪${check.gpu ? `（${check.gpu}）` : ""}`} />
                : <Alert type="warning" message="本地 H3 · Tela 尚未就绪" description={
                    <ul className="list-disc break-all pl-5">{check.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
                } />)}
        </section>
    );
}
