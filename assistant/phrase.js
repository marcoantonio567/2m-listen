// Quando a fala virou um pedido: junta os pedaços de quem parou para pensar e diz se a frase está inteira.
// Só regras de texto e de tempo, sem IA: na dúvida quem decide é o usuário, na janelinha (ask.html). Testado em test/phrase.test.js.

// silêncio, contado do fim da fala, até tratar o que foi dito como pedido
const WAITS = {
  done: 1300,  // a frase parece completa
  quick: 700,  // modo rápido: “aumente o volume”, “abra o Word” (quick.js): pedido fechado, e desfazer é fácil
  dictate: 2000, // “escreva…”: quem dita pausa mais entre as frases
  more: 3000,  // parou em “abra o…”: ainda deve estar pensando
  talking: 30000, // está falando de novo; só não espera para sempre se houver barulho contínuo
};

// sem acento, mas sem confundir “é” com “e”, “dá” com “da” e “quê” com “que”
const norm = (s) => String(s || '').toLowerCase().replace(/(?<![\p{L}])(é|dá|quê)(?![\p{L}])/gu, '$1h')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const set = (s) => new Set(s.split(/\s+/));

const FILLER = '(?:tipo assim|quer dizer|sei la|deixa eu ver|pera ai|como e que e|vamos ver|olha so|tipo|entao|assim|bom|bem|ne|ta|ah+|eh+|oh|hu+m+|hm+|uh|ai|olha|pera|cara|aham|uhum)';
const LEADING = new RegExp(`^(?:${FILLER}(?: |$))+`);
// não pedem nada: só contam como fala se o assistente tiver perguntado algo
const COURTESY = /^(?:(?:sim|ok|okay|obrigad[oa]|muito|valeu|beleza|certo|legal|show|perfeito|otimo|isso|mesmo|oi|ola|bom dia|boa tarde|boa noite|tudo bem|entendi)(?: |$))+$/;
// palavras que pedem continuação
const DANGLING = set('o a os as um uma uns umas de do da dos das em no na nos nas para pra pro pras pros por pelo pela pelos pelas com sem sobre entre ate desde e ou que se ao aos meu minha meus minhas seu sua eh tipo porque quando onde cujo');
const NAMED = /\b(numero|opcao|aba|item|monitor|janela|pagina|letra|coluna|linha|volume|canal|ponto) \w+$/; // “aba um”, “letra a”, “ponto com”
const NEEDS = set('abra abre abrir escreva escreve escrever digite digita digitar clique clica clicar procure procura procurar pesquise pesquisa pesquisar busque busca buscar mande manda mandar coloque coloca colocar bote bota crie cria criar faca faz fazer mostre mostra mostrar va vai ligue liga ligar mude muda mudar troque troca trocar altere altera alterar quero queria preciso gostaria pode poderia consegue');
const AUX = set('eu voce vc me mim pra para se que ai la agora ja so favor por entao e');
const ALONE = set('salve salva copie copia cole cola volte volta avance avanca feche fecha envie envia desfaz desfaca refaz refaca continue continua proximo proxima anterior pause pausa play toque toca maximize maximiza minimize minimiza atualize atualiza aumente aumenta diminua diminui confirme confirma imprima imprime selecione seleciona enter ajuda silencio mudo suba sobe desca desce desligue desliga apague apaga exclua exclui responda responde leia le');
const isAction = (w) => NEEDS.has(w) || ALONE.has(w) || /..(ar|er|ir)$/.test(w);
const DICTATE = /^(?:\w+ ){0,3}(escrev\w+|digit\w+|anot\w+|respond\w+|mand[ae]r?|envi\w+)\b/;

// 'ok' (dá para agir) | 'ruido' (não pede nada) | 'incompleto' (parou no meio) | 'duvida' (uma palavra solta: fazer o que com ela?)
// answering: o assistente perguntou algo, e aí uma palavra basta
function judge(text, { answering = false } = {}) {
  const all = norm(text), said = all.replace(LEADING, '').trim();
  if (!said) return 'ruido';
  if (!answering && (COURTESY.test(said) || COURTESY.test(all))) return 'ruido';
  const w = said.split(' '), last = w[w.length - 1];
  if (/(\.\.\.|…)\s*$/.test(text)) return 'incompleto';
  if (DANGLING.has(last) && !/\?\s*$/.test(text) && !NAMED.test(said) && !(answering && w.length === 1)) return 'incompleto';
  if (answering) return 'ok';
  if (w.every(x => NEEDS.has(x) || AUX.has(x))) return 'incompleto';
  if (w.length === 1 && !isAction(last)) return 'duvida';
  return 'ok';
}
const waitFor = (text, opt, waits = WAITS) => (judge(text, opt) !== 'ok' ? waits.more : DICTATE.test(norm(text)) ? waits.dictate : waits.done);

const trim = (s) => String(s).trim().replace(/[\s.,;!…]+$/, '');
// o começo de frase que só faz sentido emendado no que veio antes (“…e escreva para o Arthur”)
const continues = (text) => /^(e|ou|mas|com|para|pra|pro|no|na|nos|nas|do|da|de|que|por|pelo|pela|tambem|depois)\b/.test(norm(text)) && norm(text).includes(' ');
const lower = (s) => { const w = s.trim(); return /^\p{Lu}\p{Ll}*(\s|$)/u.test(w) && (isAction(norm(w.split(/\s/)[0])) || DANGLING.has(norm(w.split(/\s/)[0]))) ? w[0].toLowerCase() + w.slice(1) : w; };
const join = (a, b) => (trim(a) ? `${trim(a)} ${lower(b)}` : b.trim());
// com a janelinha aberta, o que se fala completa o pedido; mas quem recomeçou do zero está dizendo a frase inteira de novo
function complete(before, text) {
  const a = norm(before).split(' '), b = norm(text).split(' ');
  if (a[0] === b[0] && b.length > 1) return text.trim();
  if (isAction(b[0]) && b.length > 1 && !/^(e|ou|que|para|pra|de)$/.test(a[a.length - 1])) return text.trim();
  return join(before, text);
}

