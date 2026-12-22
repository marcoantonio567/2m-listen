// Aberto pelo app quando a versão nova mudou as dependências: espera ele fechar, roda o npm install e abre de novo.
// O npm não consegue trocar o Electron enquanto ele está em uso.
//   node scripts/atualizar.js <pid do app> [argumentos do app]
const { spawn, spawnSync } = require('child_process');
const path = require('path');

const ROOT = path.join(__dirname, '..'), pid = Number(process.argv[2]);
const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
function fail(text) {
  console.error(`\n${text}\nFeche o 2M Listen, rode "npm install" em ${ROOT} e abra o app de novo.\n`);
  spawnSync('pause', { shell: true, stdio: 'inherit' });
  process.exit(1);
}

(async () => {
  console.log('Atualizando o 2M Listen. Ele abre sozinho quando terminar.\n');
  for (let i = 0; alive() && i < 60; i++) await wait(500);
  if (alive()) fail('O 2M Listen não fechou.');
  await wait(1000); // os outros processos do Electron fecham logo depois
  if (spawnSync('npm install --no-audit --no-fund', { cwd: ROOT, shell: true, stdio: 'inherit' }).status !== 0) fail('Não consegui instalar as dependências.');
  spawn(require('electron'), [ROOT, ...process.argv.slice(3)], { cwd: ROOT, detached: true, stdio: 'ignore' }).unref();
})();
