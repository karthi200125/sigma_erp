import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopBridge, Progress } from '../bridge'
const desktop: DesktopBridge = {
  version: () => ipcRenderer.invoke('app:version'),
  start: () => ipcRenderer.invoke('device:start'),
  activate: (code) => ipcRenderer.invoke('device:activate', code),
  continueSetup: () => ipcRenderer.invoke('device:continue'),
  onProgress(listener) {
    const handler = (_: Electron.IpcRendererEvent, phase: Progress) => listener(phase)
    ipcRenderer.on('device:progress', handler)
    return () => {
      ipcRenderer.removeListener('device:progress', handler)
    }
  },
}
contextBridge.exposeInMainWorld('desktop', Object.freeze(desktop))
