import { BackdropBlurCache } from "../plugin/cache/backdrop-blur-cache.js";
import type { GlassInspectionListener } from "../plugin/inspector/types.js";
import { blurAxes, kawase } from "../plugin/filters/blur-effects.js";
import { Device, type BufferTarget } from "./device.js";
import { uploadImageTexture, withImageUnpack } from "./pixel-transfer.js";
import { copy, blur, diffusion } from "./shaders/passes.js";
import { bindContour, ShapeMaskCache } from "../plugin/geometry/shape-mask-cache.js";
import { shapeMaskTile } from "../plugin/geometry/contour-shader.js";
import { surface, mask, present } from "./shaders/surface.js";
import { navigationBackdropGap } from "./shaders/refraction.js";
import { surfaceScalarUniforms, type Layer, type SurfaceScalar } from "./optical-types.js";
import { scissorRect, type Rect } from "../shapes/rect.js";
import { DiffusionKernelCache } from "./diffusion.js";
import {
  mergeRenderRegions,
  paddedRegion,
  targetScissor,
} from "./render-regions.js";
import { frameGrid, planOpticalFrame, type FrameGrid, type OpticalFramePlan } from "./frame-plan.js";
import { allocateTargets, createWindowTargets } from "./frame-targets.js";
import { LayerPixelCache } from "../plugin/cache/layer-cache.js";
import { SourceAtlas, atlasCopy } from "./SourceAtlas.js";
import { foreground } from "./shaders/foreground.js";
import type { ForegroundFrame, NavigationFrame } from "./frame-types.js";

export function clearTransparentOutput(gl: WebGLRenderingContext, width: number, height: number) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, width, height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

export function shouldPrecomposeForeground(opaque: boolean, hasForeground: boolean) {
  return opaque && hasForeground;
}

export type OpticalRendererOptions = {
  /** 仅用于诊断：绕过范围及局部背景上传优化，与原始完整绘制逐像素比较。 */
  fullFrame?: boolean;
};

