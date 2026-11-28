import { useMemo, useState } from "react";
import { App, Button, Input, Modal, Switch } from "antd";
import { Copy, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { ProtocolPluginManifest } from "@/domain/provider/protocol-manifest";
import { buildProtocolHttpRequest } from "@/services/api/protocol-executor";

type ProtocolDryRunModalProps = {
    manifest: ProtocolPluginManifest | null;
    onClose: () => void;
};

function maskHeaderValue(key: string, value: string): string {
    if (/authorization|api-key|x-key|token/i.test(key)) {
        return value.replace(/(Bearer\s+|Token\s+)?(\S{4})\S*/i, "$1$2••••••••");
    }
    return value;
}

export function ProtocolDryRunModal({ manifest, onClose }: ProtocolDryRunModalProps) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const [prompt, setPrompt] = useState("Cinematic neon rain on a futuristic Tokyo street, 35mm film grain");
    const [modelOverride, setModelOverride] = useState("");
    const [includeRefImage, setIncludeRefImage] = useState(false);

    const preview = useMemo(() => {
        if (!manifest) return null;
        const model = modelOverride.trim() || manifest.defaultModels?.[0]?.name || "demo-model";
        const images = includeRefImage ? ["data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"] : [];
        const context = {
            model,
            videoEndpoint: images.length ? "image2video" : "text2video",
            viduEndpoint: images.length ? "img2video" : "text2video",
            request: {
                model,
                prompt,
                systemPrompt: "You are a helpful creative director.",
                images,
                messages: [
                    { role: "system", content: "You are a helpful creative director." },
                    { role: "user", content: prompt },
                ],
                params: { size: "1024x1024", ratio: "16:9", count: 1, seconds: "5", voice: "alloy", format: "mp3", speed: "1" },
            },
        };
        const req = buildProtocolHttpRequest(
            manifest,
            manifest.create,
            { baseUrl: manifest.defaultBaseUrl, apiKey: "sk-demo-1234567890" },
            context,
        );
        const maskedHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(req.headers ?? {})) {
            maskedHeaders[k] = maskHeaderValue(k, v);
        }
        let prettyBody = "";
        if (typeof req.body === "string") {
            try {
                prettyBody = JSON.stringify(JSON.parse(req.body), null, 2);
            } catch {
                prettyBody = req.body;
            }
        }
        const curlParts = [
            `curl -X ${req.method} "${req.url}"`,
            ...Object.entries(maskedHeaders).map(([k, v]) => `  -H "${k}: ${v}"`),
            ...(prettyBody ? [`  -d '${prettyBody.replace(/'/g, "'\\''")}'`] : []),
        ];
        return { method: req.method, url: req.url, maskedHeaders, prettyBody, curl: curlParts.join(" \\\n") };
    }, [includeRefImage, manifest, modelOverride, prompt]);

    const copyCurl = async () => {
        if (!preview) return;
        try {
            await navigator.clipboard.writeText(preview.curl);
            message.success(t("pluginsCenter.dryRun.copiedCurl"));
        } catch {
            message.error(t("common.copyFailed"));
        }
    };

    return (
        <Modal
            title={
                <span className="inline-flex items-center gap-2">
                    <Terminal aria-hidden className="size-4" />
                    <span>{manifest ? t("pluginsCenter.dryRun.title", { name: manifest.name }) : ""}</span>
                </span>
            }
            open={Boolean(manifest)}
            onCancel={onClose}
            footer={
                <div className="flex items-center justify-between gap-2">
                    <span className="typ-caption text-muted-foreground">{t("pluginsCenter.dryRun.noNetworkHint")}</span>
                    <div className="flex gap-2">
                        <Button icon={<Copy className="size-3.5" />} onClick={() => void copyCurl()}>
                            {t("pluginsCenter.dryRun.copyCurl")}
                        </Button>
                        <Button type="primary" onClick={onClose}>{t("quickGuide.gotIt")}</Button>
                    </div>
                </div>
            }
            width={640}
            centered
            destroyOnHidden
        >
            {manifest && preview ? (
                <div className="space-y-3.5 pt-1">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label className="mb-1 block text-xs font-medium text-foreground">{t("pluginsCenter.dryRun.model")}</label>
                            <Input
                                size="small"
                                value={modelOverride}
                                onChange={(e) => setModelOverride(e.target.value)}
                                placeholder={manifest.defaultModels?.[0]?.name || "demo-model"}
                            />
                        </div>
                        <div className="flex items-end justify-between rounded-lg border border-border/70 bg-[var(--surface-sunken)] px-3 py-1.5">
                            <span className="text-xs text-muted-foreground">{t("pluginsCenter.dryRun.withRefImage")}</span>
                            <Switch size="small" checked={includeRefImage} onChange={setIncludeRefImage} />
                        </div>
                    </div>
                    <div>
                        <label className="mb-1 block text-xs font-medium text-foreground">{t("pluginsCenter.dryRun.prompt")}</label>
                        <Input size="small" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                    </div>
                    <div className="rounded-xl border border-border/70 bg-[var(--surface-sunken)] p-3 font-mono text-xs">
                        <div className="flex items-center gap-2 break-all text-foreground">
                            <span className="shrink-0 rounded bg-[var(--surface-card)] px-1.5 py-0.5 font-semibold">{preview.method}</span>
                            <span>{preview.url}</span>
                        </div>
                        <div className="mt-2.5 border-t border-border/50 pt-2 text-muted-foreground">
                            {Object.entries(preview.maskedHeaders).map(([k, v]) => (
                                <div key={k} className="truncate">{k}: {v}</div>
                            ))}
                        </div>
                        {preview.prettyBody ? (
                            <pre className="mt-2.5 max-h-56 overflow-auto border-t border-border/50 pt-2 text-foreground">{preview.prettyBody}</pre>
                        ) : null}
                    </div>
                    {manifest.poll ? (
                        <div className="typ-caption rounded-lg border border-border/70 bg-[var(--surface-card)] px-3 py-2 text-muted-foreground">
                            {t("pluginsCenter.dryRun.pollSummary", {
                                method: manifest.poll.method || "GET",
                                path: manifest.poll.path,
                                status: Array.isArray(manifest.poll.statusPath) ? manifest.poll.statusPath.join(" / ") : manifest.poll.statusPath,
                            })}
                        </div>
                    ) : null}
                </div>
            ) : null}
        </Modal>
    );
}
