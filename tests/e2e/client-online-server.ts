// Starts the real match server for the online e2e run: `tsx tests/e2e/client-online-server.ts <port> <dataDir> <distDir> <tickMs> <reconnectMs>`.
// A short tick makes a full match fit a test; everything else is the server's own defaults.
import { defaultConfig } from '../../server/config'
import { startServer } from '../../server/server'

const [port, dataDir, distDir, tickMs, reconnectMs] = process.argv.slice(2)
const cfg = { ...defaultConfig(), port: Number(port), dataDir: dataDir!, distDir: distDir!, log: false, tickMs: Number(tickMs) || null, maxCatchUp: 1, reconnectMs: Number(reconnectMs) || 30000 }
startServer(cfg).then(() => { console.log(`ready ${port}`) }, (e: unknown) => { console.error(e); process.exit(1) })
