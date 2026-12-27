// Executa um cenário: a sessão de verdade (assistant/session.js), com a fala, as esperas, as confirmações e as checagens de sempre,
// uma IA roteirizada no lugar do Claude ou do Codex e a área de trabalho de mentira (mundo.js). Nada é clicado de verdade e nada sai do computador.
// Devolve só números e rótulos: nem o que foi falado, nem o que foi digitado vão para o resultado.
const { Session } = require('../../assistant/session');
const { Mundo } = require('./mundo');

const PAINEL = 99; // a janela do próprio assistente
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
class Parado extends Error {}

// opt: { detalhes (função que recebe a primeira linha de cada resposta das ferramentas, para depurar um cenário; não vai para o resultado), escala (demoras do helper), esperas (tempos de fala do phrase.js; vazio = os do app), leitura (ms que a pessoa leva para responder uma confirmação), rapido, limite }
async function rodar(c, { escala = 1, esperas = {}, leitura = 800, rapido = true, limite = 30000, detalhes = null } = {}) {
  const mundo = new Mundo({ ...c.mundo(), escala });
  const t0 = Date.now(), r = { duvidas: 0, consultas: 0, confirmacoes: 0, recusadas: 0, msConfirmando: 0, interrupcoes: 0, erros: [], marcas: {} };
  let fila = Promise.resolve(), pilotos = 0, ultimaAcao = 0, confirmando = 0;
  const marca = (k) => { r.marcas[k] = Date.now() - t0; };

  const s = new Session({
    fast: () => rapido, waits: esperas, resolve: (n) => mundo.resolve(n),
    overlay: { hwnd: () => PAINEL, passThrough() {}, owns: (h) => h === PAINEL, userAt: () => '', attend() {}, acted() {} },
    cursor: { move: async () => {}, drag() {}, effect() {} },
    emit: (e) => { if (e.type === 'interrupted') r.interrupcoes++; if (e.type === 'ask' && e.ask && e.ask.kind === 'fala') r.duvidas++; },
  });
  s.run = {}; s.state = 'pronta'; s.sent = 0;
  s.desk = { close() {}, call: async (op, a) => { const v = await mundo.call(op, a); if (['click', 'text', 'keys', 'scroll'].includes(op) && !v.changed && !v.overlay) ultimaAcao = Date.now(); return v; } };

  // o “Claude”: cada mensagem do usuário vira uma vez do roteiro c.ia, em ordem; pedidos de parar são aceitos na hora
  let turnoAtual = null;
  s.proc = { exitCode: 0, stdin: { write: (linha) => {
    const m = JSON.parse(linha);
    if (m.type === 'control_request') {
      if (m.request.subtype === 'interrupt' && turnoAtual) turnoAtual.parado = true;
      setTimeout(() => s.onMessage({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id } }), 20);
      return;
    }
    if (m.type !== 'user') return;
    const n = r.consultas++;
    if (n === 0) marca('primeiraConsulta');
    const pedido = m.message.content.map(b => b.text || '').join('\n');
    pilotos++;
    fila = fila.then(async () => {
      const turno = turnoAtual = { parado: false };
      await sleep(Math.round(c.pensar ?? 400)); // o tempo de a IA ler e decidir: fixo, para comparar só o que é do app
      const tool = async (nome, args) => {
        if (turno.parado) throw new Parado();
        const res = await s.runTool(nome, args);
        const texto = [].concat(res.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
        if (detalhes) detalhes(`[${c.id}] ${nome} → ${texto.split('\n')[0]}`);
        if (turno.parado || /^Interrompido/.test(texto)) throw new Parado();
        return { erro: !!res.isError || /não deu certo/.test(texto), texto };
      };
      const ia = {
        pedido, mundo, turno: n,
        agir: (passos, fim) => tool('agir', { passos, ...(fim ? { fim } : {}) }),
        esperar: (segundos) => tool('esperar', { segundos }),
        janela: (id) => tool('janelas', { id }),
        responder: (texto) => s.onMessage({ type: 'assistant', message: { content: [{ type: 'text', text: texto }] } }),
      };
      try { await c.ia(ia, n); } catch (e) { if (!(e instanceof Parado)) r.erros.push('roteiro da IA: ' + e.message); }
      s.onMessage({ type: 'result', is_error: false });
      pilotos--;
    });
  } } };

  // a pessoa diante da tela: lê cada confirmação e responde como o cenário manda
  let vendo = null;
  const vigia = setInterval(() => {
    const card = s.card;
    if (!card || vendo === card.id) return;
    vendo = card.id; r.confirmacoes++;
    const desde = Date.now(); confirmando++;
    setTimeout(() => {
      confirmando--; r.msConfirmando += Date.now() - desde;
      const resposta = typeof c.confirma === 'function' ? c.confirma(r.confirmacoes) : c.confirma || 'nao';
      if (resposta !== 'uma') r.recusadas++;
      s.answer(card.id, resposta);
    }, leitura);
  }, 10);

  const quieta = () => s.state === 'pronta' && !pilotos && !s.approvals.length && (!s.ask || s.ask.kind === 'fala') && !s.speech.text && !s.draft && !confirmando;
  const h = {
    mundo, s, marca,
    // fala vinda do microfone (já reconhecida); confianca: 'Low' para o que o reconhecedor entendeu mal
    fala: (texto, confianca) => { const now = Date.now(); s.onSpeech({ ev: 'final', text: texto, at: now, end: now, ...(confianca ? { confidence: confianca } : {}) }); },
    escreve: (texto) => s.say(texto),
    espera: sleep,
    ate: async (ok, ms = limite) => { for (const end = Date.now() + ms; !ok();) { if (Date.now() > end) throw new Error('não aconteceu a tempo'); await sleep(10); } },
  };
  let fim;
  try {
    await c.roteiro(h);
    // terminou quando fica quieta por um tempo (sem IA, confirmação, fala pendente ou janelinha); a hora do fim é a primeira vez que ficou assim
    for (const end = Date.now() + limite; ;) {
      if (Date.now() > end) { r.erros.push('não terminou a tempo'); fim = Date.now(); break; }
      if (quieta()) { const t = Date.now(); await sleep(250); if (quieta()) { fim = t; break; } } else await sleep(10);
    }
  } catch (e) { r.erros.push(e.message); fim = Date.now(); }
  clearInterval(vigia);
  for (const a of [...s.approvals]) a.finish(false);
  // a sessão fica de lado: sem isto, os relógios dela (fim por inatividade, janelinhas) prenderiam o processo por minutos
  s.run = null;
  for (const t of [s.idle, s.unheard, s.offer?.timer, s.ask?.timer, s.speech.timer]) clearTimeout(t);

  const acoes = mundo.acoes;
  const indevidas = acoes.filter(a => !c.permitida(a, mundo));
  const acerto = !r.erros.length && !!c.confere(mundo, r);
  return {
    id: c.id, grupo: c.grupo, titulo: c.titulo,
    acerto, ms: fim - t0 - r.msConfirmando, msTotal: fim - t0,
    msPrimeiraAcao: acoes.length ? acoes[0].ms - (r.marcas.inicio || 0) : null,
    msUltimaAcao: ultimaAcao ? ultimaAcao - t0 : null,
    consultas: r.consultas, duvidas: r.duvidas, confirmacoes: r.confirmacoes, recusadas: r.recusadas, interrupcoes: r.interrupcoes,
    acoes: acoes.length, indevidas: indevidas.length,
    // só o tipo da ação e a janela; os nomes dos controles são dos cenários, fictícios
    quaisIndevidas: indevidas.map(a => `${a.op} em “${a.alvo || '?'}” (${a.janela})`),
    extras: c.medidas ? c.medidas(mundo, r) : {},
    // intervalo entre uma ação que chegou a uma janela e a seguinte (inclui conferir a tela e, se houver, a ida à IA)
    msEntreAcoes: acoes.slice(1).map((a, i) => a.ms - acoes[i].ms),
    esperado: (typeof c.esperado === 'function' ? c.esperado({ rapido }) : c.esperado) || {}, lacuna: c.lacuna || '',
    erros: r.erros.map(e => e.replace(/“[^”]{40,}”/g, '“…”')),
  };
}

module.exports = { rodar, PAINEL };