/** 持有 GPU 资源，不持有定时器、事件处理器或应用状态。 */
export class OpticalRenderer {
  readonly device: Device;
  readonly maskCache = new ShapeMaskCache();
  private readonly backdropBlurCache = new BackdropBlurCache();
  private readonly resultCache = new LayerPixelCache();
  private inspection?: GlassInspectionListener;
  setInspector(listener?: GlassInspectionListener) {
    this.inspection = listener;
  }
  private reportFrame(startedAt: number, firstDraw: number, layers: readonly Layer[], usesNavigation = false) {
    const tile = this.navigationDiffuse?.[1];
    const epoch = this.navigationEpoch;
    const nav = usesNavigation && tile && this.navigationContent === tile.texture ? tile : undefined;
    this.inspection?.({
      startedAt, cpuMs: performance.now() - startedAt, drawCalls: this.device.drawCalls - firstDraw,
      dpr: this.dpr, layers, blurCache: this.kernels.stats, shapeCache: this.maskCache.stats,
      resultCache: this.resultCache.stats,
      backdropBlurCache: this.backdropBlurCache.stats,
      backdropBlurTile: this.backdropBlurCache.latestTile,
      resultTiles: this.resultCache.inspectionTiles,
      shapeTiles: this.maskCache.inspectionTiles,
      navigationBlurTile: nav && {
        key: String(epoch), width: nav.width, height: nav.height,
        getFramebuffer: () => !this.disposed && this.navigationEpoch === epoch &&
          this.navigationInputs && this.navigationDiffuse?.[1] === nav &&
          this.navigationContent === nav.texture ? nav.framebuffer : undefined,
      },
    });
  }
  private programs: Record<string, WebGLProgram> = {};
  private readonly surfaceScalars: ReadonlyArray<{
    field: SurfaceScalar;
    location: WebGLUniformLocation | null;
  }>;
  private source: WebGLTexture;
  private foregroundTexture: WebGLTexture;
  private foregroundRevision = -1;
  private targets?: ReturnType<typeof createWindowTargets>;
  private focused?: BufferTarget;
  private dpr = 1;
  private uploaded = false;
  private disposed = false;
  private textureLimit = 4096;
  private kernels = new DiffusionKernelCache();
  private navigationTextures: WebGLTexture[] = [];
  private navigationDiffuse?: readonly [BufferTarget, BufferTarget];
  private navigationContent?: WebGLTexture;
  private navigationEpoch = 0;
  private navigationInputs?: { base: TexImageSource; content: TexImageSource; key: string };
  private sourceAtlas = new SourceAtlas();
  private sourceRevision = -1;
  constructor(
    readonly canvas: HTMLCanvasElement,
    private opaque = false,
    private pixelRatio?: number,
    private options: OpticalRendererOptions = {},
  ) {
    const d = (this.device = new Device(canvas));
    try {
      // 设备能力在当前上下文生命周期内不变，避免每帧同步查询 GPU。
      this.textureLimit = Math.min(
        4096,
        d.gl.getParameter(d.gl.MAX_TEXTURE_SIZE),
        d.gl.getParameter(d.gl.MAX_RENDERBUFFER_SIZE),
      );
      this.source = d.texture();
      this.foregroundTexture = d.texture("rgba");
      for (const [name, code] of Object.entries({
        copy,
        atlasCopy,
        blur,
        diffusion,
        kawase,
        surface,
        shapeMaskTile,
        mask,
        present,
        foreground,
      }))
        this.programs[name] = d.compile(code);
      this.surfaceScalars = surfaceScalarUniforms.map(({ field, uniform }) => ({
        field, location: d.uniform(this.programs.surface, uniform),
      }));
    } catch (error) {
      d.dispose();
      throw error;
    }
  }
  private resize(grid: FrameGrid) {
    this.dpr = grid.dpr;
    const targets = this.targets;
    if (
      targets &&
      this.canvas.width === grid.targetWidth && this.canvas.height === grid.targetHeight &&
      targets.scene.width === grid.targetWidth && targets.scene.height === grid.targetHeight &&
      targets.horizontal.width === grid.blurWidth && targets.horizontal.height === grid.blurHeight
    ) return targets;
    this.resultCache.clear(this.device);
    this.backdropBlurCache.clear(this.device);
    this.targets = undefined;
    if (targets) {
      for (const target of Object.values(targets)) if (target) this.device.release(target);
    }
    if (this.focused) this.device.release(this.focused);
    this.focused = undefined;
    const next = createWindowTargets(this.device, grid, this.opaque);
    this.canvas.width = grid.targetWidth;
    this.canvas.height = grid.targetHeight;
    this.targets = next;
    return next;
  }
  private shape(program: WebGLProgram, l: Layer) {
    bindContour(this.device, program, l, this.dpr, this.maskCache.peek(l, this.dpr));
    const gl = this.device.gl;
    const uniform = (name: string) => this.device.uniform(program, name);
    const shadow = l.outerShadow;
    gl.uniform4f(uniform("uOuterShadow"), shadow?.[0] ?? 0, shadow?.[1] ?? 0, shadow?.[2] ?? 0, shadow?.[3] ?? 0);
    gl.uniform1f(uniform("uShadowOpacity"), shadow ? l.tint[3] : -1);
    const rim = l.rimLight;
    gl.uniform2f(uniform("uRimLight"), rim?.[0] ?? 0, rim?.[1] ?? 0);
    const glow = l.pressGlow;
    gl.uniform4f(uniform("uPressGlow"), glow?.[0] ?? 0, glow?.[1] ?? 0, glow?.[2] ?? 0, 0);
    const ramp = l.progressiveBlur && blurAxes[l.progressiveBlur];
    this.device.gl.uniform2f(this.device.uniform(program, "uBlurRamp"), ramp?.[0] ?? 0, ramp?.[1] ?? 0);
  }
  prepareFrame(width: number, height: number, layers: Layer[], pixelRatio = this.pixelRatio) {
    const ratio = pixelRatio ?? (globalThis.devicePixelRatio || 1);
    const grid = frameGrid(width, height, ratio, this.textureLimit);
    const plan = planOpticalFrame(grid, layers, this.opaque, Boolean(this.options.fullFrame));
    return {
      hasVisibleLayers: plan.passes.length > 0,
      needsNavigation: plan.needsNavigation,
      samplingRegions: plan.samplingRegions,
      draw: (input: TexImageSource, updateSource = true, foreground?: ForegroundFrame, navigation?: NavigationFrame) =>
        this.drawFrame(plan, input, updateSource, foreground, navigation),
    };
  }

