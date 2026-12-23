// O resultado em uma frase e o próximo passo sugerido: só anda com um “sim”, e o “sim” nunca vale como confirmação.
const test = require('node:test');
const assert = require('node:assert');
const { split, pointed, reply } = require('../assistant/offer');
const { Session } = require('../assistant/session');
const { Commands } = require('../assistant/commands');
const { Messages, fromEvent } = require('../assistant/messages');
const { Cues } = require('../assistant/cues');

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
const DONE = 'Abri a planilha de vendas.\n[sugestão] ordenar a planilha de vendas por data';
function make({ offerMs, commands, process = 'excel' } = {}) {
  const events = [], sent = [], saved = [], ops = [];
  const s = new Session({ offerMs, commands, emit: e => events.push(e), waits: { done: 10, dictate: 10, more: 30 }, recipes: { list: [], find: () => null, save: (...a) => saved.push(a), drop() {}, used() {} },
    overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' }, cursor: { move: async () => {}, drag() {}, effect() {} } });
  s.run = {}; s.state = 'pronta';
  s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  s.desk = { close() {}, call: async (op) => { ops.push(op); return op === 'shot' ? { jpg: 'x', w: 1000, h: 500, x: 0, y: 0, sw: 1000, sh: 500, screens: 1, title: 't', process } : { hwnd: 7, name: 'Enviar', type: 'Button', process, title: 'Vendas' }; } };
  const m = { s, events, sent, saved, ops,
    orders: () => sent.filter(x => x.type === 'user').map(x => x.message.content[0].text),
    ai: (text) => s.onMessage({ type: 'assistant', message: { content: [{ type: 'text', text }] } }),
    end: (more) => s.onMessage({ type: 'result', ...more }),
    voice: async (text) => { s.onSpeech({ ev: 'final', text }); await tick(50); },
    replies: () => events.filter(e => e.type === 'reply'),
    // um pedido que termina com uma sugestão
    offered: async (said = DONE) => { await s.say('abra a planilha de vendas'); m.ai(said); m.end(); return m; } };
  return m;
}

test('o elemento apontado sai do texto, em qualquer linha e forma', () => {
  assert.deepStrictEqual(pointed('É este.\n[apontar] 14'), { said: 'É este.', ref: '14' });
  assert.deepStrictEqual(pointed('[Apontar]: “Baixar CSV”\nÉ este.'), { said: 'É este.', ref: 'Baixar CSV' });
  assert.deepStrictEqual(pointed('O erro está aqui. [apontar] 640, 300'), { said: 'O erro está aqui.', ref: { x: 640, y: 300 } });
  assert.deepStrictEqual(pointed('Pronto.'), { said: 'Pronto.', ref: '' }); assert.deepStrictEqual(pointed('Pronto.\n[apontar]'), { said: 'Pronto.', ref: '' });
  const p = pointed('Preenchi o nome.\n[apontar] Nome\n[sugestão] enviar o formulário');
  assert.strictEqual(p.ref, 'Nome'); assert.deepStrictEqual(split(p.said), { text: 'Preenchi o nome. Posso enviar o formulário?', offer: 'enviar o formulário' });
});
test('com uma forma, o elemento apontado é também desenhado', () => {
  assert.deepStrictEqual(pointed('O prazo é este.\n[apontar grifo] até 30 de maio\n[Apontar: Retângulo] 7'), { said: 'O prazo é este.', ref: 'até 30 de maio', marks: [{ shape: 'grifo', ref: 'até 30 de maio' }, { shape: 'retangulo', ref: '7' }] });
  assert.deepStrictEqual(pointed('Aqui.\n[apontar círculo] 10, 20, 300, 60'), { said: 'Aqui.', ref: { x: 10, y: 20, x2: 300, y2: 60 }, marks: [{ shape: 'circulo', ref: { x: 10, y: 20, x2: 300, y2: 60 } }] });
  assert.deepStrictEqual(pointed('Aqui.\n[apontar] 3\n[apontar seta] 5'), { said: 'Aqui.', ref: '3', marks: [{ shape: 'seta', ref: '5' }] });
  assert.deepStrictEqual(pointed('Aqui.\n[apontar estrela] 3'), { said: 'Aqui.', ref: '3' }); // não sabe desenhar: a legenda aponta
  assert.deepStrictEqual(pointed('Aqui.\n[apontar círculo]'), { said: 'Aqui.', ref: '' });
  assert.strictEqual(pointed('[apontar seta] 1\n'.repeat(20)).marks.length, 6);
  assert.strictEqual(pointed('Custa 1,50.\n[apontar grifo] 1,2,3').ref, '1,2,3'); // não é ponto nem área: é um texto
});
test('à mão livre, o alvo são os pontos de cada risco; com um elemento no lugar, vira círculo', () => {
  const p = pointed('O caminho é este.\n[apontar traço] 100,200 140,180 190,210 | 300, 90; 320, 140');
  assert.strictEqual(p.said, 'O caminho é este.'); assert.deepStrictEqual(p.marks, [{ shape: 'traco', ref: { strokes: [[{ x: 100, y: 200 }, { x: 140, y: 180 }, { x: 190, y: 210 }], [{ x: 300, y: 90 }, { x: 320, y: 140 }]] } }]); assert.strictEqual(p.ref, p.marks[0].ref);
  assert.deepStrictEqual(pointed('Aqui.\n[apontar traço] 7').marks, [{ shape: 'circulo', ref: '7' }]);
  assert.strictEqual(pointed('[apontar traço] ' + '1,2 '.repeat(900)).marks[0].ref.strokes[0].length, 300);
});
test('separa o resultado da sugestão e a mostra como pergunta', () => {
  assert.deepStrictEqual(split(DONE), { text: 'Abri a planilha de vendas. Posso ordenar a planilha de vendas por data?', offer: 'ordenar a planilha de vendas por data' });
  assert.deepStrictEqual(split('Feito.\n[Sugestao]: Posso enviar o resumo?'), { text: 'Feito. Posso enviar o resumo?', offer: 'enviar o resumo' });
  assert.strictEqual(split('Feito.\n[sugestão] Quer que eu feche a janela?').text, 'Feito. Quer que eu feche a janela?');
  assert.deepStrictEqual(split('Aumentei o volume.'), { text: 'Aumentei o volume.', offer: '' });
  assert.deepStrictEqual(split('Aumentei o volume.\n[sugestão]'), { text: 'Aumentei o volume.', offer: '' });
});
test('só um “sim” claro aceita', () => {
  for (const t of ['Sim.', 'sim, por favor', 'Ah, sim', 'pode fazer', 'Pode ser.', 'quero sim', 'faça isso', 'ok, pode', 'Claro!']) assert.strictEqual(reply(t), 'sim', t);
  for (const t of ['Não.', 'não, obrigado', 'não precisa', 'agora não', 'claro que não', 'deixa pra lá']) assert.strictEqual(reply(t), 'nao', t);
  for (const t of ['ok', 'beleza', 'obrigado', 'sim, mas por nome', 'pode abrir o Gmail', 'faz o relatório', 'sim não', 'abra o Gmail']) assert.strictEqual(reply(t), '', t);
});
test('a tarefa conta como concluída e a sugestão espera, sem que nada rode', async () => {
  const m = await make().offered(), c = new Cues();
  assert.deepStrictEqual(m.replies(), [{ type: 'reply', text: 'Abri a planilha de vendas. Posso ordenar a planilha de vendas por data?', offer: true }]);
  assert.strictEqual(m.events.map(e => c.next(e)).filter(Boolean).pop(), 'concluido');
  await tick(80);
  assert.strictEqual(m.orders().length, 1); assert.strictEqual(m.s.state, 'pronta'); m.s.stop();
});
test('“sim” por voz ou escrito faz a sugestão, uma vez só', async () => {
  for (const accept of [m => m.voice('Sim.'), async m => { await m.s.say('sim'); await tick(20); }]) {
    const m = await make().offered();
    await accept(m);
    assert.strictEqual(m.orders().length, 2);
    assert.match(m.orders()[1], /aceitou a sua sugestão[\s\S]*\nordenar a planilha de vendas por data$/);
    assert.ok(m.events.some(e => e.kind === 'usuario' && /^sim/i.test(e.text)), 'na conversa aparece o que ele disse');
    m.ai('Ordenei a planilha por data.'); m.end();
    await m.voice('Sim.');
    assert.strictEqual(m.orders().length, 2, 'o segundo “sim” não vale'); m.s.stop();
  }
});
test('“não” dispensa, avisa a IA no próximo pedido e um “sim” depois não vale', async () => {
  for (const no of ['Não.', 'Não, obrigado.', 'agora não']) {
    const m = await make().offered();
    await m.voice(no); assert.strictEqual(m.s.offer, null, no);
    await m.voice('Sim.'); assert.strictEqual(m.orders().length, 1, no);
    await m.voice('Abra o Gmail'); assert.match(m.orders()[1], /recusou a sua sugestão/); m.s.stop();
  }
});
test('“ok” e “obrigado” não aceitam; a sugestão continua valendo', async () => {
  const m = await make().offered();
  await m.voice('Obrigado.'); await m.voice('Ok.');
  assert.strictEqual(m.orders().length, 1);
  assert.strictEqual(m.events.filter(e => e.kind === 'aviso' && /diga “sim”/.test(e.text)).length, 1);
  await m.voice('Sim.'); assert.strictEqual(m.orders().length, 2); m.s.stop();
});
test('sem resposta, a sugestão some da tela e deixa de valer', async () => {
  const m = await make({ offerMs: 20 }).offered(), box = new Messages(() => {});
  for (const e of m.events) if (fromEvent(e)) box.add(fromEvent(e));
  box.tick(10 * 60 * 1000); assert.strictEqual(box.items.length, 1, 'enquanto vale, fica na tela');
  await tick(40);
  assert.strictEqual(m.events.at(-1).type, 'offerOver');
  await m.voice('Sim.'); assert.strictEqual(m.orders().length, 1); m.s.stop();
});
test('outro pedido, ou uma mudança na sugestão, segue como foi dito', async () => {
  for (const text of ['Abra o Gmail', 'Sim, mas por nome']) {
    const m = await make().offered();
    await m.voice(text);
    assert.strictEqual(m.orders()[1], text); assert.strictEqual(m.s.offer, null); m.s.stop();
  }
});
test('a IA não executa a própria sugestão, nem depois de escrever mais alguma coisa', async () => {
  const m = make(); await m.s.say('abra a planilha de vendas'); m.ai(DONE);
  const tries = async () => {
    const before = m.ops.length, r = await m.s.runTool('agir', { passos: [{ acao: 'teclas', teclas: 'f5' }] });
    assert.ok(r.isError); assert.match(r.content[0].text, /não respondeu/); assert.strictEqual(m.ops.length, before);
    await m.s.onControl('p1', { subtype: 'can_use_tool', tool_name: 'Write', input: { file_path: 'C:\\a\\b.txt' } });
    assert.strictEqual(m.sent.at(-1).response.response.behavior, 'deny'); assert.strictEqual(m.s.approvals.length, 0);
  };
  await tries(); m.ai('Certo, aguardo.'); await tries(); m.ai('Qual coluna?'); await tries();
  m.end(); assert.strictEqual(m.s.offer, null, 'o “sim” seria para a última pergunta'); m.s.stop();
});
test('aceitar a sugestão não confirma ação de risco', async () => {
  const m = await make().offered('Escrevi o e-mail.\n[sugestão] enviar o e-mail para o Arthur');
  await m.voice('Sim.');
  await m.s.runTool('ver_tela', {});
  m.s.runTool('agir', { passos: [{ acao: 'clicar', x: 10, y: 10 }] }); await tick(400);
  assert.strictEqual(m.s.approvals.length, 1);
  await m.voice('Sim.');
  assert.strictEqual(m.s.approvals.length, 1); assert.ok(!m.ops.includes('click')); m.s.stop();
});
test('erro, interrupção e outra pergunta na tela retiram a sugestão', async () => {
  let m = make(); await m.s.say('abra a planilha'); m.ai(DONE); m.end({ is_error: true, result: 'x' }); assert.strictEqual(m.s.offer, null); m.s.stop();
  m = make(); await m.s.say('abra a planilha'); m.ai(DONE); m.s.interrupt(); assert.strictEqual(m.s.offer, null);
  m.ai(DONE); assert.strictEqual(m.s.offer, null, 'atrasada, de um pedido já interrompido'); m.s.stop();
  m = await make().offered(); await m.voice('Abra o'); assert.ok(m.s.ask); assert.strictEqual(m.s.offer, null); m.s.stop();
});
test('a tarefa com sugestão vira receita; a sugestão aceita, não', async () => {
  const m = make(), step = { acao: 'abrir', nome: 'planilha de vendas' };
  await m.s.say('abra a planilha de vendas'); m.s.rec.steps.push(step); m.ai(DONE); m.end();
  assert.deepStrictEqual(m.saved, [['abra a planilha de vendas', [step]]]);
  await m.voice('Sim.'); assert.strictEqual(m.s.rec, null); m.s.stop();
});
test('lembrar da sugestão aceita: o texto da IA não conta como ditado', () => {
  const c = new Commands('C:\\nao-existe\\x.json'), act = { tipo: 'conector', acao: 'create_draft', nome: '', onde: 'Gmail', dados: { to: 'ana@exemplo.com', subject: 'Reunião de vendas' } };
  const said = 'escrever para ana@exemplo.com sobre Reunião de vendas', t = { frase: said, pedido: said, acts: [act], answers: [] };
  assert.strictEqual(c.draft(t).acoes[0].params.subject, 'Reunião de vendas');
  const d = c.draft({ ...t, suggested: true });
  assert.deepStrictEqual([d.acoes[0].params.subject, d.faltou], [undefined, ['subject']]);
});
test('receita repetida também diz o que foi feito', () => {
  const m = make(); m.s.sent = 0; m.s.replayed('abra a calculadora.', {});
  assert.strictEqual(m.replies()[0].text, 'Pronto, fiz como da outra vez: “abra a calculadora”.'); m.s.stop();
});
