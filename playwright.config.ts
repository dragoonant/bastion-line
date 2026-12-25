import { defineConfig } from '@playwright/test'

const port = Number(process.env.PW_PORT ?? 5291)
// Software GL (SwiftShader) by default, so the suite runs on any machine. PW_GPU=1 renders on the real graphics card
// (ANGLE D3D11 on Windows): two software pages at once drop to about 1.5 fps and stretch every Strike film.
const gl = process.env.PW_GPU === '1'
  ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']

export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    launchOptions: { args: gl },
  },
  webServer: {
    command: `npx vite --port ${port} --strictPort`,
    port,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
