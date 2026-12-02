export type Rect = {
    x: number;
    y: number;
    width: number;
    height: number;
};
export declare function intersect(a: Rect, b: Rect): Rect | null;
export declare function scissorRect(rect: Rect, width: number, height: number, dpr: number): [number, number, number, number];
