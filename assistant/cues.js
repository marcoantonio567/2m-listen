// Toques do assistente: qual som tocar em cada momento (Cues, no index.js) e como ele soa (synth, na janela).
// Subindo = sua vez de falar; descendo = parou ou acabou. Testado em test/cues.test.js.
// Cada nota: [frequência em Hz, início em s, duração em s]. Curtas e acima de 600 Hz de propósito:
// o microfone está ligado, e notas mais graves passam por voz no detector de fala.
const SOUNDS = {
  pronto:    [[659, 0, .16], [988, .11, .28]],                    // está ouvindo: pode falar
  ouvi:      [[740, 0, .1]],                                      // recebeu o pedido
  concluido: [[659, 0, .16], [784, .1, .16], [988, .2, .3]],      // terminou; pode pedir outra coisa
  pergunta:  [[784, 0, .16], [659, .12, .16], [988, .26, .3]],    // fez uma pergunta e espera a resposta
  confirmar: [[880, 0, .12], [880, .16, .12], [1175, .32, .3]],   // só continua se você confirmar no painel
  repita:    [[622, 0, .12], [622, .17, .18]],                    // não entendeu
  parou:     [[988, 0, .12], [659, .1, .24]],                     // interrompido
  erro:      [[698, 0, .18], [659, .16, .34]],                    // algo deu errado
  fim:       [[1175, 0, .16], [880, .12, .16], [659, .24, .34]],  // sessão encerrada: não ouve mais
};
const VOLUME = 0.16;

function synth(name, rate) {
  const notes = SOUNDS[name], out = new Float32Array(Math.ceil(Math.max(...notes.map(([, at, len]) => at + len)) * rate));
  for (const [freq, at, len] of notes) {
    const from = Math.round(at * rate), n = Math.min(out.length - from, Math.round(len * rate));
    for (let i = 0; i < n; i++) {
      const t = i / rate, w = 2 * Math.PI * freq * t;
      const env = Math.min(1, t / .006) * Math.exp(-4 * t / len) * Math.min(1, (len - t) / .02); // entra e sai sem estalo
      out[from + i] += VOLUME * env * (Math.sin(w) + .2 * Math.sin(2 * w));
    }
  }
  return out;
}

// Recebe tudo o que acontece na sessão e devolve o toque da vez, ou null. Só toca quando algo muda para o usuário.
class Cues {
  constructor() { this.state = 'parada'; this.waiting = false; this.free = false; this.told = false; }
  next(ev) {
    if (ev.type === 'status') {
      const was = { ...this };
      this.state = ev.state; this.waiting = !!ev.approval;
      this.free = ev.state === 'pronta' && ev.mic && !ev.micNote; // micNote: o microfone ainda está sendo preparado
      if (this.waiting && !was.waiting) return 'confirmar';
      if (was.state === 'trabalhando' && ev.state === 'pronta') return this.told ? null : ev.asked ? 'pergunta' : 'concluido';
      return this.free && !was.free ? 'pronto' : null;
    }
    if (ev.type === 'log' && ev.kind === 'usuario') { this.told = false; return 'ouvi'; }
    // o fim do pedido já foi avisado com estes: nada de “concluído” logo depois
    if (ev.type === 'interrupted') { this.told = true; return 'parou'; }
    if (ev.type === 'cancelled') return 'parou'; // só o que estava sendo dito: uma tarefa em andamento ainda avisa quando terminar
    if (ev.type === 'failed') { this.told = true; return 'erro'; }
    if (ev.type === 'ask') return ev.ask ? 'pergunta' : null;
    if (ev.type === 'micError') return 'erro';
    if (ev.type === 'stopped') return 'fim';
    return ev.type === 'log' && ev.repeat ? 'repita' : null;
  }
}

if (typeof module !== 'undefined') module.exports = { SOUNDS, synth, Cues };
