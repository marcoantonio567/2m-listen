// Registro local das execuções: qual modelo e esforço foram pedidos e o que a IA confirmou. Uma linha por pedido respondido por uma IA.
// Nada do que foi dito, lido ou respondido entra aqui, nem mensagens de erro (podem citar o pedido): só os campos de row().
const fs = require('fs');
const { append } = require('./timings');

const MAX_BYTES = 256 * 1024; // passou disso, fica só a metade mais nova
// nomes de modelo, esforço, provedor e código de erro; o que não tiver essa cara não é gravado como veio
const safe = (v) => (v == null || v === '' ? null : /^[\w.:/-]{1,80}$/.test(v) ? v : 'outro');

function row(r, status, ms) {
  return {
    em: r.at, id: r.id, ia: safe(r.engine), provedor: safe(r.provider),
    modelo_solicitado: safe(r.asked.model), esforco_solicitado: safe(r.asked.effort), origem_modelo: safe(r.origin.model), origem_esforco: safe(r.origin.effort),
    modelo_sessao: safe(r.session?.model), esforco_sessao: safe(r.session?.effort),
    modelo_efetivo: safe(r.effective.model), esforco_efetivo: safe(r.effective.effort), fonte: safe(r.effective.source), fallback: !!r.fallback,
    duracao_ms: Math.round(ms), status, erro: safe(r.error),
  };
}

class Runs {
  constructor(file) { this.file = file; }
  save(r) { try { append(this.file, r, MAX_BYTES); } catch (e) { console.error('registro de execuções:', e.message); } } // registrar nunca atrapalha a tarefa
  // da mais nova para a mais antiga
  list(max = Infinity) {
    let text = '';
    try { text = fs.readFileSync(this.file, 'utf8'); } catch { return []; }
    const out = [];
    for (const line of text.split('\n').reverse()) {
      if (out.length >= max) break;
      try { const r = JSON.parse(line); if (r && typeof r === 'object') out.push(r); } catch {} // linha cortada no meio
    }
    return out;
  }
  clear() { fs.rmSync(this.file, { force: true }); }
}

module.exports = { Runs, row };
