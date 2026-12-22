// Aviso de versão nova. O app instalado se atualiza pelo GitHub (Installed, no fim). Na pasta do projeto, a atualização vem do próprio repositório:
// compara o "version" do package.json que está em uso com o da pasta e com o da branch main no GitHub.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const BRANCH = 'main', REMOTE = 'origin/' + BRANCH;

const parts = (v) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : null);
function newer(a, b) {
  const x = parts(a), y = parts(b);
  if (!x || !y) return false;
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

// env: sem isto, uma conta desconectada abriria a janela de login do GitHub sozinha
const gitIn = (root, env) => (...args) => new Promise((ok, fail) => {
  execFile('git', args, { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 60000, env: { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' } },
    (err, out, stderr) => (err ? fail(new Error(String(stderr).trim() || err.message)) : ok(out.trim())));
});

class Updater {
  constructor({ root, env = process.env, git = gitIn(root, env), onChange = () => {} }) {
    Object.assign(this, { root, git, onChange });
    this.running = this.onDisk();   // o que está na memória: a pasta pode mudar com o app aberto
    this.installed = this.packages();
    this.next = '';                 // versão mais nova que a em uso, se houver
  }
  read(name) { try { return fs.readFileSync(path.join(this.root, name), 'utf8'); } catch { return ''; } }
  onDisk() { try { return JSON.parse(this.read('package.json')).version || ''; } catch { return ''; } }
  // as dependências, sem o número da versão do próprio app, que também fica nesse arquivo e muda sempre
  packages() {
    try { const { packages: { '': own, ...rest } } = JSON.parse(this.read('package-lock.json')); return JSON.stringify([own.dependencies, own.devDependencies, rest]); } catch { return ''; }
  }
  async onRemote() {
    try { await this.git('fetch', '--quiet', 'origin', BRANCH); } catch {} // sem internet, vale o que já foi baixado
    try { return JSON.parse(await this.git('show', REMOTE + ':package.json')).version || ''; } catch { return ''; }
  }
  async check() {
    const remote = await this.onRemote();
    const next = [this.onDisk(), remote].reduce((best, v) => (newer(v, best) ? v : best), this.running);
    this.next = next === this.running ? '' : next;
    this.onChange();
    return this.next;
  }
  // Só avança: mudanças feitas na pasta nunca são descartadas. Depois disto, basta reabrir o app.
  // install: as dependências mudaram e o npm install precisa rodar com o app fechado
  async apply() {
    if (!this.next) return { ok: false, text: 'O 2M Listen já está na versão mais nova.' };
    if (newer(this.next, this.onDisk())) {
      try {
        if (await this.git('rev-parse', '--abbrev-ref', 'HEAD') !== BRANCH) return { ok: false, text: `Não atualizei: a pasta do 2M Listen não está na branch ${BRANCH}.` };
        await this.git('merge', '--ff-only', '--quiet', REMOTE);
      } catch { return { ok: false, text: 'Não atualizei: há mudanças na pasta do 2M Listen que ainda não estão no GitHub. Nada foi alterado.' }; }
    }
    return { ok: true, install: this.packages() !== this.installed };
  }
}

// O app instalado: a versão nova vem do repositório público de downloads (electron-builder.yml). Ela é baixada em segundo plano e só então avisada,
// para o botão Atualizar ser imediato. Se o usuário não clicar, ela é instalada quando ele fechar o app.
// feed: o autoUpdater do electron-updater, que confere o arquivo baixado (sha512) antes de instalar
class Installed {
  constructor({ feed, running, onChange = () => {} }) {
    Object.assign(this, { feed, running, onChange });
    this.next = ''; this.busy = false;
  }
  async check() {
    if (this.busy) return this.next; // ainda baixando
    this.busy = true;
    try {
      const r = await this.feed.checkForUpdates();
      if (r?.isUpdateAvailable) { await r.downloadPromise; this.next = r.updateInfo.version; }
    } catch {} // sem internet ou download interrompido: tenta de novo na próxima conferência
    this.busy = false;
    this.onChange();
    return this.next;
  }
  async apply() {
    if (!this.next) return { ok: false, text: 'O 2M Listen já está na versão mais nova.' };
    return { ok: true, install: () => this.feed.quitAndInstall(false, true) }; // mostra o andamento, sem perguntas, e abre o app de novo (build/instalador.nsh)
  }
}

module.exports = { Updater, Installed, newer };
