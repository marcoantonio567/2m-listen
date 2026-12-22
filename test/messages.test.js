const test = require('node:test');
const assert = require('node:assert');
const { Messages, fromEvent, live, onTop, stack } = require('../assistant/messages');

test('só o que é dito ao usuário vira mensagem', () => {
  assert.strictEqual(fromEvent({ type: 'reply', text: 'Pronto.' }).kind, 'resposta');
  assert.strictEqual(fromEvent({ type: 'log', kind: 'aviso', text: 'x' }).kind, 'aviso');
  assert.strictEqual(fromEvent({ type: 'micError', code: 'microfone', text: 'x' }).speech, 'microfone'); // com o botão que resolve
  assert.match(fromEvent({ type: 'stopped', reason: '' }).text, /parei de ouvir/); assert.strictEqual(fromEvent({ type: 'stopped', reason: 'caiu' }).text, 'caiu');
  for (const ev of [{ type: 'log', kind: 'acao', text: 'Clicando' }, { type: 'log', kind: 'usuario', text: 'oi' }, { type: 'partial', text: 'a' }, { type: 'status' }]) assert.strictEqual(fromEvent(ev), null);
});
test('some depois do tempo de leitura; pergunta fica até dispensar', () => {
  const m = new Messages(() => {});
  m.add(fromEvent({ type: 'reply', text: 'Pronto.' }));
  m.add(fromEvent({ type: 'reply', text: 'Qual dos dois arquivos?' }));
  m.tick(4000); assert.strictEqual(m.items.length, 2);
  m.tick(60000); assert.deepStrictEqual(m.items.map(x => x.text), ['Qual dos dois arquivos?']);
  m.dismiss(m.items[0].id); assert.strictEqual(m.items.length, 0);
});
test('no máximo três, saindo a mais antiga', () => {
  const m = new Messages(() => {});
  for (const t of 'abcd') m.add({ kind: 'resposta', text: t, ms: 1000 });
  assert.deepStrictEqual(m.items.map(x => x.text), ['b', 'c', 'd']);
});
test('linha do que está acontecendo: só quando há o que dizer, e Interromper enquanto trabalha', () => {
  const at = (s) => live({ state: 'pronta', mic: true, micNote: '', partial: '', request: '', ...s });
  assert.strictEqual(at({}), null); assert.strictEqual(at({ state: 'parada' }), null);
  assert.deepStrictEqual(at({ partial: 'abra o' }), { text: '“abra o”', stop: false });
  assert.deepStrictEqual(at({ state: 'trabalhando', request: 'abra o Gmail' }), { text: 'Fazendo: “abra o Gmail”', stop: true, stopping: false });
  assert.strictEqual(at({ state: 'trabalhando', partial: 'e escreva' }).stop, true); // continua dando para interromper enquanto se fala
  assert.strictEqual(at({ state: 'trabalhando', stopping: true }).stopping, true);
  assert.strictEqual(at({ micNote: 'Preparando' }).text, 'Preparando'); assert.strictEqual(at({ micNote: 'Preparando', mic: false }), null);
  assert.ok(at({ partial: 'palavra '.repeat(60) }).text.length < 100); assert.ok(at({ state: 'trabalhando', request: 'x '.repeat(300) }).text.length < 80);
});
test('as janelas cabem na tela, no centro, sem uma cobrir a outra; a da borda não se mexe quando as outras mudam', () => {
  const apart = (a, b) => a.y + a.height <= b.y || b.y + b.height <= a.y;
  for (const area of [{ x: 0, y: 0, width: 1920, height: 1040 }, { x: -1366, y: 100, width: 1366, height: 728 }, { x: 0, y: 0, width: 940, height: 500 }]) for (const top of [false, true]) {
    const card = { width: 460, height: 240 }, all = stack([card, { width: 400, height: 180 }, { width: 480, height: 300 }], area, top), some = all.filter(Boolean);
    assert.ok(some.length >= 2);
    for (const r of some) assert.ok(r.x >= area.x && r.x + r.width <= area.x + area.width && r.y >= area.y && r.y + r.height <= area.y + area.height, JSON.stringify([area, r]));
    some.forEach((r, i) => some.slice(i + 1).forEach(o => assert.ok(apart(r, o))));
    assert.deepStrictEqual(stack([card, null, { width: 480, height: 60 }], area, top)[0], all[0]);
  }
  assert.strictEqual(stack([null, null, { width: 180, height: 35 }], { x: 0, y: 0, width: 1920, height: 1040 })[2].height, 35); // só a linha do que está sendo ouvido
  assert.deepStrictEqual(stack([null, null, null], { x: 0, y: 0, width: 800, height: 600 }), [null, null, null]);
});
test('surge embaixo, ou em cima se o mouse está ali', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.strictEqual(onTop({ x: 960, y: 1000 }, area), true);
  for (const p of [{ x: 960, y: 400 }, { x: 1900, y: 1030 }, { x: 20, y: 1000 }]) assert.strictEqual(onTop(p, area), false);
});
