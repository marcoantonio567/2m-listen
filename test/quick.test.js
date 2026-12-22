const test = require('node:test');
const assert = require('node:assert');
const { parse, exact } = require('../assistant/quick');

const steps = (t) => parse(t)?.passos.map(p => p.teclas || p.nome);
test('volume e música: o app faz sozinho', () => {
  assert.deepStrictEqual(steps('Aumente o volume.'), Array(5).fill('volumeup'));
  assert.deepStrictEqual(steps('Por favor, abaixa um pouco o som'), Array(2).fill('volumedown'));
  assert.deepStrictEqual(steps('diminua bastante o volume do computador'), Array(10).fill('volumedown'));
  assert.deepStrictEqual(steps('próxima música'), ['nexttrack']);
  assert.deepStrictEqual(steps('Volte a música'), ['prevtrack']);
});
test('abrir: só um nome, sem mais nada para fazer', () => {
  assert.strictEqual(parse('Abra a calculadora.').open, 'calculadora');
  assert.strictEqual(parse('abra o programa Word, por favor').open, 'word');
  assert.strictEqual(parse('Abre o Gmail').open, 'https://mail.google.com/');
  for (const t of ['Abra o Word e escreva uma carta', 'abra a planilha de vendas', 'abra o último e-mail', 'abra essa pasta', 'abra uma nova aba', 'abra o arquivo relatório', 'abra o site do banco que usei ontem', 'abra']) assert.strictEqual(parse(t), null, t);
});
test('o que não é tão simples vai para a IA', () => {
  for (const t of ['aumente o volume para 50%', 'aumente a fonte', 'tire o som', 'aumente o volume do vídeo do Pedro', 'abra o desinstalar programas', 'exclua a música', 'que horas são?', '']) assert.strictEqual(parse(t), null, t);
});
test('só abre direto se o nome for exatamente o do programa', () => {
  assert.ok(exact('Calculadora', 'calculadora')); assert.ok(exact('Microsoft Edge', 'edge')); assert.ok(exact('Word', 'word'));
  assert.ok(!exact('WordPad', 'word')); assert.ok(!exact('LibreOffice Calc', 'calc')); assert.ok(!exact('Word', ''));
});
