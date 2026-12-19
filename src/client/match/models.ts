// Loads the rigged machine models once, before the battlefield is shown (rule 26). A chassis without a file,
// or a failed load, falls back to the scene's procedural stand-in.
import type { ModelProvider } from '../../scene/rigs/modelProvider'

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
