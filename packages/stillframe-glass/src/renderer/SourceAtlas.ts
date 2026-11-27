import type { Rect } from '../shapes/geometry'

export type SourceTile = { output: Rect; world: Rect; atlas: Rect }
type SourceFrame = {
  source: TexImageSource
  tiles?: SourceTile[]
  revision: number
}

/** 将分散的光学采样区打包，减少 WebKit 从 2D canvas 上传到 WebGL 的像素。
 * 整像素复制及额外边界保持原纹理的采样相位，密集场景继续上传原图。 */
export class SourceAtlas {
  private canvas?: HTMLCanvasElement
  private frame?: SourceFrame
  private input?: TexImageSource
  private key = ''
  private revision = 0
  constructor(private createCanvas = () => document.createElement('canvas')) {}

  prepare(
    input: TexImageSource,
    width: number,
    height: number,
    regions: readonly Rect[] | undefined,
    dirty: boolean,
    limit: number
  ): SourceFrame {
    const image = input as unknown as {
      videoWidth?: number
      videoHeight?: number
      naturalWidth?: number
      naturalHeight?: number
      width?: number
      height?: number
    }
    const w = image.videoWidth ?? image.naturalWidth ?? image.width
    const h = image.videoHeight ?? image.naturalHeight ?? image.height
    let tiles: SourceTile[] | undefined
    let packedWidth = 0,
      packedHeight = 0
    // ImageData 可直接上传 WebGL，但不是 drawImage 的合法输入。
    const drawable = (
      source: TexImageSource
    ): source is Exclude<TexImageSource, ImageData> =>
      !('data' in source && ArrayBuffer.isView(source.data))
    if (w && h && regions?.length && drawable(input)) {
      tiles = regions.map(output => {
        const x = Math.max(0, Math.floor((output.x * w) / width) - 2)
        const y = Math.max(0, Math.floor((output.y * h) / height) - 2)
        const right = Math.min(
          w,
          Math.ceil(((output.x + output.width) * w) / width) + 2
        )
        const bottom = Math.min(
          h,
          Math.ceil(((output.y + output.height) * h) / height) + 2
        )
        const atlas = {
          x: 0,
          y: packedHeight,
          width: right - x,
          height: bottom - y,
        }
        packedWidth = Math.max(packedWidth, atlas.width)
        packedHeight += atlas.height
        return {
          output,
          atlas,
          world: {
            x: (x * width) / w,
            y: (y * height) / h,
            width: (atlas.width * width) / w,
            height: (atlas.height * height) / h,
          },
        }
      })
      if (
        packedWidth > limit ||
        packedHeight > limit ||
        packedWidth * packedHeight >= w * h * 0.6
      )
        tiles = undefined
    }
    const key = tiles
      ? [
          width,
          height,
          w,
          h,
          ...tiles.flatMap(t => [
            t.output.x,
            t.output.y,
            t.output.width,
            t.output.height,
          ]),
        ].join(':')
      : `full:${w}:${h}`
    if (!dirty && this.frame && this.input === input && this.key === key)
      return this.frame
    this.key = key
    this.input = input
    if (tiles && drawable(input)) {
      const canvas = (this.canvas ??= this.createCanvas())
      if (canvas.width !== packedWidth) canvas.width = packedWidth
      if (canvas.height !== packedHeight) canvas.height = packedHeight
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas 2D source atlas is unavailable')
      context.clearRect(0, 0, packedWidth, packedHeight)
      for (const { world, atlas } of tiles)
        context.drawImage(
          input,
          Math.round((world.x * w!) / width),
          Math.round((world.y * h!) / height),
          atlas.width,
          atlas.height,
          atlas.x,
          atlas.y,
          atlas.width,
          atlas.height
        )
      this.frame = { source: canvas, tiles, revision: ++this.revision }
    } else this.frame = { source: input, revision: ++this.revision }
    return this.frame
  }
  dispose() {
    if (this.canvas) {
      this.canvas.width = 1
      this.canvas.height = 1
    }
    this.canvas = undefined
    this.frame = undefined
    this.input = undefined
  }
}

/** 仅首个背景复制使用局部坐标；合成目标仍保持完整窗口坐标。 */
export const atlasCopy = `
precision highp float;
uniform sampler2D uSource;
uniform vec2 uResolution;
uniform vec4 uWorld;
uniform vec4 uTile;
uniform vec2 uAtlasSize;
void main(){
  vec2 local=(gl_FragCoord.xy/uResolution-uWorld.xy)/uWorld.zw;
  vec2 uv=uTile.xy+local*uTile.zw;
  vec2 halfTexel=0.5/uAtlasSize;
  gl_FragColor=texture2D(uSource,clamp(uv,uTile.xy+halfTexel,uTile.xy+uTile.zw-halfTexel));
}`
