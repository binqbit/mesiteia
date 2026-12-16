import { randomBytes } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { start } from './server'

// Electron runs this entry point in its own utility process. No Electron or
// renderer dependencies are needed to run the regular Nest server.
type Parent = {
  postMessage(value: { origin: string; token: string }): void
  once(event: 'message', handler: () => void): void
}

async function main() {
  const profile = process.env.MESITEIA_PROFILE
  const parent = (process as NodeJS.Process & { parentPort?: Parent })
    .parentPort
  if (!parent || !profile || !isAbsolute(profile))
    throw Error('Missing desktop parent')
  const token = randomBytes(32).toString('base64url')
  const { origin, shutdown } = await start({ profile, token })
  parent.once('message', () => {
    shutdown().then(
      () => process.exit(0),
      () => process.exit(1),
    )
  })
  parent.postMessage({ origin, token })
}

main().catch(() => {
  console.error(
    'Could not open the desktop assistant. Check the profile and AI settings.',
  )
  process.exit(1)
})
