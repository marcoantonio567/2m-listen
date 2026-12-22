// npm run tempos: mostra, por dia, quanto tempo os pedidos levaram e em que etapa (medianas).
const fs = require('fs');
const path = require('path');
const { STAGES } = require('../assistant/timings');

const file = process.argv[2] || path.join(process.env.APPDATA || '', '2M Listen', 'assistente-tempos.jsonl');
const median = (a) => { a = a.filter(x => x != null).sort((x, y) => x - y); return a.length ? (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2 : null; };
const sec = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1));

let text = '';
try { text = fs.readFileSync(file, 'utf8'); } catch { console.log('Ainda não há tempos registrados. Use o assistente e rode de novo.'); process.exit(0); }
const groups = new Map();
for (const line of text.split('\n')) {
  let r; try { r = JSON.parse(line); } catch { continue; }
  if (r.fim !== 'ok') continue; // interrompidos e com erro não representam a velocidade
  const day = new Date(r.em).toLocaleDateString('pt-BR'), key = `${day}  ${r.receita ? 'sem IA' : r.modelo || 'padrão'}${r.rapido ? ' ⚡' : ''}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(r);
}
const cols = ['pedidos', 'voz', 'total', 'idas', ...STAGES];
console.log('Medianas em segundos (idas = respostas do modelo por pedido; ⚡ = modo rápido). As etapas podem se sobrepor.\n');
console.log(['dia e modo'.padEnd(34), ...cols.map(c => c.padStart(c.length + 2))].join(''));
for (const [key, rows] of [...groups].slice(-30)) {
  const cell = { pedidos: rows.length, idas: median(rows.map(r => r.idas)) };
  console.log([key.padEnd(34), ...cols.map(c => String(cell[c] ?? sec(median(rows.map(r => r[c])))).padStart(c.length + 2))].join(''));
}
