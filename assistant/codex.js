// O Codex no lugar do Claude Code. O session.js fala um protocolo só, o do Claude Code; aqui ele é traduzido para o do “codex app-server”.
// Segurança: o terminal e a edição de arquivos do próprio Codex ficam desligados, porque liberam sozinhos o que consideram leitura.
// No lugar deles vão as ferramentas de files.js, e tudo (inclusive cada conector) passa pelo gate.js, como no Claude.
const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { createInterface } = require('readline');
const { Files, TOOLS: FILES } = require('./files');
const { Models } = require('./models');
const { reason } = require('./pt');

// o que vem do uso normal do Codex e aqui não pode agir por fora do app
const OFF = ['shell_tool', 'unified_exec', 'shell_snapshot', 'plugins', 'hooks', 'multi_agent', 'goals', 'memories', 'browser_use', 'computer_use', 'in_app_browser', 'image_generation', 'view_image', 'sleep_tool', 'tool_suggest'];
const ARGS = ['app-server', ...OFF.flatMap(f => ['-c', `features.${f}=false`]), '-c', 'notify=[]', '-c', 'project_doc_max_bytes=0'];
const LOCAL = new Set(FILES.map(t => t.name));
const START_MS = 40000;
const LIST_MS = 8000; // sem a lista de modelos a sessão funciona; não vale esperar muito

// Conectores: tudo pergunta ao app, mesmo que a configuração do usuário para o Codex libere algum.
function lockApps(apps) {
  const ask = { default_tools_approval_mode: 'prompt', approvals_reviewer: 'user' }, out = { _default: { ...apps?._default, ...ask } };
  for (const [id, a] of Object.entries(apps || {})) {
    if (id === '_default' || !a || typeof a !== 'object') continue;
    out[id] = { ...a, ...ask };
    if (a.tools) out[id].tools = Object.fromEntries(Object.entries(a.tools).map(([k, t]) => [k, { ...t, approval_mode: 'prompt' }]));
  }
  return clean(out);
}
// a leitura da configuração traz null no que não foi definido, e null não é aceito de volta
const clean = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => [k, clean(x)])) : v);

// nome no formato dos conectores do Claude (mcp__quem__ferramenta), para o gate.js reconhecer a ação
function appTool(item) {
  const app = String(item.appContext?.appName || item.server).replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '');
  return `mcp__codex_${app}__${item.tool.slice(item.tool.indexOf('.') + 1)}`;
}

// O modelo vê “mcp__codex_apps__google_drive_create_file”; a confirmação diz “google_drive.create_file”. Daqui sai um nome só.
const seenAs = (name) => String(name).replace(/^mcp__codex_apps__/, '').replace(/[^a-z0-9]+/gi, '_').toLowerCase();
function toolNames(servers) {
  const names = new Map();
  for (const t of Object.values(servers.find(s => s.name === 'codex_apps')?.tools || {})) {
    const k = seenAs(t.name);
    names.set(k, names.has(k) ? '' : appTool({ server: 'codex_apps', tool: t.name, appContext: { appName: t._meta?.connector_name } })); // dois com o mesmo nome: nenhum vale
  }
  return names;
}

// só o código do erro: a mensagem pode citar o pedido
function errorKind(error) {
  const info = error?.codexErrorInfo;
  return typeof info === 'string' ? info : info && typeof info === 'object' ? Object.keys(info)[0] || '' : '';
}
function explain(error) {
  const kind = errorKind(error);
  if (/Supported values are:.*'(low|medium|high)'|reasoning[._ ]effort/i.test(error?.message || '')) return 'O Codex não aceitou o esforço de raciocínio escolhido para este modelo. Escolha outro nas configurações ou diga “use o esforço padrão”.';
  return {
    usageLimitExceeded: 'O limite de uso do Codex na sua conta acabou. Espere ele renovar ou use o Claude.',
    rateLimitExceeded: 'O Codex recebeu pedidos demais em pouco tempo. Espere um pouco e tente de novo.',
    serverOverloaded: 'O Codex está sobrecarregado agora. Tente de novo daqui a pouco.',
    unauthorized: 'O Codex não está conectado à sua conta. Abra um terminal, rode “codex login” e inicie a sessão de novo.',
    modelNotFound: 'Esse modelo do Codex não está disponível na sua conta. Escolha outro nas configurações ou diga “use o modelo padrão”.',
    contextWindowExceeded: 'A conversa ficou longa demais. Encerre a sessão e comece outra.',
  }[kind] || 'O Codex não conseguiu concluir: ' + reason(error?.message);
}

