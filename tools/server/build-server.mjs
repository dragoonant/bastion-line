// Bundles the match server into one file, server/build/server.mjs, that plain Node runs with no node_modules
// (the container image uses it). `npm run build:server`. esbuild comes with tsx, which the project already depends on.
import { build } from 'esbuild'

await build({
  entryPoints: ['server/index.ts'],
  outfile: 'server/build/server.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  legalComments: 'none',
  // `ws` is CommonJS and asks for Node's own modules with require(); its two optional native add-ons are not needed
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  external: ['bufferutil', 'utf-8-validate'],
  logLevel: 'info',
})
