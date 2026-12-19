// `npm run server` (add `-- --lan` to open it to the home network, `-- --port N` for another port).
import { configFromArgs } from './config'
import { startServer } from './server'

const cfg = configFromArgs(process.argv.slice(2), process.env)
startServer(cfg).then((s) => {
  console.log('Bastion Line match server (local playtest build)')
  console.log(`  this PC:   http://${s.loopback6 ? 'localhost' : '127.0.0.1'}:${s.port}/`)
  if (!s.loopback6) console.log('             (use 127.0.0.1, not localhost: the IPv6 loopback port is not available to this server)')
  if (cfg.lan) {
    const urls = s.lanUrls()
    for (const u of urls) console.log(`  home network: ${u}`)
    if (!urls.length) console.log('  home network: no network address found')
    console.log('  Plain HTTP on the home network only. Do not forward this port to the internet.')
  } else console.log('  bound to this PC only; start with "npm run server -- --lan" to let another machine join')
  console.log(`  health:    http://127.0.0.1:${s.port}/health`)
  console.log(`  data:      ${cfg.dataDir}/ (accounts, matches)`)
  const stop = (): void => { s.close().finally(() => process.exit(0)) }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}).catch((e: unknown) => {
  const code = (e as { code?: string }).code
  console.error(code === 'EADDRINUSE' ? `Port ${cfg.port} is in use. Stop the other server or pass --port N.` : `The server could not start: ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
})
