import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { validate } from '@forge/manifest'
import { manifestEnvironment } from '../../../libs/common/forge-environment.mts'

const production = process.argv.includes('--production')
const settings = manifestEnvironment(process.env, production)
const npm = process.env.npm_execpath
if (!npm) throw Error('Run npm run build in apps/forge')
execFileSync(process.execPath, [npm, 'run', 'check'], { stdio: 'inherit' })
execFileSync(
  process.execPath,
  [npm, 'run', 'build', '--', '--outDir', '../forge/dist', '--emptyOutDir'],
  {
    cwd: fileURLToPath(new URL('../../web/', import.meta.url)),
    env: { ...process.env, VITE_FORGE: 'true' },
    stdio: 'inherit',
  },
)

// Apply build settings only to the manifest validator, after the browser build.
if (
  !production &&
  (!process.env.FORGE_APP_ID || !process.env.MESITEIA_API_ORIGIN)
) {
  console.log(
    'Local validation only. Supply FORGE_APP_ID and MESITEIA_API_ORIGIN for deployment.',
  )
}
Object.assign(process.env, settings)
const result = await validate()
for (const error of result.errors ?? []) console.warn(error.message)
if (!result.success) throw Error('Forge manifest validation failed')
console.log('Forge Custom UI and manifest validated.')
