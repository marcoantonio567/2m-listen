// npm run tempos: mostra, por dia, quanto tempo os pedidos levaram e em que etapa (medianas), e quantos deram certo.
//   npm run tempos -- [arquivo] [--json]
const fs = require('fs');
const path = require('path');
const { STAGES } = require('../assistant/timings');

const json = process.argv.includes('--json');
const file = process.argv.slice(2).find(a => !a.startsWith('--')) || path.join(process.env.APPDATA || '', '2M Listen', 'assistente-tempos.jsonl');
const median = (a) => { a = a.filter(x => x != null).sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null; };
const sec = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1));

// rows: as linhas de um grupo, de qualquer desfecho. Tempos só dos que deram certo: interrompidos e com erro não representam a velocidade
function summary(rows) {
  const ok = rows.filter(r => r.fim === 'ok'), erro = rows.filter(r => r.fim === 'erro').length, cut = rows.filter(r => r.fim === 'interrompido').length;
  const out = { pedidos: rows.length, ok: ok.length, erro, interrompidos: cut, taxa_ok: ok.length + erro ? ok.length / (ok.length + erro) : null,
    com_erro_de_ferramenta: rows.filter(r => r.erros).length, idas: median(ok.map(r => r.idas)) };
  // primeira_acao e os intervalos só existem nas linhas gravadas desde que passaram a ser medidos
  for (const c of ['voz', 'total', 'primeira_acao', 'intervalo_mediano', 'intervalo_max', 'espera_pedida', 'espera_abrir', ...STAGES]) out[c] = median(ok.map(r => r[c]));
  return out;
}

let text = '';
try { text = fs.readFileSync(file, 'utf8'); } catch { console.log('Ainda não há tempos registrados. Use o assistente e rode de novo.'); process.exit(0); }
const groups = new Map();
for (const line of text.split('\n')) {
  let r; try { r = JSON.parse(line); } catch { continue; }
  if (!r || !r.em) continue;
  const day = new Date(r.em).toLocaleDateString('pt-BR'), key = `${day}  ${r.receita ? 'sem IA' : r.modelo || 'padrão'}${r.rapido ? ' ⚡' : ''}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}
const list = [...groups].slice(-30).map(([key, rows]) => ({ grupo: key, ...summary(rows) }));
if (json) { console.log(JSON.stringify(list, null, 1)); process.exit(0); }
const cols = ['pedidos', 'certos', 'voz', 'total', '1ª ação', 'entre ações', 'idas', ...STAGES];
console.log('Medianas em segundos, só dos pedidos que deram certo (idas = respostas do modelo por pedido; ⚡ = modo rápido). As etapas podem se sobrepor.');
console.log('certos = deram certo / (certos + com erro); interrompidos não contam. 1ª ação = do pedido até o primeiro passo; entre ações = mediana do intervalo entre um passo e o seguinte.\n');
console.log(['dia e modo'.padEnd(34), ...cols.map(c => c.padStart(c.length + 2))].join(''));
for (const g of list) {
  const cell = { pedidos: g.pedidos, certos: g.taxa_ok == null ? '-' : Math.round(g.taxa_ok * 100) + '%', idas: g.idas, '1ª ação': sec(g.primeira_acao), 'entre ações': sec(g.intervalo_mediano) };
  console.log([g.grupo.padEnd(34), ...cols.map(c => String(cell[c] ?? sec(g[c])).padStart(c.length + 2))].join(''));
}
