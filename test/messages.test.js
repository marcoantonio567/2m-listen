const test = require('node:test');
const assert = require('node:assert');
const { Messages, fromEvent, live } = require('../assistant/messages');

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
test('tempo na tela escolhido pela pessoa: mais tempo, ou até dispensar; pergunta fica sempre', () => {
  const { timed } = require('../assistant/messages');
  assert.strictEqual(timed(4000, 1), 4000); assert.strictEqual(timed(4000, 2), 8000); assert.strictEqual(timed(4000, 0), Infinity); assert.strictEqual(timed(0, 3), Infinity);
  let pace = 2;
  const m = new Messages(() => {}, { pace: () => pace });
  m.add({ kind: 'resposta', text: 'a', ms: 4000 });
  m.tick(5000); assert.strictEqual(m.items.length, 1, 'com o dobro, ainda está');
  m.tick(3500); assert.strictEqual(m.items.length, 0);
  pace = 0; m.add({ kind: 'aviso', text: 'b', ms: 4000 }); m.tick(10 * 60000);
  assert.strictEqual(m.items.length, 1, 'até dispensar'); m.dismiss(m.items[0].id); assert.strictEqual(m.items.length, 0);
  m.add({ kind: 'resposta', text: 'exemplo', ms: 4000, pace: 1 }); m.tick(4500);
  assert.strictEqual(m.items.length, 0, 'a mensagem pode trazer o seu próprio tempo (o exemplo das configurações)');
  const old = new Messages(() => {}); old.add({ kind: 'resposta', text: 'c', ms: 4000 }); old.tick(4000);
  assert.strictEqual(old.items.length, 0, 'sem escolha, o de sempre');
});
