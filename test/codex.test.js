// A sessão usando um “Codex” de mentira: a tradução do protocolo e, principalmente, que nada anda sem passar pelo gate.js.
const test = require('node:test');
const assert = require('node:assert');
const { Session, TOOLS } = require('../assistant/session');
const { Codex, ARGS, lockApps, appTool } = require('../assistant/codex');
const { Models } = require('../assistant/models');

const open = [];
test.afterEach(() => { for (const s of open.splice(0)) s.stop(); }); // sessão aberta segura o processo dos testes
const tick = (ms = 10) => new Promise(r => setTimeout(r, ms));
const model = (id, efforts, more) => ({ id, model: id, displayName: id.toUpperCase(), description: 'x', hidden: false, isDefault: false, defaultReasoningEffort: 'medium', supportedReasoningEfforts: efforts.map(e => ({ reasoningEffort: e, description: 'd' })), ...more });
// answers: o que o Codex de mentira responde a cada método (o padrão é responder na hora)
async function make(answers = {}, config = {}, cfg = {}) {
  const rows = [], models = new Models({ cfg, runs: { save: r => rows.push(r), list: () => [...rows].reverse(), clear: () => rows.splice(0) } });
  const sent = [], events = [], saved = [];
  const s = new Session({ engine: 'codex', models, workDir: 'C:\\trabalho', overlay: { hwnd: () => 99, passThrough() {}, owns: () => false, userAt: () => '' },
    cursor: { move: async () => {}, drag() {}, effect() {} }, emit: e => events.push(e), recipes: { list: [], find: () => null, save: (...a) => saved.push(a) } });
  open.push(s);
  s.run = {}; s.state = 'iniciando'; s.proc = { exitCode: 0 };
  s.desk = { close() {}, call: async (op) => (op === 'list' ? { hwnd: 7, process: 'app', title: 'Loja', els: ['A', 'B', 'C'].map(name => ({ name, type: 'Edit' })), complete: true } : { jpg: 'x', w: 1, h: 1, screens: 1 }) };
  let turns = 0;
  const reply = { 'account/read': () => ({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true }), 'config/read': () => ({ config }), 'thread/start': () => ({ thread: { id: 'T' }, model: 'm1', modelProvider: 'openai', reasoningEffort: null }),
    'model/list': () => ({ data: [model('m1', ['low', 'medium', 'high', 'ultra'], { isDefault: true }), model('m2', ['medium', 'high']), model('m3', ['low'], { hidden: true })], nextCursor: null }), 'turn/start': () => ({ turn: { id: 't' + (++turns) } }), ...answers };
  const link = s.link = new Codex({ system: 'S', tools: TOOLS, models, workDir: 'C:\\trabalho', env: process.env, emit: m => s.onMessage(m), send: (m) => {
    sent.push(m);
    if (m.method && m.id != null) queueMicrotask(() => { try { link.receive({ id: m.id, result: reply[m.method] ? reply[m.method](m.params) : {} }); if (m.method === 'turn/start') note('turn/started', { turn: { id: 't' + turns } }); } catch (e) { link.receive({ id: m.id, error: { message: e.message } }); } });
  } });
  const note = (method, more, turn = 't' + turns) => link.receive({ method, params: { threadId: 'T', turnId: turn, ...more } });
  const h = { s, link, sent, events, saved, rows, models, cfg, note, got: (id) => sent.find(m => m.id === id && !m.method)?.result, of: (method) => sent.filter(m => m.method === method),
    ask: (id, method, params) => link.receive({ id, method, params: { threadId: 'T', turnId: 't' + turns, ...params } }),
    tool: (id, tool, args) => h.ask(id, 'item/tool/call', { callId: 'c' + id, tool, arguments: args }),
    item: (item) => note('item/started', { item }), says: (text) => note('item/completed', { item: { type: 'agentMessage', id: 'a', text } }),
    end: (status = 'completed', error = null, turn = 't' + turns) => note('turn/completed', { turn: { id: turn, status, error } }, turn) };
  h.init = s.control({ subtype: 'initialize' }, 1000);
  return h;
}
const ready = async (...a) => { const h = await make(...a); await h.init; h.s.state = 'pronta'; return h; };
const drive = (tool, args, id = 'i1') => ({ type: 'mcpToolCall', id, server: 'codex_apps', tool, arguments: args, appContext: { connectorId: 'k', appName: 'Google Drive' } });
const approval = (tool_params, tool_title = 'x') => ({ serverName: 'codex_apps', mode: 'form', _meta: { codex_approval_kind: 'mcp_tool_call', connector_id: 'k', connector_name: 'Google Drive', tool_title, tool_params } });

