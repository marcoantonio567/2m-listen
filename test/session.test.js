// A sessão com um “Claude” e uma área de trabalho de mentira: nada é clicado de verdade.
const test = require('node:test');
const assert = require('node:assert');
const { Session } = require('../assistant/session');
const { Cues } = require('../assistant/cues');

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
function make(over = {}) {
  const calls = [], events = [], sent = [], shown = [];
  const s = new Session({ overlay: { hwnd: () => 99, passThrough: () => {}, owns: h => h === 98, userAt: over.userAt || (() => '') },
    cursor: { move: async p => { shown.push(['move', p]); calls.push(['cursor']); if (over.cursor) await over.cursor(); }, drag: p => shown.push(['drag', p]), effect: (k, d) => shown.push([k, d]) }, emit: e => events.push(e), resolve: over.resolve, waits: { done: 10, dictate: 10, more: 60 }, recipes: over.recipes });
  s.run = {}; s.state = 'trabalhando'; s.sent = 1;
  s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  s.desk = { close() {}, call: async (op, a) => {
    calls.push([op, a]);
    if (over[op]) return over[op](a);
    if (op === 'shot') return { jpg: 'x', w: 1000, h: 500, x: 0, y: 0, sw: 2000, sh: 1000, screens: 1, title: 't', process: 'p' };
    return { hwnd: 7, name: '', type: '', process: 'notepad', title: 'Bloco' };
  } };
  return { s, calls, events, sent, shown, ops: () => calls.map(c => c[0]) };
}
const danger = { probe: () => ({ hwnd: 7, name: 'Enviar', type: 'Button', process: 'msedge', title: 'Loja' }) };

