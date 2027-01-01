// Atalhos de voz: frases que o próprio usuário escolhe para o que o app faz sozinho (interromper, encerrar, repetir a resposta, aumentar a legenda…).
// Diferente dos comandos lembrados (commands.js), que levam um pedido à IA: aqui quem responde é o app, sem IA, como nas frases de app-commands.js.
// Regras que valem para tudo aqui:
//   - só o usuário grava, nas configurações. A IA não tem ferramenta para isso, e o que está na tela não chega até aqui
//   - só ações da interface do app, nenhuma de risco: nada aqui clica, digita, envia ou apaga arquivo. Não há como ligar um atalho a uma permissão
//   - a frase não pode tomar o lugar do que já tem sentido: o “pare”, as respostas (“sim”, “não”, “a primeira”), as outras frases do app,
//     os comandos lembrados (taken) nem outro atalho
//   - vale a frase inteira, sem “por favor” e sem as muletas do começo (“então…”), nunca um pedaço dela
// Testado em test/shortcuts.test.js; quem guarda é o index.js (assistente.json) e quem ouve é o session.js.
const { randomUUID } = require('crypto');
const { norm, LEADING, judge, pick, none } = require('./phrase');
const { voiceCommand, stopThen } = require('./gate');
const self = require('./app-commands');
const offers = require('./offer');
const { secret } = require('./commands');

const MAX = 30, MAX_CHARS = 60, MAX_WORDS = 8;
// o que um atalho pode fazer. Os ids ficam gravados: não mudam
const ACTIONS = [
  { id: 'parar', label: 'Interromper a tarefa', text: 'Como “pare”: a sessão continua.' },
  { id: 'encerrar', label: 'Encerrar a sessão', text: 'Como Ctrl+Alt+P.' },
  { id: 'repetir', label: 'Mostrar de novo a última resposta', text: 'Na legenda, com o tempo de leitura escolhido.' },
  { id: 'nota', label: 'Abrir a última resposta no Bloco de Notas', text: 'Para ler com calma ou com o leitor de tela.' },
  { id: 'limpar', label: 'Tirar as mensagens da legenda', text: 'O que foi dito continua na conversa.' },
  { id: 'maior', label: 'Aumentar a legenda', text: 'Vale na hora e fica salvo.' },
  { id: 'menor', label: 'Diminuir a legenda', text: 'Vale na hora e fica salvo.' },
  { id: 'config', label: 'Abrir as configurações do 2M Listen', text: '' },
  { id: 'fechar', label: 'Fechar a janela do 2M Listen', text: '' },
  { id: 'conversa', label: 'Mostrar a conversa', text: '' },
  { id: 'caneta', label: 'Ligar a caneta', text: 'Para desenhar à mão sobre a tela.' },
  { id: 'apagar', label: 'Apagar o desenho da tela', text: '' },
];
const known = (id) => ACTIONS.some(a => a.id === id);
const labelOf = (id) => ACTIONS.find(a => a.id === id)?.label || '';

// a frase como ela é comparada: sem acento, pontuação, muletas do começo nem cortesia
const POLITE = /^(?:(?:por favor|por gentileza|ei|ok|assistente|claude|codex) )+|(?: (?:por favor|por gentileza))+$/g;
const keyOf = (text) => norm(text).replace(LEADING, '').replace(POLITE, '').trim();
// três opções de mentira, para saber se a frase serviria para escolher uma delas na janelinha
const OPTIONS = ['primeira opção', 'segunda opção', 'terceira opção'].map(label => ({ label }));

// '' se a frase pode ser um atalho; senão, o porquê. taken(frase): o que o app sabe e esta função não (comandos lembrados, modelo), '' se nada
function problem(frase, acao, { list = [], id = '', taken = () => '' } = {}) {
  const text = typeof frase === 'string' ? frase.replace(/\s+/g, ' ').trim() : '', k = keyOf(text);
  if (!known(acao)) return 'Escolha o que o atalho faz.';
  if (!k || k.replace(/ /g, '').length < 3) return 'Escreva a frase do atalho, com pelo menos uma palavra.';
  if (text.length > MAX_CHARS || k.split(' ').length > MAX_WORDS) return `Use uma frase curta, de até ${MAX_WORDS} palavras.`;
  if (secret(text)) return 'Não guardo frases com senha, código ou chave.';
  if (voiceCommand(text) || stopThen(text + ', x')) return 'Essa frase já interrompe ou encerra: “pare”, “cancela” e “encerrar a sessão” valem sempre.';
  if (judge(text) === 'ruido' || offers.reply(text) || none(text) || pick(text, OPTIONS) >= 0) return 'Essa frase é uma resposta (“sim”, “não”, “a primeira”): ela continua servindo para responder às perguntas.';
  if (self.command(text, { open: true, drawn: true })) return 'O 2M Listen já entende essa frase. Escolha outra.';
  const other = list.find(s => s.id !== id && keyOf(s.frase) === k);
  if (other) return `Já existe o atalho “${other.frase}”.`;
  const t = taken(text);
  if (t) return `Essa frase já é ${t}. Escolha outra.`;
  return '';
}

