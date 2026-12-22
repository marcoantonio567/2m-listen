// Receitas: tarefas que já deram certo, repetidas sem consultar o modelo quando o usuário faz o mesmo pedido.
// Aqui fica só a escolha do que pode virar receita e o arquivo; quem executa (com as mesmas confirmações) é o session.js.
const fs = require('fs');
const path = require('path');

const MAX = 200, MAX_STEPS = 30;
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => plain(s).replace(/[^a-z0-9]+/g, ' ').trim();
// o mesmo pedido, dito com ou sem “por favor” e com outra pontuação
const keyOf = (text) => words(text).replace(/\b(por favor|por gentileza)\b/g, ' ').replace(/\s+/g, ' ').trim();

// o resultado depende de quando se pede ou do que foi dito antes: repetir os mesmos passos daria errado
const RELATIVE = new RegExp('\\b(' + [
  'hoje', 'ontem', 'amanha', 'agora', 'ultim[oa]s?', 'recentes?', 'atual', 'atuais', 'data', 'hora', 'horario',
  'dia', 'semana', 'mes', 'ano', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo',
  'iss[oa]', 'ist[oa]', 'ess[ea]s?', 'est[ea]s?', 'nest[ea]s?', 'ness[ea]s?', 'dess[ea]s?', 'dest[ea]s?', 'aquel[ea]s?', 'aquilo', 'aqui', 'ali', 'el[ea]s?', 'del[ea]s?', 'nel[ea]s?',
  'de novo', 'novamente', 'outra vez', 'outr[oa]s?', 'mesm[oa]s?', 'tambem', 'continu\\w*', 'anterior', 'igual', 'desfa\\w*', 'volt\\w*',
].join('|') + ')\\b');
const QUESTION = /^(que|qual|quais|quanto|quanta|quantos|quantas|quem|onde|quando|como|por que|porque|o que)\b/;
const CONTENT = new Set(['ListItem', 'TreeItem', 'Hyperlink']); // itens de conteúdo mudam: só vale o que o usuário disse pelo nome

// Por que estes passos não podem virar receita; null se podem.
function refuse(text, steps) {
  const key = keyOf(text);
  const said = key.replace(/ /g, ''), within = (s) => { const w = words(s).replace(/ /g, ''); return !!w && said.includes(w); };
  if (key.split(' ').length < 2) return 'pedido curto demais';
  // palavras do próprio conteúdo ditado não contam (“escreva: reunião hoje”)
  let frame = key;
  for (const s of steps) if (s.texto) frame = frame.replace(words(s.texto), ' ');
  if (RELATIVE.test(frame) || QUESTION.test(key)) return 'depende do momento ou da conversa';
  if (!steps.length || steps.length > MAX_STEPS) return 'sem passos, ou passos demais';
  for (const s of steps) {
    if (s.acao === 'digitar') {
      if (!within(s.texto)) return 'o texto não foi ditado';
      if (/(\d[ .-]?){13,}/.test(s.texto)) return 'número longo (pode ser de cartão)';
    }
    if (s.acao === 'abrir' && !/^(https?:|ms-settings:)/i.test(s.nome) && /[\\/]/.test(s.nome) && !within(path.win32.basename(s.nome).replace(/\.\w{1,5}$/, ''))) return 'arquivo escolhido pelo modelo';
    if (s.alvo && CONTENT.has(s.alvo.tipo) && !within(s.alvo.nome)) return 'item escolhido pelo modelo';
  }
  return null;
}

class Recipes {
  constructor(file) {
    this.file = file; this.list = [];
    try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(l)) this.list = l.filter(r => r && r.pedido && Array.isArray(r.passos)); } catch {}
  }
  get size() { return this.list.length; }
  write() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.list, null, 1), 'utf8');
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (e) { console.error('receitas:', e.message); }
  }
  find(text) { const k = keyOf(text); return this.list.find(r => r.pedido === k) || null; }
  save(text, steps) {
    if (refuse(text, steps)) return false;
    const pedido = keyOf(text);
    // as usadas por último ficam no começo; passou do limite, saem as esquecidas
    this.list = [{ pedido, passos: steps, usos: 0, em: new Date().toISOString() }, ...this.list.filter(r => r.pedido !== pedido)].slice(0, MAX);
    this.write();
    return true;
  }
  used(recipe) { recipe.usos++; recipe.em = new Date().toISOString(); this.list = [recipe, ...this.list.filter(r => r !== recipe)]; this.write(); }
  drop(recipe) { this.list = this.list.filter(r => r !== recipe); this.write(); }
  clear() { this.list = []; this.write(); }
}

module.exports = { Recipes, refuse, keyOf };