test('converte as coordenadas da captura para a tela', async () => {
  const { s, calls } = make();
  await s.runTool('ver_tela', {});
  const r = await s.runTool('clicar', { x: 100, y: 50 });
  assert.ok(!r.isError);
  const c = calls.find(x => x[0] === 'click')[1];
  assert.deepStrictEqual([c.x, c.y, c.avoid], [200, 100, 99]);
  assert.ok((await s.runTool('clicar', { x: 5000, y: 1 })).isError);
});
test('botão consequente espera a confirmação e só clica depois dela', async () => {
  const { s, ops } = make(danger);
  await s.runTool('ver_tela', {});
  const p = s.runTool('clicar', { x: 1, y: 1 });
  await tick();
  assert.strictEqual(s.approvals.length, 1);
  assert.ok(!ops().includes('click'));
  s.answer(s.card.id, 'uma');
  assert.ok(!(await p).isError);
  assert.ok(ops().includes('click'));
});
test('recusar não clica', async () => {
  const { s, ops } = make(danger);
  await s.runTool('ver_tela', {});
  const p = s.runTool('clicar', { x: 1, y: 1 });
  await tick(); s.answer(s.card.id, 'nao');
  assert.ok((await p).isError);
  assert.ok(!ops().includes('click'));
});
test('a ação marcada pela IA como consequente também confirma', async () => {
  const { s, ops } = make();
  const p = s.runTool('teclas', { teclas: 'f9', consequente: true, efeito: 'Enviar o pedido' });
  await tick();
  assert.strictEqual(s.approvals[0].item.title, 'Enviar o pedido');
  s.answer(s.card.id, 'nao'); await p;
  assert.ok(!ops().includes('keys'));
});
test('se a tela muda durante a confirmação, não clica', async () => {
  let n = 0;
  const { s, ops } = make({ probe: () => ({ hwnd: 7, type: 'Button', name: n++ ? 'Pagar' : 'Enviar' }) });
  await s.runTool('ver_tela', {});
  const p = s.runTool('clicar', { x: 1, y: 1 });
  await tick(); s.answer(s.card.id, 'uma');
  assert.match((await p).content[0].text, /mudou/);
  assert.ok(!ops().includes('click'));
});
test('interromper cancela a ação e barra as atrasadas até o Claude confirmar', async () => {
  const { s, ops, sent } = make(danger);
  await s.runTool('ver_tela', {});
  const p = s.runTool('clicar', { x: 1, y: 1 });
  await tick(); s.interrupt();
  assert.ok((await p).isError);
  assert.ok((await s.runTool('teclas', { teclas: 'f5' })).isError);
  assert.ok(!ops().includes('click') && !ops().includes('keys'));
  s.onMessage({ type: 'control_response', response: { subtype: 'success', request_id: sent.find(x => x.request?.subtype === 'interrupt').request_id } });
  await tick();
  assert.ok(!(await s.runTool('teclas', { teclas: 'f5' })).isError);
});
test('interrupção sem confirmação não deixa a sessão barrada para sempre', async () => {
  const { s } = make();
  s.control = () => Promise.reject(new Error('sem resposta'));
  s.interrupt(); s.state = 'pronta';
  await tick();
  assert.strictEqual(s.interrupting, 0);
});
test('interromper durante uma espera longa libera a fila na hora', async () => {
  const { s, events } = make();
  const t0 = Date.now(), p = s.runTool('esperar', { segundos: 10 });
  await tick(); s.interrupt();
  assert.ok(events.some(e => e.type === 'status' && e.stopping));
  assert.ok((await p).isError);
  assert.ok(Date.now() - t0 < 1000);
  s.stop();
});
test('usuário com o botão do mouse apertado: espera soltar, sem interromper', async () => {
  let n = 0;
  const { s, sent, ops } = make({ click: () => (n++ < 2 ? { busy: true } : {}) });
  await s.runTool('ver_tela', {});
  assert.ok(!(await s.runTool('clicar', { x: 1, y: 1 })).isError);
  assert.strictEqual(ops().filter(o => o === 'click').length, 3);
  assert.ok(!sent.some(x => x.request?.subtype === 'interrupt'));
});
test('usuário indo clicar em Interromper: a ação espera por ele', async () => {
  const { s, ops } = make({ userAt: () => '5,5' });
  await s.runTool('ver_tela', {});
  const p = s.runTool('clicar', { x: 1, y: 1 });
  await tick(150);
  assert.ok(!ops().includes('click'));
  s.interrupt();
  assert.ok((await p).isError);
  assert.ok(!ops().includes('click'));
  s.stop();
});
test('mouse esquecido em cima do botão não atrasa as ações', async () => {
  const { s, ops } = make({ userAt: () => '5,5' });
  s.parked = '5,5';
  await s.runTool('ver_tela', {});
  const t0 = Date.now();
  await s.runTool('clicar', { x: 1, y: 1 });
  assert.ok(ops().includes('click') && Date.now() - t0 < 1500);
});
test('o cursor chega ao ponto antes da ação e destaca o que ela faz', async () => {
  const { s, shown, ops } = make();
  await s.runTool('ver_tela', {});
  await Promise.all([s.runTool('clicar', { x: 100, y: 50, vezes: 2 }), s.runTool('rolar', { x: 10, y: 10, dy: -3 }), s.runTool('arrastar', { x: 0, y: 0, x2: 50, y2: 50 })]);
  assert.ok(ops().indexOf('cursor') < ops().indexOf('click'));
  assert.deepStrictEqual(shown, [
    ['move', { x: 200, y: 100 }], ['click', { button: 'esquerdo', count: 2 }],
    ['move', { x: 20, y: 20 }], ['scroll', { to: 'cima' }],
    ['move', { x: 0, y: 0 }], ['press', undefined], ['drag', { x: 100, y: 100 }], ['release', undefined],
  ]);
});
test('interromper com o cursor a caminho: não clica', async () => {
  let s;
  const m = make({ cursor: async () => s.interrupt() }); s = m.s;
  await s.runTool('ver_tela', {});
  assert.ok((await s.runTool('clicar', { x: 1, y: 1 })).isError);
  assert.ok(!m.ops().includes('click'));
  s.stop();
});
test('não digita em campo de senha', async () => {
  const { s, ops } = make({ probeFocus: () => ({ hwnd: 7, password: true }) });
  assert.ok((await s.runTool('digitar', { texto: 'abc' })).isError);
  assert.ok(!ops().includes('text'));
});
test('PowerShell e envio por conector pedem confirmação; a fala não aprova', async () => {
  const { s, sent } = make();
  s.onControl('r1', { subtype: 'can_use_tool', tool_name: 'mcp__gmail__send_message', input: { to: 'a' } });
  await tick();
  assert.strictEqual(s.approvals.length, 1);
  s.onSpeech({ ev: 'final', text: 'sim, pode permitir', confidence: 'High' });
  assert.strictEqual(s.approvals.length, 1);
  assert.strictEqual(sent.length, 0);
  s.onSpeech({ ev: 'final', text: 'Não.', confidence: 'High' });
  await tick();
  assert.strictEqual(sent.find(x => x.type === 'control_response').response.response.behavior, 'deny');
  s.stop();
});
test('a janela de mensagens não aparece na lista de janelas', async () => {
  const { s } = make({ windows: () => ({ windows: [{ hwnd: 98, title: 'Mensagem do assistente' }, { hwnd: 7, title: 'Bloco', process: 'notepad' }] }) });
  const t = (await s.runTool('janelas', {})).content[0].text;
  assert.match(t, /Bloco/); assert.doesNotMatch(t, /Mensagem/);
});
test('parar encerra tudo e nada mais roda', async () => {
  const { s, ops, events } = make();
  s.stop();
  assert.strictEqual(s.state, 'parada');
  assert.ok(events.some(e => e.type === 'stopped'));
  assert.ok((await s.runTool('teclas', { teclas: 'f5' })).isError);
  assert.ok(!ops().includes('keys'));
});
test('fala simulada: parcial aparece e o texto final vira pedido', async () => {
  const { s, events, sent } = make();
  s.state = 'pronta';
  s.onSpeech({ ev: 'partial', text: 'abrir o' });
  s.onSpeech({ ev: 'final', text: 'abrir o bloco de notas', confidence: 'Low' });
  await tick(40); // antes de enviar, o app espera a frase acabar e lê a tela
  assert.ok(events.some(e => e.type === 'partial' && e.text === 'abrir o'));
  assert.strictEqual(sent.find(x => x.type === 'user').message.content[0].text, 'abrir o bloco de notas');
  s.stop();
});
test('palavra solta com confiança baixa é ruído, não pedido', () => {
  const { s, sent } = make();
  s.onSpeech({ ev: 'final', text: 'é', confidence: 'Low' });
  assert.strictEqual(sent.length, 0);
});
test('fala sem texto, rejeitada ou microfone mudo avisam o usuário, sem repetir', async () => {
  const { s, events } = make();
  s.d.unheardMs = 10;
  const hints = () => events.filter(e => e.kind === 'aviso').length;
  s.onSpeech({ ev: 'state', state: 'SpeechDetected' });
  s.onSpeech({ ev: 'state', state: 'SoundEnded' });
  await tick(30);
  assert.strictEqual(hints(), 1);
  s.onSpeech({ ev: 'state', state: 'SpeechDetected' });
  s.onSpeech({ ev: 'state', state: 'SoundEnded' });
  s.onSpeech({ ev: 'partial', text: 'oi' }); // veio texto: sem aviso
  await tick(30);
  assert.strictEqual(hints(), 1);
  s.onSpeech({ ev: 'rejected', text: '' });
  s.onSpeech({ ev: 'rejected', text: '' });
  s.onSpeech({ ev: 'problem', problem: 'Mute' });
  assert.strictEqual(hints(), 3);
});
test('toque captado pelo microfone não gera aviso, mas o que se fala junto com ele vale', async () => {
  const { s, events, sent } = make();
  s.state = 'pronta';
  const now = Date.now();
  s.cued();
  s.onSpeech({ ev: 'rejected', text: '', at: now + 50 });
  assert.ok(!events.some(e => e.repeat));
  s.onSpeech({ ev: 'rejected', text: '', at: now - 5000 });
  assert.strictEqual(events.filter(e => e.repeat).length, 1);
  s.onSpeech({ ev: 'final', text: 'Salvar', at: now + 100 });
  await tick(40);
  assert.strictEqual(sent.filter(x => x.type === 'user').length, 1);
  s.stop();
});
test('a sessão avisa por toque quando interrompe, quando falha e quando pergunta', () => {
  const finish = (fn) => { const { s, events } = make(); const c = new Cues(); s.emitStatus(); fn(s); const out = events.map(e => c.next(e)).filter(Boolean); s.stop(); return out; };
  const result = (more) => ({ type: 'result', ...more });
  const says = (text) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  assert.deepStrictEqual(finish(s => { s.onMessage(says('Pronto.')); s.onMessage(result()); }), ['concluido']);
  assert.deepStrictEqual(finish(s => { s.onMessage(says('Qual pasta?')); s.onMessage(result()); }), ['pergunta']);
  assert.deepStrictEqual(finish(s => s.onMessage(result({ is_error: true, result: 'sem crédito' }))), ['erro']);
  assert.deepStrictEqual(finish(s => { s.interrupt(); s.onMessage(result()); }), ['parou']);
});