test('abre a conversa sem terminal, sem os servidores MCP do usuário e com os conectores sempre perguntando', async () => {
  const h = await ready({}, { mcp_servers: { node_repl: {} }, apps: { _default: null, k: { enabled: true, default_tools_approval_mode: 'approve', tools: { send: { approval_mode: 'approve', enabled: null } } } } });
  for (const f of ['shell_tool', 'unified_exec', 'plugins', 'hooks', 'computer_use']) assert.ok(ARGS.includes(`features.${f}=false`));
  const p = h.of('thread/start')[0].params;
  assert.deepStrictEqual([p.environments, p.approvalPolicy, p.approvalsReviewer, p.sandbox, p.ephemeral], [[], 'untrusted', 'user', 'read-only', true]);
  assert.strictEqual(p.config['mcp_servers.node_repl.enabled'], false);
  assert.strictEqual(p.config.apps._default.default_tools_approval_mode, 'prompt');
  assert.deepStrictEqual(p.config.apps.k, { enabled: true, default_tools_approval_mode: 'prompt', approvals_reviewer: 'user', tools: { send: { approval_mode: 'prompt' } } });
  assert.deepStrictEqual(p.dynamicTools.map(t => t.name), [...TOOLS.map(t => t.name), 'Read', 'Write', 'Edit', 'PowerShell']);
  assert.deepStrictEqual(h.cfg.codexCatalog.models.map(m => m.id), ['m1', 'm2']); // os ocultos ficam de fora
});
test('sem conta conectada: explica o que fazer', async () => {
  const h = await make({ 'account/read': () => ({ account: null, requiresOpenaiAuth: true }) });
  await assert.rejects(h.init, /codex login/);
});
test('pedido, ferramenta do app, resposta e fim', async () => {
  const h = await ready();
  await h.s.say('preencha o nome');
  const input = h.of('turn/start')[0].params.input;
  assert.strictEqual(input[0].text, 'preencha o nome'); assert.match(input[1].text, /1 Edit "A"/);
  h.tool(50, 'ver_tela', {}); await tick();
  const r = h.got(50);
  assert.ok(r.success); assert.deepStrictEqual(r.contentItems[0], { type: 'inputImage', imageUrl: 'data:image/jpeg;base64,x' });
  h.says('Qual nome?'); h.end();
  assert.ok(h.events.some(e => e.type === 'reply' && e.text === 'Qual nome?'));
  assert.deepStrictEqual([h.s.state, h.s.asked, h.s.sent], ['pronta', true, 0]);
});
test('PowerShell só roda depois da confirmação; recusado, não roda', async () => {
  const h = await ready(), ran = [];
  h.link.files.run = async (name, input) => { ran.push(input.command); return 'ok'; };
  await h.s.say('apague'); h.tool(50, 'PowerShell', { command: 'Remove-Item a' }); await tick(60);
  assert.deepStrictEqual([ran, h.s.card.items[0].detail, h.s.card.items[0].always], [[], 'Remove-Item a', '']);
  h.s.answer(h.s.card.id, 'nao'); await tick();
  assert.deepStrictEqual([ran, h.got(50).success], [[], false]);
  h.tool(51, 'PowerShell', { command: 'New-Item b' }); await tick(60);
  h.s.answer(h.s.card.id, 'uma'); await tick();
  assert.deepStrictEqual([ran, h.got(51)], [['New-Item b'], { success: true, contentItems: [{ type: 'inputText', text: 'ok' }] }]);
  h.s.rec = h.s.rec && { ...h.s.rec, steps: [{}] }; h.end();
  assert.strictEqual(h.saved.length, 0); // o que passou por fora da tela não vira receita
});
test('conector: leitura passa, alteração confirma, envio é risco', async () => {
  const h = await ready();
  await h.s.say('veja');
  h.item(drive('google_drive.search', { q: 1 })); h.ask(60, 'mcpServer/elicitation/request', approval({ q: 1 })); await tick(60);
  assert.strictEqual(h.got(60).action, 'accept');
  h.item(drive('google_drive.create_file', { n: 1 }, 'i2')); h.ask(61, 'mcpServer/elicitation/request', approval({ n: 1 })); await tick(60);
  assert.deepStrictEqual([h.got(61), h.s.card.items[0].title, !!h.s.card.items[0].always], [undefined, 'Usar “create_file” em Google Drive', true]);
  h.s.answer(h.s.card.id, 'uma'); await tick();
  assert.strictEqual(h.got(61).action, 'accept');
  h.item(drive('google_drive.share_file', { s: 1 }, 'i3')); h.ask(62, 'mcpServer/elicitation/request', approval({ s: 1 })); await tick(60);
  assert.strictEqual(h.s.card.items[0].always, '');
  h.s.answer(h.s.card.id, 'nao'); await tick();
  assert.strictEqual(h.got(62).action, 'decline');
});
test('confirmação que não bate com nenhuma ferramenta anunciada é risco, mesmo com nome de leitura; outros pedidos são recusados', async () => {
  const h = await ready();
  await h.s.say('veja');
  h.item(drive('google_drive.search', { q: 1 })); h.item(drive('google_drive.delete_file', { q: 1 }, 'i2'));
  h.ask(60, 'mcpServer/elicitation/request', approval({ q: 1 }, 'search')); h.ask(61, 'mcpServer/elicitation/request', approval({ q: 9 }, 'search')); await tick(60);
  const mine = h.s.card.items.filter(i => i.title.includes('Google Drive: search'));
  assert.deepStrictEqual([mine.length, mine.every(i => i.always === ''), h.got(60), h.got(61)], [2, true, undefined, undefined]);
  h.ask(62, 'mcpServer/elicitation/request', { ...approval({}), serverName: 'outro' }); h.ask(63, 'item/commandExecution/requestApproval', { command: 'dir' }); h.ask(64, 'item/permissions/requestApproval', {}); await tick();
  assert.deepStrictEqual([h.got(62).action, h.got(63).decision, h.sent.find(m => m.id === 64).error.message], ['decline', 'decline', 'não suportado']);
});
test('permissões da tarefa: o conector é reconhecido pelo nome que o modelo vê; o desconhecido fica para a hora', async () => {
  const h = await ready({ 'mcpServerStatus/list': () => ({ data: [{ name: 'codex_apps', tools: { a: { name: 'google_drive.create_file', _meta: { connector_name: 'Google Drive' } } } }] }) });
  await tick(); await h.s.say('crie');
  h.tool(50, 'pedir_permissoes', { itens: [{ ferramenta: 'mcp__codex_apps__google_drive_create_file', descricao: 'Criar' }, { ferramenta: 'mcp__codex_apps__outro_criar', descricao: 'Outro' }] }); await tick(60);
  assert.deepStrictEqual([h.s.card.items.map(i => i.title), h.s.card.later], [['Usar “create_file” em Google Drive'], ['Outro']]);
  h.s.answer(h.s.card.id, 'uma'); await tick();
  h.item(drive('google_drive.create_file', { n: 1 })); h.ask(60, 'mcpServer/elicitation/request', approval({ n: 1 })); await tick(60);
  assert.strictEqual(h.got(60).action, 'accept');
});
test('interromper: para a ferramenta, espera o Codex confirmar e barra as atrasadas', async () => {
  const h = await ready();
  await h.s.say('espere'); h.tool(50, 'esperar', { segundos: 10 }); await tick();
  h.s.interrupt(); await tick();
  assert.deepStrictEqual([h.got(50).success, h.of('turn/interrupt')[0].params, h.s.interrupting], [false, { threadId: 'T', turnId: 't1' }, 1]);
  h.end('interrupted'); await tick();
  assert.deepStrictEqual([h.s.interrupting, h.s.state, h.events.some(e => e.type === 'failed')], [0, 'pronta', false]);
  h.tool(51, 'ver_tela', {}); await tick();
  assert.strictEqual(h.got(51).success, false); // de um turno que já acabou
});
test('pedido novo no meio do outro: o segundo só começa quando o primeiro termina', async () => {
  const h = await ready();
  await h.s.say('um'); await h.s.say('dois'); await tick();
  assert.deepStrictEqual([h.of('turn/start').length, h.of('turn/interrupt').length], [1, 1]);
  h.end('interrupted'); await tick();
  assert.deepStrictEqual([h.of('turn/start').length, h.of('turn/start')[1].params.input[0].text, h.s.state], [2, 'dois', 'trabalhando']);
  h.end(); assert.strictEqual(h.s.state, 'pronta');
});
test('interromper o que ainda está na fila cancela tudo', async () => {
  const h = await ready();
  await h.s.say('um'); await h.s.say('dois'); await tick(); h.s.interrupt(); await tick();
  h.end('interrupted'); await tick();
  assert.deepStrictEqual([h.of('turn/start').length, h.s.state, h.s.sent, h.s.interrupting], [1, 'pronta', 0, 0]);
});
test('turno que acabou junto com a interrupção não derruba a sessão', async () => {
  const h = await ready({ 'turn/interrupt': () => { throw new Error('no active turn'); } });
  await h.s.say('um'); h.s.interrupt(); await tick(); h.end(); await tick();
  assert.deepStrictEqual([h.s.state, h.s.interrupting], ['pronta', 0]);
});
test('erros chegam explicados, e a sessão continua', async () => {
  const h = await ready();
  await h.s.say('um'); h.end('failed', { message: 'limit', codexErrorInfo: 'usageLimitExceeded' });
  assert.match(h.events.find(e => e.kind === 'erro').text, /limite de uso do Codex/);
  assert.strictEqual(h.s.state, 'pronta');
});
test('nome do conector e configuração vazia', () => {
  assert.strictEqual(appTool(drive('google_drive.recent_documents', {})), 'mcp__codex_Google_Drive__recent_documents');
  assert.strictEqual(appTool({ server: 'codex_apps', tool: 'x', appContext: { appName: 'a__get_b' } }), 'mcp__codex_a_get_b__x');
  assert.deepStrictEqual(lockApps(null), { _default: { default_tools_approval_mode: 'prompt', approvals_reviewer: 'user' } });
});

