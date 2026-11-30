import { describe, expect, it } from "vitest";
import { resolvePluginCaptureDragIntent } from "./node-drag-guard";

function makeElement(matches: Record<string, Element | null> = {}): Element {
    return {
        closest: (selector: string) => {
            for (const [key, value] of Object.entries(matches)) {
                if (selector.includes(key)) return value;
            }
            return null;
        },
    } as unknown as Element;
}

describe("lib/canvas/node-drag-guard", () => {
    const base = {
        button: 0,
        isBuiltin: false,
        hasReferenceSelection: false,
        supportsInteractionToggle: false,
        interactive: false,
        forceInteractive: false,
        activeElement: null,
        isMediaControlHit: false,
    };

    it("captures drag on plugin body even when wrapped in data-canvas-no-zoom", () => {
        const div = makeElement({ "data-canvas-no-zoom": {} as Element });
        expect(resolvePluginCaptureDragIntent({ ...base, target: div })).toEqual({ action: "capture-drag" });
    });

    it("respects explicit data-canvas-no-drag opt-out regions and interactive controls", () => {
        const noDrag = makeElement({ "data-canvas-no-drag": {} as Element });
        expect(resolvePluginCaptureDragIntent({ ...base, target: noDrag })).toEqual({ action: "allow-inner" });

        const btn = makeElement({ button: {} as Element });
        expect(resolvePluginCaptureDragIntent({ ...base, target: btn })).toEqual({ action: "allow-inner" });

        const link = makeElement({ a: {} as Element });
        expect(resolvePluginCaptureDragIntent({ ...base, target: link })).toEqual({ action: "allow-inner" });
    });

    it("allows inner interaction when user explicitly enabled interactive toggle mode", () => {
        const div = makeElement();
        expect(
            resolvePluginCaptureDragIntent({
                ...base,
                target: div,
                supportsInteractionToggle: true,
                interactive: true,
                forceInteractive: false,
            }),
        ).toEqual({ action: "allow-inner" });
    });

    it("uses drag-or-focus on unfocused plugin textarea and allows selection when focused", () => {
        const textarea = makeElement();
        const target = makeElement({ textarea });
        expect(resolvePluginCaptureDragIntent({ ...base, target, activeElement: null })).toEqual({
            action: "drag-or-focus",
            editable: textarea,
        });
        expect(resolvePluginCaptureDragIntent({ ...base, target, activeElement: textarea })).toEqual({
            action: "allow-inner",
        });
    });

    it("allows inner interaction when plugin declares forceInteractive (e.g. editing mode)", () => {
        const div = makeElement();
        expect(resolvePluginCaptureDragIntent({ ...base, target: div, supportsInteractionToggle: true, interactive: false, forceInteractive: true })).toEqual({ action: "allow-inner" });
    });

    it("skips capture override for builtin nodes and non-left clicks", () => {
        const div = makeElement();
        expect(resolvePluginCaptureDragIntent({ ...base, isBuiltin: true, target: div })).toEqual({ action: "allow-inner" });
        expect(resolvePluginCaptureDragIntent({ ...base, button: 2, target: div })).toEqual({ action: "allow-inner" });
    });
});
