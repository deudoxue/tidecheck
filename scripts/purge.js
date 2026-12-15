import { unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { cacheNames, privateDirectory } from '../lib/cache.js'

if (process.argv.length !== 3 || process.argv[2] !== '--confirm') {
  console.error('Stop Tidecheck first. To remove snapshots and the cache key, run npm run cache:purge -- --confirm')
  process.exit(1)
}
process.env.TIDECHECK_CACHE_DIR ||= join(homedir(), '.cache', 'tidecheck')
const dir = await privateDirectory(false)
if (!dir) throw new Error('Expected an existing private Tidecheck cache directory outside the project')
const files = cacheNames.flatMap(slot => [`${slot}.bin.pending`, `${slot}.bin`])
let count = 0
for (const name of [...files, 'cache.key']) {
  try {
    await unlink(join(dir, name))
    count++
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}
console.log(`Removed ${count} Tidecheck cache files. API usage ledger preserved.`)