// ------------------------------------------------------------ modelo e esforço
const used = (h, i = -1) => { const p = h.of('turn/start').at(i).params; return [p.model, p.effort]; };
const echo = (h, model, effort) => h.link.receive({ method: 'thread/settings/updated', params: { threadId: 'T', threadSettings: { model, effort } } });

test('sem escolha: vai o padrão do Codex com esforço baixo, e a conversa abre sem modelo para saber qual é o padrão', async () => {
  const h = await ready();
  await h.s.say('um'); h.end();
  assert.ok(!('model' in h.of('thread/start')[0].params));
  assert.deepStrictEqual(used(h), ['m1', 'low']);
  assert.deepStrictEqual([h.rows[0].modelo_solicitado, h.rows[0].esforco_solicitado, h.rows[0].origem_modelo, h.rows[0].status, h.rows[0].provedor], ['m1', 'low', 'padrao', 'ok', 'openai']);
});
test('a troca vale no próximo pedido da mesma sessão, não no que está em andamento; restaurar volta ao padrão', async () => {
  const h = await ready();
  await h.s.say('um');
  assert.match(h.models.choose({ model: 'm2', effort: 'high' }).text, /próximo pedido; o que está em andamento/);
  assert.deepStrictEqual([h.of('turn/start').length, used(h)], [1, ['m1', 'low']]);
  assert.match(h.models.describe('codex'), /Solicitado: modelo M1.*No próximo pedido: modelo M2, esforço alto/);
  h.end(); await h.s.say('dois'); h.end();
  assert.deepStrictEqual([used(h), h.rows[0].modelo_solicitado, h.rows[1].modelo_solicitado, h.rows[1].origem_modelo], [['m2', 'high'], 'm1', 'm2', 'escolha']);
  h.models.reset(); await h.s.say('três');
  assert.deepStrictEqual([used(h), h.of('thread/start').length], [['m1', 'low'], 1]);
});
test('o eco da sessão não vale como confirmação', async () => {
  const h = await ready();
  h.models.choose({ model: 'm2', effort: 'high' });
  await h.s.say('um'); echo(h, 'm2', 'high'); h.says('feito'); h.end();
  const [r] = h.rows;
  assert.deepStrictEqual([r.modelo_sessao, r.esforco_sessao, r.modelo_efetivo, r.esforco_efetivo, r.fonte, r.fallback], ['m2', 'high', null, null, null, false]);
  assert.match(h.models.describe('codex'), /Confirmado pela sessão no último pedido: modelo não informado, esforço não informado\./);
});
test('fallback: o modelo de model/rerouted é o confirmado, com aviso; o esforço continua não informado', async () => {
  const h = await ready();
  await h.s.say('um');
  h.note('model/rerouted', { fromModel: 'm1', toModel: 'm2', reason: 'highRiskCyberActivity' }, 'outro'); // de outro turno: não conta
  assert.ok(!h.models.current.fallback);
  h.note('model/rerouted', { fromModel: 'm1', toModel: 'm2', reason: 'highRiskCyberActivity' });
  assert.match(h.events.find(e => e.kind === 'aviso').text, /trocou o modelo neste pedido: de M1 para M2/);
  h.end();
  const [r] = h.rows;
  assert.deepStrictEqual([r.modelo_solicitado, r.modelo_efetivo, r.esforco_efetivo, r.fonte, r.fallback], ['m1', 'm2', null, 'model/rerouted', true]);
  assert.match(h.models.describe('codex'), /modelo M2 \(o Codex trocou; o solicitado era M1\), esforço não informado/);
  assert.ok(h.models.view('codex').swapped);
  h.models.choose({ model: 'm2' }); assert.ok(!h.models.view('codex').swapped); // a troca foi do pedido anterior
  h.models.reset(); await h.s.say('dois'); h.end();
  assert.deepStrictEqual([h.rows[1].modelo_efetivo, h.rows[1].fallback], [null, false]); // vale só para aquele pedido
});
test('escolha que deixou de valer: usa o padrão, avisa uma vez e guarda a preferência', async () => {
  const h = await ready({}, {}, { codexModel: 'velho', codexEffort: 'max' });
  await h.s.say('um'); h.end(); await h.s.say('dois'); h.end();
  assert.deepStrictEqual([used(h, 0), used(h, 1), h.cfg.codexModel, h.cfg.codexEffort], [['m1', 'low'], ['m1', 'low'], 'velho', 'max']);
  const told = h.events.filter(e => e.kind === 'aviso').map(e => e.text);
  assert.strictEqual(told.length, 2);
  assert.match(told[0], /velho não está mais disponível.*M1/); assert.match(told[1], /M1 não aceita o esforço máximo/);
  assert.deepStrictEqual([h.rows[0].modelo_solicitado, h.rows[0].origem_modelo, h.rows[0].origem_esforco], ['velho', 'substituido', 'substituido']);
});
test('sem a lista e sem metadados: a sessão funciona e nada é inventado', async () => {
  const h = await ready({ 'model/list': () => { throw new Error('fora do ar'); }, 'thread/start': () => ({ thread: { id: 'T' } }) });
  await h.s.say('qual modelo e esforço estou usando?');
  assert.match(h.events.findLast(e => e.type === 'reply').text, /modelo não informado.*Confirmado: não informado/);
  await h.s.say('um'); h.end();
  assert.deepStrictEqual([used(h), h.rows[0].modelo_solicitado, h.rows[0].modelo_efetivo, h.rows[0].status], [[undefined, 'low'], null, null, 'ok']);
});
test('modelo ou esforço recusado pelo Codex: erro explicado e só o código no registro', async () => {
  const h = await ready();
  await h.s.say('um'); h.end('failed', { message: 'segredo do pedido', codexErrorInfo: 'modelNotFound' });
  await h.s.say('dois'); h.end('failed', { message: "Invalid value: 'x'. Supported values are: 'none', 'low', 'high'.", codexErrorInfo: 'other' });
  const errors = h.events.filter(e => e.kind === 'erro').map(e => e.text);
  assert.match(errors[0], /não está disponível na sua conta/); assert.match(errors[1], /não aceitou o esforço/);
  assert.deepStrictEqual(h.rows.map(r => [r.status, r.erro]), [['erro', 'modelNotFound'], ['erro', 'other']]);
  assert.ok(!JSON.stringify(h.rows).includes('segredo'));
});
test('interrompido e encerrado no meio também são registrados, uma vez cada', async () => {
  const h = await ready();
  await h.s.say('um'); h.s.interrupt(); await tick(); h.end('interrupted'); await tick();
  await h.s.say('dois'); h.s.stop(); await tick();
  assert.deepStrictEqual(h.rows.map(r => r.status), ['interrompido', 'encerrado']);
});
test('pergunta por voz no meio da tarefa: o app responde sozinho e a tarefa continua', async () => {
  const h = await ready();
  await h.s.say('um');
  const before = h.sent.length;
  h.s.heardAll('Qual modelo e esforço estou usando?', Date.now()); await tick();
  assert.match(h.events.findLast(e => e.type === 'reply').text, /^Codex\. Solicitado: modelo M1 \(padrão do Codex\), esforço baixo/);
  assert.deepStrictEqual([h.sent.length, h.s.state], [before, 'trabalhando']); // nada foi enviado ao Codex
});
