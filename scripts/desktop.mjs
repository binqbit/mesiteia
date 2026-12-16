import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { npm, prepare, serverSettings } from './prepare.mjs'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const action = process.argv[2] ?? 'start'
if (!['start', 'offline', 'package', 'test'].includes(action))
  throw Error('Unknown desktop command.')
const major = Number(process.versions.node.split('.')[0])
if (major !== 24) throw Error('Use Node 24 LTS, version 24.11 or later.')
const enable = serverSettings(action === 'start')
prepare('.', action !== 'package')
prepare('apps/web')
prepare('apps/desktop')

// On NixOS, nix-ld can load Electron using the installed FHS runtime.
// Use only a system installation, and leave the user's environment unchanged.
const runtime = '/run/current-system/sw/bin/appimage-run'
if (
  process.platform === 'linux' &&
  existsSync('/etc/NIXOS') &&
  existsSync(runtime)
) {
  const refs = spawnSync(
    '/run/current-system/sw/bin/nix-store',
    ['--query', '--references', realpathSync(runtime)],
    { encoding: 'utf8' },
  )
  const fhs = refs.stdout
    ?.split('\n')
    .find((path) => path.endsWith('-appimage-run-fhsenv-rootfs'))
  if (fhs && existsSync(fhs + '/usr/lib64'))
    process.env.NIX_LD_LIBRARY_PATH = [
      process.env.NIX_LD_LIBRARY_PATH,
      fhs + '/usr/lib64',
    ]
      .filter(Boolean)
      .join(':')
}

if (action === 'test' || action === 'package') {
  npm('apps/desktop', 'run', action)
} else {
  // Electron may download its runtime on first use. Resolve it before
  // restoring any provider settings and hand them only to the app process.
  const desktop = createRequire(
    new URL('../apps/desktop/package.json', import.meta.url),
  )
  const binary = desktop('electron')
  if (action === 'start') enable()
  const result = spawnSync(binary, ['.'], {
    cwd: 'apps/desktop',
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
