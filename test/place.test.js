const test = require('node:test');
const assert = require('node:assert');
const { choose, stay, covered, over, grow } = require('../assistant/place');

const FULL = { x: 0, y: 0, width: 1920, height: 1080 }, AREA = { ...FULL, height: 1040 }, MSG = { width: 480, height: 90 };
const inside = (r, a) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;
// a tela em que só há conteúdo nestes retângulos
function screenWith(...rects) {
  const cols = 64, rows = 36, w = FULL.width / cols, h = FULL.height / rows;
  return { cols, rows, bounds: FULL, cells: Array.from({ length: cols * rows }, (_, i) => (rects.some(r => over(r, { x: (i % cols) * w, y: Math.floor(i / cols) * h, width: w, height: h })) ? '9' : '0')).join('') };
}

test('ao lado do elemento apontado, sem cobri-lo e dentro da tela, onde quer que ele esteja', () => {
  for (const area of [AREA, { x: -1366, y: 100, width: 1366, height: 728 }, { x: 0, y: 0, width: 940, height: 500 }])
    for (const fx of [0, .3, .5, .97]) for (const fy of [0, .4, .96]) for (const [width, height] of [[24, 24], [300, 30], [area.width * .9, 20]]) {
      const target = { x: area.x + Math.min(fx * area.width, area.width - width), y: area.y + Math.min(fy * area.height, area.height - height), width, height };
      const { rect } = choose(MSG, area, { target });
      assert.ok(inside(rect, area), JSON.stringify([area, target, rect])); assert.ok(!over(rect, target), JSON.stringify([target, rect]));
      assert.ok(over(rect, grow(target, 20)), 'longe do elemento: ' + JSON.stringify([target, rect]));
    }
});
test('elemento na barra de tarefas: fica logo acima dela', () => {
  const { rect } = choose(MSG, AREA, { target: { x: 900, y: 1045, width: 40, height: 30 } });
  assert.ok(inside(rect, AREA)); assert.ok(rect.y > 900 && rect.x > 400 && rect.x < 1000);
});
test('entre os lados do elemento, escolhe o que não tem conteúdo', () => {
  const target = { x: 900, y: 500, width: 100, height: 30 };
  const at = (...busy) => choose(MSG, AREA, { target, map: screenWith(...busy) }).rect;
  assert.ok(at().x > 1000); // à direita
  const below = at({ x: 1000, y: 0, width: 920, height: 1080 }); assert.ok(below.x + below.width <= 1000 || below.y >= 530 || below.y + below.height <= 500);
  assert.strictEqual(covered(below, screenWith({ x: 1000, y: 0, width: 920, height: 1080 })), 0);
});
test('sem elemento: embaixo no centro se está livre; senão, onde tapa menos', () => {
  const free = choose(MSG, AREA, { map: screenWith() }).rect; assert.ok(free.y > 900 && Math.abs(free.x + 240 - 960) < 2);
  const map = screenWith({ x: 0, y: 700, width: 1920, height: 380 }), { rect } = choose(MSG, AREA, { map });
  assert.strictEqual(covered(rect, map), 0);
  const doc = screenWith({ x: 500, y: 0, width: 920, height: 1080 }), side = choose({ width: 400, height: 90 }, AREA, { map: doc }).rect; // página no meio, margens vazias
  assert.strictEqual(covered(side, doc), 0);
});
test('sai de cima de onde o assistente age e de onde está o mouse', () => {
  const attention = { x: 900, y: 980, width: 120, height: 30 };
  assert.ok(!over(choose(MSG, AREA, { attention }).rect, attention));
  const mouse = { x: 960, y: 1000 }, { rect } = choose(MSG, AREA, { mouse });
  assert.ok(!over(rect, { ...mouse, width: 1, height: 1 }));
});
test('elemento que ocupa a tela quase toda não tem “ao lado”: vale o lugar comum', () => {
  const { place, rect } = choose(MSG, AREA, { target: { x: 0, y: 100, width: 1900, height: 900 } });
  assert.strictEqual(place.to, undefined); assert.ok(inside(rect, AREA));
});
test('as janelas cabem na tela sem uma cobrir a outra', () => {
  for (const area of [AREA, { x: -1366, y: 100, width: 1366, height: 728 }, { x: 0, y: 0, width: 940, height: 500 }]) for (const target of [null, { x: area.x + 300, y: area.y + 200, width: 80, height: 24 }]) {
    const others = [];
    for (const size of [{ width: 460, height: 240 }, { width: 400, height: 180 }, { width: 480, height: 60 }]) {
      const r = choose(size, area, { others, target: others.length === 2 ? target : null })?.rect;
      if (!r) { assert.ok(others.length === 2 && area.width === 940); continue; } // na tela mínima, três juntas não cabem: a legenda espera
      assert.ok(inside(r, area)); assert.ok(others.every(o => !over(o, r)), JSON.stringify([area, others, r])); others.push(r);
    }
  }
  assert.ok(choose({ width: 480, height: 900 }, { x: 0, y: 0, width: 940, height: 500 }, {}).rect.height <= 500);
});
test('muda de tamanho sem sair do lugar; só procura outro se passou a cobrir algo', () => {
  const { place, rect } = choose(MSG, AREA, {}), taller = stay(place, { width: 480, height: 200 }, AREA);
  assert.strictEqual(taller.y + taller.height, rect.y + rect.height); // cresce para cima
  assert.strictEqual(stay(place, MSG, AREA, [{ x: 800, y: 900, width: 300, height: 130 }]), null);
  const target = { x: 900, y: 500, width: 100, height: 30 }, near = choose(MSG, AREA, { target });
  assert.ok(!over(stay(near.place, { width: 480, height: 300 }, AREA), target));
});
test('legenda num lugar fixo: sempre embaixo ou em cima, sem ir para o lado do elemento; tomado, vai para onde couber', () => {
  const target = { x: 900, y: 500, width: 100, height: 30 };
  const low = choose(MSG, AREA, { target, row: 'baixo' }).rect, high = choose(MSG, AREA, { target, row: 'cima' }).rect;
  assert.ok(low.y + low.height > AREA.height - 40, 'embaixo: ' + JSON.stringify(low)); assert.ok(high.y < 40, 'em cima: ' + JSON.stringify(high));
  assert.strictEqual(low.x, Math.round((AREA.width - MSG.width) / 2), 'no centro');
  assert.ok(inside(low, AREA) && inside(high, AREA));
  // com conteúdo no centro de baixo, continua embaixo, num canto
  const side = choose(MSG, AREA, { row: 'baixo', map: screenWith({ x: 600, y: 900, width: 700, height: 180 }) }).rect;
  assert.ok(side.y > 900 && (side.x + side.width <= 600 || side.x >= 1300), JSON.stringify(side));
  // a faixa de baixo inteira tomada por outra janela do assistente: vai para outro lugar, sem cobri-la
  const card = { x: 0, y: 860, width: 1920, height: 180 }, away = choose(MSG, AREA, { row: 'baixo', others: [card] }).rect;
  assert.ok(away && !over(away, card), JSON.stringify(away));
  assert.deepStrictEqual(choose(MSG, AREA, { target, row: '' }), choose(MSG, AREA, { target }), 'automática: como sempre');
});
