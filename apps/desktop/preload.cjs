const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lumenDesktop', {
  /** Calls `run` with files opened from the file manager, now and later. */
  onOpen: (run) => { void ipcRenderer.invoke('waiting').then((list) => { if (list.length) run(list); }); ipcRenderer.on('open', (_e, list) => { void ipcRenderer.invoke('waiting'); run(list); }); },
});
