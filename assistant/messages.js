// O que o assistente mostra na tela, por cima dos programas e só enquanto é útil: a legenda (respostas, avisos e o que ele está ouvindo ou fazendo),
// a pergunta e a confirmação. Aqui ficam só as regras (testadas em test/messages.test.js); as janelas são criadas em index.js.
const MAX = 3;           // mais que isso vira parede de texto; o resto fica na conversa
const GAP = 8, EDGE = 28; // entre as janelas, e entre elas e a borda da tela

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

class Messages {
  constructor(onChange) { this.items = []; this.rid = 0; this.onChange = onChange; }
  add(m) {
    this.items = [...this.items, { ...m, id: ++this.rid, left: m.ms || Infinity }].slice(-MAX);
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

// Onde a legenda aparece: embaixo, no centro, como a de um filme; em cima se o mouse está justamente ali.
// Decide-se uma vez, quando ela surge: não pula de lugar enquanto está na tela.
const onTop = (p, area) => p.y > area.y + area.height - 200 && Math.abs(p.x - (area.x + area.width / 2)) < 300;
// Empilha as janelas a partir da borda, sem uma cobrir a outra: a primeira da lista é a que não se mexe quando as outras mudam.
// sizes: { width, height } ou null (não está na tela). Devolve null para a que não coube.
function stack(sizes, area, top = false) {
  let at = EDGE;
  return sizes.map((s) => {
    if (!s) return null;
    const height = Math.min(s.height, area.height - at - GAP), width = Math.min(s.width, area.width);
    if (height < Math.min(40, s.height)) return null; // não sobrou espaço
    const y = top ? area.y + at : area.y + area.height - at - height;
    at += height + GAP;
    return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  });
}

module.exports = { Messages, fromEvent, live, onTop, stack };
