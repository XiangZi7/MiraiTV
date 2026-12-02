/** 以物理纹理像素为单位，通过精确双线性配对实现离散高斯核。
 * 固定为 sigma 的采样间距会在半径或 DPR 增大时漏采细线。 */
export declare function diffusionKernel(sigma: number): {
    weights: Float32Array<ArrayBuffer>;
    offsets: Float32Array<ArrayBuffer>;
};
/** 同一材质会逐帧使用相同的核；精确键值避免量化后出现模糊跳变。
 * 缓存随渲染器释放，最多保留 32 项，防止连续调参无限增长。返回数组只读使用。 */
export declare class DiffusionKernelCache {
    private entries;
    private hits;
    private misses;
    private evictions;
    get stats(): {
        hits: number;
        misses: number;
        evictions: number;
        entries: number;
        bytes: number;
        sigmas: number[];
    };
    get(sigma: number): {
        weights: Float32Array<ArrayBuffer>;
        offsets: Float32Array<ArrayBuffer>;
    };
    clear(): void;
}
/** 多次渲染的高斯方差可相加。每次采样始终覆盖相邻纹素。 */
export declare function diffusionPlan(sigmaX: number, sigmaY: number): {
    passes: number;
    sigmaX: number;
    sigmaY: number;
};
