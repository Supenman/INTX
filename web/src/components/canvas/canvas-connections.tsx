import React, { useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useTranslation } from "react-i18next";

import { canvasThemes, type CanvasTheme } from "@/lib/canvas-theme";
import type { DragGuides } from "@/lib/canvas/canvas-drag-snap";
import {
    evaluateCubicBezier,
    formatConnectionCurvePath,
    getConnectionCurve,
    isPointNearConnectionEndpoints,
    projectPointOntoConnectionCurve,
} from "@/lib/canvas/connection-curve";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasConnection, CanvasNodeData, ConnectionHandle, Position, ViewportTransform } from "@/types/canvas";


export const ConnectionPath = React.memo(function ConnectionPath({
    connection,
    from,
    to,
    active,
    flowing = false,
    scale = 1,
    screenToCanvas,
    onSelect,
    onDelete,
    onContextMenu,
    onReconnectStart,
}: {
    connection: CanvasConnection;
    from: CanvasNodeData;
    to: CanvasNodeData;
    active: boolean;
    flowing?: boolean;
    scale?: number;
    screenToCanvas?: (clientX: number, clientY: number) => Position;
    onSelect: () => void;
    onDelete?: () => void;
    onContextMenu?: (event: ReactMouseEvent<SVGPathElement>) => void;
    onReconnectStart?: (event: ReactPointerEvent<SVGCircleElement>, endpoint: "start" | "end") => void;
}) {
    const { t } = useTranslation();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [hovered, setHovered] = useState(false);
    const [scissorsHovered, setScissorsHovered] = useState(false);
    const [hoverT, setHoverT] = useState(0.5);
    const [nearEndpoint, setNearEndpoint] = useState(false);

    const startX = from.position.x + from.width;
    const startY = from.position.y + from.height / 2;
    const endX = to.position.x;
    const endY = to.position.y + to.height / 2;
    const curve = getConnectionCurve(startX, startY, endX, endY);
    const pathD = formatConnectionCurvePath(curve);

    const highlighted = active || hovered || flowing;
    const strokeColor = highlighted ? theme.node.activeStroke : theme.node.muted;
    const safeScale = Math.max(scale, 0.15);

    const updateHoverPosition = (clientX: number, clientY: number) => {
        if (!screenToCanvas) return;
        const world = screenToCanvas(clientX, clientY);
        const isNear = isPointNearConnectionEndpoints(curve, world, 18 / safeScale);
        setNearEndpoint(isNear);
        if (!isNear) {
            const projected = projectPointOntoConnectionCurve(curve, world);
            setHoverT((prev) => (Math.abs(prev - projected.t) < 0.002 ? prev : projected.t));
        }
    };

    const showScissors = hovered && Boolean(onDelete) && !nearEndpoint;
    const cutPoint = showScissors ? evaluateCubicBezier(curve, hoverT) : null;
    const invScale = 1 / safeScale;

    return (
        <g
            onMouseEnter={(event) => {
                setHovered(true);
                updateHoverPosition(event.clientX, event.clientY);
            }}
            onMouseMove={(event) => {
                if (hovered) updateHoverPosition(event.clientX, event.clientY);
            }}
            onMouseLeave={() => {
                setHovered(false);
                setScissorsHovered(false);
                setNearEndpoint(false);
            }}
        >
            <path
                data-connection-id={connection.id}
                d={pathD}
                stroke="transparent"
                strokeWidth="20"
                vectorEffect="non-scaling-stroke"
                fill="none"
                style={{ cursor: "pointer", pointerEvents: "stroke" }}
                onClick={(event) => {
                    event.stopPropagation();
                    onSelect();
                }}
                onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onContextMenu?.(event);
                }}
            />
            <path
                d={pathD}
                stroke={strokeColor}
                strokeWidth={active ? 2.8 : hovered ? 2.2 : 1.5}
                vectorEffect="non-scaling-stroke"
                strokeOpacity={active || scissorsHovered ? 0.95 : hovered ? 0.85 : 0.62}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="motion-safe:transition-[stroke,stroke-width,stroke-opacity] motion-safe:duration-150"
                style={{ pointerEvents: "none" }}
            />
            {highlighted ? <path className="canvas-connection-halo" d={pathD} stroke={theme.node.activeStroke} strokeWidth={active ? 7 : 5} vectorEffect="non-scaling-stroke" strokeOpacity={active || scissorsHovered ? 0.18 : 0.12} fill="none" strokeLinecap="round" style={{ pointerEvents: "none" }} /> : null}
            {highlighted ? <path className="canvas-connection-flow" d={pathD} stroke={theme.node.activeStroke} strokeWidth={active ? 2.4 : 2} vectorEffect="non-scaling-stroke" strokeOpacity={active ? 0.92 : 0.72} strokeDasharray="10 18" fill="none" strokeLinecap="round" style={{ pointerEvents: "none" }} /> : null}
            <circle cx={startX} cy={startY} r={highlighted ? 3.5 : 2} fill={strokeColor} fillOpacity={highlighted ? 0.9 : 0.56} vectorEffect="non-scaling-stroke" style={{ pointerEvents: "none" }} />
            <circle cx={endX} cy={endY} r={highlighted ? 3.5 : 2} fill={strokeColor} fillOpacity={highlighted ? 0.9 : 0.56} vectorEffect="non-scaling-stroke" style={{ pointerEvents: "none" }} />
            {highlighted && onReconnectStart ? (
                <>
                    <circle cx={startX} cy={startY} r={10} fill="transparent" vectorEffect="non-scaling-stroke" style={{ cursor: "grab", pointerEvents: "all" }} onPointerDown={(event) => onReconnectStart(event, "start")} />
                    <circle cx={endX} cy={endY} r={10} fill="transparent" vectorEffect="non-scaling-stroke" style={{ cursor: "grab", pointerEvents: "all" }} onPointerDown={(event) => onReconnectStart(event, "end")} />
                </>
            ) : null}
            {highlighted ? <path d={`M ${endX - 9} ${endY - 4.5} L ${endX - 2} ${endY} L ${endX - 9} ${endY + 4.5}`} stroke={theme.node.activeStroke} strokeWidth={2} vectorEffect="non-scaling-stroke" fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ pointerEvents: "none" }} /> : null}
            {cutPoint && onDelete ? (
                <g
                    role="button"
                    aria-label={t("canvas.controls.disconnect")}
                    data-connection-cut-id={connection.id}
                    transform={`translate(${cutPoint.x} ${cutPoint.y}) scale(${invScale})`}
                    style={{ cursor: "pointer", pointerEvents: "all" }}
                    onMouseEnter={() => setScissorsHovered(true)}
                    onMouseLeave={() => setScissorsHovered(false)}
                    onPointerDown={(event) => {
                        event.stopPropagation();
                    }}
                    onClick={(event) => {
                        event.stopPropagation();
                        event.preventDefault();
                        onDelete();
                    }}
                >
                    <title>{t("canvas.controls.disconnect")}</title>
                    <circle r={scissorsHovered ? 15.5 : 15} fill={scissorsHovered ? theme.node.activeStroke : theme.node.panel} fillOpacity={scissorsHovered ? 0.16 : 0.35} />
                    <circle
                        r={12}
                        fill={scissorsHovered ? theme.node.activeStroke : theme.node.panel}
                        stroke={theme.node.activeStroke}
                        strokeWidth={1.25}
                    />
                    <g
                        transform="translate(-6.5 -6.5) scale(0.54)"
                        fill="none"
                        stroke={scissorsHovered ? theme.node.panel : theme.node.activeStroke}
                        strokeWidth={2.2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ pointerEvents: "none" }}
                    >
                        <circle cx={6} cy={6} r={3} />
                        <circle cx={6} cy={18} r={3} />
                        <path d="M20 4 8.12 15.88" />
                        <path d="M14.47 14.48 20 20" />
                        <path d="M8.12 8.12 12 12" />
                    </g>
                </g>
            ) : null}
        </g>
    );
});

