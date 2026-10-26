import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
execFileSync(
  process.execPath,
  [
    'node_modules/typescript/bin/tsc',
    '-p',
    'packages/stillframe-glass/tsconfig.json',
  ],
  { cwd: root, stdio: 'inherit' }
)
await build({
  absWorkingDir: root,
  entryPoints: ['packages/stillframe-glass/src/index.ts'],
  outfile: 'packages/stillframe-glass/dist/index.js',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  sourcemap: true,
  legalComments: 'inline',
  banner: {
    js: '/* StillFrame optical kernel. See ../NOTICE.md and ../provenance.json. */',
  },
})
