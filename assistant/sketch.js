// A caneta do usuário: ele desenha à mão livre sobre a tela, para explicar algo ou para mostrar ao assistente do que está falando.
// Os traços ficam numa janela transparente do app, por cima dos programas: nada chega a eles nem aos arquivos. Ela só recebe o mouse enquanto a caneta
// está ligada; depois, os cliques passam por ela até os traços sumirem. Não toma o foco nem aparece nas capturas.
const path = require('path');
const { globalShortcut, screen } = require('electron');
const { protect } = require('./cursor');

const KEEP_MS = 30000;   // quanto os traços ficam depois de a caneta ser desligada
const IDLE_MS = 60000;   // caneta ligada e parada: desliga sozinha, para não prender o mouse
const FADE = 200, MAX_STROKES = 60, MAX_POINTS = 2000;

// popup: cria uma janela do assistente (index.js); onChange: ligou, desligou ou apagou
function createSketch({ popup, onChange = () => {} }) {
  let w = null, ready = null, on = false, used = false, strokes = [], timer = null, gone = null, area = null;

  const send = (ev) => { if (w && !w.isDestroyed()) w.webContents.send('assistant:event', ev); };
  const later = (ms, fn) => { clearTimeout(timer); timer = setTimeout(fn, ms); };
  function open(bounds) {
    if (w && !w.isDestroyed()) return;
    const mine = w = popup('Caneta do usuário', bounds);
    const drop = () => { if (w === mine) { w = null; strokes = []; end(); } };
    mine.webContents.on('render-process-gone', () => { drop(); if (!mine.isDestroyed()) mine.destroy(); });
    mine.on('closed', drop);
    ready = Promise.race([mine.loadFile(path.join(__dirname, 'sketch.html')), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
  }
  // o mouse volta para os programas
  function end() {
    if (!on) return;
    on = false; globalShortcut.unregister('Escape');
    if (w && !w.isDestroyed()) w.setIgnoreMouseEvents(true);
    send({ type: 'pen', on: false });
    onChange();
  }
  function clear() {
    end(); clearTimeout(timer); clearTimeout(gone);
    const had = strokes.length; strokes = []; used = false;
    send({ type: 'fade' });
    gone = setTimeout(() => { if (!on && w && !w.isDestroyed()) w.hide(); }, FADE);
    if (had) onChange();
  }
  function finish() {
    if (!on) return;
    if (!strokes.length) return clear();
    end(); later(KEEP_MS, clear);
  }

  return {
    // no monitor em que está o mouse
    async start() {
      if (on) return;
      clearTimeout(gone); clearTimeout(timer);
      on = true; used = false; strokes = [];
      const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      area = d.bounds;
      open(area); await ready;
      if (!on || !w || w.isDestroyed()) return;
      w.setBounds(area);
      send({ type: 'pen', on: true, clear: true, work: { x: d.workArea.x - area.x, y: d.workArea.y - area.y, width: d.workArea.width, height: d.workArea.height } });
      if (!w.isVisible()) { w.showInactive(); protect(w); }
      w.setIgnoreMouseEvents(false); // depois de mostrar, como no cursor.js
      w.moveTop();
      globalShortcut.register('Escape', finish); // a janela não tem o foco: sem isto, o Esc iria para o programa em uso
      later(IDLE_MS, finish);
      onChange();
    },
    finish, clear,
    toggle() { return on ? finish() : this.start(); },
    get on() { return on; },
    get drawn() { return strokes.length > 0; },
    // o que o usuário desenhou e ainda não foi num pedido, em pixels reais da tela
    take: () => (used ? [] : strokes.map(s => s.map(p => screen.dipToScreenPoint({ x: Math.round(area.x + p.x), y: Math.round(area.y + p.y) })))),
    // um pedido começou: leva o desenho, que continua à vista; no seguinte, ele já não diz respeito
    asked() { if (used) return clear(); if (on || strokes.length) { used = true; finish(); } },
    sender: (contents) => !!w && !w.isDestroyed() && w.webContents === contents,
    // só o que a página da caneta pode pedir
    actions: {
      stroke: (points) => {
        if (!on || !Array.isArray(points) || strokes.length >= MAX_STROKES) return;
        const s = points.slice(0, MAX_POINTS).filter(p => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map(p => ({ x: Math.max(0, Math.min(area.width - 1, p.x)), y: Math.max(0, Math.min(area.height - 1, p.y)) }));
        if (s.length) strokes = [...strokes, s];
        later(IDLE_MS, finish);
      },
      undo: () => { strokes = strokes.slice(0, -1); later(IDLE_MS, finish); },
      wipe: () => { strokes = []; later(IDLE_MS, finish); },
      done: () => finish(),
    },
    owns: (hwnd) => !!w && !w.isDestroyed() && Number(w.getNativeWindowHandle().readBigUInt64LE()) === hwnd,
    dispose() { end(); clearTimeout(timer); clearTimeout(gone); strokes = []; if (w && !w.isDestroyed()) w.destroy(); w = null; },
  };
}

module.exports = { createSketch };
