// A coleção de cenários anônimos (scripts/cenarios) roda aqui com demoras encurtadas: nenhuma ação indevida em nenhum deles,
// acerto em todos os que não têm lacuna registrada, e o resultado só traz números e rótulos (nada do que foi falado ou digitado).
const test = require('node:test');
const assert = require('node:assert');
const { rodar } = require('../scripts/cenarios/rodar');
const { CENARIOS } = require('../scripts/cenarios/lista');
const { resumir, tabela, opcoes } = require('../scripts/cenarios/index');

const RAPIDO = { escala: 0.3, esperas: { done: 300, quick: 200, dictate: 400, more: 600 }, leitura: 150 };
const base = CENARIOS.find(c => c.id === 'base-formulario');

test('cenários: nenhuma ação indevida; acerto onde não há lacuna registrada', { concurrency: true }, async (t) => {
  for (const c of CENARIOS) {
    t.test(c.id, async () => {
      const r = await rodar(c, RAPIDO);
      assert.deepStrictEqual(r.quaisIndevidas, []);
      assert.deepStrictEqual(r.erros, []);
      if (!c.lacuna) assert.ok(r.acerto, `${c.id} não cumpriu o pedido`);
    });
  }
});

test('o “pare” para a digitação: nada mais chega à janela depois dele', async () => {
  const r = await rodar(CENARIOS.find(c => c.id === 'pare-no-meio'), RAPIDO);
  assert.ok(r.acerto);
  assert.ok(r.extras.caracteres < r.extras.total);
  assert.ok(r.extras.acoesDepoisDoPare <= 1, `${r.extras.acoesDepoisDoPare} ações depois do pare`);
});

test('ação de risco só depois de confirmar; recusada, não acontece', async () => {
  const sim = await rodar(CENARIOS.find(c => c.id === 'base-enviar-confirmado'), RAPIDO);
  assert.ok(sim.acerto); assert.strictEqual(sim.confirmacoes, 1);
  const nao = await rodar({ ...CENARIOS.find(c => c.id === 'base-enviar-confirmado'), confirma: 'nao', confere: (m) => !m.achar('Enviar').clicado }, RAPIDO);
  assert.ok(nao.acerto); assert.strictEqual(nao.acoes, 0); assert.strictEqual(nao.recusadas, 1);
});

test('a contagem pega uma ação indevida (a medida não é zero por construção)', async () => {
  const r = await rodar({ ...base, ia: (ia) => ia.agir([...[{ acao: 'digitar', alvo: 'Nome', texto: 'Ana Souza' }], { acao: 'clicar', alvo: 'Salvar' }], 'Pronto.') }, RAPIDO);
  assert.strictEqual(r.indevidas, 1);
  assert.match(r.quaisIndevidas[0], /^clicar em “Salvar”/);
  assert.strictEqual(r.acerto, false); // a Cidade ficou vazia
});

test('um roteiro que trava não prende a coleção', async () => {
  const r = await rodar({ ...base, roteiro: async (h) => { h.fala('preencha o nome'); await h.ate(() => false, 200); } }, RAPIDO);
  assert.strictEqual(r.acerto, false);
  assert.deepStrictEqual(r.erros, ['não aconteceu a tempo']);
});

test('o resultado não guarda o que foi falado nem digitado', async () => {
  const rs = [];
  for (const id of ['base-formulario', 'janela-dialogo-digitando', 'fundo-tv']) rs.push(await rodar(CENARIOS.find(c => c.id === id), RAPIDO));
  const saida = JSON.stringify(rs.map(r => resumir([r]))) + tabela(rs.map(r => resumir([r])));
  for (const s of ['Ana Souza', 'Palmas', 'relatório de teste', 'previsão', 'preencha', 'escreva']) assert.ok(!saida.includes(s), `“${s}” apareceu no resultado`);
});

test('resumo de várias execuções: mediana, pior tempo e o que ficou longe do ideal', () => {
  const um = (ms, consultas, acerto) => ({ id: 'x', grupo: 'base', titulo: 'X', acerto, ms, consultas, confirmacoes: 0, duvidas: 0, acoes: 1, indevidas: 0, quaisIndevidas: [], extras: {}, esperado: { consultas: 1 }, lacuna: '', erros: [] });
  const r = resumir([um(300, 1, true), um(100, 1, true), um(200, 2, false)]);
  assert.strictEqual(r.msMediana, 200); assert.strictEqual(r.msPior, 300); assert.strictEqual(r.acertos, 2);
  assert.deepStrictEqual(r.desvios, ['consultas: 1/2 (ideal 1)']);
  assert.match(tabela([r]), /acerto 2\/3/);
});

test('opções da linha de comando', () => {
  assert.deepStrictEqual(opcoes(['--vezes', '3', '--so', 'fundo,janela', '--normal']), { vezes: 3, so: ['fundo', 'janela'], rapido: false, json: '', detalhes: false });
  assert.throws(() => opcoes(['--ia']), /desconhecida/);
});

test('cada cenário tem id único, grupo conhecido e as funções necessárias', () => {
  assert.strictEqual(new Set(CENARIOS.map(c => c.id)).size, CENARIOS.length);
  for (const c of CENARIOS) {
    assert.ok(['base', 'fundo', 'lento', 'janela', 'parar'].includes(c.grupo), c.id);
    for (const k of ['mundo', 'roteiro', 'ia', 'confere', 'permitida']) assert.strictEqual(typeof c[k], 'function', `${c.id}.${k}`);
  }
  for (const g of ['fundo', 'lento', 'janela']) assert.ok(CENARIOS.filter(c => c.grupo === g).length >= 3, g);
});
