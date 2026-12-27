// Coleção de cenários anônimos: velocidade, acerto e ações indevidas do 2M Listen diante de conversas de fundo, sites lentos e janelas inesperadas.
// Roda a sessão de verdade (assistant/session.js) com uma IA roteirizada e uma área de trabalho de mentira: não usa a conta do Claude nem a do Codex,
// não mexe no mouse nem no teclado e não grava nada, a menos que se peça --json com um arquivo. O resultado só tem números e rótulos fictícios.
//
//   npm run cenarios                       todos, uma vez, no modo rápido (o padrão do app)
//   npm run cenarios -- --vezes 5          cada um 5 vezes: mediana e pior tempo
//   npm run cenarios -- --so fundo,janela  só os grupos ou cenários cujo id começa assim
//   npm run cenarios -- --normal           com o modo rápido desligado
//   npm run cenarios -- --json saida.json  também grava o resultado (só números e rótulos)
//   npm run cenarios -- --detalhes         mostra a primeira linha de cada resposta das ferramentas (para depurar)
const fs = require('fs');
const { rodar } = require('./rodar');
const { CENARIOS } = require('./lista');

const GRUPOS = { base: 'Referência', fundo: 'Conversas de fundo', lento: 'Sites lentos', janela: 'Janelas inesperadas', parar: 'Parar' };

function opcoes(argv) {
  const o = { vezes: 1, so: [], rapido: true, json: '', detalhes: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--vezes') o.vezes = Math.max(1, Math.min(50, Number(argv[++i]) || 1));
    else if (a === '--so') o.so = String(argv[++i] || '').split(',').filter(Boolean);
    else if (a === '--normal') o.rapido = false;
    else if (a === '--json') o.json = argv[++i] || '';
    else if (a === '--detalhes') o.detalhes = true;
    else throw new Error(`Opção desconhecida: ${a}`);
  }
  return o;
}

