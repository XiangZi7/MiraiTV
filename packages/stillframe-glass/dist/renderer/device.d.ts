export type BufferTarget = {
    texture: WebGLTexture;
    framebuffer: WebGLFramebuffer;
    width: number;
    height: number;
};
export declare class Device {
    readonly canvas: HTMLCanvasElement;
    readonly gl: WebGLRenderingContext;
    private textures;
    private framebuffers;
    private programs;
    private locations;
    private attributes;
    private quad;
    private disposed;
    constructor(canvas: HTMLCanvasElement);
    compile(fragment: string): WebGLProgram;
    texture(placeholder?: "rgba" | "luminance"): WebGLTexture;
    target(width: number, height: number): BufferTarget;
    release(target: BufferTarget): void;
    uniform(p: WebGLProgram, key: string): WebGLUniformLocation;
    use(p: WebGLProgram, out: BufferTarget | null, source: WebGLTexture): void;
    drawCalls: number;
    draw(): void;
    dispose(): void;
}
