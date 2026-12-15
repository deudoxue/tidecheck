import { lstat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { privateDirectory } from '../lib/cache.js'
import { readBudget } from '../lib/usage.js'

// No endpoint, remote poll, key lookup, directory creation or ledger migration.
try {
  process.env.TIDECHECK_CACHE_DIR ||= join(homedir(), '.cache', 'tidecheck')
  const directory = await privateDirectory(false)
  const info = directory && await lstat(join(directory, 'usage.sqlite'))
  if (!info?.isFile() || info.uid !== process.getuid()) throw new Error('Unsafe ledger')
  const result = readBudget(directory)
  console.log(JSON.stringify(result))
  if (result.notices.length) process.exitCode = 1
} catch {
  console.error(JSON.stringify({ status: 'unavailable', action: 'Check the private cache directory, budget settings and server startup.' }))
  process.exitCode = 2
}
