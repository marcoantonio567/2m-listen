// O Codex no lugar do Claude Code. O session.js fala um protocolo só, o do Claude Code; aqui ele é traduzido para o do “codex app-server”.
// Segurança: o terminal e a edição de arquivos do próprio Codex ficam desligados, porque liberam sozinhos o que consideram leitura.
// No lugar deles vão as ferramentas de files.js, e tudo (inclusive cada conector) passa pelo gate.js, como no Claude.
const path = require('path');
const { Files, TOOLS: FILES } = require('./files');
const { reason } = require('./pt');

// o que vem do uso normal do Codex e aqui não pode agir por fora do app
const OFF = ['shell_tool', 'unified_exec', 'shell_snapshot', 'plugins', 'hooks', 'multi_agent', 'goals', 'memories', 'browser_use', 'computer_use', 'in_app_browser', 'image_generation', 'view_image', 'sleep_tool', 'tool_suggest'];
const ARGS = ['app-server', ...OFF.flatMap(f => ['-c', `features.${f}=false`]), '-c', 'notify=[]', '-c', 'project_doc_max_bytes=0'];
const LOCAL = new Set(FILES.map(t => t.name));
const START_MS = 40000;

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

function explain(error) {
  const info = error?.codexErrorInfo, kind = typeof info === 'string' ? info : '';
  return {
    usageLimitExceeded: 'O limite de uso do Codex na sua conta acabou. Espere ele renovar ou use o Claude.',
    rateLimitExceeded: 'O Codex recebeu pedidos demais em pouco tempo. Espere um pouco e tente de novo.',
    serverOverloaded: 'O Codex está sobrecarregado agora. Tente de novo daqui a pouco.',
    unauthorized: 'O Codex não está conectado à sua conta. Abra um terminal, rode “codex login” e inicie a sessão de novo.',
    modelNotFound: 'Esse modelo do Codex não está disponível na sua conta. Escolha outro no menu do botão flutuante.',
    contextWindowExceeded: 'A conversa ficou longa demais. Encerre a sessão e comece outra.',
  }[kind] || 'O Codex não conseguiu concluir: ' + reason(error?.message);
}

// d: { send(mensagem para o Codex), emit(mensagem no formato do Claude Code), system, tools, model, workDir, env }
class Codex {
  constructor(d) {
    this.d = d;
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

  async start() {
    await this.call('initialize', { clientInfo: { name: 'desktop_assistant', title: null, version: '1.0.0' }, capabilities: { experimentalApi: true, requestAttestation: false } });
    this.d.send({ method: 'initialized' });
    const [account, { config }] = await Promise.all([this.call('account/read'), this.call('config/read', { includeLayers: false })]);
    if (!account.account && account.requiresOpenaiAuth) throw new Error(explain({ codexErrorInfo: 'unauthorized' }));
    const { thread } = await this.call('thread/start', {
      ...(this.d.model ? { model: this.d.model } : {}), cwd: this.d.workDir, ephemeral: true,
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
    this.call('mcpServerStatus/list', { threadId: this.thread, serverName: 'codex_apps', detail: 'toolsAndAuthOnly' }).then(r => { this.names = toolNames(r.data); }).catch(() => {}); // sem ela, conectores só confirmam na hora
    this.call('model/list').then(r => this.d.emit({ type: 'models', list: r.data.filter(m => !m.hidden).map(m => [m.model, m.displayName]) }), () => {}); // só para o menu
  }

  next() {
    if (this.turn || !this.queue.length) return;
    const turn = this.turn = { id: null, abort: new AbortController() };
    turn.over = new Promise(resolve => { turn.ended = resolve; });
    this.quiet = true; // esperando o modelo começar a responder
    const input = this.queue.shift().map(c => (c.type === 'image'
      ? { type: 'image', url: `data:${c.source.media_type};base64,${c.source.data}` } : { type: 'text', text: c.text, text_elements: [] }));
    // esforço baixo: numa tarefa falada, a demora pesa mais
    turn.started = this.call('turn/start', { threadId: this.thread, input, effort: 'low' }).then(r => { turn.id = turn.id || r.turn.id; }, e => this.finish(turn, { status: 'failed', error: { message: e.message } }));
  }
  finish(turn, { status, error }) {
    if (this.turn !== turn) return;
    this.model('message_stop');
    this.turn = null; this.items.clear(); this.waits.clear();
    turn.abort.abort();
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
  close() { if (this.turn) this.turn.abort.abort(); for (const c of this.calls.values()) c.reject(new Error('Sessão encerrada.')); this.calls.clear(); this.waits.clear(); }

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
    if (!turn || p.threadId !== this.thread) return;
    if (m.method === 'turn/started') turn.id = turn.id || p.turn.id;
    else if (m.method === 'turn/completed') { if (!turn.id || p.turn.id === turn.id) this.finish(turn, p.turn); }
    else if (p.turnId !== turn.id) return;
    else if (m.method === 'item/started') this.onItem(p.item);
    else if (m.method === 'item/completed') {
      this.items.delete(p.item.id);
      if (p.item.type === 'agentMessage' && p.item.text.trim()) this.say({ type: 'text', text: p.item.text });
    }
  }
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
    return this.files.run(p.tool, input, turn.abort.signal);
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

module.exports = { Codex, ARGS, lockApps, appTool, explain };
