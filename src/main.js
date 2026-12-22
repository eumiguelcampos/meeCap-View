'use strict';
const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const fs = require('fs');
const path = require('path');

// Menor atraso: sem limite de quadros do vsync não é possível, mas evitamos throttling de fundo.


app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.quit();

const arquivo = () => path.join(app.getPath('userData'), 'config.json');
const padrao = {
  tema: 'escuro', modo: 'atraso', resolucao: '1920x1080', fps: 60,
  dispositivo: '', audioEntrada: '', audioSaida: '', audioLigado: true, volume: 0.8,
  brilho: 50, contraste: 50, saturacao: 50, nitidez: 0, proporcao: 'ajustar', giro: 0, espelhar: false,
  conectarAuto: true, iniciarComWindows: false, telaCheiaAoIniciar: false
};
function ler() {
  try { return { ...padrao, ...JSON.parse(fs.readFileSync(arquivo(), 'utf8')) }; } catch { return { ...padrao }; }
}
function gravar(c) { fs.mkdirSync(path.dirname(arquivo()), { recursive: true }); fs.writeFileSync(arquivo(), JSON.stringify(c, null, 2)); }

let janela;
function aplicarInicioComWindows(c) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: !!c.iniciarComWindows, args: ['--windows'] });
}

function criar() {
  const c = ler();
  janela = new BrowserWindow({
    width: 1100, height: 650, minWidth: 720, minHeight: 440, title: 'meeCap View',
    backgroundColor: c.tema === 'claro' ? '#e9edf5' : '#0d0f16', autoHideMenuBar: true, show: false,
    fullscreen: !!c.telaCheiaAoIniciar,
    icon: path.join(__dirname, 'marca', 'icone.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'index.html'));
  janela.once('ready-to-show', () => janela.show());
  janela.on('enter-full-screen', () => janela.webContents.send('tela-cheia', true));
  janela.on('leave-full-screen', () => janela.webContents.send('tela-cheia', false));
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_w, perm, ok) => ok(['media', 'fullscreen'].includes(perm)));
  session.defaultSession.setPermissionCheckHandler((_w, perm) => ['media', 'fullscreen'].includes(perm));
  aplicarInicioComWindows(ler());
  criar();
});
app.on('second-instance', () => { if (janela) { if (janela.isMinimized()) janela.restore(); janela.focus(); } });
app.on('window-all-closed', () => app.quit());

ipcMain.handle('config:ler', () => ler());
ipcMain.handle('config:salvar', (_e, c) => { const n = { ...ler(), ...c }; gravar(n); aplicarInicioComWindows(n); return n; });
ipcMain.handle('tela-cheia', (_e, ligar) => { if (janela) janela.setFullScreen(ligar === undefined ? !janela.isFullScreen() : !!ligar); return janela ? janela.isFullScreen() : false; });
ipcMain.handle('salvar-arquivo', async (_e, { tipo, ext, dados }) => {
  const pasta = path.join(app.getPath(tipo === 'foto' ? 'pictures' : 'videos'), 'meeCap View');
  fs.mkdirSync(pasta, { recursive: true });
  const nome = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.' + ext;
  const alvo = path.join(pasta, nome);
  fs.writeFileSync(alvo, Buffer.from(dados));
  shell.showItemInFolder(alvo);
  return alvo;
});
