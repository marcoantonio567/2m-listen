// Apoio dos testes de fluxo (test/fluxo.test.js): a sessão de verdade, do start() ao stop(), com só as pontas simuladas.
//   - o Claude Code: um processo de mentira que fala o mesmo protocolo stream-json (linhas JSON, control_request/control_response,
//     mcp_message com tools/call, can_use_tool, assistant e result), com as linhas chegando em pedaços, como num pipe;
//   - o auxiliar do Windows: a área de trabalho de mentira dos cenários (scripts/cenarios/mundo.js), sem demoras;
//   - o microfone: eventos do reconhecedor entregues à mão (final, partial, stop, error…).
// Nada é clicado, digitado, gravado ou enviado: nenhum processo é aberto, e o auxiliar nem é compilado.
// Fica em test/apoio para não rodar sozinho: só o que termina em .test.js, direto em test/, entra no npm test.
const os = require('os');
const { EventEmitter } = require('events');
const cp = require('child_process');
const helper = require('../../assistant/helper');
const { Mundo } = require('../../scripts/cenarios/mundo');
const { Cues } = require('../../assistant/cues');

const BIN = 'claude-simulado.exe'; // só este nome cai no processo de mentira; qualquer outro spawn segue o de verdade
const PAINEL = 99;                 // a janela do próprio assistente
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
class Parado extends Error {}

// O session.js guarda o spawn ao ser carregado: a troca tem de vir antes de ele ser carregado
let proximo = null;
const spawn = cp.spawn;
cp.spawn = function (bin, args, opt) {
  if (bin !== BIN) return spawn.apply(this, arguments);
  const p = proximo; proximo = null;
  p.args = args;
  return p;
};
const { Session } = require('../../assistant/session');

// ---------------------------------------------------------------- o Claude Code de mentira
// roteiro(ia, n): o que a IA faz no n-ésimo pedido (a partir de 0). Terminar sem erro manda um result de sucesso; lançar um erro manda um result com erro.
class ClaudeSimulado {
  constructor(roteiro) {
    this.roteiro = roteiro;
    this.ev = new EventEmitter();
    this.stdout = new EventEmitter(); this.stdout.setEncoding = () => {};
    this.stderr = new EventEmitter();
    this.stdin = { write: (l) => { this.recebe(l); return true; }, on() {}, end() {} };
    this.exitCode = null; this.pid = undefined; // sem pid: o stop() não chama o taskkill
    this.recebidos = []; this.pedidos = []; this.resultados = []; this.interrupcoes = 0; this.falhas = [];
    this.esperando = new Map(); this.rid = 0; this.mid = 0; this.turno = null; this.fila = Promise.resolve();
  }
  on(e, f) { this.ev.on(e, f); return this; }
  kill() {}
  // Como num pipe: o que sai no mesmo instante vai junto (várias linhas num pedaço só) e o lote chega cortado ao meio (uma linha em dois pedaços).
  // A sessão tem de juntar e separar as linhas antes de ler.
  manda(o) {
    this.saida = (this.saida || '') + JSON.stringify(o) + '\n';
    if (this.agendado) return;
    this.agendado = true;
    setImmediate(() => {
      const s = this.saida, meio = s.length >> 1;
      this.saida = ''; this.agendado = false;
      if (this.exitCode !== null) return;
      this.stdout.emit('data', s.slice(0, meio)); this.stdout.emit('data', s.slice(meio));
    });
  }
  // o processo terminou (ou caiu), com o que tiver escrito no stderr
  sair(code, stderr = '') { if (stderr) this.stderr.emit('data', stderr); this.exitCode = code; this.encerrar(); this.ev.emit('close', code); }
  // ninguém mais vai responder: quem esperava desiste
  encerrar() { for (const w of this.esperando.values()) w(null); this.esperando.clear(); }

