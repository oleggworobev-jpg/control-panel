const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widgetAPI', {
  openPanel: () => ipcRenderer.send('widget:open-panel'),
});