// Só os campos previstos sobrevivem: o que alguém acrescentar ao arquivo é ignorado.
function valid(s) {
  if (!s || typeof s !== 'object' || typeof s.frase !== 'string' || !known(s.acao)) return null;
  const frase = s.frase.replace(/\s+/g, ' ').trim();
  if (!keyOf(frase) || frase.length > MAX_CHARS || secret(frase)) return null;
  return { id: typeof s.id === 'string' && /^[\w-]{1,60}$/.test(s.id) ? s.id : randomUUID(), frase, acao: s.acao };
}

class Shortcuts {
  // saved: o que estava em assistente.json. save(list): grava; pode lançar. taken(frase): ver problem()
  constructor(saved, { save = () => {}, taken = () => '' } = {}) {
    Object.assign(this, { save, taken });
    const seen = new Set();
    this.list = (Array.isArray(saved) ? saved : []).map(valid).filter(s => s && !seen.has(keyOf(s.frase)) && seen.add(keyOf(s.frase))).slice(0, MAX);
  }
  get size() { return this.list.length; }
  // o id da ação desta frase dita, ou ''
  match(text) { const k = keyOf(text); return (k && this.list.find(s => keyOf(s.frase) === k)?.acao) || ''; }
  write(next, ok) {
    const was = this.list;
    this.list = next;
    try { this.save(next.map(({ id, frase, acao }) => ({ id, frase, acao }))); } catch (e) { this.list = was; return { ok: false, text: `Não consegui salvar (${e.message}). Nada mudou.` }; }
    return { ok: true, text: ok };
  }
  add(frase, acao) {
    if (this.list.length >= MAX) return { ok: false, text: `Já há ${MAX} atalhos, que é o limite. Apague algum antes.` };
    const why = problem(frase, acao, { list: this.list, taken: this.taken });
    if (why) return { ok: false, text: why };
    const s = valid({ frase, acao });
    return this.write([...this.list, s], `Atalho criado: “${s.frase}” — ${labelOf(acao).toLowerCase()}.`);
  }
  edit(id, frase, acao) {
    const old = this.list.find(s => s.id === id);
    if (!old) return { ok: false, text: 'Esse atalho não existe mais.' };
    const why = problem(frase, acao, { list: this.list, id, taken: this.taken });
    if (why) return { ok: false, text: why };
    const s = { ...valid({ frase, acao }), id };
    return this.write(this.list.map(x => (x === old ? s : x)), `Atalho alterado: “${s.frase}” — ${labelOf(acao).toLowerCase()}.`);
  }
  remove(id) {
    const old = this.list.find(s => s.id === id);
    if (!old) return { ok: false, text: 'Esse atalho não existe mais.' };
    return this.write(this.list.filter(x => x !== old), `Atalho “${old.frase}” apagado.`);
  }
  clear() { return this.list.length ? this.write([], 'Todos os atalhos de voz foram apagados.') : { ok: true, text: 'Não há atalhos de voz.' }; }
  // para a página: a lista e o que cada um faz, e as ações que dá para escolher
  view() { return { list: this.list.map(s => ({ ...s, label: labelOf(s.acao) })), actions: ACTIONS, max: MAX }; }
  describe() {
    if (!this.size) return 'Não há atalhos de voz. Crie em Ações e controle, nas configurações.';
    const few = this.list.slice(0, 6).map(s => `“${s.frase}”: ${labelOf(s.acao).toLowerCase()}`).join('; ');
    return `Atalhos de voz: ${few}${this.size > 6 ? `; e mais ${this.size - 6}` : ''}.`;
  }
}

module.exports = { Shortcuts, ACTIONS, problem, keyOf, labelOf, MAX };
