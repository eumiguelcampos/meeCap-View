'use strict';
const $ = (id) => document.getElementById(id);
const video = $('video');
let cfg, stream = null, ctxAudio = null, gain = null, fonteAudio = null;
let conectado = false, tentando = false, timerReconexao = null, gravador = null, pedacos = [];

// ---------- configuração ----------
const salvar = (p) => { Object.assign(cfg, p); window.mee.salvar(p); };
function aplicarTema() { document.documentElement.dataset.tema = cfg.tema; document.querySelectorAll('#tema i').forEach(i => i.classList.toggle('a', i.dataset.v === cfg.tema)); }
function aplicarModoBotoes() { document.querySelectorAll('#modo i').forEach(i => i.classList.toggle('a', i.dataset.v === cfg.modo)); }
function pintar(r) { r.style.setProperty('--p', (r.value - r.min) / (r.max - r.min) * 100 + '%'); }

// ---------- imagem ----------
function aplicarImagem() {
  const b = cfg.brilho / 50, c = cfg.contraste / 50, s = cfg.saturacao / 50;
  const filtros = [];
  const neutro = cfg.brilho === 50 && cfg.contraste === 50 && cfg.saturacao === 50;
  if (!neutro) filtros.push(`brightness(${b})`, `contrast(${c})`, `saturate(${s})`);
  if (cfg.nitidez > 0) {
    const n = cfg.nitidez / 100 * 1.5; // reforço de bordas
    $('kernel').setAttribute('kernelMatrix', `0 ${-n} 0 ${-n} ${1 + 4 * n} ${-n} 0 ${-n} 0`);
    filtros.push('url(#nitidez)');
  }
  video.style.filter = filtros.join(' ') || 'none';
  video.style.objectFit = { ajustar: 'contain', preencher: 'cover', esticar: 'fill' }[cfg.proporcao];
  const giro = Number(cfg.giro);
  let escala = 1;
  if (giro % 180 !== 0) escala = Math.min(innerHeight / innerWidth, innerWidth / innerHeight); // cabe na tela girado
  video.style.transform = `rotate(${giro}deg) scale(${cfg.espelhar ? -escala : escala}, ${escala})`;
}
addEventListener('resize', () => cfg && aplicarImagem());

// ---------- dispositivos ----------
async function listar() {
  const d = await navigator.mediaDevices.enumerateDevices();
  return { cams: d.filter(x => x.kind === 'videoinput'), ents: d.filter(x => x.kind === 'audioinput'), saidas: d.filter(x => x.kind === 'audiooutput') };
}
const ehCaptura = (l) => /hdmi|capture|usb video|video capture|ms2109|ms2130|uvc|grabber/i.test(l);
function opcoes(sel, lista, atual, padraoTxt) {
  sel.innerHTML = '';
  if (padraoTxt) sel.add(new Option(padraoTxt, ''));
  lista.forEach(x => sel.add(new Option(x.label || x.deviceId.slice(0, 8), x.deviceId)));
  sel.value = [...sel.options].some(o => o.value === atual) ? atual : (sel.options[0] ? sel.options[0].value : '');
}
async function atualizarListas() {
  const { cams, ents, saidas } = await listar();
  let alvo = cfg.dispositivo;
  if (!cams.some(c => c.deviceId === alvo)) alvo = (cams.find(c => ehCaptura(c.label)) || cams[0] || {}).deviceId || '';
  opcoes($('dispositivo'), cams, alvo);
  if (!cams.length) { $('dispositivo').innerHTML = '<option value="">Nenhum adaptador encontrado</option>'; }
  opcoes($('audioEntrada'), ents, cfg.audioEntrada, 'Automático (do adaptador)');
  opcoes($('audioSaida'), saidas, cfg.audioSaida, 'Padrão do Windows');
  return cams;
}
function audioDoAdaptador(cam, ents) {
  if (cfg.audioEntrada && ents.some(e => e.deviceId === cfg.audioEntrada)) return cfg.audioEntrada;
  const g = ents.find(e => cam.groupId && e.groupId === cam.groupId); if (g) return g.deviceId;
  const l = ents.find(e => ehCaptura(e.label)); return l ? l.deviceId : '';
}