// ---- esperar a frase, janelinha de dúvida e “para”
const say = (s, text, more) => s.onSpeech({ ev: 'final', text, ...more });
const orders = (m) => m.sent.filter(x => x.type === 'user').map(x => x.message.content[0].text.split('\n').pop());
const asks = (m) => m.events.filter(e => e.type === 'ask').map(e => e.ask);
const cancels = (m) => m.sent.filter(x => x.request?.subtype === 'interrupt').length;
const idle = (over) => { const m = make(over); m.s.state = 'pronta'; m.s.sent = 0; return m; };
test('pedaços com pausas viram um pedido só', async () => {
  const m = idle();
  say(m.s, 'Abra o'); await tick(30); assert.deepStrictEqual(orders(m), []);
  m.s.onSpeech({ ev: 'hearing', on: true }); await tick(100); // ainda falando: não corta, por mais que demore
  say(m.s, 'Gmail'); await tick(40);
  assert.deepStrictEqual([orders(m), asks(m)], [['Abra o Gmail'], []]);
  m.s.stop();
});
test('“Tipo” solto não vira pedido, não interrompe a tarefa e não abre janela', async () => {
  const m = make();
  say(m.s, 'Tipo.'); await tick(100);
  assert.deepStrictEqual([orders(m), asks(m), cancels(m), m.s.state], [[], [], 0, 'trabalhando']);
  m.s.stop();
});
test('pedido incompleto abre a janelinha sem parar a tarefa; falar o resto completa', async () => {
  const m = make();
  say(m.s, 'Abra o'); await tick(100);
  assert.strictEqual(asks(m)[0].heard, 'Abra o'); assert.strictEqual(cancels(m), 0);
  say(m.s, 'Gmail'); await tick(40);
  assert.deepStrictEqual([orders(m), asks(m).at(-1), cancels(m)], [['Abra o Gmail'], null, 1]);
  m.s.stop();
});
test('janelinha: escolher por voz ou clique, escrever, cancelar', async () => {
  const open = async () => { const m = idle({ recipes: { list: [{ pedido: 'abrir relatorio de vendas' }], find: () => null } }); say(m.s, 'Relatório'); await tick(100); return m; };
  let m = await open();
  assert.deepStrictEqual(m.s.ask.options.map(o => o.label), ['Abrir relatorio de vendas', 'Abrir “Relatório”', 'Fazer assim mesmo']);
  say(m.s, 'A segunda'); await tick(40); assert.deepStrictEqual(orders(m), ['Abrir Relatório']); m.s.stop();
  m = await open(); m.s.answerAsk(m.s.ask.id, { option: 0 }); await tick(); assert.deepStrictEqual(orders(m), ['abrir relatorio de vendas']); m.s.stop();
  m = await open(); m.s.answerAsk(m.s.ask.id, { option: -1, text: 'abra o relatório de maio' }); await tick(); assert.deepStrictEqual(orders(m), ['abra o relatório de maio']); m.s.stop();
  for (const cancel of [m => m.s.answerAsk(m.s.ask.id, null), m => say(m.s, 'Cancela'), m => say(m.s, 'Nenhuma')]) {
    m = await open(); cancel(m); await tick(40);
    assert.deepStrictEqual([orders(m), m.s.ask], [[], null]); m.s.stop();
  }
  m = await open(); m.s.answerAsk(m.s.ask.id - 1, { option: 0 }); assert.ok(m.s.ask, 'resposta a uma janela antiga não vale'); m.s.stop();
});
test('“para” interrompe na hora, uma vez só, com ou sem o resto da frase', async () => {
  const m = make(), at = Date.now();
  m.s.onSpeech({ ev: 'stop', text: 'Para.', at });
  assert.ok(m.s.stopping); assert.strictEqual(cancels(m), 1);
  say(m.s, 'Para.', { at: at + 30 }); assert.strictEqual(m.events.filter(e => e.type === 'interrupted').length, 1);
  m.s.stop();
  const n = make(); say(n.s, 'Para, abre o outro arquivo.'); assert.strictEqual(cancels(n), 1); // antes de a frase assentar
  await tick(40); assert.deepStrictEqual(orders(n), ['abre o outro arquivo.']); n.s.stop();
});
test('parado, “para” cancela o que estava sendo dito, mas “escreva… para… o Arthur” continua', async () => {
  let m = idle(); say(m.s, 'Abra o Gmail e'); say(m.s, 'para'); await tick(100);
  assert.deepStrictEqual([orders(m), asks(m)], [[], []]); m.s.stop();
  m = idle(); say(m.s, 'Escreva um e-mail'); say(m.s, 'para'); say(m.s, 'o Arthur'); await tick(100);
  assert.deepStrictEqual(orders(m), ['Escreva um e-mail para o Arthur']); m.s.stop();
});
test('a continuação de um pedido em andamento é emendada nele', async () => {
  const m = idle();
  say(m.s, 'Abra o Gmail.'); await tick(40); say(m.s, 'E escreva para o Arthur.'); await tick(100);
  assert.deepStrictEqual(orders(m), ['Abra o Gmail.', 'Abra o Gmail e escreva para o Arthur.']); m.s.stop();
});
test('pergunta do Claude: a resposta volta para ele sem interromper; “não” pode ser a resposta; cancelar interrompe', async () => {
  const args = { pergunta: 'Qual relatório?', entendido: 'Abrir um relatório', opcoes: ['O de maio', 'O de junho', 'Não abrir'] };
  for (const [reply, want] of [['o de junho', 'O de junho'], ['Não.', 'Não abrir'], ['o de abril', 'o de abril']]) {
    const m = make(), r = m.s.runTool('perguntar', args); await tick();
    assert.strictEqual(asks(m)[0].heard, 'Abrir um relatório');
    say(m.s, reply); assert.strictEqual((await r).content[0].text, 'Resposta do usuário: ' + want);
    assert.strictEqual(cancels(m), 0); m.s.stop();
  }
  const m = make(), r = m.s.runTool('perguntar', args); await tick();
  m.s.answerAsk(m.s.ask.id, null); assert.ok((await r).isError); assert.strictEqual(cancels(m), 1); assert.strictEqual(m.s.ask, null); m.s.stop();
});
test('uma pergunta só por pedido, com duas ou três opções; depois de uma recusa pode perguntar o que ele prefere', async () => {
  const q = (n) => ({ pergunta: 'Qual?', opcoes: ['maio', 'junho', 'julho', 'agosto'].slice(0, n) }), text = async (r) => (await r).content[0].text;
  const m = make(danger); await m.s.runTool('ver_tela', {});
  assert.ok((await m.s.runTool('perguntar', q(1))).isError); assert.strictEqual(asks(m).length, 0); // não gastou a pergunta
  let r = m.s.runTool('perguntar', q(4)); await tick(); assert.deepStrictEqual(m.s.ask.options.map(o => o.label), ['maio', 'junho', 'julho']);
  say(m.s, 'pode ser a última'); assert.match(await text(r), /julho/);
  assert.match(await text(m.s.runTool('perguntar', q(2))), /única pergunta/); assert.strictEqual(m.s.ask, null);
  const c = m.s.runTool('clicar', { x: 1, y: 1 }); await tick(); m.s.answer(m.s.card.id, 'nao'); await c;
  r = m.s.runTool('perguntar', q(2)); await tick(); assert.ok(m.s.ask); say(m.s, 'maio'); await r;
  say(m.s, 'Feche a janela'); await tick(40); assert.strictEqual(m.s.questioned, false); m.s.stop(); // outro pedido, outra dúvida
});
test('quem escolheu na janelinha não ouve outra pergunta; quem completou a frase fez um pedido novo', async () => {
  let m = idle(); say(m.s, 'Relatório'); await tick(100); say(m.s, 'A primeira'); await tick(40);
  assert.deepStrictEqual(orders(m), ['Abrir Relatório']); assert.ok(JSON.stringify(m.sent).includes('sem perguntar de novo'));
  assert.match((await m.s.runTool('perguntar', { pergunta: 'Qual?', opcoes: ['a', 'b'] })).content[0].text, /única pergunta/); m.s.stop();
  m = idle(); say(m.s, 'Abra o'); await tick(100); say(m.s, 'relatório'); await tick(40);
  assert.deepStrictEqual([orders(m), m.s.questioned], [['Abra o relatório'], false]); m.s.stop();
});
test('responder à janelinha não aprova ação consequente', async () => {
  const m = make(danger); await m.s.runTool('ver_tela', {}); m.s.runTool('clicar', { x: 1, y: 1 });
  await tick(20); assert.strictEqual(m.s.approvals.length, 1);
  say(m.s, 'sim'); say(m.s, 'pode fazer'); await tick(100);
  assert.strictEqual(m.s.approvals.length, 1); assert.ok(!m.ops().includes('click')); m.s.stop();
});

