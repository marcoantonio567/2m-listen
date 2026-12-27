// Enter e Esc na confirmação de permissão.
const test = require('node:test');
const assert = require('node:assert');
const { approveKey } = require('../assistant/approve-keys');

const press = (key, at = {}, more = {}) => approveKey({ key, isTrusted: true, repeat: false, ...more }, { active: true, button: false, ready: true, ...at });

test('com a confirmação ativa, Enter permite e Esc recusa', () => {
  assert.strictEqual(press('Enter'), 'permitir');
  assert.strictEqual(press('Escape'), 'recusar');
});
test('fora dela (outra janela, um campo do painel), nenhuma tecla responde', () => {
  for (const key of ['Enter', 'Escape', ' ']) assert.strictEqual(press(key, { active: false }), null, key);
});
test('Enter segurado, com Ctrl/Alt/Shift/Win, de script ou cedo demais não permite', () => {
  assert.strictEqual(press('Enter', {}, { repeat: true }), 'ignorar');
  for (const k of ['ctrlKey', 'altKey', 'shiftKey', 'metaKey']) assert.strictEqual(press('Enter', {}, { [k]: true }), 'ignorar', k);
  assert.strictEqual(press('Enter', {}, { isTrusted: false }), null);
  assert.strictEqual(press('Enter', {}, { isComposing: true }), null);
  assert.strictEqual(press('Enter', { ready: false }), 'ignorar');
});
test('num botão, vale o botão em foco: Enter em Recusar não vira permissão; segurado, não faz nada', () => {
  assert.strictEqual(press('Enter', { button: true }), null);
  assert.strictEqual(press('Enter', { button: true }, { repeat: true }), 'ignorar');
  assert.strictEqual(press(' ', { button: true }, { repeat: true }), 'ignorar');
  assert.strictEqual(press('Escape', { button: true }), 'recusar');
});
test('outras teclas seguem normais, para rolar e copiar o texto', () => {
  for (const key of ['ArrowDown', 'Tab', 'a', ' ']) assert.strictEqual(press(key), null, key);
});
test('no campo de corrigir o pedido, Enter e Esc são do campo: nunca permitem nem recusam', () => {
  for (const key of ['Enter', 'Escape', ' ']) assert.strictEqual(press(key, { editing: true }), null, key);
  assert.strictEqual(press('Enter', { editing: false }), 'permitir'); // fora dele, como antes
});
