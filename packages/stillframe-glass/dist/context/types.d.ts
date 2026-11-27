import type { Layer } from "../renderer/optical-types";
import type { Rect } from "../shapes/geometry";
export type GlassElementKind = "surface" | "button" | "text" | "icon" | "input" | "select" | "menu" | "slider" | "switch" | "primitive" | "portal";
export type GlassAnimationState = {
    active: boolean;
    startedAt: number;
};
export type GlassElementBase = {
    id: string;
    kind: GlassElementKind;
    bounds: Rect;
    clip?: Rect;
    zIndex: number;
    hidden?: boolean;
    animation?: GlassAnimationState;
};
export type GlassMaterialElement = GlassElementBase & {
    kind: Exclude<GlassElementKind, "text" | "icon">;
    materialRole?: "navigation-track" | "navigation-selection";
    layer: Layer;
    extraLayers?: readonly Layer[];
};
export type GlassTextPaint = {
    color: string;
    font: string;
    align: CanvasTextAlign;
    baseline: CanvasTextBaseline;
    maxWidth?: number;
    opacity?: number;
};
export type GlassTextElement = GlassElementBase & {
    kind: "text";
    text: string;
    paint: GlassTextPaint;
};
export type GlassIconPaint = {
    color: string;
    lineWidth?: number;
    opacity?: number;
    fill?: boolean;
};
export type GlassIconElement = GlassElementBase & {
    kind: "icon";
    path: string;
    paint: GlassIconPaint;
    viewBox?: {
        width: number;
        height: number;
    };
};
export type GlassElement = GlassMaterialElement | GlassTextElement | GlassIconElement;
export type GlassInteraction = {
    id: string;
    elementId: string;
    proxyId: string;
    bounds: Rect;
    clip?: Rect;
    disabled: boolean;
    cursor?: string;
    role?: string;
    pressed?: boolean;
    hovered?: boolean;
    focused?: boolean;
    value?: string | number | boolean;
    tabIndex?: number;
};
export type GlassWindowScene = {
    elements: readonly GlassElement[];
    interactions: Readonly<Record<string, GlassInteraction>>;
    layoutHeight: number;
    backdropRevision: number;
};
