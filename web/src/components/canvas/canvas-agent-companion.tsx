import { useCallback, useEffect, useRef, useState } from "react";

import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";

const STORAGE_KEY = "intx:canvas-agent-companion-pos";
const ORB_SIZE = 48;
const EDGE_MARGIN = 18;
const DRAG_THRESHOLD = 5;

type OrbPos = { x: number; y: number };
type OrbAnchor = {
    hAnchor: "left" | "right";
    vAnchor: "top" | "bottom";
    hOffset: number;
    vOffset: number;
};

const DEFAULT_ANCHOR: OrbAnchor = { hAnchor: "right", vAnchor: "bottom", hOffset: 24, vOffset: 96 };

function clampPos(pos: OrbPos): OrbPos {
    if (typeof window === "undefined") return pos;
    const maxX = Math.max(EDGE_MARGIN, window.innerWidth - ORB_SIZE - EDGE_MARGIN);
    const maxY = Math.max(EDGE_MARGIN, window.innerHeight - ORB_SIZE - EDGE_MARGIN - 56);
    return {
        x: Math.min(maxX, Math.max(EDGE_MARGIN, Math.round(pos.x))),
        y: Math.min(maxY, Math.max(EDGE_MARGIN, Math.round(pos.y))),
    };
}

function anchorToPos(anchor: OrbAnchor): OrbPos {
    if (typeof window === "undefined") return { x: 1200, y: 680 };
    const x = anchor.hAnchor === "right" ? window.innerWidth - ORB_SIZE - anchor.hOffset : anchor.hOffset;
    const y = anchor.vAnchor === "bottom" ? window.innerHeight - ORB_SIZE - anchor.vOffset : anchor.vOffset;
    return clampPos({ x, y });
}

function posToAnchor(pos: OrbPos): OrbAnchor {
    if (typeof window === "undefined") return DEFAULT_ANCHOR;
    const clamped = clampPos(pos);
    const centerX = clamped.x + ORB_SIZE / 2;
    const centerY = clamped.y + ORB_SIZE / 2;
    const hAnchor: "left" | "right" = centerX >= window.innerWidth / 2 ? "right" : "left";
    const vAnchor: "top" | "bottom" = centerY >= window.innerHeight / 2 ? "bottom" : "top";
    return {
        hAnchor,
        vAnchor,
        hOffset: hAnchor === "right" ? Math.max(EDGE_MARGIN, window.innerWidth - ORB_SIZE - clamped.x) : Math.max(EDGE_MARGIN, clamped.x),
        vOffset: vAnchor === "bottom" ? Math.max(EDGE_MARGIN + 56, window.innerHeight - ORB_SIZE - clamped.y) : Math.max(EDGE_MARGIN, clamped.y),
    };
}

function readSavedAnchor(): OrbAnchor {
    if (typeof window === "undefined") return DEFAULT_ANCHOR;
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return DEFAULT_ANCHOR;
        const parsed = JSON.parse(raw) as Partial<OrbAnchor & OrbPos>;
        if (
            (parsed.hAnchor === "left" || parsed.hAnchor === "right") &&
            (parsed.vAnchor === "top" || parsed.vAnchor === "bottom") &&
            typeof parsed.hOffset === "number" &&
            typeof parsed.vOffset === "number" &&
            Number.isFinite(parsed.hOffset) &&
            Number.isFinite(parsed.vOffset)
        ) {
            return { hAnchor: parsed.hAnchor, vAnchor: parsed.vAnchor, hOffset: parsed.hOffset, vOffset: parsed.vOffset };
        }
        if (typeof parsed.x === "number" && typeof parsed.y === "number" && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
            return posToAnchor({ x: parsed.x, y: parsed.y });
        }
    } catch {
        // ignore storage errors
    }
    return DEFAULT_ANCHOR;
}

