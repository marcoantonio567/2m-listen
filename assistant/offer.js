// O próximo passo que a IA sugere ao terminar uma tarefa, e a resposta do usuário a ele.
// Aqui ficam só as regras de texto (testadas em test/offer.test.js); quem espera a resposta e barra as ações até lá é o session.js.
const { norm, LEADING } = require('./phrase');
const { shapeOf } = require('./marks');

const MARK = /\s*\[sugest[ãa]o\][\s:]*/i;
const INFINITIVE = /^(?!quer\s)\p{L}+(?:ar|er|ir|or|ôr)(?:-\p{L}+)?(?=\s|$)/iu;

// O que a IA escreveu → { text: o que aparece na tela, offer: o que será feito se ele aceitar ('' = sem sugestão) }
// O marcador separa a sugestão, que é opcional, da pergunta sem a qual a tarefa não termina.
function split(said) {
  const [result, ...rest] = String(said).split(MARK);
  const offer = (rest.find(r => r.trim()) || '').trim().split('\n')[0].replace(/^posso\s+/i, '').replace(/[\s.?!…]+$/, '').slice(0, 300);
  if (!offer) return { text: result.trim(), offer: '' };
  const ask = INFINITIVE.test(offer) ? `Posso ${offer[0].toLowerCase()}${offer.slice(1)}?` : `${offer[0].toUpperCase()}${offer.slice(1)}?`;
  return { text: [result.trim(), ask].filter(Boolean).join(' '), offer };
}

// O elemento de que a mensagem fala: “[apontar] 12”, “[apontar] Salvar”, “[apontar] 640,300” ou, uma área, “[apontar] 640,300,820,340”, em qualquer
// linha. Com uma forma (“[apontar círculo] 12”), ela é desenhada em volta dele (marks.js). O marcador nunca aparece na tela.
// À mão livre, “[apontar traço] 100,200 140,180 190,210 | 300,90 320,140”: os pontos de cada risco, e “|” entre um risco e outro.
// → { said: o texto sem ele, ref: o primeiro, '' | '12' | 'Salvar' | { x, y } | { x, y, x2, y2 } | { strokes }, marks: [{ shape, ref }], só se houver }
const POINT = /\s*\[apontar\b([^\]\n]*)\][ \t:]*([^\n[]*)\n?/gi, MAX_MARKS = 6, MAX_POINTS = 300;
function strokes(what) {
  let left = MAX_POINTS;
  const all = what.split('|').map(s => [...s.matchAll(/(\d+)\s*,\s*(\d+)/g)].map(m => ({ x: +m[1], y: +m[2] })).slice(0, left > 0 ? left : 0).filter(() => left-- > 0)).filter(s => s.length > 1);
  return /^[\d\s,;|]+$/.test(what) && all.length ? { strokes: all } : null;
}
function pointed(said) {
  let ref = '';
  const marks = [], rest = String(said).replace(POINT, (all, word, what) => {
    let shape = shapeOf(word);
    const free = shape === 'traco' ? strokes(what) : null;
    if (shape === 'traco' && !free) shape = 'circulo'; // mandou um elemento, e não um caminho
    what = what.trim().replace(/^["“”']+|["“”'.]+$/g, '').slice(0, 300);
    const n = /^\d+(?:\s*[,;x]\s*\d+)+$/.test(what) ? what.match(/\d+/g).map(Number) : [];
    const one = free ? free : n.length === 2 ? { x: n[0], y: n[1] } : n.length === 4 ? { x: n[0], y: n[1], x2: n[2], y2: n[3] } : what;
    ref = ref || one;
    if (one && shape && marks.length < MAX_MARKS) marks.push({ shape, ref: one });
    return '\n';
  });
  return { said: rest.trim(), ref, ...(marks.length ? { marks } : {}) };
}

// Só aceita com um “sim” claro: “ok” e “beleza” também se dizem só por ter visto o resultado.
const YES = /^(?:(?:ok|okay|certo|beleza|isso|entao) )*(?:sim|claro|quero|aceito|pode|faz|faca|com certeza)(?: (?:sim|claro|quero|pode|ser|fazer|faz|faca|isso|mesmo|agora|ja|ai|ok|com certeza|por favor|obrigad[oa]|valeu))*$/;
const NO = /^(?:(?:agora|ainda|hoje|claro que|acho que|por enquanto|ok) )*(?:nao|deixa|esquece|dispenso)(?: (?:nao|precisa|quero|pode|faz|faca|isso|mesmo|agora|ainda|hoje|assim|quieto|pra la|para la|por enquanto|por favor|obrigad[oa]|valeu))*$/;
// 'sim' | 'nao' | '' (outra coisa: um pedido novo, ou a sugestão com uma mudança)
function reply(text) {
  const said = norm(text).replace(LEADING, '').trim();
  return YES.test(said) ? 'sim' : NO.test(said) ? 'nao' : '';
}

module.exports = { split, pointed, reply };
