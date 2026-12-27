// Regras de texto que o app aplica sozinho, sem consultar a IA. Funções puras (testadas em test/gate.test.js).
// O app não pede confirmação nem permissão para ações: o que o usuário pede é feito. Aqui ficam só o “pare” dito por voz,
// as teclas escritas de um jeito só e quais palavras falam de uma ação de risco, para o que precisa saber disso
// (o modo rápido manda à IA, em vez de fazer sozinho; um comando lembrado não guarda um “sim, pode enviar” como preferência).
const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const anyOf = (list) => new RegExp('\\b(' + list.join('|') + ')\\b');
const RISKY = anyOf([
  'enviar', 'envie', 'send', 'responder', 'reply', 'encaminhar', 'forward', 'publicar', 'publish', 'postar', 'post', 'tweet', 'tweetar',
  'compartilhar', 'share', 'convidar', 'invite', 'comentar', 'comprar', 'compre', 'buy', 'purchase', 'checkout', 'finalizar', 'fechar pedido', 'place order',
  'pagar', 'pay', 'pagamento', 'transferir', 'transfer', 'pix', 'doar', 'donate', 'assinar', 'subscribe', 'inscrever-se', 'unsubscribe',
  'excluir', 'exclua', 'apagar', 'deletar', 'delete', 'remover', 'remove', 'descartar', 'discard', 'esvaziar', 'empty',
  'confirmar', 'confirm', 'aceitar', 'aceito', 'accept', 'concordo', 'agree', 'autorizar', 'authorize', 'permitir', 'allow', 'aprovar', 'approve',
  'instalar', 'install', 'desinstalar', 'uninstall', 'push', 'merge', 'deploy', 'implantar', 'submeter', 'submit', 'protocolar',
  'agendar', 'schedule', 'desligar', 'shut down', 'reiniciar', 'restart', 'call', 'upload',
]);

// combo normalizado: minúsculas, sem espaços
const normKeys = (k) => plain(k).replace(/\s+/g, '').replace(/control/g, 'ctrl').replace(/return/g, 'enter').replace(/escape/g, 'esc')
  .replace(/windows|super|meta/g, 'win').replace(/\bdel\b/g, 'delete').replace(/espaco/g, 'space');

// ---- comandos de voz tratados pelo próprio app, sem passar pela IA
// “Pare” dito sozinho é curto demais e às vezes é entendido como outra palavra parecida.
// Só vale quando é a fala inteira: parar à toa não faz mal, deixar de parar faz.
const STOP_SOUND = /^(par|pari|parii|pary|party|parti|padre|padi|body|paras|parash|parai|no|non|nam)$/;
function voiceCommand(text) {
  const t = plain(text).replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim();
  if (/^(encerrar|encerre|terminar|finalizar|fechar) (a )?(sessao|secao)$/.test(t)) return 'encerrar';
  if (/^((ei|opa|ok|nao|claude|codex|assistente) )*(pare|para|parar|pode parar|cancela|cancelar|cancele|stop|nao|espera|chega|interrompe|interromper|interrompa)( (tudo|agora|ai|ja|isso|com isso|por favor|pare|para))*$/.test(t)) return 'parar';
  if (STOP_SOUND.test(t)) return 'parar';
  return null;
}

// “Para, não é esse arquivo”: para na hora e o resto vira o pedido. Sem a pontuação é só a preposição (“para o Arthur…”).
function stopThen(text) {
  const m = /^\s*(?:n[ãa]o,?\s+)?(?:pare|para|parar|cancela|espera)(?:\s+(?:a[íi]|tudo))?\s*[,.;!]+\s*(\S.*)$/is.exec(text);
  return m ? m[1] : null;
}

// a palavra fala de uma ação de risco? (quick.js: isso não é o nome de um programa; commands.js: uma resposta assim é consentimento, não preferência)
const isRisky = (text) => RISKY.test(plain(text));

module.exports = { isRisky, stopThen, voiceCommand, normKeys };
