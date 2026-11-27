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
