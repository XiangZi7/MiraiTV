# Stillframe glass source record — 2026-09-22

Current rendering is organized under `renderer/` and `renderer/shaders/`: device/resource management,
fullscreen passes, analytic thickness-field normals, Snell refraction,
fixed Fresnel/specular lighting, clipped transparent presentation, and bounded
numerical motion. No Goose renderer, shaders, compiled bundle, type declarations,
spring code or velocity tracker is imported or included in the current source.

Navigation, buttons, switches, sliders and photograph controls use this core.
React/Radix retains input, focus and accessible state. Existing application
measurement, frame scheduling and input orchestration code is retained where
it was host-written; obsolete vendor-specific adapters have been removed.

Earlier integration and adaptation records remain in
`docs/history/glass-provenance-before-2026-09-22.md`; historical licenses remain
in `licenses/`. They describe previous revisions, not a runtime dependency.
This migration does not relicense previously distributed code or assert legal
clearance. The implementation was developed with prior exposure to the reference
projects and is not represented as an isolated clean-room process.

On 2026-09-24 Hyalite by VII-Cae (VII), commit
`b9f27192a7256bf5295bf027b582b86864f9b59d`, was read as a reference for
continuous refractive image mapping. No Hyalite code or dependency is included.
The navigation's new `core/refraction.ts` uses an independently written cubic
shoulder and analytic ray derivative in the existing WebGL pipeline; it does
not reproduce Hyalite's profile tables, SVG filters or browser-specific passes.
See `docs/superpowers/plans/2026-09-24-hyalite-refraction-audit.md` for the limits
of the comparison.

2026-10-14：再次检查 Hyalite 的同一提交，以及 martin65536/liquid-glass-webgl
提交 `0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80` 中的 `element.ts`、
`element-utils.ts`、`highlight.ts` 和玻璃预设。菜单新增独立的 `core/clear-glass.ts`，
采用自行推导的有界四次截面及解析光路导数，分开处理主体能量、色度和窄边缘光照。
方向场圆角大于覆盖轮廓圆角，以平滑直边与圆角的折射方向。这些修改受到参考项目
光学分层与方向场处理的启发；没有复制它们的着色器、查找表、SVG 滤镜或运行时。
Hyalite 标注 MIT；本次读取的 liquid-glass-webgl 提交标注 AGPL-3.0，不能与早期
Goose 参考的 Apache-2.0 记录混用。此记录不作独立无接触开发或法律清理声明。

2026-10-20：阅读 Glass-HQ/liquid-glass（MIT），提交
`9f5bfc7daa7be5d20a41b94d841b8f065de655fc`。重点对照 `gpu/maps.wgsl`、
`gpu/index.ts` 的形状场与光照分层，`dom/maps.ts`、`dom/map-store.ts` 的复用与
缓存边界，以及 `dom/sampling-bounds.ts`、`dom/filter-groups.ts` 的采样范围预算。
在 Stillframe 原有 WebGL 管线中接通局部表面/模糊裁剪，按上一层实际写入范围同步
双缓冲，并增加精确 sigma 的有界模糊核缓存。保留原有材质、着色器及逐帧背景采样。
没有复制其 WGSL、SVG 滤镜、形状映射或持久化实现，也没有引入该包或 WebGPU 依赖。
该项目声明 Safari 大区域 SVG 滤镜性能存在限制，因此不将其渲染后端直接移入桌面应用。
验证方法和结果见 `docs/validation/glass-kernel-2026-10-20.md`。

The generated SVG in `tests/fixtures/assets/optical-test.svg` and generated
stripe test canvases replace the third-party moon photograph for validation.
Other application dependencies and wallpaper assets retain their own terms;
see `THIRD_PARTY.md`. No whole-project MIT declaration has been made.

2026-10-22：复核 WaifuX 提交 `30476471e56e8c00f17cd465345d8fd912ae88a6` 的
`TopNavigationBar.swift` 与 `LiquidGlassDesignSystem.swift`。其导航调用系统原生
`glassEffect`，未公开折射公式。本次按用户确认的可见表现，在自有内核加入导航局部
图片/文字分层采样：图片保持正向，文字及标签底色经过窄边缘回折。没有复制其 Swift
或系统着色器，也不将此分层方式描述为苹果的内部算法。

MiraiTV host adaptation (2026-10-23): `src/displacement.ts` evaluates the
pinned clear-glass quartic shoulder ray as a reusable displacement field for
native browser backdrop composition. It is an additional adapter, not a
modification to the sixteen kernel/type sources recorded in provenance.json.
The native integration encodes its two displacement axes in alpha to avoid
image color-profile transforms changing the neutral coordinate.

2026-11-24: refreshed from the current local Stillframe working tree, including uncommitted dual-interface navigation refraction, reflection/transmission updates, precise diffusion and SourceAtlas. The provenance manifest records the base commit and byte hashes of this exact snapshot. MiraiTV adapter code remains separate.

2026-11-30: added the local Stillframe working-tree `src/glass/motion/spring.ts`
as `src/motion/spring.ts`, unchanged byte-for-byte. This is Stillframe's separate
press/navigation/critical-damping solver; no external reference spring code or
framework adapter is introduced. Its source hash and snapshot scope are recorded
in `provenance.json`. JavaScript and declarations are exported through the package
entry point; optical parameters are unchanged.

2026-12-02: refreshed 38 framework-independent source files from the local
Stillframe working tree, including its frame planner, cache/contour/filter
plugins, preset tools and motion scheduler. `currentSources` in provenance.json
identifies this exact snapshot; it includes uncommitted upstream work. MiraiTV's
Vue integration and native displacement adapters remain separate.

The upstream source record added on 2026-11-30 and 2026-12-01 describes further
comparison with martin65536/liquid-glass-webgl at
`0b90f9fc1cea8c7e59825f9aff1cbb96674b5b80`. It attributes the frame planning,
continuous contours, inset shadows, strokes, Kawase/progressive filtering and
layer caching to Stillframe's existing sampling/compositing pipeline, without
adding the reference project's source or dependency. This migration preserves
that provenance statement; it is not a new clean-room or legal-clearance claim.

2026-12-02 subsequent refresh: synchronized six changed kernel files and added
`renderer/pixel-transfer.ts` from the same local Stillframe tree. The current
39-file manifest supersedes the earlier 38-file snapshot for source hashes.
