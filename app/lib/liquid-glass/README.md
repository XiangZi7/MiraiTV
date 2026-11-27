# StillFrame liquid glass

MiraiTV imports the checked-in ESM in `packages/stillframe-glass/dist/`. `provenance.json` records the vendored Stillframe snapshot. The latest snapshot includes the local Stillframe working-tree changes; every vendored file is recorded with its SHA256 and verified against that snapshot. The DOM adapter and reusable displacement-field generator are maintained separately from those kernel sources.

## Chromium navigation: one live scene

`context/navigation-layers.js` builds one inert, aria-hidden mirror of nearby page sections for `.header-shell` and `.mobile-dock`. Text, images and SVG/mask icons retain their natural compositing order and colors. The real navigation foreground stays interactive and sharp. The historical `data-stillframe-separated` attribute now means a mirrored navigation backdrop is active, not two content planes.

`shapes/navigation-optics.js` is an independent navigation field, visually informed by [Liquid Glass — WebGL Port](https://github.com/martin65536/liquid-glass-webgl) without copying its shaders. Its implementation uses a cubic contour band with zero slope at both ends; compression along the contour normal stays at most .585 to keep sampling forward. A small tangential component also bends vertical background lines along the top and bottom. The normal displacement is capped at 9px and reaches about 7.5px at a 64px header. The center has no displacement. One shared field prevents text/image parallax. Navigation body diffusion is 8px. A rim mask blends this with a 1.2px blur at the contour. Non-navigation surfaces retain their prior blur settings. A milky neutral tint mutes the backdrop and an inset highlight softens the glass contour. Alpha-encoded maps avoid monitor/image color-profile drift. The navigation filter builds both sampling coordinates from the alpha maps and applies them together. This is an approximation through native filters, not the reference WebGL lighting pipeline.

The homepage mirrors sections rather than serializing/capturing the full document. Each lens retains a small neighboring cache and prebuilds nearby tiles in idle time. Scrolling moves existing scenes in one requestAnimationFrame; source attributes, text, image changes, transitions and nested scroll positions are synchronized, with initial offsets restored after mirror insertion and layout. Only intersecting canvas content is refreshed; ambient canvas copies are cropped to the sampled strip. There is no html2canvas capture, screenshot upload or async page-texture refresh on this navigation path. New cold tiles can still need synchronous creation when scrolling beyond the warmed neighborhood.

Watchers are reference counted. Stop removes SVG definitions, mirror layers, observers, listeners, pending animation/idle callbacks and injected styles. Route changes discard old source tiles and update page classes/scoped-style context. Repeated mirrors remain outside the accessibility tree and cannot receive input.

## Other surfaces and browsers

Other Chromium surfaces continue to use live SVG backdrop filters. Unsupported browsers retain `renderer/runtime.js` (html2canvas/WebGL), using the updated Stillframe optical kernel and navigation material. This retained path uses the Stillframe snapshot, not the new navigation-only contour model. The reference shader and its renderer are not dependencies. Reduced-transparency preference keeps the CSS fallback. The Nuxt plugin owns the watcher and disposes it on unmount/HMR.

## Build

```sh
pnpm build:glass
pnpm typecheck
pnpm build
```