// “abra o…” e nada mais: o que mais se costuma abrir
const OPEN = ['Abrir o navegador', 'Abrir a pasta Downloads'];
// duas ou três opções da janelinha, para um pedido incompleto ou solto. recipes: pedidos que já deram certo; last: o pedido de há pouco
function suggest(text, kind, { recipes = [], last = '' } = {}) {
  const said = norm(text), shown = trim(text), out = [];
  if (last) out.push({ label: `Juntar: “${join(last, text)}”`, text: join(last, text) });
  for (const r of recipes.filter(r => (` ${r} `).includes(kind === 'duvida' ? ` ${said} ` : ` ${said}`)).slice(0, 2)) out.push({ label: r[0].toUpperCase() + r.slice(1), text: r });
  if (kind === 'duvida') out.push({ label: `Abrir “${shown}”`, text: `Abrir ${shown}` }, { label: `Pesquisar “${shown}” na internet`, text: `Pesquisar ${shown} na internet` });
  else if (!out.length && said.split(' ').some(w => /^abr(?:a|e|ir)$/.test(w)) && said.split(' ').every(w => NEEDS.has(w) || AUX.has(w) || DANGLING.has(w))) out.push(...OPEN.map(t => ({ label: t, text: t })));
  const asIs = { label: 'Fazer assim mesmo', text: text.trim(), yes: true };
  return out.length ? [...out.slice(0, 2), asIs] : [asIs, { label: 'Cancelar', text: '' }];
}

const ORDER = [['primeir[oa]', 'uma?', '1'], ['segund[oa]', 'dois', 'duas', '2'], ['terceir[oa]', 'tres', '3'], ['quart[oa]', 'quatro', '4'], ['quint[oa]', 'cinco', '5']]
  .map(w => new RegExp(`^(?:[ao] )?(?:opcao |numero )*(?:${w.join('|')})(?: opcao)?$`));
const CHOOSING = /^(?:(?:eu|quero|prefiro|escolho|pode ser|vou de|fico com|acho que|eh|com|n[oa]) )+/, POLITE = /(?: (?:mesmo|por favor|entao|ai|obrigad[oa]))+$/;
// “nenhuma”, “nenhuma das duas”
const none = (text) => /^nenhum[a]?(?: (?:d[ae]l[ae]s|dess[ae]s|d[ao]s (?:duas|dois|tres|opcoes)))?$/.test(norm(text).replace(LEADING, '').trim());
// qual opção foi escolhida em voz alta (“a segunda”, “dois”, “pode ser a última”, “pode fazer”, ou parte do texto dela); -1 se nenhuma
function pick(text, options) {
  const said = norm(text).replace(LEADING, '').trim();
  if (!said) return -1;
  const bare = said.replace(CHOOSING, '').replace(POLITE, '');
  if (/^(?:[ao] )?(?:opcao )?ultim[oa](?: opcao)?$/.test(bare)) return options.length - 1;
  if (options.length === 3 && /^(?:[ao] )?(?:opcao )?do meio$/.test(bare)) return 1;
  const n = ORDER.findIndex(re => re.test(bare));
  if (n >= 0) return n < options.length ? n : -1;
  const labels = options.map(o => norm(o.label));
  if (labels.includes(said)) return labels.indexOf(said);
  if (/^(sim|isso|isso mesmo|pode|pode ser|pode fazer|faz assim|faca assim|assim mesmo|ok|okay|certo)$/.test(said)) return options.findIndex((o, i) => o.yes || /^sim\b/.test(labels[i]));
  const words = bare.split(' ').filter(w => !/^([oa]s?|d[oa]|opcao|quero)$/.test(w));
  const hits = labels.map((l, i) => (words.length && words.every(w => l.split(' ').includes(w)) ? i : -1)).filter(i => i >= 0);
  return hits.length === 1 ? hits[0] : -1;
}

// Junta os trechos reconhecidos até a pessoa terminar. ready(texto, fim) recebe a frase inteira.
class Collector {
  constructor({ ready, wait, talking = WAITS.talking, more = WAITS.more }) { Object.assign(this, { ready, wait, talking, more }); this.parts = []; this.end = 0; this.timer = null; }
  get text() { return this.parts.reduce(join, ''); }
  // whole: tudo o que foi dito até aqui, reconhecido de uma vez só (melhor que emendar os pedaços)
  push(text, end, whole) { if (whole && this.parts.length) this.parts = [whole]; else this.parts.push(text || whole); this.end = end || Date.now(); this.settle(); }
  // voltou a falar: espera o resto. Ao parar, o texto ainda está sendo reconhecido: push() ou settle() encurtam a espera
  hearing(on) { if (this.parts.length) this.arm(on ? this.talking : this.more); }
  settle() { if (this.parts.length) this.arm(Math.max(0, this.end + this.wait(this.text) - Date.now())); }
  arm(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { const { text, end } = this; this.clear(); this.ready(text, end); }, ms); }
  clear() { clearTimeout(this.timer); this.parts = []; }
}

// começa pedindo uma ação (“mande para o Arthur”)? Uma resposta costuma ser só o dado (“o de junho”)
const asks = (text) => { const w = norm(text).replace(LEADING, '').trim().split(' '); return w.length > 1 && isAction(w[0]); };

module.exports = { norm, LEADING, asks, WAITS, judge, waitFor, continues, join, complete, suggest, pick, none, Collector };