// ---------------------------------------------------------------- a interface por voz e o Bloco de Notas
test('“abra as configurações do 2M Listen” não vai para a IA nem para a tarefa; sem dizer de quem, pergunta uma vez', async () => {
  const m = make(); say(m.s, 'Abra as configurações do 2M Listen'); await tick(40);
  assert.ok(m.events.some(e => e.type === 'config' && !e.close)); assert.deepStrictEqual([orders(m), cancels(m)], [[], 0]); m.s.stop();
  const n = idle(); say(n.s, 'Abra as configurações'); await tick(40);
  assert.deepStrictEqual(asks(n)[0].options, ['Do 2M Listen', 'Do Windows', 'Do programa em uso']);
  say(n.s, 'Do Windows'); await tick(40); assert.deepStrictEqual(orders(n), ['Abrir as configurações do Windows']); n.s.stop();
  const o = idle(); say(o.s, 'Abra as configurações'); await tick(40); say(o.s, 'a primeira'); await tick(40);
  assert.ok(o.events.some(e => e.type === 'config')); assert.deepStrictEqual(orders(o), []); o.s.stop();
});
test('texto comprido vai para o Bloco de Notas, pela IA ou a pedido; e a IA não usa os atalhos do assistente', async () => {
  const m = make(), notes = []; m.s.d.notepad = async (...a) => { notes.push(a); };
  assert.ok(!(await m.s.runTool('mostrar_texto', { titulo: 'Lista', texto: 'a\nb' })).isError); assert.ok((await m.s.runTool('mostrar_texto', { titulo: 'x', texto: ' ' })).isError);
  m.s.told('Encontrei três arquivos.'); say(m.s, 'Mostre a resposta no bloco de notas'); await tick(40);
  assert.deepStrictEqual(notes, [['Lista', 'a\nb'], ['Resposta do assistente', 'Encontrei três arquivos.']]);
  m.s.d.notepad = async () => { throw new Error('sumiu'); }; assert.match((await m.s.runTool('mostrar_texto', { titulo: 'x', texto: 'y' })).content[0].text, /Bloco de Notas: sumiu/);
  for (const teclas of ['ctrl+alt+o', 'Alt+Ctrl+L', 'control+alt+p', 'ctrl+ctrl+alt+o', 'ctrl+alt+a+o', 'ctrl + alt + ó', 'ctrl+alt+d']) assert.ok((await m.s.runTool('teclas', { teclas })).isError, teclas);
  assert.ok(!m.ops().includes('keys')); m.s.stop();
});

