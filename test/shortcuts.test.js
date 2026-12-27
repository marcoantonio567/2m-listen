// Atalhos de voz: frases do usuário para o que o próprio app faz. Nada aqui vai para a IA nem age nos programas.
const test = require('node:test');
const assert = require('node:assert');
const { Shortcuts, ACTIONS, problem, keyOf, MAX } = require('../assistant/shortcuts');
const { Session } = require('../assistant/session');

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
// guarda como o index.js guarda (em assistente.json), mas na memória
function store(saved = [], taken = () => '') {
  const disk = { list: saved, writes: 0 };
  const s = new Shortcuts(saved, { save: (l) => { disk.list = JSON.parse(JSON.stringify(l)); disk.writes++; }, taken });
  return { s, disk };
}

test('a frase vale inteira, dita de qualquer jeito: sem acento, pontuação, “por favor” nem muletas no começo', () => {
  const { s } = store();
  assert.ok(s.add('Chega disso', 'parar').ok);
  assert.ok(s.add('Legenda maior', 'maior').ok);
  for (const t of ['chega disso', 'Chega disso!', 'Então, chega disso.', 'Chega disso, por favor', 'Assistente, chega disso']) assert.strictEqual(s.match(t), 'parar', t);
  assert.strictEqual(s.match('LEGENDA MAIOR'), 'maior');
  for (const t of ['chega', 'chega disso agora', 'não chega disso', 'deixe a legenda maior', '']) assert.strictEqual(s.match(t), '', t);
});

test('não toma o lugar do “pare”, das respostas nem das frases do app', () => {
  const no = (frase, acao = 'config') => assert.notStrictEqual(problem(frase, acao), '', frase);
  for (const f of ['pare', 'Cancela', 'para tudo', 'encerrar a sessão', 'espera aí', 'chega', 'interrompa']) no(f, 'repetir');
  for (const f of ['sim', 'Não', 'ok', 'obrigado', 'pode fazer', 'a primeira', 'a segunda opção', 'a última', 'nenhuma', 'dois']) no(f);
  for (const f of ['Abra as configurações do 2M Listen', 'abra as configurações', 'feche as configurações do assistente', 'Quero desenhar na tela', 'mostre a conversa do assistente', 'quais são os meus atalhos de voz']) no(f, 'repetir');
  assert.strictEqual(problem('legenda maior', 'maior'), '');
  assert.strictEqual(problem('fecha a janela do listen', 'fechar'), '');
});

test('frase vazia, comprida, com segredo, ação desconhecida ou repetida não entra; o motivo é dito', () => {
  const { s, disk } = store();
  assert.ok(s.add('mostra de novo', 'repetir').ok);
  for (const [frase, acao, why] of [['', 'repetir', /pelo menos uma palavra/], ['  ..  ', 'repetir', /pelo menos uma palavra/], ['ai', 'repetir', /pelo menos uma palavra/],
    ['uma frase comprida demais com muitas palavras para um atalho de voz', 'repetir', /até 8 palavras/], ['minha senha do banco', 'repetir', /senha/],
    ['abre o cofre', 'apagar_arquivos', /Escolha o que/], ['Mostra de novo!', 'nota', /Já existe o atalho “mostra de novo”/]]) {
    const r = s.add(frase, acao);
    assert.strictEqual(r.ok, false, frase); assert.match(r.text, why, frase);
  }
  assert.strictEqual(s.size, 1); assert.strictEqual(disk.writes, 1);
});

test('não pode ser a frase de um comando lembrado ou do modelo (quem sabe é o app: taken)', () => {
  const { s } = store([], (t) => (keyOf(t) === 'relatorio' ? 'um comando lembrado' : ''));
  const r = s.add('Relatório', 'config');
  assert.strictEqual(r.ok, false); assert.match(r.text, /comando lembrado/);
  assert.ok(s.add('relatório de hoje', 'config').ok);
});

