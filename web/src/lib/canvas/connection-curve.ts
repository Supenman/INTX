import type { Position } from "@/types/canvas";

export interface CubicBezierCurve {
    p0: Position;
    p1: Position;
    p2: Position;
    p3: Position;
}

export function getConnectionCurve(startX: number, startY: number, endX: number, endY: number): CubicBezierCurve {
    const curvature = Math.max(Math.abs(endX - startX) * 0.5, 50);
    return {
        p0: { x: startX, y: startY },
        p1: { x: startX + curvature, y: startY },
        p2: { x: endX - curvature, y: endY },
        p3: { x: endX, y: endY },
    };
}

export function formatConnectionCurvePath(curve: CubicBezierCurve): string {
    return `M ${curve.p0.x} ${curve.p0.y} C ${curve.p1.x} ${curve.p1.y}, ${curve.p2.x} ${curve.p2.y}, ${curve.p3.x} ${curve.p3.y}`;
}

export function evaluateCubicBezier(curve: CubicBezierCurve, t: number): Position {
    const clamped = Math.min(1, Math.max(0, t));
    const u = 1 - clamped;
    const uu = u * u;
    const uuu = uu * u;
    const tt = clamped * clamped;
    const ttt = tt * clamped;
    return {
        x: uuu * curve.p0.x + 3 * uu * clamped * curve.p1.x + 3 * u * tt * curve.p2.x + ttt * curve.p3.x,
        y: uuu * curve.p0.y + 3 * uu * clamped * curve.p1.y + 3 * u * tt * curve.p2.y + ttt * curve.p3.y,
    };
}

function squaredDistance(a: Position, b: Position): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
}

/**
 * 将画布世界坐标点投影到连接线的三次贝塞尔曲线上，返回最近的 t 和曲线坐标。
 * 默认限制在 [0.14, 0.86] 区间，避免滑块遮挡两端重连拖拽热区与箭头。
 */
export function projectPointOntoConnectionCurve(
    curve: CubicBezierCurve,
    target: Position,
    options?: { minT?: number; maxT?: number; samples?: number },
): { t: number; point: Position; distance: number } {
    const minT = options?.minT ?? 0.14;
    const maxT = options?.maxT ?? 0.86;
    if (minT >= maxT) {
        const point = evaluateCubicBezier(curve, 0.5);
        return { t: 0.5, point, distance: Math.sqrt(squaredDistance(point, target)) };
    }

    const samples = Math.max(4, options?.samples ?? 32);
    const span = maxT - minT;
    let bestT = minT;
    let bestPoint = evaluateCubicBezier(curve, bestT);
    let bestDistSq = squaredDistance(bestPoint, target);

    for (let i = 1; i <= samples; i++) {
        const t = minT + (span * i) / samples;
        const pt = evaluateCubicBezier(curve, t);
        const distSq = squaredDistance(pt, target);
        if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestT = t;
            bestPoint = pt;
        }
    }

    let step = span / samples;
    for (let iter = 0; iter < 6; iter++) {
        const leftT = Math.max(minT, bestT - step);
        const rightT = Math.min(maxT, bestT + step);
        const leftPt = evaluateCubicBezier(curve, leftT);
        const rightPt = evaluateCubicBezier(curve, rightT);
        const leftDistSq = squaredDistance(leftPt, target);
        const rightDistSq = squaredDistance(rightPt, target);

        if (leftDistSq < bestDistSq && leftDistSq <= rightDistSq) {
            bestDistSq = leftDistSq;
            bestT = leftT;
            bestPoint = leftPt;
        } else if (rightDistSq < bestDistSq) {
            bestDistSq = rightDistSq;
            bestT = rightT;
            bestPoint = rightPt;
        }
        step *= 0.5;
    }

    return {
        t: bestT,
        point: bestPoint,
        distance: Math.sqrt(bestDistSq),
    };
}

export function isPointNearConnectionEndpoints(curve: CubicBezierCurve, point: Position, thresholdWorld: number): boolean {
    const thresholdSq = thresholdWorld * thresholdWorld;
    return squaredDistance(curve.p0, point) <= thresholdSq || squaredDistance(curve.p3, point) <= thresholdSq;
}