// ---------- conexão ----------
function restricoesVideo(id) {
  const v = { deviceId: { exact: id }, frameRate: { ideal: Number(cfg.fps), max: Number(cfg.fps) } };
  if (cfg.resolucao === 'auto') { v.width = { ideal: 1920 }; v.height = { ideal: 1080 }; }
  else { const [w, h] = cfg.resolucao.split('x').map(Number); v.width = { ideal: w }; v.height = { ideal: h }; }
  return v;
}
async function conectar(manual) {
  if (tentando || conectado) return;
  tentando = true; clearTimeout(timerReconexao);
  try {
    const cams = await atualizarListas();
    const id = $('dispositivo').value;
    if (!id) throw new Error('Nenhum adaptador HDMI encontrado. Ligue o USB e o cabo HDMI.');
    salvar({ dispositivo: id });
    const cam = cams.find(c => c.deviceId === id);
    const { ents } = await listar();
    const audioId = cfg.audioLigado ? audioDoAdaptador(cam, ents) : '';
    const audio = audioId ? { deviceId: { exact: audioId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: 0, channelCount: 2 } : false;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: restricoesVideo(id), audio }); }
    catch (e) { stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id } }, audio }); }
    stream.getTracks().forEach(t => t.addEventListener('ended', () => perdeu()));
    video.srcObject = stream; await video.play().catch(() => {});
    montarAudio(); aplicarImagem();
    conectado = true; document.body.classList.add('video-ativo');
    $('espera').hidden = true; $('topo').hidden = false; $('barra').hidden = false;
    atualizarInfo(); setTimeout(atualizarInfo, 1500);
    atividade();
  } catch (e) {
    $('msg').textContent = e.name === 'NotReadableError' ? 'O adaptador está em uso por outro programa. Feche-o e tente de novo.' : (e.message || 'Falha ao conectar');
    if (cfg.conectarAuto) agendar();
  } finally { tentando = false; }
}
function atualizarInfo() {
  const t = stream && stream.getVideoTracks()[0]; if (!t) return;
  const s = t.getSettings();
  $('info').textContent = `Ao vivo · ${s.width}×${s.height} · ${Math.round(s.frameRate || 0)} fps${stream.getAudioTracks().length ? ' · áudio' : ''}`;
}
function parar() {
  if (gravador && gravador.state !== 'inactive') gravador.stop();
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; video.srcObject = null;
  if (ctxAudio) { ctxAudio.close().catch(() => {}); ctxAudio = null; gain = null; }
  conectado = false; document.body.classList.remove('video-ativo', 'parado');
  $('espera').hidden = false; $('topo').hidden = true; $('barra').hidden = true;
}
function perdeu() {
  if (!conectado) return;
  parar(); $('msg').textContent = 'Sinal perdido. Reconectando...';
  if (cfg.conectarAuto) agendar();
}
function agendar() { clearTimeout(timerReconexao); timerReconexao = setTimeout(() => conectar(false), 2000); }
navigator.mediaDevices.addEventListener('devicechange', async () => {
  await atualizarListas();
  if (!conectado && cfg.conectarAuto) conectar(false);
});
async function reconectar() { if (conectado) { parar(); } await conectar(true); }

// ---------- áudio (Web Audio, sem buffer extra) ----------
function montarAudio() {
  if (ctxAudio) { ctxAudio.close().catch(() => {}); ctxAudio = null; }
  if (!stream || !stream.getAudioTracks().length) return;
  const dica = { atraso: 0, equilibrado: 'interactive', qualidade: 'balanced' }[cfg.modo];
  ctxAudio = new AudioContext({ latencyHint: dica });
  if (cfg.audioSaida && ctxAudio.setSinkId) ctxAudio.setSinkId(cfg.audioSaida).catch(() => {});
  fonteAudio = ctxAudio.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  gain = ctxAudio.createGain(); gain.gain.value = mudo ? 0 : cfg.volume;
  fonteAudio.connect(gain).connect(ctxAudio.destination);
  ctxAudio.resume();
}
let mudo = false;
function volume() { if (gain) gain.gain.value = mudo ? 0 : cfg.volume; $('rotMudo').textContent = mudo ? 'Mudo' : 'Áudio'; document.querySelector('.i-som').hidden = mudo; document.querySelector('.i-mudo').hidden = !mudo; }

// ---------- barra, tela cheia, foto, gravação ----------
let timerBarra;
function atividade() {
  document.body.classList.remove('parado'); clearTimeout(timerBarra);
  if (conectado && $('painel').hidden) timerBarra = setTimeout(() => document.body.classList.add('parado'), 3000);
}
['mousemove', 'mousedown', 'keydown'].forEach(e => addEventListener(e, atividade));
video.addEventListener('dblclick', () => window.mee.telaCheia());
$('btnCheia').onclick = () => window.mee.telaCheia();
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.mee.telaCheia(false);
  else if (e.key === 'F11' || (e.key === 'f' && !/INPUT|SELECT/.test(e.target.tagName))) window.mee.telaCheia();
  else if (e.key === 'm') { mudo = !mudo; volume(); }
});
$('btnMudo').onclick = () => { mudo = !mudo; volume(); };
$('btnAjustes').onclick = () => { $('painel').hidden = !$('painel').hidden; atividade(); };
$('fechar').onclick = () => { $('painel').hidden = true; atividade(); };
$('btnDesconectar').onclick = () => { parar(); $('msg').textContent = 'Desconectado.'; };
$('btnFoto').onclick = () => {
  if (!conectado) return;
  const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
  c.getContext('2d').drawImage(video, 0, 0);
  c.toBlob(async (b) => { await window.mee.salvarArquivo({ tipo: 'foto', ext: 'png', dados: await b.arrayBuffer() }); }, 'image/png');
};
$('btnGravar').onclick = () => {
  if (!conectado) return;
  if (gravador && gravador.state === 'recording') { gravador.stop(); return; }
  pedacos = [];
  gravador = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9,opus', videoBitsPerSecond: 12e6 });
  gravador.ondataavailable = (e) => e.data.size && pedacos.push(e.data);
  gravador.onstop = async () => {
    $('rotGravar').textContent = 'Gravar'; document.querySelector('.i-rec').hidden = false; document.querySelector('.i-stop').hidden = true; $('avisoGravando').hidden = true;
    const b = new Blob(pedacos, { type: 'video/webm' });
    await window.mee.salvarArquivo({ tipo: 'video', ext: 'webm', dados: await b.arrayBuffer() });
  };
  gravador.start(1000); $('rotGravar').textContent = 'Parar'; document.querySelector('.i-rec').hidden = true; document.querySelector('.i-stop').hidden = false; $('avisoGravando').hidden = false;
};
$('conectar').onclick = () => { salvar({ dispositivo: $('dispositivo').value }); conectar(true); };

