const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('mspaceDesktop', {
  run: request => ipcRenderer.invoke('mspace:run', request),
  cancel: () => ipcRenderer.invoke('mspace:cancel')
})

contextBridge.exposeInMainWorld('bfDesktop', {
  inspect: request => ipcRenderer.invoke('input:inspect', request),
  pickFiles: (count) => ipcRenderer.invoke('files:pick', count),
  outputFolder: (mode,action) => ipcRenderer.invoke('output:folder',mode,action),
  saveReport: (mode,result,format) => ipcRenderer.invoke('output:report',mode,result,format),
  pathForFile: (file) => webUtils.getPathForFile(file),
  run: (request) => ipcRenderer.invoke('analysis:run', request),
  openOutput: (filePath) => ipcRenderer.invoke('output:open', filePath)
})

contextBridge.exposeInMainWorld('vbfDesktop', {
  pickInput: () => ipcRenderer.invoke('vector:input:pick'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  analyze: (request) => ipcRenderer.invoke('vector:analysis:run', request),
  openFile: (filePath) => ipcRenderer.invoke('output:open', filePath)
})