export function CanvasAgentCompanion({
    agentOpen,
    status,
    onToggle,
}: {
    agentOpen: boolean;
    status: { connected: boolean; enabled: boolean; activity: string };
    onToggle: () => void;
}) {
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const anchorRef = useRef<OrbAnchor>(readSavedAnchor());
    const [pos, setPos] = useState<OrbPos>(() => anchorToPos(anchorRef.current));
    const [dragging, setDragging] = useState(false);
    const [hovered, setHovered] = useState(false);
    const [eyeOffset, setEyeOffset] = useState({ x: 0, y: 0 });
    const dragRef = useRef<{
        pointerId: number;
        startClientX: number;
        startClientY: number;
        originX: number;
        originY: number;
        moved: boolean;
    } | null>(null);

    // 窗口放大/缩小/最大化时按最近边角锚点自适应重算位置，避免停留在旧窗口坐标的屏幕中间
    useEffect(() => {
        const onResize = () => setPos(anchorToPos(anchorRef.current));
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    // 轻量视线跟随：鼠标靠近时眼神微微朝向光标，离开回到正中
    useEffect(() => {
        if (agentOpen) return;
        const onMove = (event: PointerEvent) => {
            if (dragRef.current) return;
            const cx = pos.x + ORB_SIZE / 2;
            const cy = pos.y + ORB_SIZE / 2;
            const dx = event.clientX - cx;
            const dy = event.clientY - cy;
            const dist = Math.hypot(dx, dy);
            if (dist > 260) {
                setEyeOffset((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
                return;
            }
            const ratio = Math.min(1, dist / 120);
            const angle = Math.atan2(dy, dx);
            setEyeOffset({
                x: Math.round(Math.cos(angle) * 2.5 * ratio * 10) / 10,
                y: Math.round(Math.sin(angle) * 2.5 * ratio * 10) / 10,
            });
        };
        window.addEventListener("pointermove", onMove, { passive: true });
        return () => window.removeEventListener("pointermove", onMove);
    }, [agentOpen, pos.x, pos.y]);

    const persistPos = useCallback((next: OrbPos) => {
        const nextAnchor = posToAnchor(next);
        anchorRef.current = nextAnchor;
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextAnchor));
        } catch {
            // ignore
        }
    }, []);

    const normalizedActivity = status.activity.trim().toLowerCase();
    const isIdleActivity =
        !normalizedActivity ||
        normalizedActivity === "connected" ||
        normalizedActivity === "ready" ||
        normalizedActivity === "idle" ||
        normalizedActivity.includes("已连接") ||
        normalizedActivity.includes("就绪");
    const isBusy = Boolean(status.enabled && (!status.connected || !isIdleActivity));
    const dotColor = status.connected ? "var(--status-success, #22c55e)" : status.enabled ? "var(--status-warning, #f59e0b)" : theme.node.muted;

    // Agent 面板打开在右侧时，精灵球自动隐身避免遮挡聊天内容（关闭面板后立刻回到原位）
    if (agentOpen) return null;

    const tipOnLeft = typeof window !== "undefined" ? pos.x > window.innerWidth / 2 : true;

    return (
        <div
            data-canvas-no-zoom
            className="pointer-events-auto fixed z-[65] select-none"
            style={{ left: pos.x, top: pos.y }}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
        >
            {/* 悬停状态胶囊提示 */}
            {hovered && !dragging ? (
                <div
                    className={`pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-medium shadow-xl backdrop-blur-xl ${
                        tipOnLeft ? "right-full mr-2.5" : "left-full ml-2.5"
                    }`}
                    style={{
                        background: `color-mix(in srgb, ${theme.toolbar.panel} 95%, transparent)`,
                        borderColor: theme.toolbar.border,
                        color: theme.node.text,
                    }}
                >
                    <div className="flex items-center gap-1.5">
                        <span className="size-1.5 rounded-full" style={{ background: dotColor }} />
                        <span>{isBusy ? status.activity : "INTX Agent"}</span>
                        <span className="font-mono text-[length:var(--fs-micro)] opacity-55">Ctrl+J</span>
                    </div>
                </div>
            ) : null}

            {/* 可拖动悬浮精灵球主体 */}
            <button
                type="button"
                aria-label="INTX Agent"
                onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        onToggle();
                    }
                }}
                onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.stopPropagation();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    dragRef.current = {
                        pointerId: event.pointerId,
                        startClientX: event.clientX,
                        startClientY: event.clientY,
                        originX: pos.x,
                        originY: pos.y,
                        moved: false,
                    };
                }}
                onPointerMove={(event) => {
                    const state = dragRef.current;
                    if (!state || state.pointerId !== event.pointerId) return;
                    event.stopPropagation();
                    const dx = event.clientX - state.startClientX;
                    const dy = event.clientY - state.startClientY;
                    if (!state.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
                        state.moved = true;
                        setDragging(true);
                    }
                    if (state.moved) {
                        setPos(clampPos({ x: state.originX + dx, y: state.originY + dy }));
                    }
                }}
                onPointerUp={(event) => {
                    const state = dragRef.current;
                    if (!state || state.pointerId !== event.pointerId) return;
                    event.stopPropagation();
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                        event.currentTarget.releasePointerCapture(event.pointerId);
                    }
                    const wasDrag = state.moved;
                    dragRef.current = null;
                    setDragging(false);
                    if (wasDrag) {
                        const finalPos = clampPos({
                            x: state.originX + (event.clientX - state.startClientX),
                            y: state.originY + (event.clientY - state.startClientY),
                        });
                        setPos(finalPos);
                        persistPos(finalPos);
                    } else {
                        onToggle();
                    }
                }}
                onPointerCancel={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                        event.currentTarget.releasePointerCapture(event.pointerId);
                    }
                    dragRef.current = null;
                    setDragging(false);
                }}
                className={`focus-ring group relative grid size-12 place-items-center rounded-full border shadow-2xl backdrop-blur-xl motion-safe:transition-shadow ${
                    dragging ? "cursor-grabbing scale-105" : "cursor-grab hover:scale-105"
                }`}
                style={{
                    background: `radial-gradient(circle at 32% 28%, color-mix(in srgb, ${theme.node.text} 16%, ${theme.toolbar.panel}), ${theme.toolbar.panel})`,
                    borderColor: hovered || dragging ? theme.node.activeStroke : theme.toolbar.border,
                    color: theme.node.text,
                    boxShadow: isBusy
                        ? `0 0 0 2px color-mix(in srgb, ${theme.node.activeStroke} 45%, transparent), var(--shadow-lg)`
                        : "var(--shadow-lg)",
                }}
            >
                {/* 灵动小精灵双眸 SVG */}
                <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden
                    className="pointer-events-none"
                    style={{ transform: `translate(${eyeOffset.x}px, ${eyeOffset.y}px)`, transition: "transform 120ms ease-out" }}
                >
                    {/* 头顶微光触角 */}
                    <circle cx="12" cy="4.2" r="1.4" fill="currentColor" opacity="0.65" />
                    <path d="M12 5.6V7.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.5" />
                    {/* 精灵面罩轮廓 */}
                    <rect x="4" y="8" width="16" height="11" rx="5.5" stroke="currentColor" strokeWidth="1.6" opacity="0.88" />
                    {/* 双眼（悬停/忙碌时微弯带笑意） */}
                    {hovered ? (
                        <>
                            <path d="M8.3 13.8C8.8 12.8 10.2 12.8 10.7 13.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                            <path d="M13.3 13.8C13.8 12.8 15.2 12.8 15.7 13.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                        </>
                    ) : (
                        <>
                            <circle cx="9.5" cy="13.5" r="1.45" fill="currentColor" />
                            <circle cx="14.5" cy="13.5" r="1.45" fill="currentColor" />
                        </>
                    )}
                </svg>

                {/* 右下角在线状态呼吸点 */}
                <span
                    className={`pointer-events-none absolute bottom-0.5 right-0.5 size-2.5 rounded-full border-2 ${isBusy ? "motion-safe:animate-pulse" : ""}`}
                    style={{ background: dotColor, borderColor: theme.toolbar.panel }}
                />
            </button>
        </div>
    );
}
