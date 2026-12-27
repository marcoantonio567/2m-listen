// Corrigir o que o reconhecimento de voz entendeu: a frase que corrige e o que mudou.
const test = require('node:test');
const assert = require('node:assert');
const { spoken, changes, told, same } = require('../assistant/heard');

test('“eu disse…”, “não, eu falei…”, “corrigindo:…” trazem o pedido certo', () => {
  assert.strictEqual(spoken('Não, eu disse mande para a Petra'), 'mande para a Petra');
  assert.strictEqual(spoken('não eu falei: envie para o Pedro amanhã'), 'envie para o Pedro amanhã');
  assert.strictEqual(spoken('Eu quis dizer apague o rascunho'), 'apague o rascunho');
  assert.strictEqual(spoken('Corrigindo: pague o boleto de maio'), 'pague o boleto de maio');
  assert.strictEqual(spoken('Errado, o certo é Petra'), 'Petra');
  assert.strictEqual(spoken('Disse que é para a Ana'), 'é para a Ana');
  assert.strictEqual(spoken('Eu disse “mande para a Petra”'), 'mande para a Petra');
  assert.strictEqual(spoken('Na verdade é para o Arthur'), 'para o Arthur');
});

test('outras falas não são correção', () => {
  for (const t of ['Não.', 'não', 'sim, pode permitir', 'mande para a Petra', 'eu disse', 'Não, eu disse', 'Para.', 'o que eu disse ontem?', '', null]) assert.strictEqual(spoken(t), '', String(t));
});

test('o que mudou, palavra por palavra, sem contar acentos, maiúsculas e pontuação', () => {
  assert.deepStrictEqual(changes('mande para o Pedro', 'mande para a Petra'), [{ de: 'o Pedro', para: 'a Petra' }]);
  assert.deepStrictEqual(changes('envie o relatório', 'envie o relatório amanhã'), [{ de: '', para: 'amanhã' }]);
  assert.deepStrictEqual(changes('apague todos os e-mails', 'apague os e-mails'), [{ de: 'todos', para: '' }]);
  assert.deepStrictEqual(changes('Pague 300 reais. Ao João', 'pague 30 reais ao joão'), [{ de: '300', para: '30' }]);
  assert.deepStrictEqual(changes('Envie.', 'envie'), []);
  assert.strictEqual(changes('a '.repeat(90), 'b '.repeat(90)).length, 1, 'comprido demais: um trecho só');
});

test('em palavras, para o registro e para a IA', () => {
  assert.strictEqual(told([{ de: 'o Pedro', para: 'a Petra' }, { de: '', para: 'amanhã' }, { de: 'todos', para: '' }]), '“o Pedro” → “a Petra”; (nada) → “amanhã”; “todos” → (nada)');
});

test('mesmo pedido: acentos, maiúsculas e pontuação não contam', () => {
  assert.ok(same('Envie para o João.', 'envie para o joao'));
  assert.ok(!same('Envie para o João', 'envie para a Joana'));
});
