// Dev server for recording signature films (tools/scene/signature-video.mjs): the normal config with hot reload
// off, so saving a file never reloads a page that is mid-recording. A fresh page load still gets the latest code.
//   npx vite --config tools/scene/vite.sig.config.ts --port 5297 --strictPort
import { mergeConfig } from 'vite'
import base from '../../vite.config'

export default mergeConfig(base, { server: { hmr: false, watch: { ignored: ['**/docs/**', '**/test-results/**'] } } })
