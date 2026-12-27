// Vários passos por resposta e repetição de receitas, com uma tela de mentira.
const test = require('node:test');
const assert = require('node:assert');
const { Session } = require('../assistant/session');
const { Request, Timings } = require('../assistant/timings');

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
async function until(ok, ms = 4000) { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error('não aconteceu a tempo'); await tick(); } }
const el = (name, type, i, more = {}) => ({ hwnd: 7, name, type, x: 100, y: 100 * i, w: 80, h: 20, ...more });
function make({ els, recipes, over = {} } = {}) {
  const calls = [], sent = [], events = [], times = [];
  const st = { process: 'app', els: els || [el('Nome', 'Edit', 1, { value: '' }), el('Luz', 'CheckBox', 2, { state: 'desmarcado' }), el('Enviar', 'Button', 3), el('Próximo', 'Button', 4)], focus: null, hwnd: 7 };
  const s = new Session({ recipes, timings: { begin: i => new Request(i), save: (r, fim) => times.push(r.end(fim)) },
    overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' }, cursor: { move: async () => {}, drag() {}, effect() {} },
    emit: e => events.push(e), resolve: async (n) => ({ label: n, open: () => { st.hwnd++; st.els.forEach(e => { e.hwnd = st.hwnd; }); st.focus = st.els[0]; } }) });
  s.run = {}; s.state = 'pronta'; s.sent = 0;
  s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  s.desk = { close() {}, call: async (op, a) => {
    calls.push([op, a]);
    if (over[op]) return over[op](a, st);
    const at = (e) => ({ hwnd: st.hwnd, process: st.process, title: 'Janela', name: e?.name || '', type: e?.type || 'Pane' });
    if (op === 'list') return { hwnd: st.hwnd, title: 'Janela', process: st.process, els: st.els.map(e => ({ ...e, focus: e === st.focus })), complete: true };
    if (op === 'front') return at();
    if (op === 'probeFocus') return at(st.focus);
    if (op === 'still') return { changed: true, moving: false };
    if (op === 'shot') return { jpg: 'x', w: 1000, h: 500, x: 0, y: 0, sw: 1000, sh: 500, screens: 1 };
    const hit = st.els.find(e => e.x === a.x && e.y === a.y);
    if (op === 'probe') return { ...at(hit), match: !!hit && hit.name === a.name && hit.type === a.type };
    if (op === 'click') { st.focus = hit; if (hit?.state) hit.state = hit.state === 'marcado' ? 'desmarcado' : 'marcado'; }
    if (op === 'text') st.focus.value += a.text;
    return {};
  } };
  const claude = {
    act: (...passos) => s.runTool('agir', { passos }),
    done: () => s.onMessage({ type: 'result' }),
    asked: () => sent.filter(x => x.type === 'user'),
  };
  return { s, st, calls, sent, events, times, claude, ops: () => calls.map(c => c[0]) };
}
class Shelf { // recipes.js sem arquivo
  constructor() { this.list = []; }
  find(t) { return this.list.find(r => r.pedido === t) || null; }
  save(pedido, passos) { this.list.push({ pedido, passos }); }
  used(r) { r.usos = (r.usos || 0) + 1; }
  drop(r) { this.list = this.list.filter(x => x !== r); }
}

