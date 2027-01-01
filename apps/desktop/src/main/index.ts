import { appearance } from './appearance'
import { companyUser } from './company-user'
import { labInstaller, labLog, labUser } from './lab'
declare const __SIGMA_LAB__: boolean
import { clearForChange } from './release'
import { ownerSetup } from './owner'
import {
  app,
  dialog,
  BrowserWindow,
  Menu,
  net,
  powerMonitor,
  ipcMain,
  safeStorage,
  session,
} from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { offlineCache } from './offline'
import type { Screen } from '../bridge'
import { activation } from './activation'
import { workstation } from './lan'
import { vault } from './vault'

declare const __SIGMA_PUBLIC_KEYS__: string
declare const __SIGMA_ORIGIN__: string
const origin = app.isPackaged
  ? __SIGMA_ORIGIN__
  : (process.env.DESKTOP_API_ORIGIN ??
    (__SIGMA_ORIGIN__ || 'https://sigma-erp-staging.skarthikeyan25052001.workers.dev'))
const dev = !app.isPackaged && process.env.ELECTRON_RENDERER_URL
const target = dev
  ? new URL(dev)
  : pathToFileURL(join(import.meta.dirname, '../renderer/index.html'))
if (
  dev &&
  (!['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
    !['http:', 'https:'].includes(target.protocol))
)
  throw new Error('Local renderer required')

app.setName('Sigma ERP')
app.setAppUserModelId('com.saree.erp')
let win: BrowserWindow | undefined
let display: ReturnType<typeof appearance>
function openWindow() {
  const window = new BrowserWindow({
    title: 'Sigma ERP',
    width: 1040,
    height: 760,
    minWidth: 520,
    minHeight: 420,
    autoHideMenuBar: true,
    icon: app.isPackaged
      ? join(process.resourcesPath, 'sigma.ico')
      : join(app.getAppPath(), 'resources/sigma.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: join(import.meta.dirname, '../preload/index.cjs'),
    },
  })
  win = window
  display = appearance(window.webContents, app.getPath('userData'))
  window.webContents.on('will-prevent-unload', (event) => {
    if (
      dialog.showMessageBoxSync(window, {
        type: 'warning',
        message: 'Leave owner setup?',
        detail:
          'Unsaved fields will be cleared. If you submitted a password, check account status when you return.',
        buttons: ['Stay', 'Leave'],
        defaultId: 0,
        cancelId: 0,
      }) === 1
    )
      event.preventDefault()
  })
  window.once('closed', () => {
    win = undefined
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (e) => e.preventDefault())
  void window.loadURL(target.href)
}
function trusted(event: Electron.IpcMainInvokeEvent) {
  if (
    !win ||
    event.sender !== win.webContents ||
    !event.senderFrame ||
    event.senderFrame !== event.sender.mainFrame ||
    event.senderFrame.url.split('#')[0] !== target.href
  )
    throw new Error('Untrusted frame')
}
// Separate test profiles are for unpackaged Electron only.
if (app.isPackaged && process.argv.some((arg) => /^--user-data-dir(?:=|$)/i.test(arg))) app.quit()
else if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null)
    ipcMain.handle('appearance:change', (event, action: unknown) => {
      trusted(event)
      return display(action)
    })
    session.defaultSession.setPermissionRequestHandler((_wc, _p, answer) => answer(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    const publicKeys = app.isPackaged
      ? __SIGMA_PUBLIC_KEYS__
      : (process.env.DESKTOP_OFFLINE_PUBLIC_KEYS ?? __SIGMA_PUBLIC_KEYS__)
    const lan = workstation(app.getPath('userData'), safeStorage, publicKeys, (value) => {
      if (win?.webContents.getURL().split('#')[0] === target.href)
        win.webContents.send('lan:status', value)
    })
    ipcMain.handle('lan:read', (event) => {
      trusted(event)
      return lan.current()
    })
    ipcMain.handle('lan:connect', (event, ip: unknown) => {
      trusted(event)
      if (typeof ip === 'string' && ip.length <= 15) return lan.manual(ip)
    })
    app.once('before-quit', () => lan.stop())
    const store = vault(app.getPath('userData'), safeStorage)
    const cache = offlineCache(app.getPath('userData'), safeStorage, publicKeys)
    const laboratory = __SIGMA_LAB__ && !app.isPackaged
    const trace = (event: string) => {
      if (laboratory) labLog(app.getPath('userData'), event)
    }
    const self = laboratory ? labUser() : undefined
    const perform = activation(
      origin,
      store,
      (phase) => {
        trace(
          typeof phase === 'string'
            ? phase
            : phase.reference + ' ' + phase.step + ' ' + phase.status + ' ' + (phase.issue ?? ''),
        )
        if (win?.webContents.getURL().split('#')[0] === target.href)
          win.webContents.send('device:progress', phase)
      },
      app.isPackaged,
      cache,
      laboratory ? labInstaller(origin, app.getPath('userData')) : undefined,
      lan,
      {
        clear: async (id) =>
          lan.unpaired(id) && (await clearForChange(app.getPath('userData'), id)),
        forget: async (id) => {
          if (!lan.unpaired(id, true)) throw Error('PROTECTED')
          await cache.invalidate(true)
          await session.defaultSession.clearCache()
          await session.defaultSession.clearStorageData({ storages: ['cookies'] })
        },
      },
    )
    let last: Screen | undefined
    let next = Infinity,
      failures = 0,
      inFlight: Promise<Screen> | undefined
    let connected = net.isOnline()
    function run(action: Parameters<typeof perform>[0]): Promise<Screen> {
      // A reload or reconnect during a request must observe its committed result.
      if (inFlight) {
        if (action.op === 'continue')
          return inFlight.then((screen) =>
            screen.page === 'verified' && !screen.details.offline ? run(action) : screen,
          )
        return inFlight
      }
      inFlight = execute(action)
      return inFlight
    }
    async function execute(action: Parameters<typeof perform>[0]): Promise<Screen> {
      try {
        const screen = await perform(action)
        if (laboratory) {
          trace(
            screen.page === 'unavailable'
              ? screen.error
              : 'details' in screen
                ? screen.details.offline
                  ? 'using signed cache, retry scheduled'
                  : 'online ' + screen.page
                : screen.page,
          )
          if ('details' in screen) screen.details.lab = true
          if (
            screen.page === 'unavailable' &&
            (screen.error === 'network' || screen.error === 'service')
          )
            screen.error = 'lab'
        }
        if (
          screen.page !== 'pending' ||
          screen.setup?.mode !== 'workstation' ||
          screen.details.readOnly
        )
          lan.stop()
        last = screen
        const retry =
          'details' in screen
            ? screen.details.offline || (laboratory && screen.setup?.issue === 'interrupted')
            : screen.page === 'unavailable' &&
              ['lab', 'network', 'service', 'limited'].includes(screen.error)
        failures = retry ? Math.min(5, failures + 1) : 0
        const delay = retry ? Math.min(300000, 15000 * 2 ** failures) : 15 * 60000
        next = performance.now() + delay
        return screen
      } finally {
        inFlight = undefined
      }
    }
    function refresh(resumed = false) {
      const online = net.isOnline(),
        changed = connected !== online
      connected = online
      if (
        inFlight ||
        !win ||
        !last ||
        last.page === 'activate' ||
        (last.page === 'unavailable' &&
          !['lab', 'network', 'service', 'limited', 'expired', 'clock', 'invalidLicense'].includes(
            last.error,
          ))
      )
        return
      const expired =
        'details' in last && last.details.expires && Date.now() >= last.details.expires
      if (!resumed && !changed && !expired && performance.now() < next) return
      void run({ op: 'start' }).then((screen) => {
        if (win?.webContents.getURL().split('#')[0] === target.href)
          win.webContents.send('device:status', screen)
      })
    }
    const poll = setInterval(() => refresh(), 15000)
    powerMonitor.on('resume', () => refresh(true))
    app.once('before-quit', () => clearInterval(poll))
    ipcMain.handle('app:version', (event) => {
      trusted(event)
      return app.getVersion()
    })
    const users = companyUser(
      origin,
      join(app.getPath('userData'), 'desktop-session.bin'),
      store,
      () => last,
      () => lan.current().phase === 'connected',
      lan.user,
      self,
      (value) => {
        if (win?.webContents.getURL().split('#')[0] === target.href)
          win.webContents.send('user:status', value)
      },
    )
    ipcMain.handle('user:action', (event, request: unknown) => {
      trusted(event)
      return users.run(request)
    })
    powerMonitor.on('lock-screen', users.lock)
    powerMonitor.on('suspend', users.lock)
    let online = net.isOnline()
    const timer = setInterval(() => {
      const next = net.isOnline()
      users.tick(next && !online)
      online = next
    }, 1000)
    app.once('before-quit', () => clearInterval(timer))
    app.on('browser-window-created', (_, w) => {
      w.webContents.on('before-input-event', users.activity)
      w.webContents.on('before-mouse-event', users.activity)
    })
    const owner = ownerSetup(
      origin,
      store,
      app.isPackaged,
      () => last,
      () => lan.current(),
    )
    ipcMain.handle('owner:setup', (event, request: unknown) => {
      trusted(event)
      return inFlight ? { state: 'unavailable' } : owner(request)
    })
    ipcMain.handle('device:start', (event) => {
      trusted(event)
      return run({ op: 'start' })
    })
    ipcMain.handle('device:activate', (event, code: unknown) => {
      trusted(event)
      return run({ op: 'activate', code })
    })
    ipcMain.handle('device:change', async (event) => {
      trusted(event)
      if (!win || inFlight) return { page: 'unavailable', error: 'busy' }
      const answer = dialog.showMessageBoxSync(win, {
        type: 'warning',
        message: 'Start a new registration?',
        detail:
          'Only continue if your Super Admin revoked this unused registration. This clears the old activation and requires a new code. Business files will not be removed.',
        buttons: ['Cancel', 'Change Registration'],
        defaultId: 0,
        cancelId: 0,
      })
      return answer === 1 ? run({ op: 'change' }) : (last ?? run({ op: 'start' }))
    })
    ipcMain.handle('device:continue', (event) => {
      trusted(event)
      return run({ op: 'continue' })
    })
    openWindow()
    app.on('activate', () => {
      if (!win) openWindow()
    })
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
