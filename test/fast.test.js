// Modo rápido: terminar sem esperar a IA repetir o resultado, fazer o simples sem ela e adiantar o pedido. Nada é clicado de verdade.
const test = require('node:test');
const assert = require('node:assert');
const { Session } = require('../assistant/session');
const { Models } = require('../assistant/models');
const { Request } = require('../assistant/timings');

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
async function until(ok, ms = 4000) { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error('não aconteceu a tempo'); await tick(); } }
const el = (name, type, i, more = {}) => ({ hwnd: 7, name, type, x: 100, y: 100 * i, w: 80, h: 20, ...more });
function make({ fast = true, changed = true, resolve, recipes, waits = { done: 60, dictate: 60, more: 150 } } = {}) {
  const sent = [], events = [], times = [], ops = [];
  const st = { hwnd: 7, title: 'Janela', els: [el('Nome', 'Edit', 1, { value: '' }), el('Enviar', 'Button', 2), el('Próximo', 'Button', 3)], focus: null };
  const s = new Session({ fast: () => fast, waits, recipes, timings: { begin: i => new Request(i), save: (r, fim) => times.push(r.end(fim)) },
    overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' }, cursor: { move: async () => {}, drag() {}, effect() {} }, emit: e => events.push(e),
    resolve: resolve || (async (n) => ({ label: n, exact: true, open: () => { st.hwnd++; st.title = n; } })) });
  s.run = {}; s.state = 'pronta'; s.sent = 0;
  s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  s.desk = { close() {}, call: async (op, a) => {
    ops.push(op);
    const at = (e) => ({ hwnd: st.hwnd, process: 'app', title: st.title, name: e?.name || '', type: e?.type || 'Pane' });
    if (op === 'list') return { ...at(), els: st.els.map(e => ({ ...e, hwnd: st.hwnd })), complete: true };
    if (op === 'front') return at();
    if (op === 'probeFocus') return at(st.focus);
    if (op === 'still') return { changed, moving: false };
    const hit = st.els.find(e => e.x === a.x && e.y === a.y);
    if (op === 'probe') return { ...at(hit), match: !!hit && hit.name === a.name };
    if (op === 'click') st.focus = hit;
    if (op === 'text') st.focus.value += a.text;
    return {};
  } };
  return { s, st, sent, events, times, ops, act: (passos, fim) => s.runTool('agir', { passos, fim }), asked: () => sent.filter(x => x.type === 'user'), stops: () => sent.filter(x => x.request?.subtype === 'interrupt'),
    replies: () => events.filter(e => e.type === 'reply').map(e => e.text), done: (more) => s.onMessage({ type: 'result', ...more }),
    free: () => { for (const x of sent.filter(x => x.request?.subtype === 'interrupt')) s.onMessage({ type: 'control_response', response: { subtype: 'success', request_id: x.request_id } }); },
    hear: (text) => s.onSpeech({ ev: 'final', text, at: Date.now() - 1000, end: Date.now() }) };
}
const fill = [{ acao: 'digitar', alvo: 1, texto: 'Ana' }];

