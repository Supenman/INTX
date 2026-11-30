import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { App } from "antd";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { useTranslation } from "react-i18next";
import { APP_VERSION } from "@/constant/env";
import { parseChangelog, type ReleaseInfo } from "@/lib/release";
import { runtime } from "@/lib/runtime/capabilities";
import {
    buildReleaseTagManifestUrl,
    buildUpdateManifestCandidates,
    DEFAULT_RELEASES_API_URL,
    extractPrereleaseManifestUrl,
    getCustomUpdateManifestUrl,
    isNewerSemver,
    resolveAvailableUpdate,
    type AvailableAppUpdate,
} from "@/lib/updater";

const REPO_RAW = "https://raw.githubusercontent.com/Supenman/INTX/dev";
const latestVersionUrl = `${REPO_RAW}/VERSION`;
const latestChangelogUrl = `${REPO_RAW}/CHANGELOG.md`;

type NativeUpdateProgress = {
    stage: string;
    downloaded: number;
    total: number;
    percent: number;
};

function readLocalReleases(): ReleaseInfo[] {
    return __APP_RELEASES__ || [];
}

export function useVersionCheck() {
    const { t } = useTranslation();
    const [currentVersion, setCurrentVersion] = useState(APP_VERSION);
    const { message } = App.useApp();
    const localReleases = useMemo(readLocalReleases, []);
    const [remoteVersion, setRemoteVersion] = useState<string>();
    const latestVersion = remoteVersion || currentVersion;
    const [releases, setReleases] = useState<ReleaseInfo[]>(localReleases);
    const [checking, setChecking] = useState(false);
    const [open, setOpen] = useState(false);
    const hasNewVersion = isNewerSemver(latestVersion, currentVersion);

    useEffect(() => {
        if (runtime !== "desktop") return;
        let active = true;
        void getVersion().then((version) => {
            if (active && version) setCurrentVersion(`v${version}`);
        }).catch(() => {});
        return () => { active = false; };
    }, []);

    // 桌面端自研免密码更新链路（方案 A）：拉取 HTTPS update.json → 校验 SHA-256 → 拉起 NSIS 安装。
    const updateRef = useRef<AvailableAppUpdate | null>(null);
    const [updatable, setUpdatable] = useState(false);
    const [updatableVersion, setUpdatableVersion] = useState("");
    const [updateError, setUpdateError] = useState("");
    const [installing, setInstalling] = useState(false);
    const [installingTargetVersion, setInstallingTargetVersion] = useState<string | null>(null);
    const [progress, setProgress] = useState(0);

    const checkAppUpdate = useCallback(async (candidateVersionOverride?: string) => {
        if (runtime !== "desktop") return;
        try {
            // 桌面端经 Rust 侧 plugin-http 拉取，避免 github.com/releases/*/download 302 跳转触发 WebView2 CORS 拦截。
            const customManifestUrl = getCustomUpdateManifestUrl();
            const candidateVersion = candidateVersionOverride ?? remoteVersion;
            const candidates = buildUpdateManifestCandidates({
                currentVersion,
                candidateVersion,
                customManifestUrl,
            });

            let lastError = "";
            const tryManifestUrl = async (url: string): Promise<AvailableAppUpdate | null> => {
                try {
                    const response = await tauriFetch(url, { method: "GET", headers: { "Cache-Control": "no-cache" } });
                    if (!response.ok) {
                        lastError = `HTTP ${response.status}`;
                        return null;
                    }
                    const raw: unknown = await response.json();
                    return resolveAvailableUpdate(raw, currentVersion);
                } catch (err) {
                    lastError = err instanceof Error ? err.message : "unknown";
                    return null;
                }
            };

            let update: AvailableAppUpdate | null = null;
            for (const url of candidates) {
                update = await tryManifestUrl(url);
                if (update) break;
            }

            // 直连未命中时（如 VERSION 尚未同步或刚发了预发布版），兜底查询 GitHub Releases API（含 pre-release）。
            if (!update && !customManifestUrl) {
                try {
                    const releasesResp = await tauriFetch(DEFAULT_RELEASES_API_URL, {
                        method: "GET",
                        headers: { Accept: "application/vnd.github+json", "User-Agent": "INTX-Desktop" },
                    });
                    if (releasesResp.ok) {
                        const apiManifestUrl = extractPrereleaseManifestUrl(await releasesResp.json());
                        if (apiManifestUrl && !candidates.includes(apiManifestUrl)) {
                            update = await tryManifestUrl(apiManifestUrl);
                        }
                    } else if (!lastError) {
                        lastError = `API HTTP ${releasesResp.status}`;
                    }
                } catch (err) {
                    if (!lastError) lastError = err instanceof Error ? err.message : "unknown";
                }
            }

            updateRef.current = update;
            setUpdatable(update !== null);
            setUpdatableVersion(update?.version || "");
            setUpdateError(update ? "" : lastError);
            if (update?.version) setRemoteVersion(`v${update.version}`);
        } catch (err) {
            updateRef.current = null;
            setUpdatable(false);
            setUpdatableVersion("");
            setUpdateError(err instanceof Error ? err.message : "unknown");
        }
    }, [currentVersion, remoteVersion]);

    const checkLatestVersion = useCallback(async () => {
        try {
            const response = await fetch(latestVersionUrl);
            if (!response.ok) return false;
            const version = (await response.text()).trim() || undefined;
            setRemoteVersion(version);
            return true;
        } catch {
            return false;
        }
    }, []);

    const checkLatestRelease = useCallback(
        async (showMessage = false) => {
            setChecking(true);
            try {
                const [versionResponse, changelogResponse] = await Promise.all([fetch(latestVersionUrl), fetch(latestChangelogUrl)]);
                if (!versionResponse.ok) throw new Error(t("version.readFailed"));
                if (!changelogResponse.ok) throw new Error(t("version.changelogFailed"));
                const [version, changelog] = await Promise.all([versionResponse.text(), changelogResponse.text()]);
                const trimmedVersion = version.trim() || undefined;
                setRemoteVersion(trimmedVersion);
                if (changelog.trim()) setReleases(parseChangelog(changelog));
                void checkAppUpdate(trimmedVersion);
                if (showMessage) message.success(t("version.updated"));
                return true;
            } catch {
                setRemoteVersion(undefined);
                setReleases(localReleases);
                if (showMessage) message.error(t("version.updateFailed"));
                return false;
            } finally {
                setChecking(false);
            }
        },
        [checkAppUpdate, localReleases, message, t],
    );

    useEffect(() => {
        void checkLatestVersion();
    }, [checkLatestVersion]);

    useEffect(() => {
        void checkAppUpdate(remoteVersion);
    }, [checkAppUpdate, remoteVersion]);

    const runNativeInstaller = useCallback(async (update: AvailableAppUpdate): Promise<{ ok: boolean; reason?: string }> => {
        setInstalling(true);
        setInstallingTargetVersion(update.version);
        setProgress(0);
        let unlisten: (() => void) | null = null;
        try {
            unlisten = await listen<NativeUpdateProgress>("intx-update-progress", (event) => {
                if (typeof event.payload?.percent === "number") {
                    setProgress(Math.max(0, Math.min(100, event.payload.percent)));
                }
            });
            await invoke("download_and_install_update", {
                url: update.url,
                expectedSha256: update.sha256,
                mirrors: update.mirrors,
            });
            setProgress(100);
            updateRef.current = null;
            setUpdatable(false);
            return { ok: true };
        } catch (err) {
            const reason = typeof err === "string" ? err : err instanceof Error ? err.message : undefined;
            return { ok: false, reason };
        } finally {
            unlisten?.();
            setInstalling(false);
            setInstallingTargetVersion(null);
        }
    }, []);

    const installUpdate = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
        const update = updateRef.current;
        if (!update || installing) return { ok: false, reason: "busy" };
        return runNativeInstaller(update);
    }, [installing, runNativeInstaller]);

    const installSpecificVersion = useCallback(
        async (targetVersion: string): Promise<{ ok: boolean; reason?: string }> => {
            if (runtime !== "desktop" || installing) return { ok: false, reason: "busy" };
            const manifestUrl = buildReleaseTagManifestUrl(targetVersion);
            if (!manifestUrl) return { ok: false, reason: "invalid_version" };
            setInstalling(true);
            setInstallingTargetVersion(targetVersion.replace(/^v/i, ""));
            setProgress(0);
            try {
                    const response = await tauriFetch(manifestUrl, { method: "GET", headers: { "Cache-Control": "no-cache" } });
                if (!response.ok) {
                    setInstalling(false);
                    setInstallingTargetVersion(null);
                    return { ok: false, reason: `HTTP ${response.status}` };
                }
                const raw: unknown = await response.json();
                const resolved = resolveAvailableUpdate(raw, currentVersion, { allowSameOrOlder: true });
                if (!resolved) {
                    setInstalling(false);
                    setInstallingTargetVersion(null);
                    return { ok: false, reason: "manifest_invalid" };
                }
                return runNativeInstaller(resolved);
            } catch (err) {
                setInstalling(false);
                setInstallingTargetVersion(null);
                return { ok: false, reason: err instanceof Error ? err.message : "unknown" };
            }
        },
        [currentVersion, installing, runNativeInstaller],
    );

    const openReleaseModal = useCallback(() => {
        setOpen(true);
        void checkLatestRelease();
    }, [checkLatestRelease]);

    return {
        open,
        setOpen,
        openReleaseModal,
        currentVersion,
        latestVersion,
        releases,
        checking,
        hasNewVersion,
        checkLatestRelease,
        updatable,
        updatableVersion,
        updateError,
        installing,
        installingTargetVersion,
        progress,
        installUpdate,
        installSpecificVersion,
    };
}