  recebe(linhas) {
    for (const l of String(linhas).split('\n').filter(Boolean)) {
      const m = JSON.parse(l);
      this.recebidos.push(m);
      if (m.type === 'control_request') this.controle(m);
      else if (m.type === 'control_response') { const w = this.esperando.get(m.response.request_id); if (w) { this.esperando.delete(m.response.request_id); w(m.response); } }
      else if (m.type === 'user') this.pedido(m);
    }
  }
  controle(m) {
    const ok = () => this.manda({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } });
    if (m.request.subtype === 'initialize') return setImmediate(ok);
    if (m.request.subtype === 'interrupt') {
      this.interrupcoes++;
      if (this.turno) this.turno.parado = true;
      setImmediate(ok);
    }
  }
  // um pedido do CLI para o app, esperando a resposta (null se a sessão acabou antes)
  pede(request) {
    const id = 'cli-' + (++this.rid);
    return new Promise((resolve) => { this.esperando.set(id, resolve); this.manda({ type: 'control_request', request_id: id, request }); });
  }
  async mcp(method, params) {
    const r = await this.pede({ subtype: 'mcp_message', server_name: 'desktop', message: { jsonrpc: '2.0', id: ++this.mid, method, params } });
    return r && r.response.mcp_response;
  }
  pedido(m) {
    const n = this.pedidos.length, conteudo = m.message.content;
    const texto = conteudo.filter(b => b.type === 'text').map(b => b.text).join('\n');
    this.pedidos.push({ texto, conteudo });
    this.fila = this.fila.then(async () => {
      const turno = this.turno = { parado: false };
      const ia = {
        texto, conteudo, turno, mundo: this.mundo, // para o roteiro mudar a tela “por fora”, enquanto a IA pensa
        // uma ferramenta do app, pelo servidor MCP “desktop”: { erro, texto, imagem }
        ferramenta: async (name, args) => {
          if (turno.parado) throw new Parado();
          const r = await this.mcp('tools/call', { name, arguments: args });
          if (!r || turno.parado) throw new Parado();
          const blocos = [].concat(r.result?.content || []);
          return { erro: !!r.result?.isError, texto: blocos.filter(b => b.type === 'text').map(b => b.text).join('\n'), imagem: blocos.some(b => b.type === 'image') };
        },
        agir: (passos, fim) => ia.ferramenta('agir', { passos, ...(fim ? { fim } : {}) }),
        // interrompido, o CLI não escreve mais nada deste turno
        diz: (text) => { if (turno.parado) throw new Parado(); this.manda({ type: 'assistant', message: { model: 'claude-simulado', content: [{ type: 'text', text }] } }); },
        // uma ferramenta de fora do app (PowerShell, conector): o CLI pergunta ao app se pode. Devolve 'allow' ou 'deny'
        permissao: async (tool_name, input) => {
          const r = await this.pede({ subtype: 'can_use_tool', tool_name, input, tool_use_id: 'uso-' + this.rid });
          if (!r) throw new Parado();
          return r.response.behavior;
        },
      };
      let erro = null;
      try { await this.roteiro(ia, n); } catch (e) { if (!(e instanceof Parado)) erro = e; }
      if (erro?.code === 'ERR_ASSERTION') this.falhas.push(erro); // uma conferência do roteiro, não um erro da IA: o teste a relança
      if (this.exitCode !== null) return;
      // interrompido: o CLI encerra o turno com erro, mas sem texto (não é falha para mostrar)
      const r = turno.parado ? { type: 'result', subtype: 'error_during_execution', is_error: true } : erro ? { type: 'result', subtype: 'error', is_error: true, result: erro.message } : { type: 'result', subtype: 'success', is_error: false };
      this.resultados.push(r);
      this.manda(r);
    });
  }
}

