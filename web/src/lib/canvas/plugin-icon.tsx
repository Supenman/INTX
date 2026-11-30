import type { ReactNode } from "react";
import {
    Clapperboard,
    Code2,
    Compass,
    Eye,
    FileText,
    FolderPlus,
    Hand,
    MousePointer2,
    Pencil,
    PersonStanding,
    RefreshCw,
    Puzzle,
    Shapes,
    Sparkles,
    StickyNote,
    type LucideIcon,
} from "lucide-react";

const PLUGIN_ICON_MATCHERS: Array<{ match: (key: string) => boolean; icon: LucideIcon }> = [
    { match: (k) => k.includes("3d-director") || k.includes("director") || k.includes("导演台"), icon: Clapperboard },
    { match: (k) => k.includes("panorama") || k.includes("全景"), icon: Compass },
    { match: (k) => k.includes("pose-atlas") || k.includes("pose") || k.includes("图鉴"), icon: PersonStanding },
    { match: (k) => k.includes("sticky") || k.includes("便利贴"), icon: StickyNote },
    { match: (k) => k.includes("markdown") || k === "md", icon: FileText },
    { match: (k) => k.includes("svg"), icon: Shapes },
    { match: (k) => k.includes("html"), icon: Code2 },
];

export function resolvePluginLucideIcon(idOrType: string, label?: string): LucideIcon {
    const key = `${idOrType || ""} ${label || ""}`.toLowerCase();
    for (const entry of PLUGIN_ICON_MATCHERS) {
        if (entry.match(key)) return entry.icon;
    }
    return Puzzle;
}

export function renderPluginIcon(idOrType: string, label?: string, className = "size-4"): ReactNode {
    const Icon = resolvePluginLucideIcon(idOrType, label);
    return <Icon aria-hidden className={className} />;
}

export function resolvePluginToolbarIcon(toolId: string, rawIcon: ReactNode, className = "size-4"): ReactNode {
    if (rawIcon && typeof rawIcon !== "string") return rawIcon;
    const key = `${toolId} ${typeof rawIcon === "string" ? rawIcon : ""}`.toLowerCase();
    if (key.includes("clapperboard") || key.includes("open-studio") || key.includes("🎬")) return <Clapperboard aria-hidden className={className} />;
    if (key.includes("sparkles") || key.includes("spawn-image") || key.includes("✨")) return <Sparkles aria-hidden className={className} />;
    if (key.includes("folder-plus") || key.includes("save-asset") || key.includes("💾")) return <FolderPlus aria-hidden className={className} />;
    if (key.includes("hand") || key.includes("✋")) return <Hand aria-hidden className={className} />;
    if (key.includes("pointer") || key.includes("🖐")) return <MousePointer2 aria-hidden className={className} />;
    if (key.includes("👁") || key.includes("preview") || key.includes("eye")) return <Eye aria-hidden className={className} />;
    if (key.includes("✎") || key.includes("✏") || key.includes("edit") || key.includes("pencil")) return <Pencil aria-hidden className={className} />;
    if (key.includes("🔄") || key.includes("reset") || key.includes("refresh")) return <RefreshCw aria-hidden className={className} />;
    return <Puzzle aria-hidden className={className} />;
}
