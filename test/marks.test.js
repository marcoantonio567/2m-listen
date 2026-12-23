const test = require('node:test');
const assert = require('node:assert');
const { shapeOf, draw, lines, lifetime } = require('../assistant/marks');

const FULL = { x: 0, y: 0, width: 1920, height: 1080 }, LEFT = { x: -1366, y: 100, width: 1366, height: 768 }, SCALED = { x: 1920, y: -200, width: 1280, height: 720 }; // o de escala maior tem menos pontos
const SHAPES = ['circulo', 'grifo', 'sublinhado', 'retangulo', 'seta'];
const inside = (r, a) => r.x >= a.x - .01 && r.y >= a.y - .01 && r.x + r.width <= a.x + a.width + .01 && r.y + r.height <= a.y + a.height + .01;
const over = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const numbers = (d) => d.match(/-?\d+(\.\d+)?/g).map(Number);

test('a forma pelo nome, como a IA escrever; sem uma conhecida, só aponta', () => {
  for (const [said, shape] of [['círculo', 'circulo'], ['Circular', 'circulo'], ['grifo', 'grifo'], ['destaque', 'grifo'], ['sublinhado', 'sublinhado'], [': retângulo', 'retangulo'], ['contorno', 'retangulo'], ['com uma seta', 'seta'], ['traço', 'traco'], ['à mão livre', 'traco'], ['rabisco', 'traco'], ['', ''], ['estrela', '']]) assert.strictEqual(shapeOf(said), shape, said);
});
test('todo desenho fica dentro do monitor do elemento, onde quer que ele esteja', () => {
  for (const area of [FULL, LEFT, SCALED]) for (const shape of SHAPES)
    for (const fx of [0, .5, 1]) for (const fy of [0, .5, 1]) for (const [width, height] of [[16, 16], [220, 20], [30, 300], [area.width, area.height]]) {
      const r = { x: area.x + fx * (area.width - width), y: area.y + fy * (area.height - height), width, height }, d = draw(shape, [r], area), at = JSON.stringify([shape, area, r, d]);
      assert.ok(inside(d.bounds, area), at); assert.ok(d.paths.length === 1 && !/NaN|Infinity|undefined/.test(d.paths[0].d), at);
    }
});
test('elemento fora do monitor não é desenhado; pela metade, só a parte à vista', () => {
  for (const shape of SHAPES) assert.strictEqual(draw(shape, [{ x: 3000, y: 10, width: 50, height: 20 }], FULL), null);
  assert.ok(inside(draw('grifo', [{ x: 1900, y: 500, width: 200, height: 20 }], FULL).bounds, FULL));
});
test('à mão livre: um caminho por risco, sem sair do monitor', () => {
  const strokes = [[{ x: 100, y: 100 }, { x: 150, y: 80 }, { x: 260, y: 140 }], [{ x: 1900, y: 1060 }, { x: 2500, y: 1300 }]], d = draw('traco', [{ x: 100, y: 80, width: 2400, height: 1220 }], FULL, { strokes });
  assert.strictEqual(d.paths.length, 2); assert.ok(inside(d.bounds, FULL) && d.paths.every(p => !p.fill)); assert.ok(numbers(d.paths[1].d).every((v, i) => v <= (i % 2 ? 1080 : 1920)));
  assert.strictEqual(draw('traco', [{ x: 1, y: 1, width: 5, height: 5 }], FULL), null);
});
test('o círculo passa por fora dos cantos, sem engolir as linhas vizinhas de um texto', () => {
  for (const [width, height] of [[20, 20], [60, 40], [200, 20], [600, 24], [24, 300], [2, 40]]) {
    const r = { x: 700, y: 400, width, height }, [x1, cy, rx, ry] = numbers(draw('circulo', [r], FULL).paths[0].d), cx = x1 + rx;
    assert.ok(((r.x - cx) / rx) ** 2 + ((r.y - cy) / ry) ** 2 <= 1.01, `corta o canto de ${width}x${height}`);
    if (width / height > 5) assert.ok(ry * 2 < height * 2.5, `alto demais em ${width}x${height}: ${ry * 2}`);
  }
});
test('texto em várias linhas: um grifo por linha, e um negrito no meio não a parte', () => {
  const first = { x: 100, y: 100, width: 80, height: 20 }, bold = { x: 182, y: 99, width: 60, height: 21 }, second = { x: 50, y: 126, width: 200, height: 20 };
  assert.deepStrictEqual(lines([second, bold, first]), [{ x: 100, y: 99, width: 142, height: 21 }, second]);
  for (const shape of ['grifo', 'sublinhado']) assert.strictEqual(draw(shape, [first, bold, second], FULL).paths.length, 2);
  assert.strictEqual(draw('circulo', [first, bold, second], FULL).paths.length, 1);
  assert.strictEqual(lines([first, { ...first, x: 900 }]).length, 2); // colunas longe uma da outra
});
test('o sublinhado fica embaixo do texto, e o grifo por cima, preenchido', () => {
  const r = { x: 300, y: 200, width: 120, height: 20 }, [x, y, x2] = numbers(draw('sublinhado', [r], FULL).paths[0].d);
  assert.ok(y >= 220 && y < 226 && x === 300 && x2 === 420); assert.strictEqual(draw('sublinhado', [r], FULL).paths[0].fill, false);
  assert.strictEqual(draw('grifo', [r], FULL).paths[0].fill, true);
});
test('a seta toca o elemento sem cobri-lo e vem do lado que tem espaço', () => {
  const tip = (d) => numbers(d.paths[0].d).slice(2, 4);
  for (const r of [{ x: 0, y: 0, width: 40, height: 20 }, { x: 1880, y: 1060, width: 40, height: 20 }, { x: 900, y: 500, width: 100, height: 30 }]) {
    const d = draw('seta', [r], FULL), [x, y] = tip(d);
    assert.ok(!over({ x: x - .5, y: y - .5, width: 1, height: 1 }, r)); assert.ok(over({ x: x - 8, y: y - 8, width: 16, height: 16 }, r), JSON.stringify([r, d]));
  }
});
test('a seta evita o que tem conteúdo e os outros elementos marcados', () => {
  const r = { x: 900, y: 500, width: 100, height: 30 }, usual = draw('seta', [r], FULL).bounds, cols = 64, rows = 36, w = 30, h = 30;
  const map = { cols, rows, bounds: FULL, cells: Array.from({ length: cols * rows }, (_, i) => (over(usual, { x: (i % cols) * w, y: Math.floor(i / cols) * h, width: w, height: h }) ? '9' : '0')).join('') };
  assert.notDeepStrictEqual(draw('seta', [r], FULL, { map }).bounds, usual);
  assert.ok(!over(draw('seta', [r], FULL, { others: [usual] }).bounds, usual));
});
test('elemento do tamanho da tela: a seta ainda aparece, dentro dele', () => {
  assert.ok(inside(draw('seta', [FULL], FULL).bounds, FULL));
});
test('fica o tempo de ler a mensagem; com uma pergunta, que não some, também acaba', () => {
  assert.strictEqual(lifetime(4500), 8000); assert.strictEqual(lifetime(12000), 12000); assert.strictEqual(lifetime(45000), 30000); assert.strictEqual(lifetime(0), 30000);
});
