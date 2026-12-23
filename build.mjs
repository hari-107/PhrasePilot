import { build } from 'esbuild'
import { mkdir, cp, rm } from 'node:fs/promises'
await rm('dist', { recursive: true, force: true })
await cp('static', 'dist', { recursive: true })
await cp('LICENSE', 'dist/LICENSE')
await mkdir('dist/fonts')
const inter = 'node_modules/@fontsource/inter'
for (const weight of [400, 500, 600, 700]) {
  await cp(inter + '/files/inter-latin-' + weight + '-normal.woff2', 'dist/fonts/' + weight + '.woff2')
}
await cp(inter + '/LICENSE', 'dist/fonts/LICENSE')
await build({
  entryPoints: ['src/worker.ts','src/content.ts','src/popup.ts','src/practice.ts'],
  outdir: 'dist', bundle: true, target: 'chrome116', loader: { '.txt': 'text' }
})
