# @miraitv/stillframe-glass

Standalone ESM distribution of StillFrame's optical kernel. Base source commit, latest local working-tree snapshot metadata and per-file hashes are recorded in `provenance.json`; source history remains in `NOTICE.md`.

The package groups draw calls and GPU resources under `src/renderer/`, GLSL under `src/renderer/shaders/`, geometry under `src/shapes/`, materials under `src/catalog/` and context configuration under `src/context/`. The public entry remains `dist/index.js`. The provenance file records both the original source hashes and the relocated package paths.

From the repository root, run `pnpm build:glass` to rebuild JavaScript, source maps and declarations. No local StillFrame checkout is needed after this snapshot.

```js
import { OpticalRenderer, layer } from './dist/index.js'
const renderer = new OpticalRenderer(canvas, false)
renderer.render(width, height, backgroundCanvas, [
  layer({ x: 20, y: 20, width: 300, height: 64 }, { clearGlass: 1 }),
])
// Release GPU resources when the host unmounts.
renderer.dispose()
```

The host supplies background pixels and DOM orchestration. This package has no runtime framework dependencies and does not capture a page itself. Importing it is safe during SSR; constructing a renderer requires a browser canvas with WebGL.

## Springs

`src/motion/spring.ts` is a byte-identical snapshot of Stillframe's independent
spring solver. Its public API and `Spring` type are exported from `dist/index.js`
and `dist/index.d.ts`; it has no DOM, timer or framework dependencies.

```js
import {
  NAVIGATION_SPRING, createSpringTransition, prepareSpringStep, stepSpring,
} from './dist/index.js'

const transition = createSpringTransition(NAVIGATION_SPRING)
const x = { value: 0, velocity: 0 }
// Call once per frame/model, then reuse coefficients for all animated axes.
prepareSpringStep(transition, elapsedMilliseconds / 1000)
stepSpring(x, targetX, transition)
// Stop scheduling when every axis has reached its target with velocity === 0.
```

`PRESS_SPRING` preserves the original four-substep press trajectory;
`NAVIGATION_SPRING` uses the underdamped analytic solution. `springStep` is the
immutable press convenience API; `criticalStep` provides critical damping with
an optional reusable result object. Elapsed time is in seconds. Hosts own frame
scheduling, DOM updates, reduced-motion handling and cleanup. Exporting these
functions alone does not replace a host's existing CSS transitions.

## 2026-12-02 core snapshot

The package now includes Stillframe's frame planning and render-target management,
background-blur and finished-layer caches, continuous contour masks, optional
progressive/Kawase blur, preset utilities and inspection types. `currentSources`
in `provenance.json` records the SHA-256 hashes of all 39 upstream source files.
MiraiTV's displacement/navigation adapters remain separate from this snapshot.

Existing `OpticalRenderer.render(...)` calls remain supported. Layer caches are
opt-in through `cacheId` / `cacheBackdrop`; contour and filter options likewise
require host configuration. These WebGL options do not automatically replace the
native SVG navigation backend or change existing material defaults.

`createMotionDriver`, `notifyAfterMotionCommit` and `sliderGlideTarget` are also
exported, alongside the independent spring solver. The Vue host still owns
animation subscriptions, accessibility preferences and disposal. Preset tools
and the inspector are available APIs, not automatically mounted application UI.

The subsequent December 2 refresh also brings in `renderer/pixel-transfer.ts`:
image uploads and cached-region transfers now share helpers, and surface scalar
defaults, shader declarations and uniform bindings share one field registry.
Material defaults and spring trajectories are unchanged by this refresh.
