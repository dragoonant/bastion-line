// `npm run dev:all`: the Vite dev server (port 5290) and the match server (port 5295) together.
// Both are children of this process and are stopped by their own process ids when it ends. Extra arguments go to
// the match server (for example `npm run dev:all -- --lan`).
import { spawn, type ChildProcess } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const bin = (name: string, ...rest: string[]): string => join(root, 'node_modules', name, ...rest)
const children: ChildProcess[] = []
function run(label: string, script: string, args: string[]): void {
  const child = spawn(process.execPath, [script, ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
  children.push(child)
  const pipe = (s: NodeJS.ReadableStream | null, out: NodeJS.WriteStream): void => { s?.on('data', (d: Buffer) => { for (const line of String(d).split(/\r?\n/)) if (line.trim()) out.write(`[${label}] ${line}\n`) }) }
  pipe(child.stdout, process.stdout); pipe(child.stderr, process.stderr)
  child.on('exit', (code) => { console.log(`[${label}] stopped${code ? ` (exit ${code})` : ''}`); stop(code ?? 0) })
}
let stopping = false
function stop(code: number): void {
  if (stopping) return
  stopping = true
  for (const c of children) if (c.exitCode === null && c.pid !== undefined) c.kill()
  setTimeout(() => process.exit(code), 300)
}
run('vite', bin('vite', 'bin', 'vite.js'), ['--port', '5290', '--strictPort'])
run('server', bin('tsx', 'dist', 'cli.mjs'), ['server/index.ts', ...process.argv.slice(2)])
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
