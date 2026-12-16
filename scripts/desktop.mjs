import { fileURLToPath } from 'node:url'
import { npm, prepare, serverSettings } from './prepare.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const action = process.argv[2] ?? 'start'
if (!['start', 'offline', 'package', 'test'].includes(action))
  throw Error('Unknown desktop command.')
const major = Number(process.versions.node.split('.')[0])
if (major !== 24) throw Error('Use Node 24 LTS, version 24.11 or later.')
const enable = serverSettings(action === 'start')
prepare('.')
prepare('apps/web')
prepare('apps/desktop')
if (action === 'start') enable()
npm('apps/desktop', 'run', action === 'offline' ? 'start' : action)