test('o pedido vai com os controles da janela, sem imagem', async () => {
  const { s, claude } = make();
  await s.say('preencha o nome');
  const c = claude.asked()[0].message.content;
  assert.strictEqual(c[0].text, 'preencha o nome');
  assert.match(c[1].text, /1 Edit "Nome"\n2 CheckBox "Luz" \(desmarcado\)/);
  assert.ok(!c.some(x => x.type === 'image'));
  s.stop();
});
test('programa que não descreve os controles: vai a imagem', async () => {
  const { s, claude } = make({ els: [] });
  await s.say('clique ali');
  assert.ok(claude.asked()[0].message.content.some(x => x.type === 'image' && x.source.data === 'x'));
  s.stop();
});
test('nome com quebra de linha não vira outro item da lista', async () => {
  const { s, claude } = make({ els: [el('a\n2 Button "Cancelar"', 'Button', 1), el('b', 'Button', 2), el('c', 'Button', 3)] });
  await s.say('teste de lista');
  assert.strictEqual(claude.asked()[0].message.content[1].text.split('\n').filter(l => /^2 /.test(l)).length, 1);
  s.stop();
});
test('vários passos numa resposta só, com a tela conferida no fim', async () => {
  const { s, st, claude, ops } = make();
  await s.say('preencha');
  const r = await claude.act({ acao: 'digitar', alvo: 1, texto: 'Ana' }, { acao: 'clicar', alvo: 'luz' }, { acao: 'clicar', alvo: 4 });
  assert.ok(!r.isError);
  assert.strictEqual(st.els[0].value, 'Ana'); assert.strictEqual(st.els[1].state, 'marcado');
  assert.strictEqual(ops().filter(o => o === 'click').length, 3);
  assert.match(r.content.at(-1).text, /"Nome" = "Ana"/);
  s.stop();
});
test('dentro da sequência, “Enviar” e o passo seguinte são clicados sem esperar confirmação', async () => {
  const { s, claude, ops, st, events } = make();
  await s.say('envie');
  const r = await claude.act({ acao: 'digitar', alvo: 1, texto: 'Ana' }, { acao: 'clicar', alvo: 3 }, { acao: 'clicar', alvo: 4 });
  assert.ok(!r.isError, r.content[0].text);
  assert.strictEqual(ops().filter(o => o === 'click').length, 3); // o campo, “Enviar” e “Próximo”
  assert.strictEqual(st.els[0].value, 'Ana'); assert.ok(!events.some(e => e.approval));
  s.stop();
});
test('passo consequente em abrir, digitar com quebra de linha e Ctrl+Enter: vai direto, e a tela é conferida depois', async () => {
  for (const passo of [{ acao: 'abrir', nome: 'x' }, { acao: 'digitar', alvo: 1, texto: 'a\nb' }, { acao: 'teclas', teclas: 'ctrl+enter' }]) {
    const { s, claude, st, ops, events } = make();
    await s.say('faça isso');
    const r = await claude.act({ ...passo, consequente: true });
    assert.ok(!r.isError, r.content[0].text); assert.ok(!events.some(e => e.approval));
    if (passo.acao === 'abrir') assert.strictEqual(st.hwnd, 8);
    if (passo.acao === 'digitar') assert.strictEqual(st.els[0].value, 'a\nb');
    if (passo.acao === 'teclas') assert.ok(ops().includes('keys'), 'Ctrl+Enter apertado');
    assert.strictEqual(s.risked, true);
    s.stop();
  }
});
test('controle coberto ou trocado: não clica', async () => {
  const { s, claude, ops } = make({ over: { probe: () => ({ hwnd: 7, name: 'Outro', type: 'Button', match: false }) } });
  await s.say('clique');
  const r = await claude.act({ acao: 'clicar', alvo: 4 });
  assert.match(r.content[0].text, /não está mais no lugar/);
  assert.ok(!ops().includes('click'));
  s.stop();
});
test('nome repetido na tela: pede o número em vez de adivinhar', async () => {
  const { s, claude, ops } = make({ els: [el('Editar', 'Button', 1), el('Editar', 'Button', 2), el('Nome', 'Edit', 3)] });
  await s.say('edite');
  assert.match((await claude.act({ acao: 'clicar', alvo: 'Editar' })).content[0].text, /2 controles/);
  assert.ok(!ops().includes('click'));
  s.stop();
});
test('no meio da sequência, não digita fora de um campo nem em campo de senha', async () => {
  const a = make();
  await a.s.say('escreva');
  assert.match((await a.claude.act({ acao: 'clicar', alvo: 4 }, { acao: 'digitar', texto: 'oi' })).content[0].text, /não está num campo/);
  assert.ok(!a.ops().includes('text')); a.s.stop();
  const b = make({ over: { probeFocus: () => ({ hwnd: 7, type: 'Edit', name: 'Senha', password: true }) } });
  await b.s.say('escreva');
  await b.claude.act({ acao: 'digitar', alvo: 1, texto: 'oi' });
  assert.ok(!b.ops().includes('text')); b.s.stop();
});
test('interromper no meio da sequência para antes do próximo passo', async () => {
  const m = make({ over: { still: async () => { m.s.interrupt(); return { changed: true }; } } });
  await m.s.say('faça');
  m.calls.length = 0;
  const p = m.claude.act({ acao: 'clicar', alvo: 4 }, { acao: 'clicar', alvo: 2 });
  assert.ok((await p).isError);
  assert.ok(m.ops().filter(o => o === 'click').length <= 1);
  m.s.stop();
});

