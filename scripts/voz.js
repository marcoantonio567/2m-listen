// Roda sozinho depois do npm install: troca uma DLL da sherpa-onnx pela de vendor/.
// O modelo de voz que aceita o português fixo (Cohere Transcribe 2 Nano) só passou a ser lido em 12/12/2026, depois da versão 2.0.4 do npm.
// A DLL é da compilação oficial do projeto (nightly de 21/12/2026). Quando sair uma versão mais nova no npm: atualize o
// package.json e apague esta troca, a pasta vendor/ e LIB_SHA em assistant/speech-local.js.
const fs = require('fs');
const path = require('path');

const VERSION = '2.0.4', NAME = 'sherpa-onnx-c-api.dll';
const root = path.join(__dirname, '..'), dir = path.join(root, 'node_modules', 'sherpa-onnx-win-x64');
const from = path.join(root, 'vendor', NAME), to = path.join(dir, NAME);

if (process.platform !== 'win32' || process.arch !== 'x64') process.exit(0);
const { version } = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
if (version !== VERSION) { console.error(`Reconhecimento de voz: esperava a sherpa-onnx ${VERSION} e encontrei a ${version}. A DLL não foi trocada.`); process.exit(1); }
if (!fs.readFileSync(from).equals(fs.readFileSync(to))) {
  // com o app aberto o Windows não deixa sobrescrever a DLL, mas deixa mudar o nome dela
  fs.renameSync(to, `${to}.${Date.now()}.old`);
  fs.copyFileSync(from, to);
}
console.log('Reconhecimento de voz: biblioteca pronta.');