// ---------- painel de ajustes ----------
function ligar(id, chave, tipo, depois) {
  const el = $(id);
  const ler = () => tipo === 'bool' ? el.checked : tipo === 'num' ? Number(el.value) : el.value;
  if (tipo === 'bool') el.checked = !!cfg[chave]; else el.value = cfg[chave];
  if (el.type === 'range') pintar(el);
  el.addEventListener('input', () => { if (el.type === 'range') pintar(el); salvar({ [chave]: ler() }); depois && depois(); });
}
const recomecar = () => { if (conectado) reconectar(); };
function iniciarPainel() {
  ligar('brilho', 'brilho', 'num', aplicarImagem); ligar('contraste', 'contraste', 'num', aplicarImagem);
  ligar('saturacao', 'saturacao', 'num', aplicarImagem); ligar('nitidez', 'nitidez', 'num', aplicarImagem);
  ligar('proporcao', 'proporcao', 'str', aplicarImagem); ligar('giro', 'giro', 'str', aplicarImagem); ligar('espelhar', 'espelhar', 'bool', aplicarImagem);
  ligar('resolucao', 'resolucao', 'str', recomecar); ligar('fps', 'fps', 'num', recomecar);
  ligar('audioLigado', 'audioLigado', 'bool', recomecar); ligar('audioEntrada', 'audioEntrada', 'str', recomecar);
  ligar('audioSaida', 'audioSaida', 'str', () => { if (ctxAudio && ctxAudio.setSinkId) ctxAudio.setSinkId(cfg.audioSaida).catch(() => {}); });
  ligar('volume', 'volume', 'num', volume); $('volume').value = Math.round(cfg.volume * 100); pintar($('volume'));
  $('volume').addEventListener('input', () => { salvar({ volume: $('volume').value / 100 }); volume(); });
  ligar('conectarAuto', 'conectarAuto', 'bool', () => { $('conectarAuto2').checked = cfg.conectarAuto; });
  ligar('conectarAuto2', 'conectarAuto', 'bool', () => { $('conectarAuto').checked = cfg.conectarAuto; });
  ligar('iniciarComWindows', 'iniciarComWindows', 'bool'); ligar('telaCheiaAoIniciar', 'telaCheiaAoIniciar', 'bool');
  document.querySelectorAll('#modo i').forEach(i => i.onclick = () => { salvar({ modo: i.dataset.v }); aplicarModoBotoes(); montarAudio(); volume(); });
  document.querySelectorAll('#tema i').forEach(i => i.onclick = () => { salvar({ tema: i.dataset.v }); aplicarTema(); });
  $('restaurar').onclick = async () => { cfg = await window.mee.salvar({ brilho: 50, contraste: 50, saturacao: 50, nitidez: 0, proporcao: 'ajustar', giro: 0, espelhar: false, resolucao: '1920x1080', fps: 60, modo: 'atraso', volume: 0.8 }); location.reload(); };
}

// ---------- início ----------
(async () => {
  cfg = await window.mee.ler();
  aplicarTema(); aplicarModoBotoes(); iniciarPainel(); aplicarImagem();
  window.mee.aoMudarTelaCheia(() => aplicarImagem());
  // primeira abertura: pede permissão para listar nomes dos dispositivos
  try { const t = await navigator.mediaDevices.getUserMedia({ video: true }); t.getTracks().forEach(x => x.stop()); } catch (e) {}
  const cams = await atualizarListas();
  $('msg').textContent = cams.length ? 'Adaptador encontrado.' : 'Nenhum adaptador encontrado. Ligue o USB.';
  if (cfg.conectarAuto && cams.length) conectar(false); else if (cfg.conectarAuto) agendar();
})();
