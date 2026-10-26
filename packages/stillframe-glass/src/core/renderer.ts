import { Device, type BufferTarget } from './device'
import { copy, blur, diffusion } from './passes'
import { surface, mask, present } from './surface'
import type { Layer } from './types'
import { intersect, scissorRect, type Rect } from '../geometry'
import { DiffusionKernelCache, diffusionPlan } from './diffusion'
import {
  layerOutputRegion,
  layerSamplePadding,
  paddedRegion,
  targetScissor,
} from './render-regions'
import { foreground } from './foreground'
import type { ForegroundFrame, NavigationFrame } from '../renderer/types'

export function clearTransparentOutput(
  gl: WebGLRenderingContext,
  width: number,
  height: number
) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.viewport(0, 0, width, height)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
}

export function shouldPrecomposeForeground(
  opaque: boolean,
  hasForeground: boolean
) {
  return opaque && hasForeground
}

export type OpticalRendererOptions = {
  /** 仅用于诊断：绕过范围优化，与完整绘制逐像素比较。 */
  fullFrame?: boolean
}

/** 持有 GPU 资源，不持有定时器、事件处理器或应用状态。 */
export class OpticalRenderer {
  readonly device: Device
  private programs: Record<string, WebGLProgram> = {}
  private source: WebGLTexture
  private foregroundTexture: WebGLTexture
  private foregroundRevision = -1
  private targets: BufferTarget[] = []
  private focused?: BufferTarget
  private dpr = 1
  private uploaded = false
  private disposed = false
  private textureLimit = 4096
  private kernels = new DiffusionKernelCache()
  private navigationTextures?: [WebGLTexture, WebGLTexture]
  private navigationRevision = -1
  constructor(
    readonly canvas: HTMLCanvasElement,
    private opaque = false,
    private pixelRatio?: number,
    private options: OpticalRendererOptions = {}
  ) {
    const d = (this.device = new Device(canvas))
    try {
      // 设备能力在当前上下文生命周期内不变，避免每帧同步查询 GPU。
      this.textureLimit = Math.min(
        4096,
        d.gl.getParameter(d.gl.MAX_TEXTURE_SIZE),
        d.gl.getParameter(d.gl.MAX_RENDERBUFFER_SIZE)
      )
      this.source = d.texture()
      this.foregroundTexture = d.texture()
      d.gl.texImage2D(
        d.gl.TEXTURE_2D,
        0,
        d.gl.RGBA,
        1,
        1,
        0,
        d.gl.RGBA,
        d.gl.UNSIGNED_BYTE,
        new Uint8Array([0, 0, 0, 0])
      )
      for (const [name, code] of Object.entries({
        copy,
        blur,
        diffusion,
        surface,
        mask,
        present,
        foreground,
      }))
        this.programs[name] = d.compile(code)
    } catch (error) {
      d.dispose()
      throw error
    }
  }
  private resize(width: number, height: number) {
    const limit = this.textureLimit
    // 紧凑控件在每个渲染阶段保留字形细节；大型
    // 面板继续使用现有分辨率预算。
    const compact = width * height <= 160_000 && Math.max(width, height) <= 960
    this.dpr = Math.min(
      this.pixelRatio ?? (globalThis.devicePixelRatio || 1),
      compact ? 2 : 1.5,
      limit / Math.max(width, height)
    )
    const w = Math.max(1, Math.round(width * this.dpr)),
      h = Math.max(1, Math.round(height * this.dpr))
    if (
      w === this.canvas.width &&
      h === this.canvas.height &&
      this.targets.length
    )
      return
    this.targets.forEach(t => this.device.release(t))
    if (this.focused) this.device.release(this.focused)
    this.focused = undefined
    this.targets = []
    this.canvas.width = w
    this.canvas.height = h
    const scale = compact
      ? this.dpr
      : Math.min(1, 960 / Math.max(width, height))
    for (let i = 0; i < 2; i++) this.targets.push(this.device.target(w, h))
    for (let i = 0; i < 2; i++)
      this.targets.push(
        this.device.target(
          compact ? w : Math.max(1, Math.ceil(width * scale)),
          compact ? h : Math.max(1, Math.ceil(height * scale))
        )
      )
    this.targets.push(this.device.target(w, h))
  }
  private shape(program: WebGLProgram, l: Layer) {
    const gl = this.device.gl,
      u = (key: string) => this.device.uniform(program, key),
      b = l.bounds
    gl.uniform4f(u('uBounds'), b.x, b.y, b.width, b.height)
    gl.uniform1f(
      u('uRadius'),
      Math.max(0, Math.min(l.radius, b.width / 2, b.height / 2))
    )
    gl.uniform1f(u('uDpr'), this.dpr)
  }
  /** 中间模糊纹理可能降采样，裁剪必须按实际宽高换算。 */
  private limitPass(
    region: Rect | undefined,
    width: number,
    height: number,
    target: BufferTarget
  ) {
    const gl = this.device.gl
    if (!region || this.options.fullFrame) {
      gl.disable(gl.SCISSOR_TEST)
      return
    }
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(
      ...targetScissor(region, width, height, target.width, target.height)
    )
  }
  render(
    width: number,
    height: number,
    input: TexImageSource,
    layers: Layer[],
    updateSource = true,
    foregroundFrame?: ForegroundFrame,
    navigationFrame?: NavigationFrame
  ) {
    if (this.disposed) throw new Error('Renderer disposed')
    const d = this.device,
      gl = d.gl
    if (gl.isContextLost()) throw new Error('Glass context lost')
    if (width <= 0 || height <= 0) return
    this.resize(width, height)
    if (
      navigationFrame &&
      (updateSource || navigationFrame.revision !== this.navigationRevision)
    ) {
      this.navigationTextures ??= [d.texture(), d.texture()]
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      try {
        for (const [index, source] of [
          navigationFrame.base,
          navigationFrame.content,
        ].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index)
          gl.bindTexture(gl.TEXTURE_2D, this.navigationTextures[index])
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            source
          )
        }
        this.navigationRevision = navigationFrame.revision
      } finally {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      }
    }
    if (updateSource || !this.uploaded) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.source)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      try {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          input
        )
        this.uploaded = true
      } finally {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      }
    }
    let [current, next] = this.targets
    const [, , horizontal, vertical] = this.targets
    gl.disable(gl.BLEND)
    gl.disable(gl.SCISSOR_TEST)
    d.use(this.programs.copy, current, this.source)
    d.draw()
    const viewport = { x: 0, y: 0, width, height }
    // 两个合成目标首次必须完整同步；之后只相差上一层写入的区域。
    // 每帧重新初始化，不能沿用上一帧或移除控件前的范围。
    let previousOutput: ReturnType<typeof scissorRect> | undefined
    for (const l of layers) {
      const clip = intersect(l.clip ?? viewport, viewport)
      const output = this.options.fullFrame
        ? clip
        : layerOutputRegion(l, width, height, this.dpr)
      if (!output || l.bounds.width <= 0 || l.bounds.height <= 0) continue
      gl.disable(gl.SCISSOR_TEST)
      // 除卷积半径，还要为折射、色散与边缘回映准备背景。
      const samplePadding = layerSamplePadding(l)
      const scaleX = horizontal.width / width,
        scaleY = vertical.height / height
      const texel = Math.max(1 / scaleX, 1 / scaleY)
      let diffuse = current.texture
      let focused = current.texture
      if (l.volume > 0 && l.blur > 0.01) {
        const target = (this.focused ??= d.target(
          horizontal.width,
          horizontal.height
        ))
        const p = this.programs.diffusion
        for (const [destination, texture, axis] of [
          [horizontal, current.texture, 0],
          [target, horizontal.texture, 1],
        ] as const) {
          d.use(p, destination, texture)
          const scale =
            axis === 0 ? horizontal.width / width : target.height / height
          const kernel = this.kernels.get(Math.min(8, 1.2 * scale))
          gl.uniform1fv(d.uniform(p, 'uWeights[0]'), kernel.weights)
          gl.uniform1fv(d.uniform(p, 'uOffsets[0]'), kernel.offsets)
          gl.uniform2f(
            d.uniform(p, 'uStep'),
            axis === 0 ? 1 / horizontal.width : 0,
            axis === 1 ? 1 / target.height : 0
          )
          this.limitPass(
            paddedRegion(
              l.bounds,
              samplePadding + 3.6 + 4 * texel,
              width,
              height
            )!,
            width,
            height,
            destination
          )
          d.draw()
        }
        focused = target.texture
      }
      if (l.blur > 0.01) {
        // 较宽的紧凑菜单在 Retina 上仍需要密集纹素采样。
        // 应拆分其高斯方差，而不是增大采样点间距。
        // 使用与几何相同的物理像素比例。小数 CSS 尺寸
        // 不应让 @2x 下的 8px 模糊超过密集核阈值。
        const sigmaX = l.blur * this.dpr
        const sigmaY = l.blur * this.dpr
        const exact =
          l.clarity < 1 &&
          horizontal.width === current.width &&
          vertical.height === current.height &&
          sigmaX <= 16 &&
          sigmaY <= 16
        const plan = exact ? diffusionPlan(sigmaX, sigmaY) : undefined
        const blurProgram = exact ? this.programs.diffusion : this.programs.blur
        const xKernel = plan && this.kernels.get(plan.sigmaX)
        const yKernel = plan && this.kernels.get(plan.sigmaY)
        const passes = plan?.passes ?? 1
        const support = plan
          ? Math.max(
              Math.ceil(3 * plan.sigmaX) / scaleX,
              Math.ceil(3 * plan.sigmaY) / scaleY
            )
          : 3 * l.blur
        // 多轮卷积的支持范围相加；额外纹素覆盖双线性插值和分数尺寸取整。
        // 各轮绘制同一扩展范围，最后只读取内部有效区域。
        const blurRegion = paddedRegion(
          l.bounds,
          samplePadding + passes * support + (2 * passes + 1) * texel,
          width,
          height
        )!
        for (let pass = 0; pass < (plan?.passes ?? 1); pass++) {
          d.use(
            blurProgram,
            horizontal,
            pass === 0 ? current.texture : vertical.texture
          )
          if (xKernel) {
            gl.uniform1fv(
              d.uniform(blurProgram, 'uWeights[0]'),
              xKernel.weights
            )
            gl.uniform1fv(
              d.uniform(blurProgram, 'uOffsets[0]'),
              xKernel.offsets
            )
          }
          gl.uniform2f(
            d.uniform(blurProgram, 'uStep'),
            exact ? 1 / horizontal.width : l.blur / width,
            0
          )
          this.limitPass(blurRegion, width, height, horizontal)
          d.draw()
          d.use(blurProgram, vertical, horizontal.texture)
          if (yKernel) {
            gl.uniform1fv(
              d.uniform(blurProgram, 'uWeights[0]'),
              yKernel.weights
            )
            gl.uniform1fv(
              d.uniform(blurProgram, 'uOffsets[0]'),
              yKernel.offsets
            )
          }
          gl.uniform2f(
            d.uniform(blurProgram, 'uStep'),
            0,
            exact ? 1 / vertical.height : l.blur / height
          )
          this.limitPass(blurRegion, width, height, vertical)
          d.draw()
        }
        diffuse = vertical.texture
      }
      d.use(this.programs.copy, next, current.texture)
      // 该复制发生在当前层之前，因此同步上一层，不能按当前层的位置裁剪。
      // 直接复用写入时的物理像素范围；按纹理宽高重新换算会在分数尺寸下漏掉一列。
      if (previousOutput && !this.options.fullFrame) {
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(...previousOutput)
      } else {
        gl.disable(gl.SCISSOR_TEST)
      }
      d.draw()
      const outputScissor = scissorRect(output, width, height, this.dpr)
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(...outputScissor)
      const p = this.programs.surface
      d.use(p, next, current.texture)
      this.shape(p, l)
      const separated = navigationFrame && l.navigationRefraction > 0.5
      gl.uniform1f(d.uniform(p, 'uNavigationContent'), separated ? 1 : 0)
      gl.uniform1f(
        d.uniform(p, 'uNavigationAtlas'),
        separated && navigationFrame.diffusionAtlas ? 1 : 0
      )
      if (separated && this.navigationTextures) {
        for (const [index, name] of [
          'uNavigationBase',
          'uNavigationText',
        ].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index)
          gl.bindTexture(gl.TEXTURE_2D, this.navigationTextures[index])
          gl.uniform1i(d.uniform(p, name), 3 + index)
        }
        const b = navigationFrame.bounds
        gl.uniform4f(
          d.uniform(p, 'uNavigationBounds'),
          b.x,
          b.y,
          b.width,
          b.height
        )
      }
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, diffuse)
      gl.uniform1i(d.uniform(p, 'uDiffuse'), 1)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, focused)
      gl.uniform1i(d.uniform(p, 'uFocused'), 2)
      gl.uniform1f(d.uniform(p, 'uVolume'), l.volume)
      gl.uniform4fv(d.uniform(p, 'uTint'), l.tint)
      gl.uniform4f(
        d.uniform(p, 'uLens'),
        l.thickness,
        l.bend,
        l.saturation,
        l.reflection
      )
      gl.uniform1f(d.uniform(p, 'uDispersion'), l.dispersion)
      gl.uniform1f(d.uniform(p, 'uLegibility'), l.legibility)
      gl.uniform1f(d.uniform(p, 'uCurvature'), l.curvature)
      gl.uniform1f(d.uniform(p, 'uEdgeDepth'), l.edgeDepth)
      gl.uniform1f(d.uniform(p, 'uRelief'), l.relief)
      gl.uniform1f(d.uniform(p, 'uEnvironment'), l.environment)
      gl.uniform1f(d.uniform(p, 'uEdgeHighlight'), l.edgeHighlight)
      gl.uniform1f(d.uniform(p, 'uRimLens'), l.rimLens)
      gl.uniform1f(d.uniform(p, 'uColorize'), l.colorize)
      gl.uniform1f(d.uniform(p, 'uSelection'), l.selection)
      gl.uniform1f(d.uniform(p, 'uContextual'), l.contextual)
      gl.uniform1f(d.uniform(p, 'uClarity'), l.clarity)
      gl.uniform1f(d.uniform(p, 'uClearGlass'), l.clearGlass)
      gl.uniform1f(d.uniform(p, 'uAdaptiveReflection'), l.adaptiveReflection)
      gl.uniform1f(d.uniform(p, 'uBodyReflection'), l.bodyReflection)
      gl.uniform1f(d.uniform(p, 'uEdgeReturn'), l.edgeReturn)
      gl.uniform1f(d.uniform(p, 'uSelectionTone'), l.selectionTone)
      d.draw()
      ;[current, next] = [next, current]
      previousOutput = outputScissor
    }
    if (foregroundFrame) {
      if (foregroundFrame.revision !== this.foregroundRevision) {
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
        try {
          gl.texImage2D(
            gl.TEXTURE_2D,
            0,
            gl.RGBA,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            foregroundFrame.source
          )
          this.foregroundRevision = foregroundFrame.revision
        } finally {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
        }
      }
    }
    if (shouldPrecomposeForeground(this.opaque, Boolean(foregroundFrame))) {
      gl.disable(gl.SCISSOR_TEST)
      gl.disable(gl.BLEND)
      const program = this.programs.foreground
      d.use(program, next, current.texture)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture)
      gl.uniform1i(d.uniform(program, 'uForeground'), 1)
      d.draw()
      ;[current, next] = [next, current]
    }
    gl.disable(gl.SCISSOR_TEST)
    if (this.opaque) {
      d.use(this.programs.copy, null, current.texture)
      d.draw()
    } else {
      const coverage = this.targets[4]
      gl.bindFramebuffer(gl.FRAMEBUFFER, coverage.framebuffer)
      gl.viewport(0, 0, this.canvas.width, this.canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      for (const l of layers) {
        const clip = this.options.fullFrame
          ? intersect(l.clip ?? viewport, viewport)
          : layerOutputRegion(l, width, height, this.dpr)
        if (!clip) continue
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(...scissorRect(clip, width, height, this.dpr))
        d.use(this.programs.mask, coverage, current.texture)
        this.shape(this.programs.mask, l)
        d.draw()
      }
      // 只绘制一次合并区域，避免重叠轨道和滑块重复增加不透明度。
      gl.disable(gl.SCISSOR_TEST)
      gl.disable(gl.BLEND)
      // 保留绘图缓冲区时，WebKit 可能保留下次透明绘制
      // 范围外的像素。先清空整个覆盖层，避免已移除的
      // 控件和移位选中胶囊残留到下一场景。
      clearTransparentOutput(gl, this.canvas.width, this.canvas.height)
      d.use(this.programs.present, null, current.texture)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, coverage.texture)
      gl.uniform1i(d.uniform(this.programs.present, 'uMask'), 1)
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture)
      gl.uniform1i(d.uniform(this.programs.present, 'uForeground'), 2)
      d.draw()
    }
    gl.disable(gl.SCISSOR_TEST)
    gl.disable(gl.BLEND)
  }
  dispose() {
    if (!this.disposed) {
      this.disposed = true
      this.device.dispose()
      this.targets = []
      this.focused = undefined
      this.kernels.clear()
    }
  }
}
