import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadEnv } from 'vite'

// Check the source tree and the actual browser build. Never log matched values or lines.
const secrets = new Set()
for (const mode of ['development', 'production']) {
  const key = loadEnv(mode, process.cwd(), 'COINGECKO_').COINGECKO_PRO_API_KEY
  if (key) secrets.add(key)
}
const pattern = /\bCG-[A-Za-z0-9_-]{16,}|\b(?:github_pat_|gh[pousr]_|npm_)[A-Za-z0-9_]{24,}|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\b(?:x[-_]cg[-_](?:demo|pro)[-_]api[-_]key|(?:VITE_)?COINGECKO_(?:PRO_|DEMO_)?API_KEY)["']?\s*[:=]\s*["'`][^"'`\s]{12,}["'`]/i
let files = 0
function warn(path, message) {
  console.error(`${path}: ${message}`)
  process.exitCode = 1
}
async function scan(root) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const { name } = entry
    const path = join(root, name)
    if (name === '.git' || name === 'node_modules') continue
    if (entry.isSymbolicLink()) {
      warn(path, 'review symlink before sharing')
      continue
    }
    if (name.startsWith('.env') && path !== '.env.example') {
      if (root !== '.') warn(path, 'unexpected environment file outside root')
      continue
    }
    if (entry.isDirectory()) {
      await scan(path)
      continue
    }
    if (!entry.isFile()) continue
    const bytes = await readFile(path)
    files++
    const text = bytes.includes(0) ? '' : bytes.toString()
    if ([...secrets].some((key) => bytes.includes(key)) || pattern.test(text)) {
      warn(path, 'credential detected; do not share')
    }
    if (path === '.env.example' && text.split(/\r?\n/).some((line) => !/^(?:\s*|\s*#.*|COINGECKO_PRO_API_KEY=)$/.test(line))) {
      warn(path, 'only comments and an empty key are allowed')
    }
  }
}
await scan('.')
const rules = (await readFile('.gitignore', 'utf8')).split(/\r?\n/)
if (!rules.includes('.env*') || rules.indexOf('!.env.example') <= rules.indexOf('.env*')) {
  warn('.gitignore', 'missing environment file exclusion or sample exception')
}
console.log(`Local credential scan: ${files} files, ${process.exitCode ? 'review required' : 'no matches'}. Git history not scanned.`)
