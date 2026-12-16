import { createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { parseEnv } from 'node:util'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const args = process.argv.slice(2)
if (args.length > 1 || args.some((x) => !['--openai', '--test'].includes(x)))
  throw Error('Use npm run demo, npm run demo:openai or npm run demo:test.')
if (Number(process.versions.node.split('.')[0]) !== 24)
  throw Error('Install Node.js 24 LTS (24.11 or newer).')
const paid = args.includes('--openai')
const mode = args.includes('--test') ? 'TEST' : 'DEMO'
const dir = resolve('.mesiteia')
mkdirSync(dir, { recursive: true, mode: 0o700 })
// A second embedded PostgreSQL process must never open the same data folder.
const lock = resolve(dir, mode + '.pid')
if (existsSync(lock)) {
  const pid = Number(readFileSync(lock, 'utf8'))
  let stale = false
  try {
    process.kill(pid, 0)
  } catch (error) {
    stale = error.code === 'ESRCH'
  }
  if (!stale)
    throw Error(
      'Mesiteia ' + mode + ' is already running. Stop it before restarting.',
    )
  unlinkSync(lock)
}
writeFileSync(lock, String(process.pid), { flag: 'wx' })
process.on('exit', () => unlinkSync(lock))

const aiKeys = [
  'OPENAI_API_KEY',
  'OPENAI_CHAT',
  'OPENAI_VOICE',
  'OPENAI_FUND_USD',
  'OPENAI_DAILY_USD',
  'OPENAI_PERSON_USD',
  'OPENAI_STANDUP_USD',
]
const settings =
  paid && existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}
for (const key of aiKeys) {
  if (paid && process.env[key]) settings[key] = process.env[key]
  delete process.env[key]
}
delete process.env.VITE_FORGE
function npm(cwd, ...args) {
  const result = spawnSync(
    process.execPath,
    [process.env.npm_execpath, ...args],
    { cwd, stdio: 'inherit' },
  )
  if (result.status !== 0) process.exit(result.status ?? 1)
}
function prepare(cwd) {
  const hash = createHash('sha256')
    .update(readFileSync(resolve(cwd, 'package-lock.json')))
    .update(process.version)
    .digest('hex')
  const marker = resolve(cwd, 'node_modules', '.mesiteia-install')
  if (!existsSync(marker) || readFileSync(marker, 'utf8') !== hash) {
    npm(cwd, 'ci', '--no-audit', '--no-fund')
    writeFileSync(marker, hash)
  }
  npm(cwd, 'run', 'build')
}
prepare('.')
prepare('apps/web')
if (paid) {
  for (const key of aiKeys) if (settings[key]) process.env[key] = settings[key]
  if (settings.OPENAI_CHAT !== 'true' && settings.OPENAI_VOICE !== 'true')
    throw Error('Enable a funded capability in .env first. See docs/run.md.')
  console.log(
    'OpenAI enabled. Sending messages or accepting calls may incur charges.',
  )
}
process.env.PORT = process.env.MESITEIA_PORT || '3180'
process.env.EMBEDDED = '1'
process.env.MODE = mode
await import('../dist/apps/backend/main.js')
