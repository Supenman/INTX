import { describe, expect, it } from "vitest";

import {
    evaluateCubicBezier,
    formatConnectionCurvePath,
    getConnectionCurve,
    isPointNearConnectionEndpoints,
    projectPointOntoConnectionCurve,
} from "./connection-curve";

describe("connection-curve", () => {
    it("computes control points and SVG path matching horizontal bezier curvature", () => {
        const curve = getConnectionCurve(100, 50, 300, 150);
        expect(curve.p0).toEqual({ x: 100, y: 50 });
        expect(curve.p1).toEqual({ x: 200, y: 50 });
        expect(curve.p2).toEqual({ x: 200, y: 150 });
        expect(curve.p3).toEqual({ x: 300, y: 150 });
        expect(formatConnectionCurvePath(curve)).toBe("M 100 50 C 200 50, 200 150, 300 150");
    });

    it("enforces minimum curvature of 50px for short or reversed spans", () => {
        const curve = getConnectionCurve(100, 50, 120, 50);
        expect(curve.p1.x).toBe(150);
        expect(curve.p2.x).toBe(70);
    });

    it("evaluates exact start, midpoint, and end positions", () => {
        const curve = getConnectionCurve(0, 0, 200, 100);
        expect(evaluateCubicBezier(curve, 0)).toEqual({ x: 0, y: 0 });
        expect(evaluateCubicBezier(curve, 1)).toEqual({ x: 200, y: 100 });
        expect(evaluateCubicBezier(curve, 0.5)).toEqual({ x: 100, y: 50 });
    });

    it("projects a point near the curve accurately onto the curve", () => {
        const curve = getConnectionCurve(0, 0, 400, 200);
        const truePt = evaluateCubicBezier(curve, 0.35);
        const result = projectPointOntoConnectionCurve(curve, { x: truePt.x, y: truePt.y + 4 });
        expect(Math.abs(result.t - 0.35)).toBeLessThan(0.01);
        expect(result.distance).toBeLessThan(5);
    });

    it("clamps projected t to [minT, maxT] to avoid overlapping endpoint handles", () => {
        const curve = getConnectionCurve(0, 0, 400, 0);
        const nearStart = projectPointOntoConnectionCurve(curve, { x: 2, y: 0 });
        const nearEnd = projectPointOntoConnectionCurve(curve, { x: 398, y: 0 });
        expect(nearStart.t).toBeCloseTo(0.14, 4);
        expect(nearEnd.t).toBeCloseTo(0.86, 4);
    });

    it("detects when cursor is near either connection endpoint", () => {
        const curve = getConnectionCurve(100, 100, 500, 300);
        expect(isPointNearConnectionEndpoints(curve, { x: 108, y: 105 }, 16)).toBe(true);
        expect(isPointNearConnectionEndpoints(curve, { x: 492, y: 295 }, 16)).toBe(true);
        expect(isPointNearConnectionEndpoints(curve, { x: 300, y: 200 }, 16)).toBe(false);
    });
});
