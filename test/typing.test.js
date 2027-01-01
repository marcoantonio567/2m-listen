// Digitação em blocos com controle de fluxo, sem repetir o que já foi digitado, conferência do campo e os tempos de cada passo.
const test = require('node:test');
const assert = require('node:assert');
const { Session } = require('../assistant/session');
const { Request } = require('../assistant/timings');

const el = (name, type, i, more = {}) => ({ hwnd: 7, name, type, x: 100, y: 100 * i, w: 80, h: 20, ...more });
// over: respostas próprias para algumas operações da tela de mentira; lag: quantas leituras o campo demora para mostrar o que chegou
function make({ over = {}, fast = true, lag = 0 } = {}) {
  const calls = [], times = [], events = [];
  const st = { els: [el('Nome', 'Edit', 1, { value: '' }), el('Próximo', 'Button', 2)], focus: null, shown: '', reads: 0 };
  const s = new Session({ fast: () => fast, timings: { begin: i => new Request(i), save: (r, fim) => times.push(r.end(fim)) },
    overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' }, cursor: { move: async () => {}, drag() {}, effect() {} },
    emit: e => events.push(e), resolve: async () => ({ label: 'x', open() {} }) });
  s.run = {}; s.state = 'pronta'; s.sent = 0;
  s.proc = { exitCode: 0, stdin: { write() {} } };
  const at = (e) => ({ hwnd: 7, process: 'app', title: 'Janela', name: e?.name || '', type: e?.type || 'Pane' });
  s.desk = s.timed({ close() {}, call: async (op, a) => {
    calls.push([op, a]);
    if (over[op]) { const r = await over[op](a, st); if (r !== undefined) return r; }
    if (op === 'list') return { hwnd: 7, title: 'Janela', process: 'app', els: st.els.map(e => ({ ...e, focus: e === st.focus })), complete: true };
    if (op === 'front') return at();
    if (op === 'probeFocus') {
      // o campo mostra o que chegou só depois de algumas leituras (como a acessibilidade de um programa ocupado)
      if (++st.reads > lag) st.shown = st.focus?.value || '';
      return { ...at(st.focus), ...(a?.value && st.focus?.type === 'Edit' ? { value: st.shown } : {}) };
    }
    if (op === 'still') return { changed: true, moving: false };
    const hit = st.els.find(e => e.x === a.x && e.y === a.y);
    if (op === 'probe') return { ...at(hit), match: !!hit && hit.name === a.name && hit.type === a.type };
    if (op === 'click') st.focus = hit;
    if (op === 'text') { st.focus.value += a.text; st.reads = 0; }
    return {};
  } });
  const typed = () => calls.filter(c => c[0] === 'text').map(c => c[1].text);
  return { s, st, calls, times, events, typed };
}
const long = (n) => Array.from({ length: n }, (_, i) => 'abcdefghij'[i % 10]).join('');
async function begin(m, text = 'escreva') { m.s.state = 'trabalhando'; m.s.time = new Request({}); m.s.els = (await m.s.list()).els; }

test('texto longo vai em blocos de até 300 caracteres, na ordem, em poucos pedidos ao auxiliar', async () => {
  const m = make();
  await begin(m);
  const text = long(1000);
  const r = await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: text }] });
  assert.ok(!r.isError);
  assert.strictEqual(m.st.els[0].value, text);
  assert.strictEqual(m.typed().length, 4); // antes: 25 pedidos de 40 caracteres
  assert.ok(m.typed().every(t => t.length <= 300));
  m.s.stop();
});

test('o foco muda no meio da digitação: para, diz quanto já foi e não digita o resto nem de novo', async () => {
  let n = 0;
  const m = make({ over: { text: (a, st) => { if (++n === 2) { st.focus.value += a.text.slice(0, 120); return { changed: true, typed: 120 }; } } } });
  await begin(m);
  const r = await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: long(1000) }, { acao: 'clicar', alvo: 2 }] });
  const said = r.content[0].text;
  assert.match(said, /mudou durante a digitação/);
  assert.match(said, /420 de 1000 caracteres/);
  assert.match(said, /não digite de novo/);
  assert.match(said, /Os seguintes não foram executados/);
  assert.strictEqual(m.typed().length, 2); // nada depois de o foco mudar
  assert.strictEqual(m.st.els[0].value, long(1000).slice(0, 420));
  assert.ok(!m.calls.some(c => c[0] === 'click' && c[1].y === 200)); // nem o passo seguinte
  m.s.stop();
});

