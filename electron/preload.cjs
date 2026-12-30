const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('api', {
  open: () => ipcRenderer.invoke('open'),
  initial: () => ipcRenderer.invoke('initial'),
  dropped: file => ipcRenderer.invoke('dropped', webUtils.getPathForFile(file)),
  save: (path, bytes, mtime) => ipcRenderer.invoke('save', path, bytes, mtime),
  saveAs: (name, bytes, label, ext) => ipcRenderer.invoke('saveAs', name, bytes, label, ext),
  askUnsaved: () => ipcRenderer.invoke('askUnsaved'),
  setDirty: v => ipcRenderer.send('dirty', v),
  closeNow: () => ipcRenderer.send('closeNow'),
  version: () => ipcRenderer.invoke('version'),
  onOpenPending: cb => ipcRenderer.on('openPending', () => cb()),
  onSaveAndClose: cb => ipcRenderer.on('saveAndClose', () => cb()),
})