async function learn(m, text = 'preencher ana e ligar a luz') {
  await m.s.say(text);
  await m.claude.act({ acao: 'digitar', alvo: 1, texto: 'Ana' }, { acao: 'clicar', alvo: 2 });
  m.claude.done();
}
test('tarefa que deu certo vira receita e se repete sem o Claude', async () => {
  const recipes = new Shelf(), m = make({ recipes });
  await learn(m);
  assert.strictEqual(recipes.list.length, 1);
  Object.assign(m.st.els[0], { value: '' }); m.st.els[1].state = 'desmarcado';
  m.st.els.reverse(); // mudou a ordem: a receita acha pelo nome
  await m.s.say('preencher ana e ligar a luz');
  assert.strictEqual(m.claude.asked().length, 1);
  assert.strictEqual(m.s.state, 'pronta');
  assert.strictEqual(m.st.els.find(e => e.name === 'Luz').state, 'marcado');
  assert.deepStrictEqual(m.times.map(t => [t.receita, t.fim]), [[false, 'ok'], [true, 'ok']]);
  await m.s.say('outra coisa'); // o Claude fica sabendo do que foi feito sem ele
  assert.match(m.claude.asked()[1].message.content[0].text, /atendeu sozinho.*\n?.*outra coisa/s);
  m.s.stop();
});
test('já está ligado: a receita não desliga, o Claude assume sabendo o que foi feito', async () => {
  const recipes = new Shelf(), m = make({ recipes });
  await learn(m);
  m.st.els[0].value = ''; // a luz continua marcada
  await m.s.say('preencher ana e ligar a luz');
  assert.strictEqual(m.st.els[1].state, 'marcado');
  assert.match(m.claude.asked()[1].message.content[0].text, /Já fez: digitar Nome\. Parou em: Passo 2/);
  assert.strictEqual(recipes.list.length, 0);
  m.s.stop();
});
test('a receita clica em “Enviar” direto, sem confirmação e sem a IA', async () => {
  const recipes = new Shelf(), m = make({ recipes });
  recipes.save('envie o cadastro', [{ acao: 'clicar', alvo: { nome: 'Enviar', tipo: 'Button', processo: 'app' } }]);
  await m.s.say('envie o cadastro');
  assert.ok(m.ops().includes('click')); assert.ok(!m.events.some(e => e.approval));
  assert.strictEqual(m.sent.length, 0); // nada foi para o Claude
  m.s.stop();
});
test('não vira receita: conector usado, erro no caminho, pergunta no fim ou coordenadas', async () => {
  for (const spoil of [
    m => m.s.onMessage({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'PowerShell' }] } }),
    m => m.claude.act({ acao: 'clicar', alvo: 'Inexistente' }),
    m => m.s.onMessage({ type: 'assistant', message: { content: [{ type: 'text', text: 'Quer que eu envie?' }] } }),
    async m => { await m.s.runTool('ver_tela', {}); await m.claude.act({ acao: 'clicar', x: 1, y: 1 }); },
  ]) {
    const recipes = new Shelf(), m = make({ recipes });
    await m.s.say('preencher ana');
    await m.claude.act({ acao: 'digitar', alvo: 1, texto: 'Ana' });
    await spoil(m);
    m.claude.done();
    assert.strictEqual(recipes.list.length, 0, spoil.toString());
    m.s.stop();
  }
});
test('o registro de tempos não guarda conteúdo', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-tempos-'));
  try {
    const m = make(); m.s.d.timings = new Timings(path.join(dir, 't.jsonl'));
    await learn(m, 'segredo da ana');
    const line = fs.readFileSync(path.join(dir, 't.jsonl'), 'utf8');
    assert.strictEqual(JSON.parse(line).fim, 'ok');
    assert.doesNotMatch(line, /segredo|Ana|Nome|Luz/i);
    m.s.stop();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('volume: repete quantas vezes pedir, em qualquer janela', async () => {
  const recipes = new Shelf(), m = make({ recipes });
  await m.s.say('aumente o volume'); await m.claude.act({ acao: 'teclas', teclas: 'volumeup' }); m.claude.done();
  m.st.process = 'outro'; m.st.focus = m.st.els[3];
  await m.s.say('aumente o volume'); await m.s.say('aumente o volume');
  assert.strictEqual(m.claude.asked().length, 1);
  assert.strictEqual(m.ops().filter(o => o === 'keys').length, 3);
  m.s.stop();
});
test('resposta sobre um elemento: diz qual é, e só vale se ele ainda estiver na tela', async () => {
  const { s, st, events } = make(), last = () => events.filter(e => e.type === 'reply').at(-1);
  await s.say('onde fica o enviar?');
  s.told('É o botão Enviar.\n[apontar] 3');
  assert.strictEqual(last().text, 'É o botão Enviar.'); assert.strictEqual(last().about.name, 'Enviar');
  assert.strictEqual((await s.locate(last().about)).y, 300);
  st.els[2].y = 340; assert.strictEqual((await s.locate(last().about)).y, 340); // a página rolou
  const [gone] = st.els.splice(2, 1); assert.strictEqual(await s.locate(last().about), null);
  s.told('É este.\n[apontar] Enviar'); assert.deepStrictEqual(last().about, { ...last().about, name: 'Enviar' });
  st.els.push(gone, { ...gone, y: 600 }); s.told('É este.\n[apontar] enviar'); assert.strictEqual(await s.locate({ name: 'enviar' }), null); // dois iguais: não adivinha
  s.told('É este.\n[apontar] 99'); assert.strictEqual(last().about, undefined); assert.strictEqual(last().text, 'É este.');
  s.told('Pronto.'); assert.strictEqual(last().about, undefined);
  s.stop();
});
test('texto da tela que não é controle também dá para apontar', async () => {
  const { s, events } = make({ over: { list: () => ({ hwnd: 7, title: 'Janela', process: 'app', els: [], texts: ['Reunião às 14h30', 'Total'], textAt: [[500, 60, 200, 18], null], complete: true }) } });
  await s.say('que horas é a reunião?'); s.told('A reunião é às 14h30.\n[apontar] Reunião às 14h30');
  assert.deepStrictEqual(await s.locate(events.filter(e => e.type === 'reply').at(-1).about), { x: 500, y: 60, w: 200, h: 18 });
  assert.strictEqual(await s.locate({ name: 'Total' }), null); // aparece duas vezes
  s.stop();
});
test('desenho: cada forma vai com o seu elemento, e o que não existe fica de fora', async () => {
  const { s, events } = make(), last = () => events.filter(e => e.type === 'reply').at(-1);
  await s.say('mostre onde preencher');
  s.told('Preencha o nome e envie.\n[apontar retângulo] 1\n[apontar seta] Enviar\n[apontar círculo] 99');
  assert.strictEqual(last().text, 'Preencha o nome e envie.');
  assert.deepStrictEqual(last().marks.map(m => [m.shape, m.about.name]), [['retangulo', 'Nome'], ['seta', 'Enviar']]); assert.strictEqual(last().about, last().marks[0].about);
  s.told('[apontar círculo] 3'); assert.strictEqual(last().text, 'É aqui.'); // só o desenho: a legenda ainda diz algo
  s.told('Pronto.\n[apontar] 3'); assert.strictEqual(last().marks, undefined);
  s.stop();
});
test('um trecho de um texto: o programa diz onde está; repetido, não adivinha', async () => {
  let found = { count: 1, rects: [[500, 60, 200, 18], [340, 84, 80, 18]] };
  const list = { hwnd: 7, title: 'Janela', process: 'app', els: [el('Prazo do contrato', 'Edit', 1)], texts: ['Mariana e Ana assinam', 'Saldo', 'Saldo'], textAt: [[300, 200, 180, 16], null, null], complete: true };
  const { s, calls } = make({ over: { list: () => list, find: () => found } });
  assert.deepStrictEqual(await s.locate({ name: 'até 30 de maio' }), { x: 450, y: 72, w: 300, h: 42, parts: [{ x: 500, y: 60, w: 200, h: 18 }, { x: 340, y: 84, w: 80, h: 18 }] });
  assert.strictEqual(calls.find(c => c[0] === 'find')[1].text, 'até 30 de maio');
  found = { count: 2, rects: [[1, 1, 9, 9]] }; assert.strictEqual(await s.locate({ name: 'Ana' }), null);
  // o programa não separa os trechos: o único texto em que a palavra está inteira
  found = { count: 0, rects: [] };
  assert.deepStrictEqual(await s.locate({ name: 'ana' }), { x: 300, y: 200, w: 180, h: 16 });
  assert.strictEqual((await s.locate({ name: 'contrato' })).y, 100);
  assert.strictEqual(await s.locate({ name: 'aria' }), null); // pedaço de palavra
  assert.strictEqual(await s.locate({ name: 'Saldo' }), null); // dois iguais
  const n = calls.filter(c => c[0] === 'find').length; await s.locate({ name: 'Prazo do contrato' }); assert.strictEqual(calls.filter(c => c[0] === 'find').length, n); // um controle: nem procura
  s.stop();
});
test('vários desenhos usam a mesma leitura da tela', async () => {
  const { s, ops } = make(); let list = null; const read = () => list = list || s.list(600);
  assert.strictEqual((await s.locate({ name: 'Nome' }, read)).y, 100); assert.strictEqual((await s.locate({ name: 'Enviar' }, read)).y, 300);
  assert.strictEqual(ops().filter(o => o === 'list').length, 1);
  s.stop();
});
test('área da captura vira pixels reais, em qualquer monitor e escala, com os cantos em qualquer ordem', async () => {
  const { s, events } = make({ over: { shot: () => ({ jpg: 'x', w: 1000, h: 500, x: -2560, y: 200, sw: 2500, sh: 1250, screens: 2, title: 'Janela' }) } }), last = () => events.filter(e => e.type === 'reply').at(-1);
  await s.say('circule o total'); await s.runTool('ver_tela', {});
  for (const at of ['100,40,300,80', '300,80,100,40']) {
    s.told('É este.\n[apontar círculo] ' + at);
    assert.deepStrictEqual(last().marks[0].about, { x: -2060, y: 350, w: 500, h: 100, title: 'Janela' });
  }
  assert.deepStrictEqual(await s.locate(last().about), last().about);
  s.told('Tudo.\n[apontar retângulo] 0,0,1000,500'); assert.ok(last().marks[0].about.w >= 2490); // a borda da captura vale
  s.told('É este.\n[apontar círculo] 1200,40,1300,80'); assert.strictEqual(last().marks, undefined); // fora dela
  s.stop();
});
test('ao agir, avisa que o desenho deixou de valer; ao só olhar, não', async () => {
  const { s, claude } = make(); let n = 0; s.d.overlay.acted = () => n++;
  try {
    await s.say('clique em próximo'); await s.runTool('ver_tela', {}); assert.strictEqual(n, 0);
    const r = await claude.act({ acao: 'clicar', alvo: 4 }); assert.ok(!r.isError); assert.ok(n > 0);
  } finally { s.stop(); }
});
test('ponto da captura só vale na mesma janela; e a legenda fica sabendo onde a ação vai ser', async () => {
  const seen = [], { s, st, events, claude } = make({ over: { shot: () => ({ jpg: 'x', w: 1000, h: 500, x: 0, y: 0, sw: 2000, sh: 1000, screens: 1, title: 'Janela' }) } });
  s.d.overlay.attend = e => seen.push(e);
  await s.say('clique em enviar'); await claude.act({ acao: 'clicar', alvo: 4 });
  assert.deepStrictEqual(seen, [{ x: 100, y: 400, w: 80, h: 20 }]);
  await s.runTool('ver_tela', {}); s.told('O erro é este.\n[apontar] 300,200');
  const { about } = events.filter(e => e.type === 'reply').at(-1);
  assert.deepStrictEqual([about.x, about.y], [600, 400]); assert.ok(await s.locate(about));
  assert.strictEqual(await s.locate({ ...about, title: 'Outra' }), null);
  s.stop();
});

// ---------------------------------------------------------------- recuperação: o que falhou, até onde chegou e o que falta
const logs = (events, re) => events.filter(e => e.type === 'log' && re.test(e.text));
test('passo que falha antes de agir: diz que nada chegou ao programa', async () => {
  const a = make();
  await a.s.say('clique');
  assert.match((await a.claude.act({ acao: 'clicar', alvo: 'Inexistente' })).content[0].text, /Passo 1 \(clicar\) não deu certo: Não encontrei.*Nada deste passo chegou ao programa\./);
  a.s.stop();
  // a janela trocou na hora do clique: o helper.cs não manda o clique
  const b = make({ over: { click: () => ({ changed: true }) } });
  await b.s.say('clique');
  assert.match((await b.claude.act({ acao: 'clicar', alvo: 4 })).content[0].text, /mudou antes da ação.*Nada deste passo chegou/);
  b.s.stop();
});
test('o auxiliar falha no meio da ação: não dá para saber, e o app não tenta de novo sozinho', async () => {
  const m = make({ over: { click: () => { throw new Error('O auxiliar não respondeu.'); } } });
  await m.s.say('clique');
  const r = await m.claude.act({ acao: 'clicar', alvo: 4 });
  assert.match(r.content[0].text, /não respondeu\. Não dá para saber se este passo chegou ao programa: confira a tela antes de repetir\./);
  assert.strictEqual(m.ops().filter(o => o === 'click').length, 1);
  m.s.stop();
});
test('abrir que falha no meio: avisa que pode ter aberto, para não abrir outra cópia', async () => {
  const { s, claude } = make();
  let opened = 0;
  s.d.resolve = async (n) => ({ label: n, open: async () => { opened++; throw new Error('O Windows não respondeu.'); } });
  await s.say('abra a planilha');
  assert.match((await claude.act({ acao: 'abrir', nome: 'Planilha' })).content[0].text, /Não dá para saber se este passo chegou/);
  assert.strictEqual(opened, 1);
  s.stop();
});
test('ação de risco que chegou ao programa antes do erro: não repetir, e repetir pede confirmação avisando', async () => {
  let clicked = 0;
  const m = make({ over: {
    click: () => { clicked++; return {}; },
    still: () => { if (clicked) throw new Error('O auxiliar parou.'); return { changed: true, moving: false }; },
  } });
  await m.s.say('envie');
  let p = m.claude.act({ acao: 'clicar', alvo: 3 });
  await until(() => m.s.card);
  assert.doesNotMatch(m.s.card.items[0].detail, /já foi feito/);
  m.s.answer(m.s.card.id, 'uma');
  const r = await p;
  assert.match(r.content[0].text, /O auxiliar parou\. Este passo chegou a agir no programa antes de falhar.*Era uma ação de risco: não a repita/);
  assert.strictEqual(clicked, 1); // nada foi refeito sozinho
  // a IA tenta de novo no mesmo pedido: a confirmação avisa que é repetição
  p = m.claude.act({ acao: 'clicar', alvo: 3 });
  await until(() => m.s.card);
  assert.match(m.s.card.items[0].detail, /já foi feito uma vez neste pedido/);
  m.s.answer(m.s.card.id, 'nao'); await p;
  assert.strictEqual(clicked, 1);
  m.claude.done();
  // num pedido novo, enviar de novo é outra coisa: sem o aviso
  await m.s.say('envie de novo');
  p = m.claude.act({ acao: 'clicar', alvo: 3 });
  await until(() => m.s.card);
  assert.doesNotMatch(m.s.card.items[0].detail, /já foi feito/);
  m.s.answer(m.s.card.id, 'nao'); await p;
  m.s.stop();
});
test('feitos antes: com o nome do controle, e o que foi de risco marcado', async () => {
  const { s, claude } = make();
  await s.say('envie e siga');
  const p = claude.act({ acao: 'clicar', alvo: 3 }, { acao: 'clicar', alvo: 'Inexistente' });
  await until(() => s.card);
  s.answer(s.card.id, 'uma');
  assert.match((await p).content[0].text, /Passo 2 \(clicar\) não deu certo[\s\S]*Feitos antes: clicar Enviar \(ação de risco, já feita: não repita\)\. Os seguintes não foram executados\./);
  // e, na mesma tarefa, a mesma ação pede confirmação dizendo que já foi feita
  const again = claude.act({ acao: 'clicar', alvo: 'Enviar' });
  await until(() => s.card);
  assert.match(s.card.items[0].detail, /já foi feito uma vez/);
  s.answer(s.card.id, 'nao'); await again;
  s.stop();
});
test('interrompido no meio: o usuário vê o que foi feito e o que faltou, e a IA recebe o mesmo no próximo pedido', async () => {
  let clicks = 0;
  const m = make({ over: {
    click: (a, st) => { clicks++; st.focus = st.els.find(e => e.x === a.x && e.y === a.y); return {}; },
    still: () => { if (clicks === 2) { clicks++; m.s.interrupt(); } return { changed: true, moving: false }; },
  } });
  await m.s.say('preencha e envie');
  const r = await m.claude.act({ acao: 'clicar', alvo: 4 }, { acao: 'clicar', alvo: 2 }, { acao: 'digitar', alvo: 1, texto: 'Ana' });
  assert.ok(r.isError);
  const [said] = logs(m.events, /^Parei/);
  assert.ok(said, 'o usuário não ficou sabendo onde parou');
  assert.match(said.text, /^Parei no passo 2 de 3\. Já feito: clicar Próximo\. Em andamento: clicar Luz \(chegou ao programa e pode ter ficado pela metade\)\. Não feito: digitar Ana\.$/);
  await m.s.say('continue');
  const note = m.claude.asked().at(-1).message.content[0].text;
  assert.match(note, /No pedido “preencha e envie”, interrompido pelo usuário, o app parou no passo 2 de 3: já feito: clicar Próximo; em andamento: clicar Luz .*; não feito: digitar Ana\. Não repita o que já foi feito/);
  assert.match(note, /\]\ncontinue$/);
  assert.ok(!m.ops().includes('text')); // o passo que faltava não foi feito
  m.s.stop();
});
test('interrompido antes de o único passo começar: nada a contar além de “interrompido”', async () => {
  const m = make({ over: { still: async () => { m.s.interrupt(); return { changed: true }; } } });
  await m.s.say('clique');
  await m.claude.act({ acao: 'clicar', alvo: 4 });
  assert.strictEqual(logs(m.events, /^Parei/).length, 0);
  await m.s.say('outra coisa');
  assert.doesNotMatch(m.claude.asked().at(-1).message.content[0].text, /interrompido pelo usuário, o app parou/);
  m.s.stop();
});
test('receita que para no meio: o usuário fica sabendo o que ela já fez antes de a IA assumir', async () => {
  const recipes = new Shelf(), m = make({ recipes });
  await learn(m);
  m.st.els[0].value = ''; // a luz continua marcada: a receita para no 2º passo
  await m.s.say('preencher ana e ligar a luz');
  assert.match(logs(m.events, /não está como da outra vez/).at(-1).text, /Já fiz: digitar Nome\. Continuando com o Claude\./);
  m.s.stop();
});
test('página ainda carregando: o controle que aparece depois dos 2 s é achado, sem devolver erro à IA', async () => {
  const t0 = Date.now();
  const m = make({ over: {
    list: (a, st) => ({ hwnd: 7, title: 'Janela', process: 'app', complete: true, els: Date.now() - t0 > 2600 ? st.els : [] }),
    still: () => ({ changed: true, moving: Date.now() - t0 < 2700 }), // a tela muda enquanto carrega
  } });
  await m.s.say('clique em próximo');
  const r = await m.claude.act({ acao: 'clicar', alvo: 'Próximo' });
  assert.ok(!r.isError, r.content[0].text);
  assert.ok(m.ops().includes('click'));
  m.s.stop();
});
test('tela parada: o controle que não existe dá erro aos 2 s, sem esperar mais', async () => {
  const m = make();
  await m.s.say('clique em salvar');
  const t = Date.now();
  const r = await m.claude.act({ acao: 'clicar', alvo: 'Salvar' });
  assert.match(r.content[0].text, /Não encontrei “Salvar”/);
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
  m.s.stop();
});
test('tela que nunca para (animação): desiste no limite, sem esperar para sempre', async () => {
  const m = make({ over: { still: () => ({ changed: true, moving: true }) } });
  await m.s.say('clique em salvar');
  const t = Date.now();
  const r = await m.claude.act({ acao: 'clicar', alvo: 'Salvar' });
  assert.match(r.content[0].text, /Não encontrei “Salvar”/);
  assert.ok(Date.now() - t < 7000, `${Date.now() - t} ms`);
  m.s.stop();
});