// ---------------------------------------------------------------- a sessão inteira
// opt: { mundo (o que o Mundo recebe), roteiro (a IA), contexto (pode contar as janelas abertas?), esperas (do phrase.js) }
async function simular({ mundo, roteiro = async () => {}, contexto = true, esperas = {} } = {}) {
  const m = new Mundo({ ...mundo, escala: 0 });
  const eventos = [], toques = [], cues = new Cues(), mics = [], auxiliar = { morto: false, fechado: false, onExit: null };
  const cli = new ClaudeSimulado(roteiro);
  cli.mundo = m;
  proximo = cli;
  // o helper.exe: modo desktop é o Mundo; os modos de fala são o microfone de mentira
  const mic = (local) => (exe, ...resto) => {
    const on = resto.at(-1), x = { local, enviados: [], kill() { x.morto = true; }, send(o) { x.enviados.push(o); }, ...on };
    mics.push(x);
    return x;
  };
  Object.assign(helper, {
    build: async () => 'helper-simulado.exe',
    startLocalSpeech: mic(true),
    start: (exe, modo, on) => {
      if (modo !== 'desktop') return mic(false)(exe, on);
      auxiliar.onExit = on.onExit;
      return { call: async (op, a) => { if (auxiliar.morto) throw new Error('O auxiliar do Windows não está rodando.'); return m.call(op, a); }, close() { auxiliar.fechado = true; }, send() {}, kill() {} };
    },
  });
  const s = new Session({
    engine: 'claude', bin: BIN, model: '', env: {}, workDir: os.tmpdir(), helperDir: os.tmpdir(), voiceDir: os.tmpdir(),
    overlay: { hwnd: () => PAINEL, passThrough() {}, owns: (h) => h === PAINEL, userAt: () => '', attend() {}, acted() {} },
    cursor: { move: async () => {}, drag() {}, effect() {} },
    emit: (e) => { eventos.push(e); const t = cues.next(e); if (t) toques.push(t); },
    resolve: (n) => m.resolve(n),
    waits: { done: 40, quick: 30, dictate: 60, more: 150, talking: 600, ...esperas },
    context: () => contexto, permissions: { has: () => false, allow() {} },
    notepad: async () => {},
  });
  const h = {
    s, cli, mundo: m, eventos, toques, mics, auxiliar,
    get mic() { return s.mic; },
    // o reconhecedor entendeu isto (vale o microfone ligado agora)
    fala: (text, mais = {}) => { const now = Date.now(); s.mic.onEvent({ ev: 'final', text, at: now, end: now, confidence: 'High', ...mais }); },
    ouve: (ev) => s.mic.onEvent(ev),
    ate: async (ok, ms = 5000, o_que = 'a condição') => { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error(`não aconteceu a tempo: ${o_que}`); await sleep(5); } },
    // o pedido terminou para o usuário e a IA encerrou a resposta
    livre: (resultados) => h.ate(() => s.state === 'pronta' && cli.resultados.length >= resultados && !s.approvals.length, 5000, `${resultados} resultado(s) e a sessão pronta`),
    respostas: () => eventos.filter(e => e.type === 'reply').map(e => e.text),
    avisos: (kind) => eventos.filter(e => e.type === 'log' && (!kind || e.kind === kind)).map(e => e.text),
    acoes: () => m.acoes.map(a => `${a.op} ${a.alvo} (${a.janela})`),
    // sempre no fim de cada teste: sem isto, os relógios da sessão prenderiam o processo
    fim: () => { s.stop(); cli.encerrar(); },
  };
  await s.start();
  if (s.state !== 'pronta') { h.fim(); throw new Error('a sessão não ficou pronta: ' + JSON.stringify(eventos.filter(e => e.type === 'stopped'))); }
  h.ouve({ ev: 'listening', text: '' }); // o reconhecedor avisou que está ouvindo
  await s.scan?.done; // a leitura das janelas que o start() dispara sem esperar: senão ela cairia nos gatilhos que o teste arma depois
  return h;
}

module.exports = { simular, ClaudeSimulado, BIN, PAINEL, Parado };
