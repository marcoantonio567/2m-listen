const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { Updater, Installed, newer } = require('../assistant/update');
const { nextVersion } = require('../scripts/versao');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
const write = (dir, version, lock = 'a') => { fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version })); fs.writeFileSync(path.join(dir, 'package-lock.json'), JSON.stringify({ version, packages: { '': { version, dependencies: { x: '*' } }, 'node_modules/x': { version: lock } } })); };
// um GitHub de mentira, a pasta de quem publica e a pasta instalada
function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), '2m update '));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
  const dev = path.join(base, 'dev'), user = path.join(base, 'user');
  git(base, 'init', '-q', '--bare', '-b', 'main', 'hub'); git(base, 'clone', '-q', 'hub', 'dev');
  git(dev, 'checkout', '-q', '-B', 'main');
  const publish = (version, lock) => { write(dev, version, lock); git(dev, 'add', '.'); git(dev, 'commit', '-qm', version); git(dev, 'push', '-q', 'origin', 'main'); };
  publish('1.0.0'); git(base, 'clone', '-q', 'hub', 'user');
  return { user, publish, version: () => JSON.parse(fs.readFileSync(path.join(user, 'package.json'), 'utf8')).version };
}

test('compara número a número, não como texto', () => {
  assert.ok(newer('1.10.0', '1.9.9') && newer('2.0.0', '1.99.99') && newer('1.0.1', '1.0.0'));
  for (const [a, b] of [['1.0.0', '1.0.0'], ['1.0.0', '1.0.1'], ['', '1.0.0'], ['1.1', '1.0.0'], ['x', '1.0.0']]) assert.ok(!newer(a, b), a + ' ' + b);
});
test('avisa quando sai uma versão nova, atualiza a pasta e diz se as dependências mudaram', async (t) => {
  const { user, publish, version } = setup(t);
  let changes = 0;
  const u = new Updater({ root: user, onChange: () => changes++ });
  assert.strictEqual(await u.check(), '');
  assert.strictEqual((await u.apply()).ok, false);
  publish('1.1.0');
  assert.strictEqual(await u.check(), '1.1.0');
  assert.strictEqual(changes, 2);
  assert.strictEqual(version(), '1.0.0'); // conferir não mexe na pasta
  assert.deepStrictEqual(await u.apply(), { ok: true, install: false });
  assert.strictEqual(version(), '1.1.0');
  const again = new Updater({ root: user }); // o app reaberto
  assert.strictEqual(await again.check(), '');
  publish('1.2.0', 'b'); await again.check();
  assert.deepStrictEqual(await again.apply(), { ok: true, install: true });
});
test('a pasta já foi atualizada com o app aberto: basta reabrir', async (t) => {
  const { user, version } = setup(t), u = new Updater({ root: user });
  write(user, '1.1.0');
  assert.strictEqual(await u.check(), '1.1.0');
  assert.deepStrictEqual(await u.apply(), { ok: true, install: false });
  assert.strictEqual(version(), '1.1.0');
});
test('não descarta mudanças da pasta nem mexe em outra branch', async (t) => {
  const { user, publish } = setup(t), u = new Updater({ root: user }), file = path.join(user, 'package-lock.json');
  publish('1.1.0', 'b'); await u.check();
  fs.writeFileSync(file, 'minha mudança');
  assert.match((await u.apply()).text, /há mudanças na pasta/);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), 'minha mudança');
  git(user, 'checkout', '-q', '--', '.'); git(user, 'checkout', '-q', '-b', 'outra');
  assert.match((await u.apply()).text, /branch main/);
});
test('sem internet ou sem Git, não avisa nem quebra', async (t) => {
  const { user } = setup(t);
  const u = new Updater({ root: user, git: async () => { throw new Error('offline'); } });
  assert.strictEqual(await u.check(), '');
});

test('app instalado: avisa só depois de baixar e o botão instala', async () => {
  let ready, installed = null, changes = 0;
  const feed = { checkForUpdates: async () => ({ isUpdateAvailable: true, updateInfo: { version: '1.6.1' }, downloadPromise: new Promise(r => { ready = r; }) }), quitAndInstall: (...a) => { installed = a; } };
  const u = new Installed({ feed, running: '1.6.0', onChange: () => changes++ });
  assert.strictEqual((await u.apply()).ok, false);
  const checking = u.check(); await new Promise(setImmediate);
  assert.strictEqual(await u.check(), ''); assert.strictEqual(changes, 0); // ainda baixando
  ready([]); assert.strictEqual(await checking, '1.6.1'); assert.strictEqual(changes, 1);
  const r = await u.apply(); assert.ok(r.ok); r.install();
  assert.deepStrictEqual(installed, [false, true]);
});
test('app instalado: sem novidade, sem internet ou com o download interrompido, não avisa e tenta de novo depois', async () => {
  const answers = [async () => ({ isUpdateAvailable: false, updateInfo: { version: '1.6.0' } }), async () => { throw new Error('offline'); },
    async () => ({ isUpdateAvailable: true, updateInfo: { version: '1.6.1' }, downloadPromise: Promise.reject(new Error('caiu')) }), async () => null,
    async () => ({ isUpdateAvailable: true, updateInfo: { version: '1.6.1' }, downloadPromise: Promise.resolve([]) })];
  const u = new Installed({ feed: { checkForUpdates: () => answers.shift()() }, running: '1.6.0' });
  for (let i = 0; i < 4; i++) assert.strictEqual(await u.check(), '');
  assert.strictEqual(await u.check(), '1.6.1');
});
test('número ao publicar: o do package.json, se for maior; senão, soma um ao último publicado', () => {
  assert.strictEqual(nextVersion('1.6.0', ''), '1.6.0');
  assert.strictEqual(nextVersion('1.7.0', 'v1.6.9'), '1.7.0');
  assert.strictEqual(nextVersion('1.6.0', 'v1.6.0'), '1.6.1');
  assert.strictEqual(nextVersion('1.6.0', 'v1.6.9'), '1.6.10');
  assert.throws(() => nextVersion('1.6.0', 'beta'));
});
