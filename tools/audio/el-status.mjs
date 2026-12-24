#!/usr/bin/env node
// Account check for the ElevenLabs pass: plan, credits used and left, and the voices the plan can use.
//   node --env-file=.env.local tools/audio/el-status.mjs [--voices]
// The SDK reads ELEVENLABS_API_KEY from the environment; this script never prints it.
import { ElevenLabsClient } from '@elevenlabs/elevenlabs-js'

const client = new ElevenLabsClient()
const sub = await client.user.subscription.get()
const used = sub.characterCount ?? 0, limit = sub.characterLimit ?? 0
console.log(JSON.stringify({ tier: sub.tier, status: sub.status, creditsUsed: used, creditsLimit: limit, creditsLeft: limit - used, resetsAtUnix: sub.nextCharacterCountResetUnix ?? null }, null, 1))
if (process.argv.includes('--voices')) {
  const res = await client.voices.search({ pageSize: 100 })
  for (const v of res.voices ?? []) {
    const l = v.labels ?? {}
    console.log([v.voiceId, v.name, v.category, l.gender, l.age, l.accent, l.descriptive ?? l.description, l.use_case].map((x) => x ?? '').join(' | '))
  }
}