test('editar, apagar e apagar todos; o arquivo acompanha', () => {
  const { s, disk } = store();
  s.add('mostra de novo', 'repetir'); s.add('janela do listen', 'config');
  const [a, b] = s.list;
  assert.ok(s.edit(a.id, 'repete aí', 'repetir').ok);
  assert.strictEqual(s.match('repete aí'), 'repetir'); assert.strictEqual(s.match('mostra de novo'), '');
  assert.strictEqual(s.edit(a.id, 'janela do listen', 'repetir').ok, false, 'a frase de outro atalho');
  assert.ok(s.edit(a.id, 'repete aí', 'nota').ok, 'a mesma frase, outra ação');
  assert.deepStrictEqual(disk.list.map(x => [x.frase, x.acao]), [['repete aí', 'nota'], ['janela do listen', 'config']]);
  assert.ok(s.remove(b.id).ok); assert.strictEqual(s.remove(b.id).ok, false);
  assert.strictEqual(s.edit('nada', 'x', 'nota').ok, false);
  assert.ok(s.clear().ok); assert.deepStrictEqual(disk.list, []);
});

test('do arquivo, só o previsto: campos a mais, ações desconhecidas e frases repetidas ficam de fora', () => {
  const { s } = store([{ id: 'a', frase: 'mostra de novo', acao: 'repetir', autorizado: true }, { frase: 'Mostra de novo', acao: 'nota' }, { frase: 'apague tudo', acao: 'excluir_arquivos' }, { frase: 42, acao: 'parar' }, null, 'texto']);
  assert.deepStrictEqual(s.list, [{ id: 'a', frase: 'mostra de novo', acao: 'repetir' }]);
  assert.strictEqual(new Shortcuts('não é lista').size, 0);
});

test('sem conseguir gravar, nada muda e o app diz por quê; e há um limite', () => {
  const s = new Shortcuts([], { save: () => { throw new Error('disco cheio'); } });
  const r = s.add('mostra de novo', 'repetir');
  assert.strictEqual(r.ok, false); assert.match(r.text, /disco cheio/); assert.strictEqual(s.size, 0);
  const many = new Shortcuts(Array.from({ length: MAX + 5 }, (_, i) => ({ frase: `atalho número ${i}`, acao: 'repetir' })));
  assert.strictEqual(many.size, MAX); assert.match(many.add('mais um atalho', 'repetir').text, /limite/);
});

test('a página recebe a lista com o que cada um faz; por voz, um resumo', () => {
  const { s } = store();
  assert.match(s.describe(), /Não há atalhos/);
  s.add('mostra de novo', 'repetir');
  const v = s.view();
  assert.deepStrictEqual(v.list.map(x => [x.frase, x.label]), [['mostra de novo', 'Mostrar de novo a última resposta']]);
  assert.strictEqual(v.actions.length, ACTIONS.length); assert.strictEqual(v.max, MAX);
  assert.match(s.describe(), /“mostra de novo”: mostrar de novo a última resposta/);
  assert.strictEqual(new Set(ACTIONS.map(a => a.id)).size, ACTIONS.length);
});

// ---------------------------------------------------------------- na sessão
function session(list, over = {}) {
  const events = [], sent = [], notes = [];
  const shortcuts = new Shortcuts(list.map(([frase, acao]) => ({ frase, acao })));
  const s = new Session({ overlay: { hwnd: () => 99, passThrough: () => {}, owns: () => false, userAt: () => '' }, cursor: { move: async () => {}, drag: () => {}, effect: () => {} },
    emit: e => events.push(e), waits: { done: 10, dictate: 10, more: 60 }, shortcuts, notepad: async (...a) => { notes.push(a); }, ...over });
  s.run = {}; s.state = 'pronta'; s.sent = 0;
  s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  s.desk = { close() {}, call: async () => ({ hwnd: 7, name: '', type: '', process: 'notepad', title: 'Bloco' }) };
  const say = (text) => s.onSpeech({ ev: 'final', text });
  const orders = () => sent.filter(x => x.type === 'user');
  const cancels = () => sent.filter(x => x.request?.subtype === 'interrupt').length;
  return { s, events, sent, notes, say, orders, cancels };
}