// d: { send(mensagem para o Codex), emit(mensagem no formato do Claude Code), system, tools, models (models.js), workDir, env }
class Codex {
  constructor(d) {
    this.d = d;
    this.models = d.models || new Models();
    this.settings = {};       // modelo e esforço que o Codex anotou para a conversa: um eco do pedido, não o que respondeu
    this.n = 0;
    this.calls = new Map();   // pedidos nossos esperando resposta do Codex
    this.waits = new Map();   // pedidos feitos ao session.js: id → o que fazer com a resposta
    this.items = new Map();   // conectores em uso: a confirmação do Codex não diz o nome da ferramenta
    this.names = new Map();   // conectores: nome que o modelo vê → nome para o gate.js
    this.queue = [];          // pedidos do usuário esperando o turno anterior acabar
    this.turn = null;         // turno em andamento: { id, abort, ended }
    this.files = new Files({ cwd: d.workDir, env: d.env });
  }

  // ------------------------------------------------------------ session.js → Codex
  write(m) {
    if (m.type === 'user') { this.queue.push(m.message.content); return this.next(); }
    if (m.type === 'control_response') {
      const r = m.response, fn = this.waits.get(r.request_id);
      this.waits.delete(r.request_id);
      return fn && fn(r.subtype === 'success' ? r.response : null);
    }
    if (m.type !== 'control_request') return;
    const run = { initialize: () => this.start(), interrupt: () => this.interrupt() }[m.request.subtype];
    const answer = (response) => this.d.emit({ type: 'control_response', response: { request_id: m.request_id, ...response } });
    Promise.resolve().then(run || (() => { throw new Error('não suportado'); })).then(() => answer({ subtype: 'success', response: {} }), e => answer({ subtype: 'error', error: e.message }));
  }
  call(method, params = {}, ms = START_MS) {
    const id = ++this.n;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.calls.delete(id); reject(new Error('O Codex não respondeu.')); }, ms);
      const done = (fn) => (v) => { clearTimeout(timer); fn(v); };
      this.calls.set(id, { resolve: done(resolve), reject: done(reject) });
      this.d.send({ id, method, params });
    });
  }

  async hello() {
    await this.call('initialize', { clientInfo: { name: 'desktop_assistant', title: null, version: '1.0.0' }, capabilities: { experimentalApi: true, requestAttestation: false } });
    this.d.send({ method: 'initialized' });
    const [account, { config }] = await Promise.all([this.call('account/read'), this.call('config/read', { includeLayers: false })]);
    if (!account.account && account.requiresOpenaiAuth) throw new Error(explain({ codexErrorInfo: 'unauthorized' }));
    return config;
  }
  async listModels() {
    const all = [];
    for (let cursor = null, page = 0; page < 20; page++) {
      const r = await this.call('model/list', cursor ? { cursor } : {}, LIST_MS);
      all.push(...r.data);
      if (!(cursor = r.nextCursor)) break;
    }
    return all;
  }
  async start() {
    const config = await this.hello(), listed = this.listModels().catch(() => null); // sem ela, vale a última lista guardada
    // sem modelo aqui: a resposta diz qual é o padrão do Codex. O escolhido vai em cada pedido (next)
    const { thread, model, modelProvider, reasoningEffort } = await this.call('thread/start', {
      cwd: this.d.workDir, ephemeral: true,
      approvalPolicy: 'untrusted', approvalsReviewer: 'user', sandbox: 'read-only', environments: [], // sem ambiente, nem o apply_patch funciona
      baseInstructions: this.d.system, developerInstructions: '',
      config: {
        ...Object.fromEntries(Object.keys(config?.mcp_servers || {}).map(s => [`mcp_servers.${s}.enabled`, false])),
        apps: lockApps(config?.apps),
        web_search: 'cached', // só pesquisa: abrir um endereço qualquer poderia levar para fora o que está na tela
      },
      dynamicTools: [...this.d.tools, ...FILES].map(({ name, description, inputSchema }) => ({ type: 'function', name, description, inputSchema })),
    });
    this.thread = thread.id;
    this.provider = modelProvider; this.settings = { model, effort: reasoningEffort };
    this.models.open({ standard: model, provider: modelProvider });
    const list = await listed;
    if (list) this.models.setCatalog(list, model);
    this.call('mcpServerStatus/list', { threadId: this.thread, serverName: 'codex_apps', detail: 'toolsAndAuthOnly' }).then(r => { this.names = toolNames(r.data); }).catch(() => {}); // sem ela, conectores só confirmam na hora
  }

  next() {
    if (this.turn || !this.queue.length) return;
    const turn = this.turn = { id: null, abort: new AbortController() };
    turn.over = new Promise(resolve => { turn.ended = resolve; });
    this.quiet = true; // esperando o modelo começar a responder
    const input = this.queue.shift().map(c => (c.type === 'image'
      ? { type: 'image', url: `data:${c.source.media_type};base64,${c.source.data}` } : { type: 'text', text: c.text, text_elements: [] }));
    // Modelo e esforço vão em todo pedido: no Codex eles valem dali em diante, e assim voltar ao padrão também funciona no meio da sessão
    const { notes, ...use } = this.models.next();
    for (const text of this.models.news(notes)) this.notice(text);
    turn.run = this.models.begin({ engine: 'codex', provider: this.provider, ...use });
    turn.started = this.call('turn/start', { threadId: this.thread, input, ...(use.model ? { model: use.model } : {}), effort: use.effort, ...(use.tier ? { serviceTierForTurn: use.tier } : {}) }).then(r => { turn.id = turn.id || r.turn.id; }, e => this.finish(turn, { status: 'failed', error: { message: e.message } }));
  }
  finish(turn, { status, error }) {
    if (this.turn !== turn) return;
    this.model('message_stop');
    this.turn = null; this.items.clear(); this.waits.clear();
    turn.abort.abort();
    turn.run.error = errorKind(error);
    this.models.end(turn.run, { completed: 'ok', interrupted: 'interrompido' }[status] || 'erro');
    this.result(status, error);
    turn.ended();
    this.next();
  }
  result(status, error) { this.d.emit({ type: 'result', is_error: status !== 'completed', result: status === 'failed' ? explain(error) : '' }); }

  // Vale para tudo o que foi pedido até agora, inclusive o que ainda está na fila.
  async interrupt() {
    const turn = this.turn;
    for (const _ of this.queue.splice(0)) this.result('interrupted');
    if (!turn) return;
    turn.abort.abort();
    await turn.started;
    if (this.turn !== turn) return;
    const asked = this.call('turn/interrupt', { threadId: this.thread, turnId: turn.id }, 9000);
    // se o turno acabou por conta própria nesse meio tempo, o Codex recusa: basta o aviso de que acabou
    await Promise.race([turn.over, asked.catch(async (e) => { await new Promise(r => setTimeout(r, 1000)); throw e; }).then(() => turn.over)]);
  }
  notice(text) { this.d.emit({ type: 'notice', text }); }
  close() { if (this.turn) { this.models.end(this.turn.run, 'encerrado'); this.turn.abort.abort(); } this.models.shut(); for (const c of this.calls.values()) c.reject(new Error('Sessão encerrada.')); this.calls.clear(); this.waits.clear(); }

  // ------------------------------------------------------------ Codex → session.js
  receive(m) {
    if (!m.method) {
      const c = this.calls.get(m.id);
      this.calls.delete(m.id);
      return c && (m.error ? c.reject(new Error(m.error.message)) : c.resolve(m.result));
    }
    const p = m.params || {};
    if (m.id != null) {
      this.onRequest(m.method, p).then(result => this.d.send({ id: m.id, result }), e => this.d.send({ id: m.id, error: { code: -32000, message: e.message } }));
      return;
    }
    const turn = this.turn;
    if (p.threadId !== this.thread) return;
    // chega antes do turn/started, e só quando algo mudou em relação ao pedido anterior
    if (m.method === 'thread/settings/updated') { const s = p.threadSettings; this.settings = { model: s?.model, effort: s?.effort }; if (turn) turn.run.session = this.settings; return; }
    if (!turn) return;
    if (m.method === 'turn/started') { turn.id = turn.id || p.turn.id; turn.run.session = this.settings; }
    else if (m.method === 'turn/completed') { if (!turn.id || p.turn.id === turn.id) this.finish(turn, p.turn); }
    else if (p.turnId !== turn.id) return;
    else if (m.method === 'model/rerouted') this.rerouted(p, turn.run);
    else if (m.method === 'item/started') this.onItem(p.item);
    else if (m.method === 'item/completed') {
      this.items.delete(p.item.id);
      if (p.item.type === 'mcpToolCall' && (p.item.error || p.item.status === 'failed')) this.failed(p.item.id);
      if (p.item.type === 'agentMessage' && p.item.text.trim()) this.say({ type: 'text', text: p.item.text });
    }
  }
  // O único aviso do Codex sobre quem de fato respondeu: ele só chega quando não é o modelo pedido, e não fala do esforço
  rerouted({ fromModel, toModel, reason: why }, run) {
    run.effective = { model: toModel, source: 'model/rerouted' }; run.fallback = true;
    this.notice(`O Codex trocou o modelo neste pedido: de ${this.models.label(fromModel)} para ${this.models.label(toModel)}.${why === 'highRiskCyberActivity' ? ' Motivo informado: proteção contra atividade cibernética de alto risco.' : ''}`);
    this.models.onChange();
  }
  // permitida, mas não deu certo
  failed(id) { this.d.emit({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: true }] } }); }
  say(block) { this.d.emit({ type: 'assistant', message: { content: [block] } }); }
  // início e fim de cada resposta do modelo, para o registro de tempos e para o session.js saber quando perguntar
  model(type) {
    if ((type === 'message_start') !== this.quiet) return;
    this.quiet = !this.quiet;
    this.d.emit({ type: 'stream_event', event: { type } });
  }
  onItem(item) {
    if (item.type === 'userMessage') return;
    this.model('message_start');
    if (item.type === 'webSearch') this.say({ type: 'tool_use', id: item.id, name: 'WebSearch', input: {} });
    if (item.type !== 'mcpToolCall') return;
    this.model('message_stop');
    if (item.server === 'codex') return; // consultas internas: que conectores existem
    this.items.set(item.id, item);
    this.say({ type: 'tool_use', id: item.id, name: appTool(item), input: item.arguments || {} });
  }

  // pergunta ao session.js e espera; se o turno acabar antes, ninguém mais espera a resposta
  ask(request, turn) {
    const id = 'codex-' + (++this.n);
    return new Promise((resolve, reject) => {
      const stop = () => { this.waits.delete(id); reject(new Error('Interrompido pelo usuário.')); };
      if (turn.abort.signal.aborted) return stop();
      turn.abort.signal.addEventListener('abort', stop, { once: true });
      this.waits.set(id, (r) => { turn.abort.signal.removeEventListener('abort', stop); if (this.turn === turn) this.quiet = true; resolve(r); });
      this.d.emit({ type: 'control_request', request_id: id, request });
    });
  }
  async allowed(name, input, id, turn) { return (await this.ask({ subtype: 'can_use_tool', tool_name: name, input, tool_use_id: id }, turn))?.behavior === 'allow'; }

  async onRequest(method, p) {
    const turn = this.turn, current = turn && p.threadId === this.thread && (!turn.id || p.turnId === turn.id);
    if (method === 'item/tool/call') {
      const text = (s, success) => ({ success, contentItems: [{ type: 'inputText', text: s }] });
      if (!current) return text('Interrompido pelo usuário.', false);
      this.model('message_start'); this.model('message_stop');
      try { return LOCAL.has(p.tool) ? text(await this.local(p, turn), true) : await this.desktop(p, turn); } catch (e) { return text(e.message, false); }
    }
    if (method === 'mcpServer/elicitation/request') {
      const no = { action: 'decline', content: null, _meta: null };
      if (!current || p._meta?.codex_approval_kind !== 'mcp_tool_call' || p.serverName !== 'codex_apps') return no;
      return await this.connector(p._meta, turn).catch(() => false) ? { action: 'accept', content: {}, _meta: null } : no;
    }
    // não deveriam chegar: o terminal e a edição de arquivos do Codex estão desligados
    if (/requestApproval$/.test(method) && !/permissions/.test(method)) return { decision: 'decline' };
    throw new Error('não suportado');
  }
  async desktop(p, turn) {
    if (p.tool === 'pedir_permissoes' && Array.isArray(p.arguments?.itens)) {
      const name = (n) => (LOCAL.has(n) ? n : this.names.get(seenAs(n)) || `conector: ${n}`); // desconhecido: fica para confirmar na hora
      p = { ...p, arguments: { ...p.arguments, itens: p.arguments.itens.map(i => ({ ...i, ferramenta: name(i.ferramenta) })) } };
    }
    const r = (await this.ask({ subtype: 'mcp_message', server_name: 'desktop', message: { id: 1, method: 'tools/call', params: { name: p.tool, arguments: p.arguments || {} } } }, turn))?.mcp_response?.result;
    if (!r) throw new Error('A ferramenta não respondeu.');
    return { success: !r.isError, contentItems: r.content.map(c => (c.type === 'image' ? { type: 'inputImage', imageUrl: `data:${c.mimeType};base64,${c.data}` } : { type: 'inputText', text: c.text })) };
  }
  async local(p, turn) {
    const input = p.arguments || {};
    this.say({ type: 'tool_use', id: p.callId, name: p.tool, input });
    if (!await this.allowed(p.tool, input, p.callId, turn)) throw new Error('O usuário recusou esta ação. Não tente por outro caminho.');
    if (turn.abort.signal.aborted) throw new Error('Interrompido pelo usuário.');
    try { return await this.files.run(p.tool, input, turn.abort.signal); } catch (e) { if (this.turn === turn) this.failed(p.callId); throw e; }
  }
  // A ferramenta é a que foi anunciada com estes mesmos dados. Sem certeza de qual é, vai sem o nome padrão: o gate.js trata como risco.
  connector(meta, turn) {
    const input = meta.tool_params || {}, key = JSON.stringify(input);
    const hits = [...this.items.values()].filter(i => i.appContext?.connectorId === meta.connector_id && JSON.stringify(i.arguments || {}) === key);
    const names = new Set(hits.map(appTool));
    if (names.size !== 1) return this.allowed(`${meta.connector_name || 'conector'}: ${meta.tool_title || 'sem nome'}`, input, '', turn);
    const [item] = hits;
    this.items.delete(item.id); // duas chamadas iguais são duas confirmações
    return this.allowed(appTool(item), input, item.id, turn);
  }
}

// A lista de modelos sem abrir uma sessão: nenhum pedido é feito e nada da tela é lido.
async function fetchModels({ bin, env, workDir }) {
  fs.mkdirSync(workDir, { recursive: true });
  const [cmd, args] = /\.(cmd|bat)$/i.test(bin) ? ['cmd.exe', ['/d', '/s', '/c', bin, ...ARGS]] : [bin, ARGS];
  const p = spawn(cmd, args, { cwd: workDir, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const link = new Codex({ workDir, env, emit() {}, send: o => p.stdin.write(JSON.stringify(o) + '\n') });
  let fail; const failed = new Promise((_, reject) => { fail = reject; });
  p.stdin.on('error', () => {});
  p.on('error', fail); p.on('close', () => fail(new Error('O Codex encerrou sem responder.')));
  createInterface({ input: p.stdout }).on('line', (line) => { let m; try { m = JSON.parse(line); } catch { return; } link.receive(m); });
  try {
    return await Promise.race([failed, (async () => { const config = await link.hello(); return { list: await link.listModels(), standard: config?.model || '' }; })()]);
  } finally {
    link.close();
    if (p.pid && p.exitCode === null) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  }
}

module.exports = { fetchModels, Codex, ARGS, lockApps, appTool, explain };
