// Quanto tempo leva cada etapa de um pedido. Só durações e contagens: nada do que foi dito, lido ou digitado.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 1024 * 1024;   // passou disso, fica só a metade mais nova
const STAGES = ['modelo_inicio', 'modelo_resposta', 'espera', 'captura', 'leitura', 'acao', 'confirmacao'];
// confirmacao: hoje só a espera pela resposta a uma pergunta da IA (perguntar); o nome ficou o mesmo para os registros antigos continuarem comparáveis

// uma linha por registro; quando o arquivo passa do tamanho, a metade mais antiga sai
function append(file, row, max) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file) && fs.statSync(file).size > max) {
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    fs.writeFileSync(file, lines.slice(lines.length >> 1).join('\n') + '\n', 'utf8');
  }
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
}

// Um pedido. As etapas podem se sobrepor: o modelo continua escrevendo enquanto a primeira ação já roda.
class Request {
  constructor(info = {}) {
    this.t0 = this.ready = performance.now();
    this.row = { em: new Date().toISOString(), ...info, idas: 0, passos: 0 };
    for (const s of STAGES) this.row[s] = 0;
  }
  add(stage, ms) { this.row[stage] += ms; }
  async clock(stage, promise) { const t = performance.now(); try { return await promise; } finally { this.add(stage, performance.now() - t); } }
  // eventos do Claude: início e fim de cada resposta
  model(type) {
    const now = performance.now();
    if (type === 'message_start') { this.row.idas++; this.add('modelo_inicio', Math.max(0, now - this.ready)); this.from = now; }
    if (type === 'message_stop' && this.from) { this.add('modelo_resposta', now - this.from); this.from = 0; this.ready = now; }
  }
  sent() { this.ready = performance.now(); } // o app devolveu algo ao modelo: a próxima resposta conta a partir daqui
  // um passo (clicar, digitar, abrir…) começa e termina: dá o tempo até a primeira ação e os intervalos entre uma ação e a seguinte,
  // que incluem o que houver no meio (conferir a tela, a ida ao modelo, uma pergunta ao usuário)
  stepStart() {
    const now = performance.now();
    if (this.row.primeira_acao == null) this.row.primeira_acao = now - this.t0;
    else if (this.stepEnd) (this.gaps ||= []).push(now - this.stepEnd);
  }
  stepDone() { this.stepEnd = performance.now(); }
  extra(key, ms) { this.row[key] = (this.row[key] || 0) + ms; } // detalhe de uma etapa, só quando acontece (espera_pedida, espera_abrir)
  failed() { this.row.erros = (this.row.erros || 0) + 1; } // uma ferramenta devolveu erro ao modelo
  end(fim) {
    const r = { ...this.row, fim, total: performance.now() - this.t0 }, g = [...(this.gaps || [])].sort((a, b) => a - b);
    if (g.length) Object.assign(r, { intervalo_mediano: (g[(g.length - 1) >> 1] + g[g.length >> 1]) / 2, intervalo_max: g.at(-1) });
    for (const k in r) if (typeof r[k] === 'number') r[k] = Math.round(r[k]);
    return r;
  }
}

class Timings {
  constructor(file) { this.file = file; }
  begin(info) { return new Request(info); }
  save(request, fim) {
    try {
      append(this.file, request.end(fim), MAX_BYTES);
    } catch (e) { console.error('registro de tempos:', e.message); } // medir nunca atrapalha a tarefa
  }
}

module.exports = { Timings, Request, STAGES, append };