test('com “fim”, a tarefa termina quando os passos dão certo, sem esperar a IA', async () => {
  const { s, act, replies, times, done, events } = make();
  await s.say('preencha o nome com Ana');
  assert.ok(!(await act(fill, 'Preenchi o nome.')).isError);
  assert.strictEqual(s.state, 'pronta');
  assert.deepStrictEqual(replies(), ['Preenchi o nome.']);
  assert.strictEqual(times[0].fim, 'ok'); assert.strictEqual(times[0].passos, 1); assert.strictEqual(times[0].rapido, true);
  // o que a IA ainda disser ou tentar não aparece nem acontece
  s.onMessage({ type: 'assistant', message: { content: [{ type: 'text', text: 'Pronto!' }] } });
  assert.ok((await act(fill)).isError);
  done();
  assert.deepStrictEqual(replies(), ['Preenchi o nome.']);
  assert.strictEqual(events.filter(e => e.type === 'status' && e.state === 'pronta').length, 1);
  s.stop();
});
test('“fim” não vale se algo falhou, se nada mudou na tela ou fora do modo rápido', async () => {
  for (const [opt, passos] of [[{}, [{ acao: 'clicar', alvo: 'Não existe' }]], [{ changed: false }, fill], [{ fast: false }, fill]]) {
    const { s, act, replies } = make(opt);
    await s.say('preencha o nome com Ana'); await act(passos, 'Preenchi.');
    assert.deepStrictEqual(replies(), []); assert.strictEqual(s.state, 'trabalhando');
    s.stop();
  }
});
test('ação consequente: clica sem pedir confirmação, e o resultado é conferido na tela em vez de encerrar', async () => {
  const { s, act, replies, ops, events } = make();
  await s.say('clique em enviar');
  const r = await act([{ acao: 'clicar', alvo: 2, consequente: true }], 'Enviei.');
  assert.ok(ops.includes('click'));
  assert.ok(!events.some(e => e.approval), 'nenhuma confirmação');
  assert.match(r.content.at(-1).text, /Controles/);
  assert.deepStrictEqual(replies(), []); assert.strictEqual(s.state, 'trabalhando');
  s.stop();
});
test('pedido novo enquanto a IA ainda encerra o anterior: ela é parada e o novo segue', async () => {
  const { s, act, stops, asked, done, free, replies } = make();
  await s.say('preencha o nome com Ana'); await act(fill, 'Preenchi.');
  await s.say('clique em próximo');
  assert.strictEqual(stops().length, 1); assert.strictEqual(asked().length, 2);
  s.onMessage({ type: 'assistant', message: { content: [{ type: 'text', text: 'resto do anterior' }] } });
  done({ is_error: true }); free(); await tick();
  assert.strictEqual(s.state, 'trabalhando');
  assert.ok(!(await act([{ acao: 'clicar', alvo: 3 }], 'Fui.')).isError);
  assert.deepStrictEqual(replies(), ['Preenchi.', 'Fui.']);
  s.stop();
});
test('abrir um programa: sem consultar a IA; se o nome não for exato, vai para ela', async () => {
  const { s, asked, replies, times } = make();
  await s.say('Abra a calculadora');
  assert.strictEqual(asked().length, 0); assert.deepStrictEqual(replies(), ['calculadora está na tela.']); assert.strictEqual(times[0].idas, 0); assert.strictEqual(s.state, 'pronta');
  s.stop();
  const other = make({ resolve: async () => ({ label: 'WordPad', exact: false, open() { throw new Error('não era para abrir'); } }) });
  await other.s.say('Abra o Word');
  assert.strictEqual(other.asked().length, 1); other.s.stop();
  const off = make({ fast: false });
  await off.s.say('Abra a calculadora');
  assert.strictEqual(off.asked().length, 1); off.s.stop();
});
test('pedido fechado não espera o tempo de uma frase comum', async () => {
  const { s, hear, asked, replies } = make({ waits: { quick: 10, done: 5000 } });
  hear('Aumente o volume'); await until(() => replies().length, 2000);
  assert.deepStrictEqual([replies(), asked().length], [['Aumentei o volume em 10%.'], 0]);
  s.stop();
});
test('adianta o pedido à IA, mas nada aparece nem é feito antes de a pessoa terminar', async () => {
  const { s, hear, asked, events, act, ops } = make();
  hear('Preencha o nome com Ana'); await until(() => asked().length);
  assert.ok(!events.some(e => e.type === 'log' || e.type === 'status'));
  const p = act(fill, 'Preenchi.'); await tick(15);
  assert.ok(!ops.includes('click'));
  assert.ok(!(await p).isError);
  assert.ok(events.findIndex(e => e.kind === 'usuario') < events.findIndex(e => e.type === 'reply'));
  assert.strictEqual(asked().length, 1); assert.strictEqual(s.state, 'pronta');
  s.stop();
});
test('a pessoa continuou falando: o adiantado é descartado e vale a frase inteira', async () => {
  const { s, hear, asked, events, act, ops, stops, done, free } = make();
  hear('Preencha o nome com Ana'); await until(() => asked().length);
  const p = act(fill, 'Preenchi.'); await tick();
  hear('e clique em próximo');
  assert.ok((await p).isError);
  assert.strictEqual(stops().length, 1);
  done({ is_error: true }); free();
  await until(() => events.some(e => e.kind === 'usuario'));
  assert.deepStrictEqual(events.filter(e => e.kind === 'usuario').map(e => e.text), ['Preencha o nome com Ana e clique em próximo']);
  assert.ok(!ops.includes('click') && !ops.includes('text'));
  assert.match(asked().at(-1).message.content[0].text, /cortado[\s\S]*Preencha o nome com Ana e clique em próximo/);
  s.stop();
});
test('“cancela” logo depois do pedido: nada é feito', async () => {
  const { s, hear, asked, events, ops, act } = make();
  hear('Preencha o nome com Ana'); await until(() => asked().length);
  hear('Cancela'); await tick(100);
  assert.ok((await act(fill, 'Preenchi.')).isError);
  assert.strictEqual(s.state, 'pronta');
  assert.ok(events.some(e => e.type === 'cancelled')); assert.ok(!events.some(e => e.kind === 'usuario')); assert.ok(!ops.includes('click'));
  s.stop();
});
test('desligar o microfone ou encerrar no meio não deixa nada pendurado', async () => {
  for (const end of [s => s.setMic(false), s => s.stop()]) {
    const { s, hear, asked, act, ops } = make();
    hear('Preencha o nome com Ana'); await until(() => asked().length);
    const p = act(fill); await tick(); end(s);
    assert.ok((await p).isError); assert.strictEqual(s.draft, null); assert.ok(!ops.includes('click'));
    s.stop();
  }
});