export function ActiveConnectionPath({ node, handle, mouseWorld, target }: { node?: CanvasNodeData; handle: ConnectionHandle; mouseWorld: Position; target?: CanvasNodeData }) {
    if (!node) return null;

    const startX = handle.handleType === "source" ? node.position.x + node.width : mouseWorld.x;
    const startY = handle.handleType === "source" ? node.position.y + node.height / 2 : mouseWorld.y;
    const endX = handle.handleType === "source" ? mouseWorld.x : node.position.x;
    const endY = handle.handleType === "source" ? mouseWorld.y : node.position.y + node.height / 2;
    const snappedStartX = handle.handleType === "target" && target ? target.position.x + target.width : startX;
    const snappedStartY = handle.handleType === "target" && target ? target.position.y + target.height / 2 : startY;
    const snappedEndX = handle.handleType === "source" && target ? target.position.x : endX;
    const snappedEndY = handle.handleType === "source" && target ? target.position.y + target.height / 2 : endY;
    const pathD = formatConnectionCurvePath(getConnectionCurve(snappedStartX, snappedStartY, snappedEndX, snappedEndY));

    const snapPortX = handle.handleType === "source" ? snappedEndX : snappedStartX;
    const snapPortY = handle.handleType === "source" ? snappedEndY : snappedStartY;
    const beamGradId = "canvas-connect-beam-grad";
    const snapped = Boolean(target);

    return (
        <g style={{ pointerEvents: "none" }}>
            <defs>
                <linearGradient id={beamGradId} gradientUnits="userSpaceOnUse" x1={snappedStartX} y1={snappedStartY} x2={snappedEndX} y2={snappedEndY}>
                    <stop offset="0%" stopColor="var(--canvas-connect-beam)" stopOpacity={0.28} />
                    <stop offset="35%" stopColor="var(--canvas-connect-beam)" stopOpacity={0.85} />
                    <stop offset="55%" stopColor="var(--canvas-connect-beam-core)" stopOpacity={1} />
                    <stop offset="80%" stopColor="var(--canvas-connect-beam)" stopOpacity={0.9} />
                    <stop offset="100%" stopColor="var(--canvas-connect-beam-core)" stopOpacity={snapped ? 0.95 : 0.65} />
                </linearGradient>
            </defs>
            {/* 外层柔光晕 */}
            <path d={pathD} stroke="var(--canvas-connect-beam)" strokeWidth={snapped ? 14 : 11} vectorEffect="non-scaling-stroke" strokeOpacity={snapped ? 0.16 : 0.12} fill="none" strokeLinecap="round" />
            {/* 中层青蓝光带 */}
            <path d={pathD} stroke="var(--canvas-connect-beam)" strokeWidth={snapped ? 5.5 : 4.5} vectorEffect="non-scaling-stroke" strokeOpacity={snapped ? 0.36 : 0.28} fill="none" strokeLinecap="round" />
            {/* 核心流光主线 */}
            <path d={pathD} stroke={`url(#${beamGradId})`} strokeWidth={snapped ? 2.2 : 1.9} vectorEffect="non-scaling-stroke" fill="none" strokeLinecap="round" />
            {/* 流动高光脉冲 */}
            <path className="canvas-connection-flow" d={pathD} stroke="var(--canvas-connect-beam-core)" strokeWidth={1.6} vectorEffect="non-scaling-stroke" strokeOpacity={snapped ? 0.82 : 0.65} strokeDasharray="24 44" fill="none" strokeLinecap="round" />
            {snapped ? (
                <circle cx={snapPortX} cy={snapPortY} r={6} fill="var(--canvas-connect-beam)" fillOpacity={0.24} stroke="var(--canvas-connect-beam-core)" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
            ) : null}
        </g>
    );
}

/** 拖动吸附引导线。X、Y 同时吸附时补一个实心点，比两条虚线交叉更明确地表示「已经对上了」。 */
export function CanvasDragGuides({ guides, viewport, theme }: { guides: DragGuides; viewport: ViewportTransform; theme: CanvasTheme }) {
    if (guides.x === undefined && guides.y === undefined) return null;
    return (
        <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 h-full w-full" stroke={theme.canvas.selectionStroke} strokeWidth={1.25} strokeDasharray="4 4">
            {guides.x !== undefined && <line x1={viewport.x + guides.x * viewport.k} x2={viewport.x + guides.x * viewport.k} y2="100%" />}
            {guides.y !== undefined && <line y1={viewport.y + guides.y * viewport.k} y2={viewport.y + guides.y * viewport.k} x2="100%" />}
            {guides.x !== undefined && guides.y !== undefined && <circle cx={viewport.x + guides.x * viewport.k} cy={viewport.y + guides.y * viewport.k} r={3.5} fill={theme.canvas.selectionStroke} stroke="none" />}
        </svg>
    );
}
