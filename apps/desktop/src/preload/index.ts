import { contextBridge, ipcRenderer } from 'electron'
import type { LanStatus, DesktopBridge, Progress, Screen } from '../bridge'
const desktop: DesktopBridge = {
  appearance: (action) => ipcRenderer.invoke('appearance:change', action),
  onAppearance(fn) {
    const handler = (_: Electron.IpcRendererEvent, state: Parameters<typeof fn>[0]) => fn(state)
    ipcRenderer.on('appearance:changed', handler)
    return () => {
      ipcRenderer.removeListener('appearance:changed', handler)
    }
  },
  user: (input) => ipcRenderer.invoke('user:action', input),
  onUser(listener) {
    const handler = (_: Electron.IpcRendererEvent, screen: Parameters<typeof listener>[0]) =>
      listener(screen)
    ipcRenderer.on('user:status', handler)
    return () => {
      ipcRenderer.removeListener('user:status', handler)
    }
  },
  owner: (request) => ipcRenderer.invoke('owner:setup', request),
  lanStatus: () => ipcRenderer.invoke('lan:read'),
  connectLan: (ip) => ipcRenderer.invoke('lan:connect', ip),
  onLan(listener) {
    const handler = (_: Electron.IpcRendererEvent, value: LanStatus) => listener(value)
    ipcRenderer.on('lan:status', handler)
    return () => {
      ipcRenderer.removeListener('lan:status', handler)
    }
  },
  version: () => ipcRenderer.invoke('app:version'),
  start: () => ipcRenderer.invoke('device:start'),
  activate: (code) => ipcRenderer.invoke('device:activate', code),
  changeRegistration: () => ipcRenderer.invoke('device:change'),
  continueSetup: () => ipcRenderer.invoke('device:continue'),
  onStatus(listener) {
    const handler = (_: Electron.IpcRendererEvent, screen: Screen) => listener(screen)
    ipcRenderer.on('device:status', handler)
    return () => {
      ipcRenderer.removeListener('device:status', handler)
    }
  },
  onProgress(listener) {
    const handler = (_: Electron.IpcRendererEvent, phase: Progress) => listener(phase)
    ipcRenderer.on('device:progress', handler)
    return () => {
      ipcRenderer.removeListener('device:progress', handler)
    }
  },
}
contextBridge.exposeInMainWorld('desktop', Object.freeze(desktop))
