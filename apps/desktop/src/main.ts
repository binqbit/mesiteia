import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeTheme,
  session,
  shell,
  utilityProcess,
  type UtilityProcess,
} from 'electron'
import { resolve } from 'node:path'

const root = app.isPackaged ? app.getAppPath() : resolve(__dirname, '../../..')
let window: BrowserWindow | undefined
let service: UtilityProcess | undefined
let quitting = false

// Strip the server settings before any renderer is created.
const env: NodeJS.ProcessEnv = { MODE: 'DEMO' }
for (const key of [
  'OPENAI_API_KEY',
  'OPENAI_CHAT',
  'OPENAI_VOICE',
  'OPENAI_FUND_USD',
  'OPENAI_DAILY_USD',
  'OPENAI_PERSON_USD',
  'OPENAI_STANDUP_USD',
]) {
  if (process.env[key] !== undefined) env[key] = process.env[key]
  delete process.env[key]
}
for (const key of [
  'HOME',
  'USERPROFILE',
  'SystemRoot',
  'TMP',
  'TEMP',
  'TMPDIR',
  'LANG',
  'TZ',
  'NIX_LD',
  'NIX_LD_LIBRARY_PATH',
]) {
  if (process.env[key] !== undefined) env[key] = process.env[key]
}

function fail() {
  if (quitting) return
  dialog.showErrorBox(
    'Mesiteia could not connect',
    'Reopen Mesiteia. If this continues, check the local profile and assistant settings. Your saved notes have not been reset.',
  )
  app.quit()
}

async function open(origin: string, token: string) {
  // This session never shares cookies with a desktop browser. Only the main
  // process knows the service credential. No preload or renderer IPC is needed.
  const local = session.fromPartition('assistant', { cache: false })
  local.webRequest.onBeforeSendHeaders((request, done) => {
    if (new URL(request.url).origin !== origin) return done({ cancel: true })
    request.requestHeaders['X-Mesiteia-Desktop'] = token
    done({ requestHeaders: request.requestHeaders })
  })
  local.setPermissionCheckHandler(
    (contents, permission, requesting, details) =>
      contents === window?.webContents &&
      permission === 'media' &&
      details.isMainFrame &&
      details.mediaType === 'audio' &&
      URL.parse(requesting)?.origin === origin,
  )
  local.setPermissionRequestHandler((contents, permission, done, details) => {
    const audio = 'mediaTypes' in details && details.mediaTypes
    done(
      contents === window?.webContents &&
        permission === 'media' &&
        details.isMainFrame &&
        URL.parse(details.requestingUrl)?.origin === origin &&
        !!audio &&
        audio.length === 1 &&
        audio[0] === 'audio',
    )
  })
  // Start in the fictional Alder workspace. Opening an app never captures
  // audio. Only the call button requests microphone access.
  const guest = await local.fetch(origin + '/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Mesiteia': '1' },
    body: JSON.stringify({ workspace: 'alder' }),
    redirect: 'error',
  })
  if (!guest.ok) throw Error('Local login failed')
  await guest.body?.cancel()
  if (quitting) return
  const view = new BrowserWindow({
    title: 'Mesiteia',
    icon: resolve(root, 'apps/desktop/icon.png'),
    width: 1040,
    height: 760,
    minWidth: 380,
    minHeight: 490,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#201c19' : '#fcfbf8',
    webPreferences: {
      session: local,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: !app.isPackaged,
      webviewTag: false,
    },
  })
  window = view
  view.webContents.on('will-navigate', (event) => event.preventDefault())
  view.webContents.on('will-redirect', (event) => event.preventDefault())
  view.webContents.setWindowOpenHandler(({ url }) => {
    const target = URL.parse(url)
    if (target?.protocol === 'https:' && !target.username && !target.password) {
      void dialog
        .showMessageBox(view, {
          message: 'Open this source in your browser?',
          detail: target.href,
          buttons: ['Cancel', 'Open source'],
          defaultId: 0,
          cancelId: 0,
        })
        .then(({ response }) => {
          if (response === 1) return shell.openExternal(target.href)
        })
        .catch(() =>
          dialog.showErrorBox(
            'Could not open the source',
            'Check your default browser.',
          ),
        )
    }
    return { action: 'deny' }
  })
  view.webContents.on('render-process-gone', fail)
  view.on('closed', () => {
    window = undefined
    if (!quitting) app.quit()
  })
  await view.loadURL(origin + '/#/workspace')
  if (!quitting) view.show()
}

function boot() {
  Menu.setApplicationMenu(null)
  env.MESITEIA_PROFILE = app.getPath('userData')
  const child = utilityProcess.fork(
    resolve(root, 'dist/apps/backend/desktop.js'),
    [],
    {
      env,
      serviceName: 'Mesiteia assistant',
      stdio: 'inherit',
    },
  )
  service = child
  const timeout = setTimeout(fail, 30000)
  child.once('exit', () => {
    clearTimeout(timeout)
    service = undefined
    if (quitting) app.quit()
    else fail()
  })
  child.once('message', ({ origin, token }) => {
    clearTimeout(timeout)
    if (quitting) return
    if (
      !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) ||
      !/^[\w-]{43}$/.test(token)
    )
      return fail()
    void open(origin, token).catch(fail)
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.show()
    window?.focus()
  })
  app.on('before-quit', (event) => {
    if (!service) return
    event.preventDefault()
    if (quitting) return
    quitting = true
    window?.hide()
    service.postMessage('shutdown')
    // Hangup can start a final paid recap. Let the outstanding API request,
    // hangup and 20-second recap settle before the last-resort kill.
    setTimeout(() => service?.kill(), 60000).unref()
  })
  void app.whenReady().then(boot).catch(fail)
}
