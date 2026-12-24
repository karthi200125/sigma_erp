import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('desktop', {
  version: (): Promise<string> => ipcRenderer.invoke('app:version'),
})
