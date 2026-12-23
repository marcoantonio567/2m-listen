// O cursor do assistente: uma seta desenhada por cima dos programas, que vai até cada ponto antes da ação.
// É só um desenho (não recebe cliques nem aparece nas capturas); quem clica de verdade é o helper.cs.
const path = require('path');
const { execFile } = require('child_process');
const { BrowserWindow, screen, systemPreferences } = require('electron');

const POINTER = 32;          // tamanho padrão do ponteiro do Windows, na escala de 100%
const ROOM = 24;             // com o ponteiro nesse tamanho, da ponta da seta à borda da janela: cabem a seta e os efeitos
const LINGER = 1200;         // quanto tempo continua na tela depois que a tarefa acaba
const DRAG_MS = 680;         // duração do arrasto feito pelo helper.cs

// Fora das capturas que vão para a IA. Ao esconder e mostrar de novo, a janela passa a sair como um retângulo preto, que tapa o que está atrás:
// só religar a proteção depois de mostrar resolve (npm run telas confere)
const protect = (w) => { w.setContentProtection(false); w.setContentProtection(true); };
const travelMs = (a, b) => Math.round(Math.min(280, 120 + Math.hypot(b.x - a.x, b.y - a.y) * 0.12));

// “Tamanho do ponteiro”, nas configurações do Windows: de 32 a 256. A escala do monitor não entra: a janela é medida em DIP e já cresce com ela
const parsePointer = (out) => { const n = parseInt(/CursorBaseSize\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out)?.[1], 16); return n ? Math.max(POINTER, Math.min(256, n)) : POINTER; };
const readPointer = () => new Promise((resolve) => {
  execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKCU\\Control Panel\\Cursors', '/v', 'CursorBaseSize'],
    { windowsHide: true, timeout: 1000 }, (_e, out) => resolve(parsePointer(out)));
});
// a janela quadrada para esse ponteiro. O pixel do clique fica no meio dela: assim, é o monitor dele que define a escala
function layout(pointer) { const k = pointer / POINTER, hot = Math.ceil(ROOM * k); return { k, hot, size: hot * 2 + 1 }; }
// p em pixels reais. A janela só para em DIPs inteiros, que em 125%, 150% ou 200% não caem em todos os pixels: tip é o lugar da ponta
// dentro dela, com a fração que falta para ficar exatamente em p. to: onde a janela para, contado do hot
function aim(p, { hot, size }, screen) {
  const d = screen.screenToDipPoint(p), to = { x: Math.round(d.x), y: Math.round(d.y) };
  const px = screen.dipToScreenRect(null, { x: to.x - hot, y: to.y - hot, width: size, height: size }), scale = screen.getDisplayNearestPoint(to).scaleFactor;
  return { to, tip: { x: (p.x - px.x) / scale, y: (p.y - px.y) / scale } };
}

// leva um ponto de from até to, chamando step a cada quadro; done = true se chegou, false se foi parado
function glide(from, to, ms, step, linear = false) {
  let end;
  const done = new Promise((resolve) => {
    const t0 = Date.now();
    end = (arrived) => { clearInterval(timer); resolve(arrived); };
    const tick = () => {
      const k = ms > 0 ? Math.min(1, (Date.now() - t0) / ms) : 1;
      const e = linear ? k : k < 0.5 ? 2 * k * k : 1 - ((2 - 2 * k) ** 2) / 2;
      step({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
      if (k === 1) end(true);
    };
    const timer = setInterval(tick, 12);
    tick();
  });
  return { done, stop: () => end(false) };
}

// home(): de onde o cursor sai na primeira vez (o mouse do usuário), em coordenadas do Electron
function createCursor({ home }) {
  let win = null, ready = null, at = null, going = null, timer = null, box = layout(POINTER), moving = Promise.resolve(true);

  function open() {
    if (win && !win.isDestroyed()) return;
    const w = win = new BrowserWindow({
      width: box.size, height: box.size, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, focusable: false, title: 'Cursor do assistente',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setContentProtection(true);    // fora das capturas: a IA não confunde o desenho com a tela
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', e => e.preventDefault());
    w.webContents.on('render-process-gone', () => { if (!w.isDestroyed()) w.destroy(); });
    w.on('closed', () => { if (win === w) win = null; });
    ready = Promise.race([w.loadFile(path.join(__dirname, 'cursor.html')), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
  }
  const put = (p) => {
    at = p;
    // largura e altura sempre juntas: só com a posição, o Windows muda o tamanho ao trocar de monitor
    if (win && !win.isDestroyed()) win.setBounds({ x: Math.round(p.x) - box.hot, y: Math.round(p.y) - box.hot, width: box.size, height: box.size });
  };
  const send = (ev) => { if (win && !win.isDestroyed()) win.webContents.send('assistant:event', ev); };
  // p em pixels reais; ms: a duração, ou como calcular
  const run = async (p, ms, linear) => {
    if (going) going.stop();
    const { to, tip } = aim({ x: Math.round(p.x), y: Math.round(p.y) }, box, screen);
    send({ type: 'place', k: box.k, ...tip });
    going = glide(at, to, systemPreferences.getAnimationSettings().prefersReducedMotion ? 0 : typeof ms === 'function' ? ms(at, to) : ms, put, linear);
    const arrived = await going.done;
    if (arrived) put(to); // se o último passo trocou de monitor, o Windows mexeu no tamanho depois dele
    return arrived;
  };
  async function travel(p) {
    clearTimeout(timer);
    open(); await ready;
    // só quando ele surge: durante a tarefa o tamanho não muda
    if (!win.isVisible()) box = layout(await readPointer());
    if (!at) at = home();
    put(at);
    send({ type: 'show' });
    const arrived = run(p, travelMs);
    if (!win.isVisible()) {
      win.showInactive();
      protect(win);
      // os cliques, do usuário e do assistente, passam direto. Só depois de mostrar: antes, a janela voltaria a sair nas capturas
      win.setIgnoreMouseEvents(true);
    }
    win.moveTop();
    return arrived;
  }

  return {
    // p em pixels reais da tela. Se o desenho falhar, a ação segue sem ele.
    move(p) { return moving = travel(p).catch(e => { console.error('cursor do assistente:', e.message); return false; }); },
    drag(p) { if (at) run(p, DRAG_MS, true).catch(() => {}); },
    // a ação não espera o desenho: o destaque aparece quando a seta chega (se ela já foi para outro ponto, não aparece)
    effect(kind, detail = {}) {
      const show = () => send({ type: 'effect', kind, ...detail });
      if (kind === 'release') show(); else moving.then(arrived => { if (arrived) show(); });
    },
    // some aos poucos; da próxima vez sai de onde parou
    hide(wait = LINGER) {
      clearTimeout(timer);
      if (!wait && going) going.stop();
      timer = setTimeout(() => { send({ type: 'hide' }); timer = setTimeout(() => { if (win && !win.isDestroyed()) win.hide(); }, 250); }, wait);
    },
    owns: (hwnd) => !!win && !win.isDestroyed() && Number(win.getNativeWindowHandle().readBigUInt64LE()) === hwnd,
    dispose() { clearTimeout(timer); if (going) going.stop(); if (win && !win.isDestroyed()) win.destroy(); win = null; at = null; },
  };
}

module.exports = { createCursor, glide, travelMs, protect, parsePointer, layout, aim };
