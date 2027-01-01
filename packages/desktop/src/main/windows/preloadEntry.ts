import fs from 'node:fs'
import path from 'node:path'

export function resolvePreloadEntryPath(baseDir: string = __dirname): string {
  const candidates = [
    path.join(baseDir, '../preload/index.mjs'),
    path.join(baseDir, '../preload/index.js')
  ]
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]
}
