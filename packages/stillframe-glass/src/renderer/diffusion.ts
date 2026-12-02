/** 以物理纹理像素为单位，通过精确双线性配对实现离散高斯核。
 * 固定为 sigma 的采样间距会在半径或 DPR 增大时漏采细线。 */
export function diffusionKernel(sigma: number) {
  if (!Number.isFinite(sigma) || sigma <= 0 || sigma > 8)
    throw new RangeError("Paired diffusion supports physical sigma in (0, 8]");
  const radius = Math.ceil(sigma * 3);
  const raw = Array.from({ length: radius + 1 }, (_, i) => Math.exp(-0.5 * (i / sigma) ** 2));
  const sum = raw[0] + 2 * raw.slice(1).reduce((a, b) => a + b, 0);
  const weights = new Float32Array(13),
    offsets = new Float32Array(13);
  weights[0] = raw[0] / sum;
  for (let i = 1, p = 1; i <= radius; i += 2, p++) {
    const a = raw[i],
      b = raw[i + 1] ?? 0;
    weights[p] = (a + b) / sum;
    offsets[p] = i + b / (a + b);
  }
  return { weights, offsets };
}

/** 同一材质会逐帧使用相同的核；精确键值避免量化后出现模糊跳变。
 * 缓存随渲染器释放，最多保留 32 项，防止连续调参无限增长。返回数组只读使用。 */
export class DiffusionKernelCache {
  private entries = new Map<number, ReturnType<typeof diffusionKernel>>();

  private hits = 0;
  private misses = 0;
  private evictions = 0;
  get stats() {
    let bytes = 0;
    for (const entry of this.entries.values()) bytes += entry.weights.byteLength + entry.offsets.byteLength;
    return { hits: this.hits, misses: this.misses, evictions: this.evictions, entries: this.entries.size, bytes, sigmas: [...this.entries.keys()] };
  }

  get(sigma: number) {
    let kernel = this.entries.get(sigma);
    if (kernel) this.hits++;
    else {
      kernel = diffusionKernel(sigma);
      this.misses++;
    }
    this.entries.delete(sigma);
    this.entries.set(sigma, kernel);
    if (this.entries.size > 32) {
      this.entries.delete(this.entries.keys().next().value!);
      this.evictions++;
    }
    return kernel;
  }

  clear() {
    this.entries.clear();
  }
}

/** 多次渲染的高斯方差可相加。每次采样始终覆盖相邻纹素。 */
export function diffusionPlan(sigmaX: number, sigmaY: number) {
  if (![sigmaX, sigmaY].every((value) => Number.isFinite(value) && value > 0 && value <= 16))
    throw new RangeError("Dense diffusion supports physical sigma in (0, 16]");
  const passes = Math.ceil((Math.max(sigmaX, sigmaY) / 8) ** 2);
  return {
    passes,
    sigmaX: sigmaX / Math.sqrt(passes),
    sigmaY: sigmaY / Math.sqrt(passes),
  };
}
