import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'

export function npm(cwd, ...args) {
  const result = spawnSync(
    process.execPath,
    [process.env.npm_execpath, ...args],
    { cwd, stdio: 'inherit' },
  )
  if (result.status !== 0) process.exit(result.status ?? 1)
}
export function prepare(cwd, build = true) {
  const hash = createHash('sha256')
    .update(readFileSync(resolve(cwd, 'package-lock.json')))
    .update(process.version)
    .digest('hex')
  const marker = resolve(cwd, 'node_modules', '.mesiteia-install')
  if (!existsSync(marker) || readFileSync(marker, 'utf8') !== hash) {
    npm(cwd, 'ci', '--no-audit', '--no-fund')
    writeFileSync(marker, hash)
  }
  if (build) npm(cwd, 'run', 'build')
}

// Keep configured secrets out of dependency installers and the client build.
export function serverSettings(allowAI) {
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
    allowAI && existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}
  for (const key of aiKeys) {
    if (allowAI && process.env[key] !== undefined)
      settings[key] = process.env[key]
    delete process.env[key]
  }
  delete process.env.VITE_FORGE
  return () => {
    for (const key of aiKeys)
      if (settings[key]?.trim()) process.env[key] = settings[key].trim()
  }
}
