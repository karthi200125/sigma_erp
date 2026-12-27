import { app, BrowserWindow, ipcMain, safeStorage, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { activation } from './activation'
import { vault } from './vault'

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
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  void app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _p, answer) => answer(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    const run = activation(
      origin,
      vault(app.getPath('userData'), safeStorage),
      (phase) => {
        if (win?.webContents.getURL().split('#')[0] === target.href)
          win.webContents.send('device:progress', phase)
      },
      app.isPackaged,
    )
    ipcMain.handle('app:version', (event) => {
      trusted(event)
      return app.getVersion()
    })
    ipcMain.handle('device:start', (event) => {
      trusted(event)
      return run({ op: 'start' })
    })
    ipcMain.handle('device:activate', (event, code: unknown) => {
      trusted(event)
      return run({ op: 'activate', code })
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
