import type { Rect } from '../shapes/geometry';
export type SourceTile = {
    output: Rect;
    world: Rect;
    atlas: Rect;
};
type SourceFrame = {
    source: TexImageSource;
    tiles?: SourceTile[];
    revision: number;
};
/** 将分散的光学采样区打包，减少 WebKit 从 2D canvas 上传到 WebGL 的像素。
 * 整像素复制及额外边界保持原纹理的采样相位，密集场景继续上传原图。 */
export declare class SourceAtlas {
    private createCanvas;
    private canvas?;
    private frame?;
    private input?;
    private key;
    private revision;
    constructor(createCanvas?: () => HTMLCanvasElement);
    prepare(input: TexImageSource, width: number, height: number, regions: readonly Rect[] | undefined, dirty: boolean, limit: number): SourceFrame;
    dispose(): void;
}
/** 仅首个背景复制使用局部坐标；合成目标仍保持完整窗口坐标。 */
export declare const atlasCopy = "\nprecision highp float;\nuniform sampler2D uSource;\nuniform vec2 uResolution;\nuniform vec4 uWorld;\nuniform vec4 uTile;\nuniform vec2 uAtlasSize;\nvoid main(){\n  vec2 local=(gl_FragCoord.xy/uResolution-uWorld.xy)/uWorld.zw;\n  vec2 uv=uTile.xy+local*uTile.zw;\n  vec2 halfTexel=0.5/uAtlasSize;\n  gl_FragColor=texture2D(uSource,clamp(uv,uTile.xy+halfTexel,uTile.xy+uTile.zw-halfTexel));\n}";
export {};
