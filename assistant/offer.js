// O próximo passo que a IA sugere ao terminar uma tarefa, e a resposta do usuário a ele.
// Aqui ficam só as regras de texto (testadas em test/offer.test.js); quem espera a resposta e barra as ações até lá é o session.js.
const { norm, LEADING } = require('./phrase');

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

// O elemento de que a mensagem fala: “[apontar] 12”, “[apontar] Salvar” ou “[apontar] 640,300”, em qualquer linha. O marcador nunca aparece na tela.
// → { said: o texto sem ele, ref: '' | '12' | 'Salvar' | { x, y } }
const POINT = /\s*\[apontar\][ \t:]*([^\n[]*)\n?/gi;
function pointed(said) {
  let ref = '';
  const rest = String(said).replace(POINT, (all, what) => { ref = ref || what.trim().replace(/^["“”']+|["“”'.]+$/g, '').slice(0, 100); return '\n'; });
  const at = /^(\d+)\s*[,;x]\s*(\d+)$/.exec(ref);
  return { said: rest.trim(), ref: at ? { x: +at[1], y: +at[2] } : ref };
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
