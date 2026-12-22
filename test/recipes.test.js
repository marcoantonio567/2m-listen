const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Recipes, refuse } = require('../assistant/recipes');
const open = { acao: 'abrir', nome: 'Bloco de Notas' };
const type = (texto) => ({ acao: 'digitar', texto, foco: {} });
const click = (nome, tipo = 'Button') => ({ acao: 'clicar', alvo: { nome, tipo } });

test('vira receita o que foi dito por inteiro', () => {
  assert.strictEqual(refuse('Abra o bloco de notas e escreva: reunião às três', [open, type('Reunião às três')]), null);
  assert.strictEqual(refuse('escreva reunião hoje no bloco de notas', [open, type('reunião hoje')]), null); // “hoje” é do texto ditado
  assert.strictEqual(refuse('ative a luz noturna', [click('Luz noturna', 'CheckBox')]), null);
});
test('não vira receita o que depende do momento, da conversa ou de escolha do modelo', () => {
  const no = (t, s) => assert.ok(refuse(t, s), t);
  no('abra o bloco de notas e escreva a data', [open, type('21/12/2026')]);
  no('abra o último arquivo', [click('Arquivo')]);
  no('faça de novo', [click('Salvar')]);
  no('clique nesse botão', [click('Salvar')]);
  no('qual é a previsão do tempo', [open]);
  no('sim', [click('Salvar')]);
  no('responda o Arthur', [open, type('Olá, tudo certo')]);
  no('abra o primeiro e-mail', [click('Proposta comercial', 'ListItem')]);
  no('abra a planilha de custos', [{ acao: 'abrir', nome: 'C:\\x\\orcamento-final.xlsx' }]);
  no('digite 4111 1111 1111 1111', [type('4111 1111 1111 1111')]);
  no('abra o programa', []);
});
test('guarda, acha pelo mesmo pedido dito de outro jeito e apaga', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-rec-')), file = path.join(dir, 'r.json');
  try {
    const r = new Recipes(file);
    assert.ok(r.save('Abra o Bloco de Notas, por favor.', [open]));
    assert.ok(new Recipes(file).find('abra o bloco de notas'));
    assert.strictEqual(r.find('abra o bloco'), null);
    r.clear();
    assert.strictEqual(new Recipes(file).size, 0);
    fs.writeFileSync(file, '{quebrado');
    assert.strictEqual(new Recipes(file).size, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
