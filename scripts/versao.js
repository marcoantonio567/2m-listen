// Usado ao publicar (.github/workflows/publicar.yml): diz o número da próxima versão.
//   node scripts/versao.js <última publicada, como v1.6.0; vazio se não houver>
// Vale o do package.json, se for maior que o da última. Se ninguém aumentou o número, soma 1 no último dígito: todo push chega a quem usa o app.
const { newer } = require('../assistant/update');

function nextVersion(mine, last) {
  const prev = last.replace(/^v/, '');
  if (!prev || newer(mine, prev)) return mine;
  const [a, b, c] = prev.split('.').map(Number);
  if (![a, b, c].every(Number.isInteger)) throw new Error('versão publicada inesperada: ' + last);
  return `${a}.${b}.${c + 1}`;
}

if (require.main === module) console.log(nextVersion(require('../package.json').version, process.argv[2] || ''));
module.exports = { nextVersion };