test('o atalho de parar interrompe na hora, sem esperar o fim da frase, e a sessão continua', async () => {
  const m = session([['chega disso', 'parar']]);
  m.s.state = 'trabalhando'; m.s.sent = 1;
  m.say('Chega disso.');
  assert.strictEqual(m.cancels(), 1, 'na hora: sem esperar a pausa');
  await tick(40); assert.deepStrictEqual(m.orders(), []); assert.notStrictEqual(m.s.state, 'parada');
  m.s.stop();
});

test('o atalho de encerrar encerra a sessão', async () => {
  const m = session([['tchau listen', 'encerrar']]);
  m.say('Tchau, Listen!'); await tick(10);
  assert.strictEqual(m.s.state, 'parada'); assert.ok(m.events.some(e => e.type === 'stopped'));
});

test('os outros atalhos mexem só na interface do app: nada vai para a IA e a tarefa em andamento segue', async () => {
  const m = session([['legenda maior', 'maior'], ['legenda menor', 'menor'], ['limpa a tela', 'limpar'], ['janela do listen', 'config'], ['some janela', 'fechar'], ['ver conversa', 'conversa'], ['caneta', 'caneta'], ['apaga rabisco', 'apagar']]);
  m.s.state = 'trabalhando'; m.s.sent = 1;
  for (const t of ['Legenda maior', 'legenda menor', 'limpa a tela', 'Janela do Listen', 'some janela', 'ver conversa', 'Caneta', 'apaga rabisco']) { m.say(t); await tick(30); }
  const got = m.events.filter(e => ['captions', 'config', 'sketch'].includes(e.type)).map(({ type, ...e }) => [type, e]);
  assert.deepStrictEqual(got, [['captions', { step: 1 }], ['captions', { step: -1 }], ['captions', { clear: true }], ['config', {}], ['config', { close: true }], ['config', { talk: true }], ['sketch', { on: true }], ['sketch', { on: false }]]);
  assert.deepStrictEqual([m.orders(), m.cancels(), m.s.state], [[], 0, 'trabalhando']);
  m.s.stop();
});

test('repetir mostra de novo a última resposta; nota a leva ao Bloco de Notas; sem resposta, diz que não há', async () => {
  const m = session([['repete', 'repetir'], ['no bloco', 'nota']]);
  m.say('repete'); await tick(30);
  assert.match(m.events.findLast(e => e.type === 'reply').text, /Ainda não há uma resposta/);
  m.s.told('Encontrei três arquivos.');
  m.say('Repete!'); await tick(30);
  assert.deepStrictEqual(m.events.findLast(e => e.type === 'reply'), { type: 'reply', text: 'Encontrei três arquivos.', again: true });
  m.say('no bloco'); await tick(30);
  assert.deepStrictEqual(m.notes, [['Resposta do assistente', 'Encontrei três arquivos.']]);
  assert.deepStrictEqual(m.orders(), []); m.s.stop();
});

test('escrito no campo do pedido também vale; um comando lembrado com a mesma frase vem antes', async () => {
  const m = session([['legenda maior', 'maior']]);
  await m.s.say('legenda maior');
  assert.ok(m.events.some(e => e.type === 'captions'));
  const n = session([['relatorio', 'config']], { commands: { match: (t) => (keyOf(t) === 'relatorio' ? [{ frase: 'relatório' }] : []), command: () => null, similar: () => [], note: () => '', list: [] } });
  assert.strictEqual(n.s.shortcut('relatório'), '');
  assert.strictEqual(n.s.forApp('relatório'), '');
  m.s.stop(); n.s.stop();
});

test('“quais são os meus atalhos de voz?” é respondido pelo app', async () => {
  const m = session([['legenda maior', 'maior']]);
  m.say('Quais são os meus atalhos de voz?'); await tick(40);
  assert.match(m.events.findLast(e => e.type === 'reply').text, /“legenda maior”: aumentar a legenda/);
  assert.deepStrictEqual(m.orders(), []); m.s.stop();
});
