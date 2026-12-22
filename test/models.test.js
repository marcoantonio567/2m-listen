// Modelo e esforço: o que se pode escolher, o que fica guardado, os pedidos por voz e o registro. O envio ao Codex está em codex.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Models, parse, toCatalog } = require('../assistant/models');
const { Runs } = require('../assistant/runs');
const { Session } = require('../assistant/session');

const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const entry = (model, displayName, efforts, more) => ({ model, displayName, description: 'Fast and affordable model for easier tasks.', hidden: false, isDefault: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: efforts.map(e => ({ reasoningEffort: e, description: 'Fast responses with lighter reasoning' })), ...more });
const LIST = [entry('gpt-6.3-astra', 'GPT-6.3-Astra', ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'], { isDefault: true }), entry('gpt-6.2-sol', 'GPT-6.2-Sol', ['low', 'medium', 'high']), entry('gpt-6-sol', 'GPT-6-Sol', ['medium', 'high'], { upgradeInfo: { retirementAt: 1798000000 } }), entry('gpt-x', 'Oculto', ['low'], { hidden: true })];
const make = (cfg = {}, more = {}) => { const m = new Models({ cfg, ...more }); m.setCatalog(LIST); return m; };
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), '2ml-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('escolha: guarda modelo e esforço, recusa o indisponível e o incompatível sem mudar nada', () => {
  let saves = 0;
  const cfg = {}, m = make(cfg, { save: () => saves++ });
  assert.ok(m.choose({ model: 'gpt-6.2-sol', effort: 'high' }).ok);
  assert.deepStrictEqual([cfg.codexModel, cfg.codexEffort, saves], ['gpt-6.2-sol', 'high', 2]); // a lista e a escolha
  for (const [bad, why] of [[{ model: 'gpt-9' }, /não está disponível/], [{ model: 'gpt-x' }, /não está disponível/], [{ effort: 'max' }, /não aceita o esforço máximo. Compatíveis: baixo, médio, alto/], [{ effort: 'ultra' }, /delega/], [{ effort: 5 }, /inválida/]]) {
    const r = m.choose(bad);
    assert.ok(!r.ok); assert.match(r.text, why);
  }
  assert.deepStrictEqual([cfg.codexModel, cfg.codexEffort], ['gpt-6.2-sol', 'high']);
});
test('trocar para um modelo que não aceita o esforço escolhido volta o esforço ao padrão e avisa', () => {
  const m = make({ codexEffort: 'max' }), r = m.choose({ model: 'gpt-6-sol' });
  assert.match(r.text, /esforço máximo não serve para este modelo/);
  assert.deepStrictEqual([m.next().model, m.next().effort], ['gpt-6-sol', 'medium']); // também não aceita “baixo”: vale o padrão do modelo
});
test('persistência: outra abertura do app lê a mesma escolha; se não gravar, o usuário fica sabendo', (t) => {
  const file = path.join(temp(t), 'cfg.json'), cfg = {};
  make(cfg, { save: () => fs.writeFileSync(file, JSON.stringify(cfg)) }).choose({ model: 'gpt-6.2-sol', effort: 'medium' });
  const again = new Models({ cfg: JSON.parse(fs.readFileSync(file, 'utf8')) });
  assert.deepStrictEqual([again.next().model, again.next().effort, again.next().origin], ['gpt-6.2-sol', 'medium', { model: 'escolha', effort: 'escolha' }]);
  again.reset();
  assert.deepStrictEqual([again.cfg.codexModel, again.cfg.codexEffort, again.next().model, again.next().effort], ['', '', 'gpt-6.3-astra', 'low']);
  assert.match(make({}, { save: () => { throw new Error('disco'); } }).choose({ effort: 'high' }).text, /Não consegui salvar \(disco\)/);
});
test('preferências estragadas não derrubam o app', () => {
  const m = new Models({ cfg: { codexModel: 5, codexEffort: null, codexCatalog: { models: [{}] } } });
  assert.deepStrictEqual([m.catalog, m.next().model, m.next().effort], [null, '', 'low']);
  assert.match(m.run({ type: 'list', models: true }, 'codex').text, /Ainda não tenho a lista/);
  assert.ok(m.view('codex').profiles.every(p => !p.ok));
});
test('painel: perfis pelo esforço, sem “ultra”, com a data de saída e as descrições em português', () => {
  const m = make(); m.choose({ effort: 'medium' });
  const v = m.view('codex');
  assert.deepStrictEqual(v.profiles.map(p => [p.id, p.on, p.ok]), [['rapido', false, true], ['equilibrado', true, true], ['aprofundado', false, true]]);
  assert.deepStrictEqual(v.efforts.map(e => e.id), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.ok(v.ultra); assert.strictEqual(v.models[2].retires, 1798000000000);
  assert.match(v.models[0].description, /^Rápido e econômico/);
  assert.match(v.when, /próxima sessão/);
});
test('o padrão mostrado é aquele a que “Restaurar padrão” volta, também no modo rápido', () => {
  const m = new Models({ cfg: { fast: true, codexModel: 'gpt-6.2-sol' } });
  m.setCatalog([...LIST, entry('gpt-6.1-terra', 'GPT-6.1 Terra', ['low', 'medium'])]);
  assert.strictEqual(m.report('codex').standard, 'modelo GPT-6.1 Terra (modo rápido; o do Codex é GPT-6.3-Astra), esforço baixo');
  m.reset(); assert.strictEqual(m.next().model, 'gpt-6.1-terra');
  m.setFast(false); assert.strictEqual(m.report('codex').standard, 'modelo GPT-6.3-Astra, esforço baixo');
  assert.strictEqual(m.next().model, 'gpt-6.3-astra');
});
test('o que é pedido sobre o modelo e o que é tarefa', () => {
  const { models } = toCatalog(LIST), of = (t) => parse(t, models);
  for (const t of ['Qual modelo e esforço estou usando?', 'Codex, que modelo você está usando agora?', 'qual o esforço de raciocínio', 'modelo atual']) assert.strictEqual(of(t)?.type, 'status', t);
  for (const t of ['Quais modelos estão disponíveis?', 'liste os modelos e esforços compatíveis', 'quais esforços eu posso usar']) assert.strictEqual(of(t)?.type, 'list', t);
  for (const t of ['quais modelos do Codex estão disponíveis?', 'quais esforços são compatíveis com o modelo atual']) assert.strictEqual(of(t)?.type, 'list', t);
  for (const t of ['quais esforços o GPT 6.2 Sol aceita?', 'quais esforços são compatíveis com o GPT seis ponto dois Sol']) assert.deepStrictEqual(of(t)?.ids, ['gpt-6.2-sol'], t);
  assert.strictEqual(of('quais esforços o GPT 9 aceita').type, 'missing');
  for (const t of ['que modelo é esse que você está usando', 'qual IA estou usando']) assert.strictEqual(of(t)?.type, 'status', t);
  for (const t of ['explique os perfis de raciocínio', 'qual a diferença entre os perfis rápido e equilibrado', 'quais são os perfis do Codex']) assert.strictEqual(of(t)?.type, 'profiles', t);
  for (const t of ['quando a troca de modelo entra em vigor?', 'quando vale a troca do modelo e do esforço']) assert.strictEqual(of(t)?.type, 'when', t);
  for (const t of ['explique os perfis', 'explique o perfil do cliente', 'quais são os perfis do Instagram', 'quando a mudança entra em vigor', 'quais níveis o tanque tem', 'quais esforços a viga aceita', 'explique o perfil do Codex no GitHub']) assert.strictEqual(of(t), null, t);
  for (const t of ['use o modelo GPT-6.2 Sol', 'mude para o gpt seis ponto dois sol']) assert.deepStrictEqual(of(t).ids, ['gpt-6.2-sol'], t);
  assert.deepStrictEqual(of('use o modelo Astra com esforço alto'), { type: 'model', ids: ['gpt-6.3-astra'], effort: 'high' });
  assert.strictEqual(of('use o modelo sol').ids.length, 2);
  assert.strictEqual(of('use o GPT 9').type, 'missing');
  for (const [t, e] of [['mude o esforço para muito alto', 'xhigh'], ['use o perfil rápido', 'low'], ['perfil equilibrado', 'medium'], ['use o perfil de raciocínio aprofundado', 'high']]) assert.strictEqual(of(t)?.effort, e, t);
  assert.deepStrictEqual(of('restaure o modelo e o esforço padrão'), { type: 'reset', model: true, effort: true });
  assert.deepStrictEqual(of('volte para o modelo padrão'), { type: 'reset', model: true, effort: false });
  for (const t of ['use o modelo de contrato que está na pasta', 'qual o modelo desta impressora', 'qual é o modelo', 'liste os modelos', 'mude o modelo do documento para carta', 'restaurar o padrão', 'escreva qual modelo estou usando', 'pesquise GPT 6.3 Astra no Google', 'aumente o volume para o máximo', 'abra o ChatGPT']) assert.strictEqual(of(t), null, t);
});

// ------------------------------------------------------------ numa sessão (aqui, a do Claude)
function session(t, models) {
  const events = [], sent = [];
  const s = new Session({ engine: 'claude', model: 'sonnet', models, overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' }, cursor: {}, emit: e => events.push(e), waits: { done: 10, dictate: 10, more: 60 } });
  s.run = {}; s.state = 'pronta'; s.proc = { exitCode: 0, stdin: { write: l => sent.push(JSON.parse(l)) } };
  s.desk = { close() {}, call: async () => ({ hwnd: 7, els: [1, 2, 3].map(n => ({ name: 'c' + n, type: 'Button' })), complete: true }) };
  t.after(() => s.stop());
  return { s, sent, reply: () => events.findLast(e => e.type === 'reply')?.text, ask: () => events.findLast(e => e.type === 'ask')?.ask };
}
test('por voz: consulta, escolha com dúvida, janelinha e restaurar, sem nada ir para a IA', async (t) => {
  const m = make(), h = session(t, m);
  h.s.onSpeech({ ev: 'final', text: 'Quais modelos estão disponíveis?', confidence: 'High' }); await tick(40);
  assert.match(h.reply(), /GPT-6\.3-Astra, GPT-6\.2-Sol, GPT-6-Sol/);
  h.s.onSpeech({ ev: 'final', text: 'Use o modelo sol com esforço alto', confidence: 'High' }); await tick(40);
  assert.deepStrictEqual(h.ask().options, ['GPT-6.2-Sol', 'GPT-6-Sol']);
  h.s.onSpeech({ ev: 'final', text: 'a segunda', confidence: 'High' }); await tick(80);
  assert.deepStrictEqual([h.ask(), m.cfg.codexModel, m.cfg.codexEffort], [null, 'gpt-6-sol', 'high']);
  h.s.onSpeech({ ev: 'final', text: 'restaure o modelo e o esforço padrão', confidence: 'High' }); await tick(40);
  assert.deepStrictEqual([m.cfg.codexModel, m.cfg.codexEffort, h.sent.length, h.s.state], ['', '', 0, 'pronta']);
});
test('com uma confirmação na tela, a consulta responde e a troca não passa', async (t) => {
  const m = make(), h = session(t, m);
  h.s.approve({ title: 'x' }); 
  h.s.heardAll('qual modelo estou usando', 0); assert.match(h.reply(), /^Claude\./);
  h.s.heardAll('use o esforço alto', 0); assert.strictEqual(m.cfg.codexEffort, '');
  assert.strictEqual(h.s.approvals.length, 1);
});
test('no Claude, o modelo confirmado é o que vem na resposta; avisos do CLI não contam', async (t) => {
  const rows = [], m = make({ model: 'sonnet' }, { runs: { save: r => rows.push(r), list: () => [] } }), h = session(t, m);
  await h.s.say('um');
  h.s.onMessage({ type: 'assistant', message: { model: 'claude-sonnet-5-6', content: [] } });
  h.s.onMessage({ type: 'assistant', message: { model: '<synthetic>', content: [] } });
  h.s.onMessage({ type: 'result', is_error: false });
  await h.s.say('dois'); h.s.onMessage({ type: 'result', is_error: true, result: 'falhou' });
  assert.deepStrictEqual(rows.map(r => [r.provedor, r.modelo_solicitado, r.modelo_efetivo, r.esforco_efetivo, r.fonte, r.status]), [['anthropic', 'sonnet', 'claude-sonnet-5-6', null, 'assistant.message.model', 'ok'], ['anthropic', 'sonnet', null, null, null, 'erro']]);
});

test('por voz: esforços de um modelo, trade-offs dos perfis e quando a troca vale', () => {
  const m = make();
  const ask = (t, engine = 'codex') => m.run(m.command(t), engine).text;
  assert.strictEqual(ask('quais esforços o GPT 6.2 Sol aceita'), 'Esforços de GPT-6.2-Sol: baixo, médio, alto.');
  assert.match(ask('explique os perfis de raciocínio'), /só mudam o esforço.*Rápido \(esforço baixo\).*Equilibrado \(esforço médio\).*aprofundado \(esforço alto\).*demora mais e gasta mais tokens/);
  assert.doesNotMatch(ask('explique os perfis de raciocínio'), /não aceita/);
  m.choose({ model: 'gpt-6-sol' });
  assert.match(ask('explique os perfis de raciocínio'), /GPT-6-Sol não aceita este esforço\. Equilibrado/);
  const when = 'quando a troca de modelo entra em vigor';
  assert.match(ask(when), /próxima sessão com o Codex/);
  m.open({ standard: 'gpt-6.3-astra', provider: 'openai' }); assert.match(ask(when), /próximo pedido, sem reiniciar/);
  m.begin({ engine: 'codex', asked: {}, origin: {} }); assert.match(ask(when), /o que está em andamento termina como começou/);
  assert.match(ask(when, 'claude'), /^No Claude, a troca de modelo vale na próxima sessão/);
  assert.strictEqual(m.cfg.codexEffort, '');
});

// ------------------------------------------------------------ registro
test('registro: só os campos previstos, ID aleatório, roda quando cresce e dá para limpar', (t) => {
  const file = path.join(temp(t), 'r.jsonl'), runs = new Runs(file), m = make({}, { runs });
  const go = (model) => m.end(m.begin({ engine: 'codex', provider: 'openai', asked: { model, effort: 'low' }, origin: { model: 'escolha', effort: 'padrao' } }), 'ok');
  go('gpt-6.2-sol'); go('fulano@exemplo.com pediu isto');
  const [b, a] = runs.list();
  assert.deepStrictEqual(Object.keys(a), ['em', 'id', 'ia', 'provedor', 'modelo_solicitado', 'esforco_solicitado', 'origem_modelo', 'origem_esforco', 'modelo_sessao', 'esforco_sessao', 'modelo_efetivo', 'esforco_efetivo', 'fonte', 'fallback', 'duracao_ms', 'status', 'erro']);
  assert.match(a.id, /^[0-9a-f-]{36}$/); assert.notStrictEqual(a.id, b.id);
  assert.strictEqual(b.modelo_solicitado, 'outro');
  fs.appendFileSync(file, 'linha cortada\n'); assert.strictEqual(runs.list().length, 2);
  for (let i = 0; i < 900; i++) go('gpt-6.2-sol');
  assert.ok(fs.statSync(file).size < 257 * 1024); assert.ok(runs.list().length < 900);
  m.clearRuns();
  assert.deepStrictEqual([fs.existsSync(file), runs.list(), m.report('codex').none], [false, [], true]);
});
