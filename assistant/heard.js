// Corrigir o que o reconhecimento de voz entendeu, antes de uma ação de risco. Funções puras (testadas em test/heard.test.js).
// O cartão de confirmação mostra o pedido como foi ouvido; o usuário pode corrigi-lo escrevendo ou dizendo “eu disse …”.
// Corrigir nunca permite nada: a ação esperando confirmação é recusada e o pedido recomeça com o texto certo, com as confirmações de sempre.
// Quem guarda o pedido e recomeça é o session.js; quem mostra o cartão é o ui.js.
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);
const same = (a, b) => plain(a).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() === plain(b).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A fala é uma correção do pedido? → o pedido certo, ou '' (não é correção).
// “Não, eu disse mande para a Petra”, “eu falei Petra”, “eu quis dizer…”, “corrigindo: …”, “o certo é …”.
// Só vale com uma confirmação na tela: fora dela, “eu disse…” é conversa.
const FIX = /^\s*(?:(?:n[ãa]o|nada disso|errado|errou)[\s,.;!]+)*(?:(?:eu\s+)?(?:disse|falei|pedi|quis\s+dizer|queria\s+dizer)|corrigindo|corrige|corrija|corrigir|o\s+certo\s+[ée]|na\s+verdade(?:\s+[ée])?)(?:\s+que)?[\s,:;-]+(\S.*)$/is;
function spoken(text) {
  const m = FIX.exec(String(text || ''));
  if (!m) return '';
  const rest = m[1].trim().replace(/^["“”']+|["“”']+$/g, '').trim();
  return words(rest).length ? rest : '';
}

// O que mudou entre o que foi ouvido e o corrigido, palavra por palavra → [{ de, para }], só os trechos diferentes.
// Serve para o registro e para a IA saber o que conferir (“o Pedro” → “a Petra”). Pedidos compridos demais: um trecho só, o todo.
function changes(heard, fixed) {
  const a = words(heard), b = words(fixed), key = (w) => plain(w).replace(/[^\p{L}\p{N}]+/gu, '');
  if (a.length > 80 || b.length > 80) return same(heard, fixed) ? [] : [{ de: a.join(' '), para: b.join(' ') }];
  // maior sequência comum (LCS), de trás para frente
  const n = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) n[i][j] = key(a[i]) === key(b[j]) ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
  const out = [];
  let i = 0, j = 0, de = [], para = [];
  const flush = () => { if (de.length || para.length) out.push({ de: de.join(' '), para: para.join(' ') }); de = []; para = []; };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && key(a[i]) === key(b[j])) { flush(); i++; j++; }
    else if (j < b.length && (i >= a.length || n[i][j + 1] >= n[i + 1][j])) para.push(b[j++]);
    else de.push(a[i++]);
  }
  flush();
  return out;
}

// Os trechos em palavras: “o Pedro” → “a Petra”; “o Pedro” → (nada); (nada) → “amanhã”
const told = (list) => list.map(({ de, para }) => `${de ? `“${de}”` : '(nada)'} → ${para ? `“${para}”` : '(nada)'}`).join('; ');

module.exports = { spoken, changes, told, same };
