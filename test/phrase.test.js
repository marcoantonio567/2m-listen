const test = require('node:test');
const assert = require('node:assert');
const { judge, waitFor, continues, complete, suggest, pick, none, WAITS } = require('../assistant/phrase');

const all = (kind, list, opt) => { for (const t of list) assert.strictEqual(judge(t, opt), kind, t); };
test('muletas e cortesias soltas não são pedidos', () => all('ruido', ['Tipo', 'Tipo...', 'Então,', 'É', 'Hum', 'tipo assim', 'Quer dizer', 'Ok.', 'Obrigado!', 'Bom dia', 'né', 'Então tá']));
test('parou no meio', () => all('incompleto', ['Abra o', 'Tipo, abra o', 'Quero que você', 'Abre aí', 'Escreva um e-mail para', 'Procure no', 'Pesquise', 'Abra o Gmail e', 'Vai lá', 'A senha é', 'Abra a pasta tipo', 'Coloca na']));
test('uma palavra solta deixa dúvida', () => all('duvida', ['Relatório', 'Gmail.', 'Então, Arthur']));
test('pedidos inteiros passam direto', () => all('ok', ['Abra o Gmail', 'Tipo, abre o navegador aí', 'Salvar', 'Volta', 'Copia', 'Aumenta o volume', 'Próxima música', 'Vê se dá', 'Que horas são?', 'Abra isso', 'Feche essa', 'Abra a aba um', 'Clique na letra a', 'Entre em agropassos ponto com', 'Vai lá em WhatsApp', 'Okay, pode salvar', 'O relatório de ontem', 'Abre o dois M Prompt']));
test('respondendo ao assistente, uma palavra basta', () => { all('ok', ['Sim', 'Gmail', 'O primeiro', 'Ok', 'Um'], { answering: true }); all('ruido', ['Tipo', 'Hum'], { answering: true }); all('incompleto', ['O relatório de'], { answering: true }); });
test('espera mais quando a frase parou no meio ou é ditado', () => {
  assert.deepStrictEqual(['Abra o Gmail', 'Escreva olá, tudo bem', 'Abra o'].map(t => waitFor(t)), [WAITS.done, WAITS.dictate, WAITS.more]);
});
test('completar: emenda o resto ou aceita a frase inteira de novo', () => {
  assert.strictEqual(complete('Abra o', 'Gmail'), 'Abra o Gmail');
  assert.strictEqual(complete('Abra o', 'Abra o Gmail'), 'Abra o Gmail');
  assert.strictEqual(complete('Abra o', 'Pesquise receitas de bolo'), 'Pesquise receitas de bolo');
  assert.strictEqual(complete('Abra o Gmail e', 'Escreva para o Arthur'), 'Abra o Gmail e escreva para o Arthur');
  assert.ok(continues('E escreva para o Arthur')); assert.ok(!continues('Escreva para o Arthur')); assert.ok(!continues('É esse aí'));
});
test('opções e escolha por voz', () => {
  const o = suggest('Abre o', 'incompleto', { recipes: ['abre o dois m prompt', 'vai la em whatsapp'] });
  assert.deepStrictEqual(o.map(x => x.label), ['Abre o dois m prompt', 'Fazer assim mesmo']);
  const d = suggest('Gmail.', 'duvida', {});
  for (const [t, i] of [['um', 0], ['A segunda.', 1], ['opção três', 2], ['número 1', 0], ['cinco', -1], ['abrir', 0], ['pesquisar', 1], ['na internet', 1], ['pode fazer', 2], ['pode ser a segunda', 1], ['quero a primeira, por favor', 0], ['a última', 2], ['a do meio', 1], ['fico com a dois mesmo', 1], ['pode ser', 2], ['Gmail', -1], ['escreva para o Arthur', -1]]) assert.strictEqual(pick(t, d), i, t);
  assert.strictEqual(pick('a do meio', o), -1); assert.strictEqual(pick('no Edge', [{ label: 'Edge' }, { label: 'Chrome' }]), 0);
  for (const t of ['Nenhuma.', 'nenhuma das duas', 'nenhum desses']) assert.ok(none(t), t);
  assert.ok(!none('nenhuma mensagem nova'));
});
test('a janelinha tem sempre duas ou três opções', () => {
  const many = { recipes: ['abra o word', 'abra o excel', 'abra o edge', 'relatorio de maio', 'relatorio de junho'], last: 'Abra o Gmail' };
  for (const [t, kind] of [['Abra o', 'incompleto'], ['Escreva um e-mail para', 'incompleto'], ['Quero que você', 'incompleto'], ['Relatório', 'duvida']]) for (const o of [{}, many]) {
    const n = suggest(t, kind, o).length; assert.ok(n === 2 || n === 3, `${t}: ${n}`);
  }
  assert.deepStrictEqual(suggest('Abra o', 'incompleto').map(x => x.label), ['Abrir o navegador', 'Abrir a pasta Downloads', 'Fazer assim mesmo']);
  assert.deepStrictEqual(suggest('Abra o relatório de', 'incompleto').map(x => x.label), ['Fazer assim mesmo', 'Cancelar']); // já disse o quê: nada de palpite
});
