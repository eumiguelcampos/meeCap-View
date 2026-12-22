'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('mee', {
  ler: () => ipcRenderer.invoke('config:ler'),
  salvar: (c) => ipcRenderer.invoke('config:salvar', c),
  telaCheia: (v) => ipcRenderer.invoke('tela-cheia', v),
  salvarArquivo: (o) => ipcRenderer.invoke('salvar-arquivo', o),
  aoMudarTelaCheia: (f) => ipcRenderer.on('tela-cheia', (_e, v) => f(v))
});
