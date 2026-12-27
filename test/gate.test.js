const test = require('node:test');
const assert = require('node:assert');
const g = require('../assistant/gate');
const no = (v) => assert.strictEqual(v, null);

test('o app não tem mais regras de confirmação: só o que é de texto', () => {
  assert.deepStrictEqual(Object.keys(g).sort(), ['isRisky', 'normKeys', 'stopThen', 'voiceCommand']);
});
test('comandos de voz', () => {
  for (const t of ['Pare.', 'para', 'Não!', 'Pare agora', 'cancelar']) assert.strictEqual(g.voiceCommand(t), 'parar');
  assert.strictEqual(g.voiceCommand('Encerrar sessão.'), 'encerrar');
  for (const t of ['para o João escreva um e-mail', 'não gostei, volte', 'abra o navegador']) no(g.voiceCommand(t));
});
test('“para” com variações, e “para” seguido de outro pedido', () => {
  for (const t of ['Para!', 'Para, para, para.', 'Não, para!', 'Ei, para aí', 'Pode parar', 'Chega.', 'Para com isso', 'Interrompe']) assert.strictEqual(g.voiceCommand(t), 'parar', t);
  assert.strictEqual(g.stopThen('Para, não é esse arquivo'), 'não é esse arquivo'); assert.strictEqual(g.stopThen('Não, pare. Abra o outro.'), 'Abra o outro.');
  for (const t of ['Para o Arthur, escreva um e-mail', 'Parabéns, Ana', 'Abra o Gmail']) assert.strictEqual(g.stopThen(t), null, t);
});
test('teclas escritas de um jeito só', () => {
  assert.strictEqual(g.normKeys('Control + Return'), 'ctrl+enter');
  assert.strictEqual(g.normKeys('Shift+Del'), 'shift+delete');
  assert.strictEqual(g.normKeys('Windows'), 'win');
});
test('palavras que falam de uma ação de risco', () => {
  for (const t of ['Enviar', 'excluir conversa', 'Desinstalar programas', 'Finalizar compra']) assert.ok(g.isRisky(t), t);
  for (const t of ['Calculadora', 'Word', 'Pesquisar']) assert.ok(!g.isRisky(t), t);
});
