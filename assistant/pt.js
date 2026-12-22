// Os programas das IAs, o Node e a rede dão os erros em inglês: aqui eles viram avisos em português.
// O que não for conhecido aparece como veio, identificado como mensagem original, para não esconder a causa.
const KNOWN = [
  [/fetch failed|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|network|connection error|unable to connect/i, 'sem conexão com a internet'],
  [/ENOSPC|no space left/i, 'falta espaço no disco'],
  [/credit balance|billing|payment required/i, 'os créditos da conta acabaram'],
  [/(usage|session|weekly|rate|hourly|daily) limit|limit reached|too many requests|\b429\b/i, 'o limite de uso da conta foi atingido; tente mais tarde'],
  [/\/login|log ?in|api key|authenticat|unauthorized|oauth|\b401\b/i, 'é preciso entrar de novo na sua conta'],
  [/overloaded|internal server error|service unavailable|\b(500|502|503|529)\b/i, 'o serviço está fora do ar ou sobrecarregado; tente de novo em instantes'],
  [/prompt is too long|context (window|length)/i, 'a conversa ficou longa demais; encerre e inicie outra sessão'],
];
// other: o que fazer com o que não é conhecido
function reason(message, other = (text) => `mensagem original: “${text}”`) {
  const text = String(message || '').trim();
  if (!text) return 'erro desconhecido';
  const known = KNOWN.find(([re]) => re.test(text));
  if (!known) return other(text);
  const again = /limite/.test(known[1]) && /\bresets? (?:at |in )?([^·|\n]+)/i.exec(text);
  return known[1] + (again ? ` (renova: ${again[1].trim()})` : '');
}
module.exports = { reason };
