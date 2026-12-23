const test = require('node:test');
const assert = require('node:assert');
const { glide, travelMs, parsePointer, layout, aim } = require('../assistant/cursor');

test('o cursor anda aos poucos e termina exatamente no ponto', async () => {
  const seen = [];
  assert.strictEqual(await glide({ x: 0, y: 100 }, { x: 300, y: -50 }, 80, p => seen.push(p)).done, true);
  assert.ok(seen.length > 3);
  assert.deepStrictEqual(seen.at(-1), { x: 300, y: -50 });
  assert.ok(seen.every((p, i) => !i || p.x >= seen[i - 1].x));
});
test('parar o cursor no caminho libera quem espera por ele', async () => {
  const g = glide({ x: 0, y: 0 }, { x: 100, y: 0 }, 60000, () => {});
  g.stop();
  assert.strictEqual(await g.done, false);
});
test('sem animação, vai direto', async () => {
  const seen = [];
  await glide({ x: 0, y: 0 }, { x: 9, y: 9 }, 0, p => seen.push(p)).done;
  assert.deepStrictEqual(seen, [{ x: 9, y: 9 }]);
});
test('distâncias longas não atrasam a tarefa', () => assert.ok(travelMs({ x: 0, y: 0 }, { x: 5000, y: 3000 }) <= 480));

const reg = (hex) => `\r\nHKEY_CURRENT_USER\\Control Panel\\Cursors\r\n    CursorBaseSize    REG_DWORD    0x${hex}\r\n\r\n`;
test('o tamanho vem do ponteiro do Windows; sem essa informação, é o padrão', () => {
  assert.strictEqual(parsePointer(reg('20')), 32);
  assert.strictEqual(parsePointer(reg('60')), 96);
  assert.strictEqual(parsePointer(reg('100')), 256);
  assert.strictEqual(parsePointer(reg('ffff')), 256);
  for (const none of ['', undefined, reg('0'), 'ERRO: não foi possível localizar a chave']) assert.strictEqual(parsePointer(none), 32);
});
test('a janela cresce com o ponteiro, com o pixel do clique no meio', () => {
  assert.deepStrictEqual(layout(32), { k: 1, hot: 24, size: 49 });
  for (const n of [32, 48, 80, 256]) { const b = layout(n); assert.strictEqual(b.k, n / 32); assert.strictEqual(b.size, b.hot * 2 + 1); assert.ok(b.hot >= 24 * b.k); }
});
// monitores lado a lado, cada um com a sua escala, com as contas do Electron: o ponto é arredondado e o retângulo cai em pixels inteiros
const monitors = [{ scaleFactor: 1, px: 0, dip: 0, w: 1920 }, { scaleFactor: 1.25, px: 1920, dip: 1920, w: 1920 }, { scaleFactor: 1.5, px: 3840, dip: 3456, w: 2560 }, { scaleFactor: 2, px: -3840, dip: -1920, w: 3840 }];
const inDip = (x) => monitors.find(m => x >= m.dip && x < m.dip + m.w / m.scaleFactor) || monitors[0];
const screen = {
  screenToDipPoint: (p) => { const m = monitors.find(m => p.x >= m.px && p.x < m.px + m.w); return { x: Math.floor(m.dip + (p.x - m.px) / m.scaleFactor), y: Math.floor(p.y / m.scaleFactor) }; },
  dipToScreenRect: (_w, r) => { const m = inDip(r.x + r.width / 2), s = m.scaleFactor; return { x: Math.floor(m.px + (r.x - m.dip) * s), y: Math.floor(r.y * s), width: Math.ceil(r.width * s), height: Math.ceil(r.height * s) }; },
  getDisplayNearestPoint: (p) => inDip(p.x),
};
test('a ponta cai exatamente no pixel do clique, em qualquer escala e tamanho de ponteiro', () => {
  for (const m of monitors) for (const pointer of [32, 48, 256]) for (let i = 0; i < 12; i++) for (const x of [m.px + i, m.px + 700 + i, m.px + m.w - 1 - i]) {
    const p = { x, y: 500 + i }, box = layout(pointer), { to, tip } = aim(p, box, screen);
    const win = screen.dipToScreenRect(null, { x: to.x - box.hot, y: to.y - box.hot, width: box.size, height: box.size }), where = JSON.stringify({ escala: m.scaleFactor, pointer, p });
    assert.ok(Math.abs(win.x + tip.x * m.scaleFactor - p.x) < 1e-6 && Math.abs(win.y + tip.y * m.scaleFactor - p.y) < 1e-6, where);
    assert.ok(Math.abs(tip.x - box.hot) <= 1 && Math.abs(tip.y - box.hot) <= 1, 'longe do meio: ' + where);
  }
});
