const test = require('node:test');
const assert = require('node:assert');
const { toHelper, SCAN } = require('../assistant/remote-input');
const { fit, pointIn } = require('../assistant/remote-fit');
const area = { x: -1920, y: 100, width: 1920, height: 1080 };

test('o ponto vai de 0 a 1 e cai dentro do monitor mostrado, mesmo num à esquerda do principal', () => {
  assert.deepStrictEqual(toHelper({ t: 'move', x: 0, y: 0 }, area), { op: 'rmouse', act: 'move', x: -1920, y: 100 });
  assert.deepStrictEqual(toHelper({ t: 'down', b: 2, x: 1, y: 1 }, area), { op: 'rmouse', act: 'down', x: -1, y: 1179, button: 2 });
  assert.strictEqual(toHelper({ t: 'move', x: 9, y: -9 }, area).x, -1); // fora: a borda
});
test('teclas pela posição, com as estendidas e as do teclado brasileiro', () => {
  assert.deepStrictEqual(toHelper({ t: 'key', code: 'KeyA', down: true }, area), { op: 'rkey', scan: 0x1E, ext: 0, down: 1 });
  assert.deepStrictEqual(toHelper({ t: 'key', code: 'ArrowUp', down: false }, area), { op: 'rkey', scan: 0x48, ext: 1, down: 0 });
  for (const [code, scan] of [['Digit1', 2], ['Digit0', 0x0B], ['KeyP', 0x19], ['KeyL', 0x26], ['KeyM', 0x32], ['F1', 0x3B], ['F10', 0x44], ['F12', 0x58], ['IntlRo', 0x73], ['NumpadComma', 0x7E]]) assert.strictEqual(SCAN[code], scan, code);
});
test('o que não é comando de mouse ou teclado não passa', () => {
  for (const m of [{}, { t: 'text', x: 0, y: 0 }, { t: 'move', x: '0', y: 0 }, { t: 'move', x: NaN, y: 0 }, { t: 'down', x: 0, y: 0 }, { t: 'down', b: 7, x: 0, y: 0 }, { t: 'down', b: 1.5, x: 0, y: 0 }, { t: 'wheel', x: 0, y: 0 },
    { t: 'key', code: 'toString', down: true }, { t: 'key', code: '__proto__', down: true }, { t: 'key', code: 5 }]) assert.strictEqual(toHelper(m, area), null, JSON.stringify(m));
  assert.strictEqual(toHelper({ t: 'wheel', x: 0, y: 0, dx: 0, dy: 1e9 }, area).dy, 1200);
});
test('a imagem fica inteira e centrada, e o ponto sob o mouse acompanha as faixas', () => {
  const box = { x: 0, y: 40, width: 1000, height: 1000 };
  assert.deepStrictEqual(fit(box, 2000, 1000), { x: 0, y: 290, width: 1000, height: 500 });
  assert.deepStrictEqual(pointIn(box, 2000, 1000, 500, 540), { x: .5, y: .5, out: false });
  assert.deepStrictEqual(pointIn(box, 2000, 1000, 500, 100), { x: .5, y: 0, out: true }); assert.strictEqual(pointIn(box, 0, 0, 5, 5), null);
});