test('tecla do usuário apertada no meio de um bloco: espera e continua de onde parou, sem repetir', async () => {
  let n = 0;
  const m = make({ over: { text: (a, st) => { if (++n === 1) { st.focus.value += a.text.slice(0, 100); return { busy: true, typed: 100 }; } } } });
  await begin(m);
  const text = long(250);
  const r = await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: text }] });
  assert.ok(!r.isError, r.content?.[0]?.text);
  assert.strictEqual(m.st.els[0].value, text);
  assert.strictEqual(m.typed()[1], text.slice(100));
  m.s.stop();
});

test('espera o campo mostrar o bloco anterior antes de mandar o próximo', async () => {
  const m = make({ lag: 3 });
  await begin(m);
  const text = long(700);
  await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: text }] });
  assert.strictEqual(m.st.els[0].value, text);
  // entre um pedido 'text' e o seguinte houve leituras até o campo acompanhar
  const ops = m.calls.map(c => c[0]), first = ops.indexOf('text'), second = ops.indexOf('text', first + 1);
  assert.ok(ops.slice(first, second).filter(o => o === 'probeFocus').length >= 4, ops.join());
  m.s.stop();
});

test('texto que não aparece inteiro no campo: não encerra sozinho com fim e avisa o modelo para não digitar de novo', async () => {
  const m = make({ over: { text: (a, st) => { st.focus.value += a.text.slice(0, -2); return {}; } } }); // o programa perdeu letras
  await begin(m);
  const t0 = Date.now();
  const r = await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: 'Reunião amanhã' }], fim: 'Escrevi.' });
  assert.ok(!r.isError);
  assert.ok(!m.s.closed, 'não deu o pedido por terminado');
  assert.ok(!m.events.some(e => e.type === 'reply'), 'a frase final não apareceu');
  assert.ok(r.content.some(c => /não aparece inteiro em “Nome”.*não digite de novo/.test(c.text)));
  assert.ok(Date.now() - t0 >= 1000, 'esperou o campo antes de concluir');
  m.s.stop();
});

test('texto que confere: encerra com fim, como antes', async () => {
  const m = make();
  await begin(m);
  const r = await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: 'Reunião amanhã' }], fim: 'Escrevi.' });
  assert.match(r.content[0].text, /já mostrou a frase final/);
  assert.ok(m.events.some(e => e.type === 'reply' && e.text === 'Escrevi.'));
  m.s.stop();
});

test('campo que não diz o valor (documento): digita sem conferir e sem esperar pela leitura', async () => {
  const m = make();
  m.st.els[0].type = 'Document';
  await begin(m);
  const r = await m.s.runTool('agir', { passos: [{ acao: 'digitar', alvo: 1, texto: long(700) }], fim: 'Escrevi.' });
  assert.match(r.content[0].text, /já mostrou a frase final/);
  assert.ok(!m.calls.some(c => c[0] === 'probeFocus' && c[1]?.value));
  m.s.stop();
});

test('repetição sem IA cujo texto não confere vai para a IA, dizendo o que já foi feito', async () => {
  const m = make({ over: { text: (a, st) => { st.focus.value += a.text.slice(1); return {}; } } });
  await begin(m);
  const r = await m.s.replay({ passos: [{ acao: 'digitar', alvo: { nome: 'Nome', tipo: 'Edit', processo: 'app' }, texto: 'Ana' }] });
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.done, ['digitar Nome']);
  assert.match(r.error, /não aparece inteiro/);
  m.s.stop();
});

test('tempos: até a primeira ação, intervalo entre passos e erros devolvidos ao modelo', async () => {
  const m = make({ fast: false });
  await begin(m);
  await m.s.runTool('agir', { passos: [{ acao: 'clicar', alvo: 1 }, { acao: 'clicar', alvo: 2 }] });
  await m.s.runTool('agir', { passos: [{ acao: 'clicar', alvo: 'Não existe' }] });
  const row = m.s.time.end('ok');
  assert.ok(row.primeira_acao >= 0);
  assert.ok(row.intervalo_mediano >= 0 && row.intervalo_max >= row.intervalo_mediano);
  assert.strictEqual(row.passos, 3);
  assert.strictEqual(row.erros, 1);
  for (const v of Object.values(row)) assert.ok(typeof v !== 'string' || v.length < 40); // só números e rótulos curtos, nada do que foi digitado
  m.s.stop();
});
