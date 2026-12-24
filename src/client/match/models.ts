// Loads the rigged machine models once, before the battlefield is shown (rule 26). A chassis without a file,
// or a failed load, falls back to the scene's procedural stand-in.
import type { ModelProvider } from '../../scene/rigs/modelProvider'
import type { Faction } from '../../scene/types'

let cached: Promise<ModelProvider | undefined> | null = null
export function loadModels(): Promise<ModelProvider | undefined> {
  cached ??= (async () => {
    try {
      const { createGlbProvider, loadManifest } = await import('../../scene/rigs/glbProvider')
      const urls = await loadManifest(`${import.meta.env.BASE_URL}models/`)
      return Object.keys(urls).length ? await createGlbProvider(urls, {}) : undefined
    } catch { return undefined }
  })()
  return cached
}

/** Loads the Carrier and Bastion models of the factions in this match before the field is shown, so no block stand-in
 *  is seen first. A file that is missing, fails or takes longer than `capMs` leaves the scene's own stand-in in place
 *  (it swaps to the model when the file arrives). */
export async function loadStructures(factions: readonly Faction[], capMs = 20000): Promise<void> {
  if (!factions.length) return
  try {
    const { structureAssets } = await import('../../scene/rigs/structureProvider')
    await Promise.race([structureAssets.ensure([...factions]), new Promise<void>((done) => setTimeout(done, capMs))])
  } catch { /* the stand-in stays */ }
}
