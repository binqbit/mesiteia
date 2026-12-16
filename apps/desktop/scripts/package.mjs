import { packager } from '@electron/packager'
import {
  flipFuses,
  FuseV1Options as Fuse,
  FuseVersion,
  getCurrentFuseWire,
  FuseState,
} from '@electron/fuses'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const root = resolve('../..')
const stage = await mkdtemp(join(tmpdir(), 'mesiteia-package-'))
const desktop = JSON.parse(await readFile('package.json', 'utf8'))
try {
  // Copy an explicit allowlist. Install from the server's lockfile in a fresh
  // directory so local settings, profiles and development tools stay outside.
  for (const file of [
    'package.json',
    'package-lock.json',
    'apps/web/dist',
    'apps/desktop/icon.png',
    'apps/desktop/dist/main.js',
  ])
    await cp(join(root, file), join(stage, file), { recursive: true })
  // Compile this entry point into the empty stage. A previous build's dist
  // can contain unrelated code or stale files removed from the source tree.
  execFileSync(
    process.execPath,
    [
      resolve('node_modules/typescript/bin/tsc'),
      '-p',
      'tsconfig.service.json',
      '--outDir',
      join(stage, 'dist'),
    ],
    { stdio: 'inherit' },
  )
  execFileSync(
    process.execPath,
    [
      process.env.npm_execpath,
      'ci',
      '--omit=dev',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ],
    { cwd: stage, stdio: 'inherit' },
  )
  await rm(join(stage, 'package-lock.json'))
  await writeFile(
    join(stage, 'package.json'),
    JSON.stringify({
      name: 'mesiteia',
      productName: desktop.productName,
      version: desktop.version,
      main: 'apps/desktop/dist/main.js',
      description: desktop.description,
    }),
  )
  const [bundle] = await packager({
    dir: stage,
    out: resolve('dist/packages'),
    name: desktop.productName,
    electronVersion: desktop.devDependencies.electron,
    asar: true,
    prune: false,
    overwrite: true,
    extendInfo: {
      NSMicrophoneUsageDescription:
        'Use your microphone when you call your Mesiteia assistant.',
    },
  })
  const binary =
    process.platform === 'darwin'
      ? join(bundle, 'Mesiteia.app')
      : join(bundle, process.platform === 'win32' ? 'Mesiteia.exe' : 'Mesiteia')
  const switches = {
    [Fuse.RunAsNode]: false,
    [Fuse.EnableNodeOptionsEnvironmentVariable]: false,
    [Fuse.EnableNodeCliInspectArguments]: false,
    [Fuse.OnlyLoadAppFromAsar]: true,
    [Fuse.GrantFileProtocolExtraPrivileges]: false,
  }
  await flipFuses(binary, {
    version: FuseVersion.V1,
    ...switches,
    resetAdHocDarwinSignature: true,
  })
  const actual = await getCurrentFuseWire(binary)
  for (const [key, enabled] of Object.entries(switches)) {
    if (actual[key] !== (enabled ? FuseState.ENABLE : FuseState.DISABLE))
      throw Error('Unable to verify Electron fuse ' + Fuse[key])
  }
  console.log('Desktop package built in ' + bundle)
} finally {
  await rm(stage, { recursive: true, force: true })
}