const level = (t) => [{ id: 'priority', name: 'Fast', description: t }], efforts = [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }];
const LIST = [{ model: 'gpt-6.3-astra', displayName: 'Astra', isDefault: true, supportedReasoningEfforts: efforts, serviceTiers: level('2x speed, increased usage') }, { model: 'gpt-6.1-terra', displayName: 'Terra', supportedReasoningEfforts: efforts, serviceTiers: level('1.5x speed') }];
test('Codex no modo rápido: modelo próprio e faixa rápida, só se não gasta mais; a escolha do usuário vale', () => {
  const m = new Models({ cfg: { fast: true } }); m.setCatalog(LIST);
  let n = m.next(); assert.deepStrictEqual([n.model, n.effort, n.tier, n.origin.model], ['gpt-6.1-terra', 'low', 'priority', 'rapido']);
  m.choose({ model: 'gpt-6.3-astra', effort: 'high' }); n = m.next();
  assert.deepStrictEqual([n.model, n.effort, n.tier], ['gpt-6.3-astra', 'high', '']);
  m.reset(); assert.match(m.setFast(false).text, /desligado/); n = m.next();
  assert.deepStrictEqual([n.model, n.tier, n.origin.model], ['gpt-6.3-astra', '', 'padrao']);
});
test('modo rápido por voz', () => {
  const m = new Models({ cfg: {} });
  for (const t of ['Ative o modo rápido', 'ligue o modo rápido', 'use o modo rápido']) assert.deepStrictEqual(m.command(t), { type: 'fast', on: true }, t);
  for (const t of ['desligue o modo rápido', 'Desative o modo rápido, por favor', 'saia do modo rápido']) assert.deepStrictEqual(m.command(t), { type: 'fast', on: false }, t);
  for (const t of ['ative o modo rápido da impressora', 'ative o modo avião']) assert.strictEqual(m.command(t), null, t);
});
