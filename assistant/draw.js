// Os desenhos na tela (marks.js), por cima dos programas: uma janela por monitor que tem algo desenhado, do tamanho do que está nela.
// É só um desenho, como o cursor.js: não toma o foco, não recebe cliques e não aparece nas capturas.
const path = require('path');
const { screen } = require('electron');
const { draw, union } = require('./marks');
const { protect } = require('./cursor');

const FADE = 200;

// popup: cria uma janela do assistente (index.js)
function createDrawings({ popup }) {
  const wins = new Map(); // id do monitor → { w, ready }
  let turn = 0, timer = null, shown = [], busy = false;

  const alive = (id) => { const o = wins.get(id); return o && !o.w.isDestroyed() ? o : null; };
  function open(id, bounds) {
    if (alive(id)) return alive(id);
    const w = popup('Desenho do assistente', bounds); // já nasce no monitor certo: ao mudar de escala, o Windows trocaria o tamanho
    const o = { w, ready: Promise.race([w.loadFile(path.join(__dirname, 'draw.html')), new Promise(r => setTimeout(r, 1500))]).catch(() => {}) };
    const drop = () => { if (wins.get(id) === o) wins.delete(id); };
    w.webContents.on('render-process-gone', () => { drop(); if (!w.isDestroyed()) w.destroy(); });
    w.on('closed', drop);
    wins.set(id, o);
    return o;
  }
  const hide = (o) => { if (o.w.isDestroyed() || !o.w.isVisible()) return; o.w.webContents.send('assistant:event', { paths: [] }); o.w.hide(); };

  return {
    // marks: [{ shape, parts: retângulos do elemento, strokes: só no traço à mão livre }]; look(monitor): quanto conteúdo há em cada parte dele, para a seta escolher o lado.
    // Troca o que estava desenhado. Devolve o que cada um ocupa, na mesma ordem: { shape, id do monitor, bounds }, ou null se não deu
    async show(marks, { look = async () => null } = {}) {
      const mine = ++turn;
      clearTimeout(timer); shown = []; busy = true;
      const targets = marks.map(m => union(m.parts)), on = targets.map(t => screen.getDisplayMatching({ x: Math.round(t.x), y: Math.round(t.y), width: Math.max(1, Math.round(t.width)), height: Math.max(1, Math.round(t.height)) }));
      const maps = new Map();
      for (const [i, m] of marks.entries()) if (m.shape === 'seta' && !maps.has(on[i].id)) maps.set(on[i].id, await look(on[i]));
      const list = marks.map((m, i) => {
        const d = draw(m.shape, m.parts, on[i].bounds, { map: maps.get(on[i].id), others: targets.filter((t, j) => j !== i), strokes: m.strokes });
        return d && { shape: m.shape, id: on[i].id, ...d };
      });
      const groups = new Map();
      for (const d of list) if (d) groups.set(d.id, [...(groups.get(d.id) || []), d]);
      await Promise.all([...groups].map(async ([id, ds]) => {
        const u = union(ds.map(d => d.bounds)), x = Math.floor(u.x), y = Math.floor(u.y), box = { x, y, width: Math.ceil(u.x + u.width) - x, height: Math.ceil(u.y + u.height) - y };
        const o = open(id, box), { w } = o;
        await o.ready;
        if (mine !== turn || w.isDestroyed()) return;
        w.setBounds(box);
        w.webContents.send('assistant:event', { box, paths: ds.flatMap(d => d.paths) });
        if (!w.isVisible()) {
          w.showInactive();
          protect(w);
          w.setIgnoreMouseEvents(true); // depois de mostrar, como no cursor.js: antes, a janela voltaria a sair nas capturas
        }
        w.moveTop();
      }));
      if (mine !== turn) return list.map(() => null);
      for (const [id, o] of wins) if (!groups.has(id)) hide(o);
      shown = list.filter(Boolean); busy = false;
      return list.map(d => d && { shape: d.shape, id: d.id, bounds: d.bounds });
    },
    clear() {
      turn++; shown = []; busy = false;
      clearTimeout(timer);
      for (const { w } of wins.values()) if (!w.isDestroyed()) w.webContents.send('assistant:event', { fade: true });
      timer = setTimeout(() => { for (const o of wins.values()) hide(o); }, FADE);
    },
    get on() { return busy || shown.length > 0; }, // na tela ou a caminho
    // o que está ocupado num monitor, para a legenda não ficar em cima
    at: (id) => shown.filter(d => d.id === id).map(d => d.bounds),
    owns: (hwnd) => [...wins.values()].some(({ w }) => !w.isDestroyed() && Number(w.getNativeWindowHandle().readBigUInt64LE()) === hwnd),
    dispose() { turn++; clearTimeout(timer); shown = []; for (const { w } of [...wins.values()]) if (!w.isDestroyed()) w.destroy(); wins.clear(); },
  };
}

module.exports = { createDrawings };
