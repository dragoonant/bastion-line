// Assembles the Title background loop from the Gemini shots (docs/title-video.md).
//   node tools/video/assemble-title.mjs shot1.mp4 'shot2.mp4#crop=1059:596:110:62' shot3.mp4 [--poster 3.2]
// A '#crop=w:h:x:y' suffix crops that shot first (for a take that came back letterboxed).
// Shots are joined with cross-dissolves, and the head of shot 1 is dissolved onto the tail of the last shot,
// so the last frame flows into the first: the loop has no seam. Sound is dropped (the title has its own music).
// Writes public/video/title-loop.webm (VP9), title-loop.mp4 (H.264, faststart) and title-poster.webp.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const args = process.argv.slice(2)
const pi = args.indexOf('--poster')
const posterAt = pi >= 0 ? Number(args.splice(pi, 2)[1]) : 2.5
const shots = args.map((a) => a.split('#')[0])
const crops = args.map((a) => (a.includes('#') ? a.split('#')[1] + ',' : ''))
if (shots.length < 2) { console.error('give at least two shot files'); process.exit(1) }

const XF = 0.5 // dissolve between shots, s
const SEAM = 0.8 // dissolve from the last shot back into the first, s
const W = 1280, H = 720, FPS = 24
const out = 'public/video'
mkdirSync(out, { recursive: true })

const dur = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', f]).toString().trim())
const lens = shots.map(dur)
const norm = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=${FPS},format=yuv420p,setsar=1,settb=AVTB`

// inputs: every shot, plus shot 1 a second time for the seam
const inputs = [...shots, shots[0]].flatMap((f) => ['-i', f])
const f = []
f.push(`[0:v]${crops[0]}trim=start=${SEAM},setpts=PTS-STARTPTS,${norm}[s0]`)
for (let i = 1; i < shots.length; i++) f.push(`[${i}:v]${crops[i]}${norm}[s${i}]`)
f.push(`[${shots.length}:v]${crops[0]}trim=end=${SEAM},setpts=PTS-STARTPTS,${norm}[head]`)
let cur = 's0'
let len = lens[0] - SEAM
for (let i = 1; i < shots.length; i++) {
  const o = `x${i}`
  f.push(`[${cur}][s${i}]xfade=transition=fade:duration=${XF}:offset=${(len - XF).toFixed(3)}[${o}]`)
  len += lens[i] - XF
  cur = o
}
f.push(`[${cur}][head]xfade=transition=fade:duration=${SEAM}:offset=${(len - SEAM).toFixed(3)}[v]`)
const total = len // the seam dissolve adds the SEAM s removed from the front of shot 1
const graph = f.join(';')

const run = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: 'inherit' })
run([...inputs, '-filter_complex', graph, '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${out}/title-loop.mp4`])
run(['-i', `${out}/title-loop.mp4`, '-an', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '42', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '2', `${out}/title-loop.webm`])
run(['-ss', String(posterAt), '-i', `${out}/title-loop.mp4`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', `${out}/title-poster.webp`])
console.log(`title loop: ${shots.length} shots, ${total.toFixed(2)} s, ${W}x${H} @ ${FPS} fps -> ${out}/`)
