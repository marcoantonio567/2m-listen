// Pedidos tão simples que o app faz sozinho, sem consultar a IA (modo rápido): abrir um programa pelo nome, volume, trocar de música.
// Só a frase inteira vale: “abra o Word e escreva…” é tarefa para a IA. Testado em test/quick.test.js.
// Os passos passam por session.js como os de uma receita, com as mesmas confirmações; se algum não der certo, a IA assume.
const { norm, LEADING } = require('./phrase');
const { isRisky } = require('./gate');

const SITES = { gmail: 'https://mail.google.com/', youtube: 'https://www.youtube.com/', google: 'https://www.google.com/', 'google drive': 'https://drive.google.com/', 'google agenda': 'https://calendar.google.com/', 'google maps': 'https://www.google.com/maps' };
const POLITE = /^(?:(?:por favor|por gentileza|claude|codex|assistente|voce pode|pode|eu quero que voce|quero que voce) )+|(?: (?:por favor|por gentileza|pra mim|para mim|ai))+$/g;
const SOUND = '(?: (?:o|do|de|no))?(?: (?:volume|som))(?: do (?:computador|pc|windows))?';
const AMOUNT = '( um pouco| um pouquinho| bastante| muito| bem)?';
const UP = new RegExp(`^(?:aument[ae]r?|sob[ea]|subir|suba)${AMOUNT}${SOUND}${AMOUNT}$`), DOWN = new RegExp(`^(?:diminu(?:a|i|ir)|abaix[ae]r?|baix[ae]r?|reduz(?:a|ir)?)${AMOUNT}${SOUND}${AMOUNT}$`);
const OPEN = /^(?:abr[ae]|abrir|inici[ae]|iniciar)(?: (?:o|a|os|as))?(?: (?:programa|aplicativo|app|site)(?: (?:do|da|de))?)? (.+)$/;
// não é o nome de um programa: há outra coisa para fazer, ou depende do que está na tela
const MORE = /\b(?:e|para|pra|com|no|na|nos|nas|em|que|depois|novo|nova|ultim[oa]s?|ess[ea]|est[ea]|aquel[ea]|meu|minha|arquivo|pasta|documento|planilha|aba|janela|pagina|link|email|mensagem|conversa)\b/;

// { passos, fim } ou null (é tarefa para a IA). open: nome a procurar entre os programas instalados, que tem de ser exatamente esse
function parse(text) {
  const t = norm(text).replace(LEADING, '').replace(POLITE, '').trim();
  const v = UP.exec(t) || DOWN.exec(t);
  if (v) {
    const up = UP.test(t), how = (v[1] || v[2] || '').trim(), n = /pouc|pouq/.test(how) ? 2 : how ? 10 : 5; // cada toque muda 2%
    return { passos: Array.from({ length: n }, () => ({ acao: 'teclas', teclas: up ? 'volumeup' : 'volumedown' })), fim: `${up ? 'Aumentei' : 'Diminuí'} o volume em ${n * 2}%.` };
  }
  const track = /^(?:proxima (?:musica|faixa)|(?:pul[ae]r?|pass[ae]r?|avanc[ae]r?)(?: (?:a|de|essa|esta|para a proxima))? (?:musica|faixa))$/.test(t) ? 'nexttrack' : /^(?:(?:musica|faixa) anterior|volt[ae]r?(?: (?:a|para a|pra))? (?:musica|faixa)(?: anterior)?)$/.test(t) ? 'prevtrack' : '';
  if (track) return { passos: [{ acao: 'teclas', teclas: track }], fim: track === 'nexttrack' ? 'Passei para a próxima música.' : 'Voltei a música.' };
  const m = OPEN.exec(t), name = m && m[1];
  if (!name || name.split(' ').length > 4 || MORE.test(name) || isRisky(name)) return null;
  const site = SITES[name];
  return { open: site || name, passos: [{ acao: 'abrir', nome: site || name, certo: true }], fim: '' };
}

// o nome do programa é mesmo este? “Word” é o Word, não o WordPad; “Edge” é o Microsoft Edge
const exact = (label, name) => { const a = norm(label), b = norm(name); return !!b && (a === b || a.replace(/^(?:microsoft|google|mozilla|adobe) /, '') === b); };

module.exports = { parse, exact };