  samplingRegions(width: number, height: number, layers: Layer[]) {
    return this.prepareFrame(width, height, layers).samplingRegions;
  }

  private diffuseNavigation(frame: NavigationFrame) {
    const d = this.device, gl = d.gl;
    const source = this.navigationTextures[1];
    if (!frame.blur) return source;
    const tileWidth = Math.ceil(frame.bounds.width);
    const width = tileWidth * (frame.diffusionAtlas ? 2 : 1);
    const height = Math.ceil(frame.bounds.height);
    if (this.navigationDiffuse?.[0].width !== width || this.navigationDiffuse[0].height !== height) {
      this.navigationDiffuse?.forEach((target) => d.release(target));
      this.navigationDiffuse = undefined;
      this.navigationDiffuse = allocateTargets(d, (target) => [target(width, height), target(width, height)] as const);
    }
    // 局部纹理为 CSS 像素，不随整窗 DPR 或面板降采样改变模糊强度。
    gl.disable(gl.SCISSOR_TEST);
    const program = this.programs.diffusion;
    for (const axis of [0, 1]) {
      const target = this.navigationDiffuse[axis];
      d.use(program, target, axis === 0 ? source : this.navigationDiffuse[0].texture);
      const scale = axis === 0 ? tileWidth / frame.bounds.width : height / frame.bounds.height;
      const kernel = this.kernels.get(Math.min(8, frame.blur * scale));
      gl.uniform1fv(d.uniform(program, "uWeights[0]"), kernel.weights);
      gl.uniform1fv(d.uniform(program, "uOffsets[0]"), kernel.offsets);
      gl.uniform2f(d.uniform(program, "uStep"), axis === 0 ? 1 / width : 0, axis === 1 ? 1 / height : 0);
      d.draw();
    }
    return this.navigationDiffuse[1].texture;
  }

  render(
    width: number,
    height: number,
    input: TexImageSource,
    layers: Layer[],
    updateSource = true,
    foregroundFrame?: ForegroundFrame,
    navigationFrame?: NavigationFrame,
  ) {
    this.prepareFrame(width, height, layers).draw(input, updateSource, foregroundFrame, navigationFrame);
  }

