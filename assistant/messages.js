// O que o assistente mostra na tela, por cima dos programas e só enquanto é útil: a legenda (respostas, avisos e o que ele está ouvindo ou fazendo),
// a pergunta e a confirmação. Aqui ficam só as regras (testadas em test/messages.test.js); onde cada uma aparece é com o place.js, e as janelas são do index.js.
const MAX = 3;           // mais que isso vira parede de texto; o resto fica na conversa

// o que, do que acontece na sessão, é o assistente falando com o usuário
function fromEvent(ev) {
  if (ev.type === 'reply' && ev.offer) return { kind: 'resposta', text: ev.text, ms: 0, offer: true }; // fica enquanto o “sim” valer (offerOver)
  if (ev.type === 'reply') return { kind: 'resposta', text: ev.text, ms: /\?\s*$/.test(ev.text) ? 0 : readMs(ev.text) }; // pergunta espera a resposta
  if (ev.type === 'log' && (ev.kind === 'aviso' || ev.kind === 'erro')) return { kind: ev.kind, text: ev.text, ms: readMs(ev.text) };
  if (ev.type === 'micError') return { kind: 'erro', text: ev.text, ms: 30000, ...(['privacidade', 'microfone'].includes(ev.code) ? { speech: ev.code } : {}) };
  if (ev.type === 'stopped') return ev.reason ? { kind: 'erro', text: ev.reason, ms: Math.max(12000, readMs(ev.reason)) } : { kind: 'aviso', text: 'Sessão encerrada: parei de ouvir.', ms: 4000 };
  return null;
}
const readMs = (text) => Math.min(45000, 4000 + text.length * 70);

// A linha de baixo da legenda: o que está sendo ouvido ou feito agora. null = nada na tela.
// s: { state, stopping, mic, micNote, partial, request }. stop: mostra o botão Interromper
const tail = (text, max) => (text.length > max ? '…' + text.slice(-max).replace(/^\S*\s/, '') : text);
function live(s) {
  const stop = s.state === 'trabalhando';
  if (s.partial) return { text: `“${tail(s.partial, 90)}”`, stop };
  if (stop) return { text: s.stopping ? 'Parando…' : s.request ? `Fazendo: “${s.request.length > 60 ? s.request.slice(0, 60).trim() + '…' : s.request}”` : 'Trabalhando…', stop, stopping: !!s.stopping };
  if (s.state === 'iniciando') return { text: 'Iniciando…', stop };
  return s.state === 'pronta' && s.mic && s.micNote ? { text: s.micNote, stop } : null;
}

// pace(): quantas vezes o tempo de leitura (settings.js, CAPTION_TIMES); 0 = fica até ser dispensada. Vale para a mensagem que chega:
// a que já está na tela não muda de tempo. A que pede resposta (ms 0) fica sempre até a resposta.
const timed = (ms, pace = 1) => (!ms || !(pace > 0) ? Infinity : Math.round(ms * pace));

class Messages {
  constructor(onChange, { pace = () => 1 } = {}) { this.items = []; this.rid = 0; this.onChange = onChange; this.pace = pace; }
  add(m) {
    this.items = [...this.items, { ...m, id: ++this.rid, left: timed(m.ms, m.pace ?? this.pace()) }].slice(-MAX);
    this.onChange();
  }
  keep(fn) {
    const left = this.items.filter(fn);
    if (left.length === this.items.length) return;
    this.items = left;
    this.onChange();
  }
  dismiss(id) { this.keep(m => m.id !== id); }
  dropOldest() { this.keep(m => m !== this.items[0]); }
  clear() { this.keep(() => false); }
  tick(ms) { for (const m of this.items) m.left -= ms; this.keep(m => m.left > 0); }
}

module.exports = { Messages, fromEvent, live, timed };
