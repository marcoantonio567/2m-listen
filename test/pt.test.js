const test = require('node:test');
const assert = require('node:assert');
const { reason } = require('../assistant/pt');

test('erros conhecidos em inglês viram avisos em português', () => {
  assert.match(reason('fetch failed'), /sem conexão/);
  assert.match(reason('Invalid API key · Please run /login'), /entrar de novo/);
  assert.match(reason('API Error: 529 Overloaded'), /sobrecarregado/);
  assert.strictEqual(reason("You've hit your session limit · resets 3pm"), 'o limite de uso da conta foi atingido; tente mais tarde (renova: 3pm)');
});
test('erro desconhecido não some, e o que já está em português fica como está', () => {
  assert.strictEqual(reason('weird thing'), 'mensagem original: “weird thing”');
  assert.strictEqual(reason('o servidor respondeu 404 para a.onnx', t => t), 'o servidor respondeu 404 para a.onnx');
  assert.strictEqual(reason(''), 'erro desconhecido');
});
