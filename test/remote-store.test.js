const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Settings, Log } = require('../assistant/remote-store');

const box = { seal: (t) => Buffer.from(t).toString('base64').split('').reverse().join(''), open: (t) => Buffer.from(t.split('').reverse().join(''), 'base64').toString(), name: 'PC-DA-ANA' };
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-remoto-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const CODE = 'https://acesso.exemplo.com/#abcdefghijklmnop1234';

test('vem desligado, e só fica ligado o que o dono ligou', async (t) => {
  const file = path.join(temp(t), 'r.json'); let s = new Settings(file, box);
  assert.deepStrictEqual([s.on, s.allow, s.password, s.name], [false, false, null, 'PC-DA-ANA']);
  fs.writeFileSync(file, JSON.stringify({ ligado: 'sim', permitir: 1 })); s = new Settings(file, box); assert.deepStrictEqual([s.on, s.allow], [false, false]);
  fs.writeFileSync(file, '{"ligado":true,"permitir":true'); assert.strictEqual(new Settings(file, box).on, false);
  fs.writeFileSync(file, '{"ligado":true}'); assert.strictEqual(new Settings(file, box).on, false, 'sem servidor não há o que ligar');
});
test('guarda tudo, com a chave, o código e a senha fora do texto do arquivo', async (t) => {
  const file = path.join(temp(t), 'r.json'), s = new Settings(file, box);
  assert.ok(!s.activate('lixo')); assert.ok(s.activate(CODE)); assert.ok(!(await s.setPassword('curta'))); assert.ok(await s.setPassword('senha-bem-longa'));
  s.on = s.allow = true; s.id = '123456789'; s.name = 'Escritório'; s.save();
  const raw = fs.readFileSync(file, 'utf8'); for (const secret of ['abcdefghijklmnop1234', 'senha-bem-longa', s.key, s.password.key]) assert.ok(!raw.includes(secret));
  const r = new Settings(file, box); assert.deepStrictEqual([r.on, r.allow, r.id, r.name, r.key, r.server.url, r.password], [true, true, '123456789', 'Escritório', s.key, 'https://acesso.exemplo.com', s.password]);
  const key = r.key; r.activate('https://outro.exemplo.com/#abcdefghijklmnop1234'); assert.strictEqual(r.id, ''); assert.strictEqual(r.key, key);
  // copiado para outro usuário do Windows: os segredos não abrem, e nada fica ligado
  const other = new Settings(file, { ...box, open: () => { throw new Error('não abre'); } }); assert.deepStrictEqual([other.on, other.allow, other.password, other.key, other.name], [false, false, null, '', 'Escritório']);
});
test('o bloqueio por senhas erradas continua depois de fechar o app; acertar ou trocar a senha zera', async (t) => {
  const file = path.join(temp(t), 'r.json'), s = new Settings(file, box); await s.setPassword('senha-bem-longa');
  for (let i = 0; i < 4; i++) s.failed(1000); assert.ok(!s.locked(1000)); s.failed(1000); assert.ok(s.locked(1000)); assert.ok(!s.locked(61001));
  const r = new Settings(file, box); assert.ok(r.locked(1000)); r.passed(); assert.ok(!new Settings(file, box).locked(1000));
});
test('registro: uma linha por chamada, com o começo mesmo se o app fechou no meio', (t) => {
  const log = new Log(path.join(temp(t), 'l.jsonl')), c = { call: 'a', role: 'host', peer: '123456789', name: 'Ana', mode: 'senha' };
  assert.deepStrictEqual(log.list(), []);
  log.write(c, { inicio: '1' }); log.write({ ...c, call: 'b', role: 'guest' }, { inicio: '2' }); log.write(c, { fim: '3', motivo: 'outro', duracao_ms: 5 });
  fs.appendFileSync(log.file, '{"cortada\n');
  const l = log.list(); assert.deepStrictEqual(l.map(r => [r.chamada, r.sentido, r.inicio, r.fim]), [['a', 'recebida', '1', '3'], ['b', 'feita', '2', undefined]]);
  log.write({ role: 'guest', peer: '1', mode: 'aceite' }, { fim: '4', motivo: 'indisponivel' }); assert.strictEqual(log.list().length, 3, 'a que nem chegou a chamar também fica');
  log.clear(); assert.deepStrictEqual(log.list(), []);
});
