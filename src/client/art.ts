// Card art lookup. Chassis concept images are bundled from art/concepts/<chassis>.png when the file exists;
// every other card falls back to a drawn panel (see components/ArtSlot). Real art drops in here later.
const files = import.meta.glob('../../art/concepts/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const CHASSIS: Record<string, string> = {}
for (const [path, url] of Object.entries(files)) {
  const name = /([^/\\]+)\.png$/.exec(path)?.[1]
  if (name && name !== 'contact') CHASSIS[name] = url
}
export const chassisArt = (chassis: string): string | undefined => CHASSIS[chassis]
export const chassisWithArt = (): string[] => Object.keys(CHASSIS)