  private drawFrame(
    frame: OpticalFramePlan,
    input: TexImageSource,
    updateSource: boolean,
    foregroundFrame?: ForegroundFrame,
    navigationFrame?: NavigationFrame,
  ) {
    if (this.disposed) throw new Error("Renderer disposed");
    const d = this.device, gl = d.gl;
    if (gl.isContextLost()) {
      this.resultCache.clear(d);
      this.backdropBlurCache.clear(d);
      throw new Error("Glass context lost");
    }
    const { grid, viewport, passes, outputs, samplingRegions } = frame;
    const { width, height } = grid;
    if (width <= 0 || height <= 0) return;
    const startedAt = this.inspection ? performance.now() : 0;
    const firstDraw = this.device.drawCalls;
    const targets = this.resize(grid);
    let { scene: current, scratch: next } = targets;
    const { horizontal, vertical, backdrop } = targets;
    const reads = samplingRegions ?? [viewport];
    // Blur targets can have different x/y scales when a fractional viewport is downsampled.
    const limitPass = (region: Rect | null, target: BufferTarget) => {
      if (frame.fullFrame || !region) {
        gl.disable(gl.SCISSOR_TEST);
        return;
      }
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...targetScissor(region, width, height, target.width, target.height));
    };
    const sourceFrame = this.sourceAtlas.prepare(
      input,
      width,
      height,
      samplingRegions,
      updateSource || !this.uploaded,
      this.textureLimit,
    );
    const navigationKey = frame.needsNavigation && navigationFrame
      ? JSON.stringify([navigationFrame.revision, navigationFrame.bounds, navigationFrame.blur, navigationFrame.diffusionAtlas]) : undefined;
    if (navigationFrame && navigationKey && (updateSource || this.navigationInputs?.key !== navigationKey ||
      this.navigationInputs.base !== navigationFrame.base || this.navigationInputs.content !== navigationFrame.content)) {
      this.navigationInputs = undefined;
      withImageUnpack(gl, () => {
        for (const [index, source] of [navigationFrame.base, navigationFrame.content].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index);
          const texture = (this.navigationTextures[index] ??= d.texture());
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        }
      });
      this.navigationContent = this.diffuseNavigation(navigationFrame);
      this.navigationInputs = { base: navigationFrame.base, content: navigationFrame.content, key: navigationKey };
      this.navigationEpoch++;
    }
    if (sourceFrame.revision !== this.sourceRevision) {
      uploadImageTexture(gl, gl.TEXTURE0, this.source, sourceFrame.source);
      this.sourceRevision = sourceFrame.revision;
      this.uploaded = true;
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    if (sourceFrame.tiles) {
      const p = this.programs.atlasCopy;
      d.use(p, current, this.source);
      const atlas = sourceFrame.source as HTMLCanvasElement;
      gl.uniform2f(d.uniform(p, "uAtlasSize"), atlas.width, atlas.height);
      for (const tile of sourceFrame.tiles) {
        const b = tile.world,
          t = tile.atlas;
        gl.uniform4f(
          d.uniform(p, "uWorld"),
          b.x / width,
          1 - (b.y + b.height) / height,
          b.width / width,
          b.height / height,
        );
        gl.uniform4f(
          d.uniform(p, "uTile"),
          t.x / atlas.width,
          1 - (t.y + t.height) / atlas.height,
          t.width / atlas.width,
          t.height / atlas.height,
        );
        limitPass(tile.output, current);
        d.draw();
      }
    } else {
      d.use(this.programs.copy, current, this.source);
      for (const region of reads) {
        limitPass(region, current);
        d.draw();
      }
    }
    // Save only pixels that could reach a glass silhouette. The transparent
    // resolve uses the same texels the surface pass saw, including packed inputs.
    if (backdrop && outputs.length) {
      d.use(this.programs.copy, backdrop, current.texture);
      gl.enable(gl.SCISSOR_TEST);
      for (const region of outputs) {
        gl.scissor(...scissorRect(region, width, height, this.dpr));
        d.draw();
      }
    }
    // 每个新帧都重新初始化当前采样区，不沿用旧背景；
    // 两个合成目标同步后只相差上一层写入的物理像素区域。
    const tickets = this.resultCache.plan(d, frame, this.sourceRevision, navigationFrame ? this.navigationEpoch : 0);
    const blurTickets = this.backdropBlurCache.plan(d, frame, this.sourceRevision, this.resultCache);
    let previousOutput: ReturnType<typeof scissorRect> | undefined;
    for (const [index, { layer: l, output, blur, focus, usesNavigation }] of passes.entries()) {
      d.use(this.programs.copy, next, current.texture);
      // 该复制发生在当前层之前，因此同步上一层，不能按当前层的位置裁剪。
      // 直接复用写入时的物理像素范围；按纹理宽高重新换算会在分数尺寸下漏掉一列。
      if (previousOutput && !frame.fullFrame) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...previousOutput);
        d.draw();
      } else {
        for (const region of reads) {
          limitPass(region, next);
          d.draw();
        }
      }
      this.maskCache.prepare(d, this.programs.shapeMaskTile, current.texture, l, this.dpr, this.textureLimit);
      const outputScissor = scissorRect(output, width, height, this.dpr);
      const ticket = tickets?.[index];
      if (ticket && this.resultCache.restore(d, ticket, next)) {
        [current, next] = [next, current];
        previousOutput = outputScissor;
        continue;
      }
      gl.disable(gl.SCISSOR_TEST);
      let diffuse = current.texture;
      let focused = current.texture;
      if (focus) {
        const target = (this.focused ??= d.target(horizontal.width, horizontal.height));
        const p = this.programs.diffusion;
        for (const [destination, texture, axis] of [
          [horizontal, current.texture, 0],
          [target, horizontal.texture, 1],
        ] as const) {
          d.use(p, destination, texture);
          const kernel = this.kernels.get(axis === 0 ? focus.sigmaX : focus.sigmaY);
          gl.uniform1fv(d.uniform(p, "uWeights[0]"), kernel.weights);
          gl.uniform1fv(d.uniform(p, "uOffsets[0]"), kernel.offsets);
          gl.uniform2f(
            d.uniform(p, "uStep"),
            axis === 0 ? 1 / horizontal.width : 0,
            axis === 1 ? 1 / target.height : 0,
          );
          limitPass(focus.region, destination);
          d.draw();
        }
        focused = target.texture;
      }
      const blurTicket = blurTickets?.[index];
      const lastBlurTarget = blur?.offsets && blur.offsets.length % 2 === 1 ? horizontal : vertical;
      const reuseBlur = blurTicket && this.backdropBlurCache.restore(d, blurTicket, lastBlurTarget);
      if (reuseBlur) {
        diffuse = lastBlurTarget.texture;
      } else if (blur?.offsets) {
        const program = this.programs.kawase;
        for (const [i, step] of blur.offsets.entries()) {
          const target = i % 2 === 0 ? horizontal : vertical;
          d.use(program, target, diffuse);
          gl.uniform2f(d.uniform(program, "uStep"), step / width, step / height);
          limitPass(blur.region, target);
          d.draw();
          diffuse = target.texture;
        }
      } else if (blur) {
        const { kernel, passes, region } = blur;
        const blurProgram = kernel ? this.programs.diffusion : this.programs.blur;
        const xKernel = kernel && this.kernels.get(kernel.sigmaX);
        const yKernel = kernel && this.kernels.get(kernel.sigmaY);
        for (let pass = 0; pass < passes; pass++) {
          d.use(blurProgram, horizontal, pass === 0 ? current.texture : vertical.texture);
          if (xKernel) {
            gl.uniform1fv(d.uniform(blurProgram, "uWeights[0]"), xKernel.weights);
            gl.uniform1fv(d.uniform(blurProgram, "uOffsets[0]"), xKernel.offsets);
          }
          gl.uniform2f(
            d.uniform(blurProgram, "uStep"),
            kernel ? 1 / horizontal.width : l.blur / width,
            0,
          );
          limitPass(region, horizontal);
          d.draw();
          d.use(blurProgram, vertical, horizontal.texture);
          if (yKernel) {
            gl.uniform1fv(d.uniform(blurProgram, "uWeights[0]"), yKernel.weights);
            gl.uniform1fv(d.uniform(blurProgram, "uOffsets[0]"), yKernel.offsets);
          }
          gl.uniform2f(
            d.uniform(blurProgram, "uStep"),
            0,
            kernel ? 1 / vertical.height : l.blur / height,
          );
          limitPass(region, vertical);
          d.draw();
        }
        diffuse = vertical.texture;
      }
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(...outputScissor);
      if (blurTicket && !reuseBlur) this.backdropBlurCache.capture(d, blurTicket, lastBlurTarget);
      const p = this.programs.surface;
      d.use(p, next, current.texture);
      this.shape(p, l);
      // 选中胶囊折射下方已经绘制的托盘，轮播按钮则折射自己所在的壁纸。
      const separated = usesNavigation && navigationFrame;
      gl.uniform1f(d.uniform(p, "uBackdropGap"), l.backdropGap ?? l.bounds.height * navigationBackdropGap);
      gl.uniform1f(d.uniform(p, "uNavigationContent"), separated ? 1 : 0);
      gl.uniform1f(
        d.uniform(p, "uNavigationAtlas"),
        separated && navigationFrame.diffusionAtlas ? 1 : 0,
      );
      if (separated) {
        for (const [index, name] of ["uNavigationBase", "uNavigationText"].entries()) {
          gl.activeTexture(gl.TEXTURE0 + 3 + index);
          gl.bindTexture(gl.TEXTURE_2D, index === 1 ? this.navigationContent! : this.navigationTextures[0]);
          gl.uniform1i(d.uniform(p, name), 3 + index);
        }
        const b = navigationFrame.bounds;
        gl.uniform4f(d.uniform(p, "uNavigationBounds"), b.x, b.y, b.width, b.height);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, diffuse);
      gl.uniform1i(d.uniform(p, "uDiffuse"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, focused);
      gl.uniform1i(d.uniform(p, "uFocused"), 2);
      for (const { field, location } of this.surfaceScalars) gl.uniform1f(location, l[field]);
      gl.uniform4fv(d.uniform(p, "uTint"), l.tint);
      gl.uniform4fv(d.uniform(p, "uGlassTint"), l.glassTint);
      gl.uniform4f(d.uniform(p, "uLens"), l.thickness, l.bend, l.saturation, l.reflection);
      d.draw();
      if (ticket) this.resultCache.capture(d, ticket, next);
      [current, next] = [next, current];
      previousOutput = outputScissor;
    }
    if (foregroundFrame && foregroundFrame.revision !== this.foregroundRevision) {
      uploadImageTexture(gl, gl.TEXTURE1, this.foregroundTexture, foregroundFrame.source);
      this.foregroundRevision = foregroundFrame.revision;
    }
    if (shouldPrecomposeForeground(this.opaque, Boolean(foregroundFrame))) {
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      const program = this.programs.foreground;
      d.use(program, next, current.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture);
      gl.uniform1i(d.uniform(program, "uForeground"), 1);
      d.draw();
      [current, next] = [next, current];
    }
    gl.disable(gl.SCISSOR_TEST);
    if (!backdrop) {
      d.use(this.programs.copy, null, current.texture);
      d.draw();
    } else {
      // Surface composition is finished; the spare color target can hold the mask.
      const coverage = next;
      gl.bindFramebuffer(gl.FRAMEBUFFER, coverage.framebuffer);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const { layer: l, output } of passes) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(...scissorRect(output, width, height, this.dpr));
        d.use(this.programs.mask, coverage, current.texture);
        this.shape(this.programs.mask, l);
        d.draw();
      }
      // 只绘制一次合并区域，避免重叠轨道和滑块重复增加不透明度。
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      // 保留绘图缓冲区时，WebKit 可能保留下次透明绘制
      // 范围外的像素。先清空整个覆盖层，避免已移除的
      // 控件和移位选中胶囊残留到下一场景。
      clearTransparentOutput(gl, this.canvas.width, this.canvas.height);
      d.use(this.programs.present, null, current.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, coverage.texture);
      gl.uniform1i(d.uniform(this.programs.present, "uMask"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.foregroundTexture);
      gl.uniform1i(d.uniform(this.programs.present, "uForeground"), 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, backdrop.texture);
      gl.uniform1i(d.uniform(this.programs.present, "uBackdrop"), 3);
      const fullPresent = frame.fullFrame || (foregroundFrame && !foregroundFrame.bounds);
      const foregroundBounds = (foregroundFrame?.bounds ?? []).flatMap((bounds) => {
        const region = paddedRegion(bounds, 1 / this.dpr, width, height);
        return region ? [region] : [];
      });
      const regions = fullPresent
        ? [viewport]
        : mergeRenderRegions([...outputs, ...foregroundBounds]);
      for (const region of regions) {
        // 输出和 mask 使用同一几何换算，避免小数尺寸漏掉最外侧抗锯齿像素。
        if (fullPresent) gl.disable(gl.SCISSOR_TEST);
        else {
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(...scissorRect(region, width, height, this.dpr));
        }
        d.draw();
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    if (this.inspection) this.reportFrame(startedAt, firstDraw, passes.map((pass) => pass.layer), frame.needsNavigation && Boolean(navigationFrame));
  }
  clearOutput() {
    const startedAt = this.inspection ? performance.now() : 0;
    const firstDraw = this.device.drawCalls;
    const gl = this.device.gl;
    gl.disable(gl.SCISSOR_TEST);
    clearTransparentOutput(gl, this.canvas.width, this.canvas.height);
    this.sourceAtlas.dispose();
    this.uploaded = false;
    this.sourceRevision = this.foregroundRevision = -1;
    this.navigationInputs = undefined;
    this.resultCache.clear(this.device);
    this.backdropBlurCache.clear(this.device);
    if (this.inspection) this.reportFrame(startedAt, firstDraw, []);
  }

  dispose() {
    if (!this.disposed) {
      this.disposed = true;
      this.inspection = undefined;
      this.maskCache.clear(this.device);
      this.resultCache.clear(this.device);
      this.backdropBlurCache.clear(this.device);
      this.navigationInputs = undefined;
      this.device.dispose();
      this.targets = undefined;
      this.focused = undefined;
      this.navigationDiffuse = undefined;
      this.navigationContent = undefined;
      this.navigationTextures = [];
      this.kernels.clear();
      this.sourceAtlas.dispose();
    }
  }
}