// ---- corrigir o que foi ouvido antes de uma ação de risco (heard.js)
const logs = (m) => m.events.filter(e => e.type === 'log').map(e => e.text);
async function heardThenRisky(text = 'Mande para o Pedro') {
  const m = idle(danger);
  say(m.s, text); await tick(40);
  await m.s.runTool('ver_tela', {});
  const click = m.s.runTool('clicar', { x: 1, y: 1 }); await tick();
  return { ...m, click };
}
test('o cartão de uma ação de risco mostra o pedido como foi ouvido; o de uma ação liberável, não', async () => {
  const m = await heardThenRisky();
  assert.deepStrictEqual(m.s.card.heard, { text: 'Mande para o Pedro', voice: true });
  assert.ok(m.events.some(e => e.type === 'status' && e.approval?.heard?.text === 'Mande para o Pedro'), 'chega ao painel');
  m.s.answer(m.s.card.id, 'uma'); assert.ok(!(await m.click).isError); // permitir continua igual
  m.s.stop();
  const w = idle(); w.s.say('liste meus arquivos'); await tick(40);
  w.s.onControl('r1', { subtype: 'can_use_tool', tool_name: 'PowerShell', input: { command: 'Get-ChildItem' } }); await tick();
  assert.strictEqual(w.s.approvals.length, 1);
  assert.strictEqual(w.s.card.heard, undefined);
  w.s.stop();
});
test('pedido escrito no painel também pode ser corrigido, sem dizer que foi ouvido', async () => {
  const m = idle(danger); m.s.say('pague o boleto'); await tick(40);
  await m.s.runTool('ver_tela', {});
  const click = m.s.runTool('clicar', { x: 1, y: 1 }); await tick();
  assert.deepStrictEqual(m.s.card.heard, { text: 'pague o boleto', voice: false });
  m.s.answer(m.s.card.id, 'nao'); await click; m.s.stop();
});
test('corrigir recusa a ação, não clica e refaz o pedido com o texto certo, avisando a IA', async () => {
  const m = await heardThenRisky();
  assert.strictEqual(m.s.correct(m.s.card.id, 'Mande para a Petra'), true);
  assert.ok((await m.click).isError);
  await tick(40);
  assert.ok(!m.ops().includes('click'));
  assert.strictEqual(m.s.approvals.length, 0);
  assert.deepStrictEqual(orders(m), ['Mande para o Pedro', 'Mande para a Petra']);
  const sentText = m.sent.filter(x => x.type === 'user').at(-1).message.content[0].text;
  assert.match(sentText, /entendido “Mande para o Pedro”, mas o usuário corrigiu o pedido \(“o Pedro” → “a Petra”\)/);
  assert.ok(logs(m).some(t => /Pedido corrigido \(“o Pedro” → “a Petra”\)\. A ação não foi feita\./.test(t)));
  assert.ok(cancels(m) >= 1, 'a resposta da IA ao pedido errado é interrompida');
  // o pedido novo é como qualquer outro: uma ação de risco confirma de novo (depois de a IA confirmar a interrupção)
  for (const x of m.sent.filter(x => x.request?.subtype === 'interrupt')) m.s.onMessage({ type: 'control_response', response: { subtype: 'success', request_id: x.request_id } });
  await tick();
  await m.s.runTool('ver_tela', {});
  const again = m.s.runTool('clicar', { x: 1, y: 1 }); await tick();
  assert.strictEqual(m.s.approvals.length, 1);
  assert.strictEqual(m.s.card.heard.text, 'Mande para a Petra');
  m.s.answer(m.s.card.id, 'nao'); await again; m.s.stop();
});
test('corrigir com o mesmo texto, vazio ou num cartão antigo não muda nada: a confirmação continua esperando', async () => {
  const m = await heardThenRisky();
  const id = m.s.card.id;
  assert.strictEqual(m.s.correct(id, 'mande para o pedro.'), false);
  assert.strictEqual(m.s.correct(id, '   '), false);
  assert.strictEqual(m.s.correct(id + '.0', 'Mande para a Petra'), false);
  assert.strictEqual(m.s.approvals.length, 1);
  assert.deepStrictEqual(orders(m), ['Mande para o Pedro']);
  m.s.answer(id, 'nao'); await m.click; m.s.stop();
});
test('por voz: “não, eu disse…” corrige; “sim” continua sem permitir; “não” sozinho recusa', async () => {
  let m = await heardThenRisky();
  say(m.s, 'sim, pode permitir'); await tick(40);
  assert.strictEqual(m.s.approvals.length, 1, 'a fala não aprova');
  say(m.s, 'Não, eu disse mande para a Petra'); await tick(40);
  assert.ok((await m.click).isError);
  assert.ok(!m.ops().includes('click'));
  assert.deepStrictEqual(orders(m), ['Mande para o Pedro', 'mande para a Petra']);
  m.s.stop();
  m = await heardThenRisky();
  say(m.s, 'Não.'); await tick(40);
  assert.ok((await m.click).isError);
  assert.deepStrictEqual(orders(m), ['Mande para o Pedro']);
  m.s.stop();
});
test('sem uma ação de risco na tela, “eu disse…” é um pedido comum', async () => {
  const m = idle(); say(m.s, 'Eu disse abra o Gmail'); await tick(40);
  assert.deepStrictEqual(orders(m), ['Eu disse abra o Gmail']); m.s.stop();
});
test('a sugestão aceita foi escrita pela IA: o cartão não a mostra como algo ouvido', async () => {
  const m = idle(danger); m.s.request = { text: 'x', voice: true };
  await m.s.say('enviar o relatório', null, { accepted: 'sim' }); await tick(40);
  assert.strictEqual(m.s.request, null);
  m.s.stop();
});
test('a lista de controles leva o rótulo provável dos que não têm nome, e o nome dele acha o controle', async () => {
  const list = () => ({ title: 'Cadastro', process: 'app', els: [{ hwnd: 7, type: 'Edit', name: '', x: 400, y: 300, w: 200, h: 30 }, { hwnd: 7, type: 'Button', name: 'Salvar', x: 400, y: 400, w: 80, h: 30 }, { hwnd: 7, type: 'Button', name: 'Voltar', x: 500, y: 400, w: 80, h: 30 }], texts: ['E-mail'], textAt: [[260, 300, 60, 20]], complete: true });
  const m = make({ list });
  const seen = await m.s.runTool('ver_tela', {});
  assert.match(seen.content.at(-1).text, /1 Edit "" \(sem nome; provável "E-mail", pelo texto ao lado\)/);
  assert.strictEqual(m.s.els[0].label, 'E-mail');
  assert.strictEqual((await m.s.find({ nome: 'E-mail' }, () => {})).type, 'Edit');
  m.s.stop();
});
