// As janelas do acesso remoto:
//   host  escondida: captura a tela e a envia. Só existe durante uma chamada recebida
//   bar   o pedido (“Fulano quer controlar”) e, durante o controle, o aviso com o botão Encerrar. Sem ela não há controle: se fechar, a chamada acaba
//   view  a tela do outro computador
const path = require('path');
const { BrowserWindow, desktopCapturer, screen, session } = require('electron');

const PAGE = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false };
const TOP_MS = 2000; // o aviso volta para cima dos programas que também ficam sempre visíveis

// o principal primeiro; os outros, da esquerda para a direita
const displays = () => { const first = screen.getPrimaryDisplay().id; return screen.getAllDisplays().sort((a, b) => (b.id === first) - (a.id === first) || a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y); };
const area = (n) => { const d = displays()[n]; return d ? screen.dipToScreenRect(null, d.bounds) : null; };
const screens = () => displays().map((d, i) => { const r = screen.dipToScreenRect(null, d.bounds); return `Monitor ${i + 1} (${r.width}×${r.height})`; });

// popup: cria uma janela do assistente (index.js)
function createWindows({ popup }) {
  const pages = new Map(); // webContents → quem responde por ela
  // on: { do(name, ...args), gone() }. O que é enviado antes de a página abrir espera por ela (“ready”)
  function page(w, file, on) {
    const contents = w.webContents; let waiting = [], over = false;
    const close = () => { if (over) return; over = true; pages.delete(contents); if (!w.isDestroyed()) w.destroy(); };
    const gone = () => { if (!over) { close(); on.gone(); } };
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', e => e.preventDefault());
    contents.on('render-process-gone', gone);
    w.on('closed', gone);
    const send = (ev) => { if (over) return; if (waiting) waiting.push(ev); else contents.send('assistant:event', ev); };
    pages.set(contents, (name, args) => { if (name !== 'ready') return on.do(name, ...args); const all = waiting || []; waiting = null; all.forEach(send); return null; });
    w.loadFile(path.join(__dirname, file)).catch(() => gone());
    return { send, close, get open() { return !over; } };
  }

  let wanted = null; // o monitor que a página vai receber ao pedir a tela
  function host(on) {
    const mine = session.fromPartition('acesso-remoto'); // só esta janela pode capturar a tela, e só o monitor escolhido aqui
    mine.setPermissionRequestHandler((_c, what, reply) => reply(what === 'media' || what === 'display-capture'));
    mine.setDisplayMediaRequestHandler(async (_req, reply) => {
      const id = wanted, list = id ? await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } }).catch(() => []) : [];
      const video = list.find(s => s.display_id === id) || (list.length === 1 ? list[0] : null);
      wanted = null;
      reply(video ? { video } : null);
    });
    const w = new BrowserWindow({ width: 320, height: 200, show: false, skipTaskbar: true, focusable: false, title: 'Acesso remoto: envio da tela', webPreferences: { ...PAGE, session: mine } });
    const p = page(w, 'remote-host.html', on);
    return {
      ...p,
      capture(n) {
        wanted = String(displays()[n]?.id || '');
        w.webContents.executeJavaScript('capture()', true).catch(() => { if (p.open) on.do('broken'); }); // o navegador só entrega a tela a quem acabou de receber um clique: o true vale por ele
      },
    };
  }

  function bar(on) {
    const w = popup('Acesso remoto', { width: 460, height: 80 });
    w.setContentProtection(false); // quem controla também vê o aviso
    let at = 0, size = null, timer = null;
    const place = () => {
      if (!size || w.isDestroyed()) return;
      const a = (at === null ? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) : displays()[at] || screen.getPrimaryDisplay()).workArea;
      w.setBounds({ x: Math.round(a.x + (a.width - size.width) / 2), y: a.y + 8, ...size });
      if (!w.isVisible()) w.showInactive();
      w.moveTop();
    };
    const p = page(w, 'remote-bar.html', {
      gone: () => { clearInterval(timer); on.gone(); },
      do: (name, width, height) => {
        if (name !== 'size') return on.do(name);
        if (width > 0 && height > 0) { size = { width: Math.ceil(width), height: Math.ceil(height) }; place(); }
        return null;
      },
    });
    timer = setInterval(() => { if (!w.isDestroyed() && w.isVisible()) w.moveTop(); }, TOP_MS);
    return {
      ask: (info) => { at = null; p.send({ type: 'ask', ...info }); }, // no monitor em que está o mouse
      on: (info) => { at = info.screen; p.send({ type: 'on', ...info }); place(); }, // no que está sendo visto
      close: () => { clearInterval(timer); p.close(); },
    };
  }

  let seen = null;
  function view(on) {
    seen?.close(); // a anterior, que já acabou e ficou aberta para se ler o motivo
    const w = new BrowserWindow({ width: 1180, height: 760, minWidth: 560, minHeight: 360, show: false, backgroundColor: '#14171b', title: 'Acesso remoto', icon: path.join(__dirname, '..', 'icon.ico'), webPreferences: PAGE });
    w.removeMenu(); // os atalhos do menu (Ctrl+W, Ctrl+R) são do outro computador
    w.once('ready-to-show', () => w.show());
    const p = seen = page(w, 'remote-view.html', { gone: on.gone, do: (name, ...args) => {
      if (name === 'full') { w.setFullScreen(!w.isFullScreen()); return null; }
      if (name === 'close') { p.close(); return null; }
      return on.do(name, ...args);
    } });
    for (const ev of ['enter-full-screen', 'leave-full-screen']) w.on(ev, () => p.send({ type: 'full', on: w.isFullScreen() }));
    w.on('blur', () => p.send({ type: 'blur' }));
    return p;
  }
  return {
    host, bar, view,
    sender: (contents) => pages.has(contents),
    do: (contents, name, args) => pages.get(contents)(String(name), args),
    dispose: () => seen?.close(),
  };
}

module.exports = { createWindows, area, screens };
