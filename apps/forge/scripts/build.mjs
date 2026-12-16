import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { validate } from '@forge/manifest'

const npm = process.env.npm_execpath
if (!npm) throw Error('Run npm run build in apps/forge')
execFileSync(process.execPath, [npm, 'run', 'check'], { stdio: 'inherit' })
execFileSync(process.execPath, [npm, 'run', 'build', '--', '--outDir', '../forge/dist', '--emptyOutDir'], {
  cwd: fileURLToPath(new URL('../../web/', import.meta.url)),
  env: { ...process.env, VITE_FORGE: 'true' },
  stdio: 'inherit',
})

// Validate the generated UI and manifest offline. These values never reach a deployed app.
if (!process.env.FORGE_APP_ID || !process.env.MESITEIA_API_ORIGIN) {
  console.log('Local validation only. Supply FORGE_APP_ID and MESITEIA_API_ORIGIN for deployment.')
  process.env.FORGE_APP_ID ||= 'ari:cloud:ecosystem::app/12345678-1234-4123-8123-123456789012'
  process.env.MESITEIA_API_ORIGIN ||= 'https://example.invalid'
}
const result = await validate()
for (const error of result.errors ?? []) console.warn(error.message)
if (!result.success) throw Error('Forge manifest validation failed')
console.log('Forge Custom UI and manifest validated.')