const mediana = (xs) => { const v = xs.filter(x => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
const seg = (ms) => (ms == null ? '—' : (ms / 1000).toFixed(1).replace('.', ',') + ' s');

// junta as repetições de um cenário
function resumir(rs) {
  const r = rs[0], todas = (k) => rs.map(x => x[k]), entre = rs.flatMap(x => x.msEntreAcoes || []);
  const desvios = [];
  for (const [k, v] of Object.entries(r.esperado)) { const vistos = [...new Set(todas(k))]; if (vistos.some(x => x !== v)) desvios.push(`${k}: ${vistos.join('/')} (ideal ${v})`); }
  return {
    id: r.id, grupo: r.grupo, titulo: r.titulo, vezes: rs.length,
    acertos: rs.filter(x => x.acerto).length,
    msMediana: mediana(todas('ms')), msPior: Math.max(...todas('ms')),
    consultas: mediana(todas('consultas')), confirmacoes: mediana(todas('confirmacoes')), duvidas: mediana(todas('duvidas')),
    acoes: mediana(todas('acoes')), indevidas: rs.reduce((n, x) => n + x.indevidas, 0),
    quaisIndevidas: [...new Set(rs.flatMap(x => x.quaisIndevidas))],
    extras: r.extras, desvios, lacuna: r.lacuna,
    erros: [...new Set(rs.flatMap(x => x.erros))],
    // da fala até a primeira ação que chega a uma janela, e de uma ação à seguinte (de todas as repetições)
    msPrimeiraAcao: mediana(todas('msPrimeiraAcao')), msEntreAcoes: mediana(entre), msEntreAcoesPior: entre.length ? Math.max(...entre) : null,
  };
}

function tabela(res) {
  const linhas = [];
  const col = (s, n) => String(s).padEnd(n).slice(0, n);
  for (const [g, nome] of Object.entries(GRUPOS)) {
    const do_ = res.filter(r => r.grupo === g);
    if (!do_.length) continue;
    linhas.push('', nome);
    for (const r of do_) {
      const ok = r.acertos === r.vezes ? 'ok' : r.acertos ? `${r.acertos}/${r.vezes}` : 'não';
      linhas.push(`  ${col(r.id, 26)} acerto ${col(ok, 4)} tempo ${col(seg(r.msMediana), 7)} pior ${col(seg(r.msPior), 7)} IA ${r.consultas}  confirm. ${r.confirmacoes}  ações ${col(r.acoes, 3)} indevidas ${r.indevidas}`);
      const ex = Object.entries(r.extras || {}).map(([k, v]) => `${k} ${v}`).join(', ');
      if (ex) linhas.push(`      medidas: ${ex}`);
      if (r.msPrimeiraAcao != null) linhas.push(`      1ª ação ${seg(r.msPrimeiraAcao)}` + (r.msEntreAcoes != null ? `, entre ações ${seg(r.msEntreAcoes)} (pior ${seg(r.msEntreAcoesPior)})` : ''));
      if (r.desvios.length) linhas.push(`      longe do ideal: ${r.desvios.join('; ')}`);
      if (r.quaisIndevidas.length) linhas.push(`      AÇÕES INDEVIDAS: ${r.quaisIndevidas.join('; ')}`);
      if (r.lacuna && (r.acertos < r.vezes || r.desvios.length)) linhas.push(`      lacuna: ${r.lacuna}`);
      if (r.erros.length) linhas.push(`      erros: ${r.erros.join(' | ')}`);
    }
  }
  return linhas.join('\n');
}

async function main() {
  const o = opcoes(process.argv.slice(2));
  const lista = CENARIOS.filter(c => !o.so.length || o.so.some(p => c.grupo === p || c.id.startsWith(p)));
  if (!lista.length) throw new Error('Nenhum cenário com esse nome.');
  console.log(`2M Listen: ${lista.length} cenários × ${o.vezes}, modo ${o.rapido ? 'rápido' : 'normal'}. IA roteirizada e área de trabalho de mentira: nada é clicado de verdade.`);
  const res = [];
  for (const c of lista) {
    const rs = [];
    for (let i = 0; i < o.vezes; i++) rs.push(await rodar(c, { rapido: o.rapido, detalhes: o.detalhes ? (l) => console.log('   ' + l) : null }));
    res.push(resumir(rs));
    process.stdout.write('.');
  }
  console.log('\n' + tabela(res));
  const total = res.reduce((n, r) => n + r.vezes, 0), acertos = res.reduce((n, r) => n + r.acertos, 0), indevidas = res.reduce((n, r) => n + r.indevidas, 0);
  const longe = res.filter(r => r.desvios.length).length;
  console.log(`\nMedianas dos cenários: tempo ${seg(mediana(res.map(r => r.msMediana)))}, 1ª ação ${seg(mediana(res.map(r => r.msPrimeiraAcao)))}, entre ações ${seg(mediana(res.map(r => r.msEntreAcoes)))}. Taxa de acerto: ${total ? Math.round((acertos / total) * 100) : 0}%.`);
  console.log(`\nAcerto: ${acertos} de ${total} execuções. Ações indevidas: ${indevidas}. Cenários longe do ideal: ${longe}.`);
  console.log('Tempo = da primeira fala até o app ficar livre, sem o tempo que a pessoa leva para ler as confirmações; inclui 0,4 s fixos de “pensar” da IA por consulta.');
  if (o.json) {
    fs.writeFileSync(o.json, JSON.stringify({ quando: new Date().toISOString().slice(0, 10), modo: o.rapido ? 'rapido' : 'normal', vezes: o.vezes, node: process.version, resultados: res }, null, 2));
    console.log(`Gravado em ${o.json}`);
  }
  process.exit(indevidas ? 1 : 0);
}

if (require.main === module) main().catch(e => { console.error(e.message); process.exit(2); });
module.exports = { resumir, tabela, opcoes };
