const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const { createServer } = require('../server/server');
const { Link } = require('../assistant/remote-link');
const { newKey, login } = require('../assistant/remote-auth');

const CODE = 'codigo-de-ativacao-de-teste';
const until = async (what, fn) => { for (const end = Date.now() + 4000; Date.now() < end; await new Promise(r => setTimeout(r, 10))) { const v = fn(); if (v) return v; } throw new Error('não aconteceu: ' + what); };
async function open(t, turn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-servidor-')), file = path.join(dir, 'd.json'), all = [];
  const up = async (port = 0) => { const s = createServer({ file, code: CODE, turn }); await new Promise(r => s.listen(port, '127.0.0.1', r)); return s; };
  const o = { file, server: await up(), up };
  o.url = `http://127.0.0.1:${o.server.address().port}`;
  o.link = (over = {}) => { const l = { events: [], states: [] }; l.link = new Link({ url: o.url, code: CODE, key: newKey(), first: 20, onEvent: e => l.events.push(e), onState: (...s) => l.states.push(s), ...over }); all.push(l.link); l.link.start(); l.ready = () => until('pronto', () => l.states.some(s => s[0] === 'pronto') && l.link.id); return l; };
  t.after(() => { for (const l of all) l.stop(); o.server.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return o;
}
const post = (url, body, token) => fetch(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: token ? { authorization: 'Bearer ' + token } : {} });

test('cada computador tem um ID, sempre o mesmo, e só a chave pública fica no servidor', async (t) => {
  const o = await open(t), key = newKey(), a = o.link({ key }), b = o.link(), ida = await a.ready(), idb = await b.ready();
  assert.match(ida, /^[1-9]\d{8}$/); assert.notStrictEqual(ida, idb); a.link.stop();
  assert.strictEqual(await o.link({ key }).ready(), ida);
  const raw = fs.readFileSync(o.file, 'utf8'); assert.ok(raw.includes(ida)); assert.ok(!raw.includes(key)); assert.ok(!raw.includes(CODE));
});
test('sem o código de ativação ou sem a chave não entra; a mesma assinatura não vale duas vezes', async (t) => {
  const o = await open(t), bad = o.link({ code: 'codigo-errado-de-teste' });
  await until('recusado', () => bad.states.some(s => s[0] === 'recusado')); assert.ok(bad.link.stopped, 'não insiste');
  const { nonce } = await (await post(o.url + '/v1/challenge', {})).json(), ok = { ...login(newKey(), nonce), code: CODE };
  assert.strictEqual((await post(o.url + '/v1/enter', { ...ok, sig: login(newKey(), nonce).sig })).status, 401); // gasta o nonce
  assert.strictEqual((await post(o.url + '/v1/enter', ok)).status, 401);
  for (const key of ['', 'lixo', crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ format: 'der', type: 'spki' }).toString('base64')]) {
    const n = (await (await post(o.url + '/v1/challenge', {})).json()).nonce; assert.strictEqual((await post(o.url + '/v1/enter', { key, nonce: n, sig: 'x', code: CODE })).status, 401);
  }
  assert.throws(() => createServer({ file: o.file, code: 'curto' }));
});
test('chamada: avisa o outro, leva os recados só entre os dois e dá a senha temporária do TURN', async (t) => {
  const turn = { stun: ['stun:s:3478'], urls: ['turn:s:3478'], secret: 'segredo' }, o = await open(t, turn), a = o.link(), b = o.link(), c = o.link(), [ida, idb] = [await a.ready(), await b.ready(), await c.ready()];
  const r = await a.link.call(idb), ring = await until('tocar', () => b.events[0]);
  assert.deepStrictEqual([ring.type, ring.from, ring.call], ['call', ida, r.call]);
  const s = r.ice[1]; assert.strictEqual(s.credential, crypto.createHmac('sha1', 'segredo').update(s.username).digest('base64')); assert.match(s.username, new RegExp(`^\\d+:${ida}$`)); assert.ok(!JSON.stringify(r).includes('segredo'));
  await b.link.send(r.call, 'sdp', { sdp: 'x' }); assert.deepStrictEqual(await until('recado', () => a.events[0]), { type: 'sdp', call: r.call, data: { sdp: 'x' } });
  await assert.rejects(c.link.send(r.call, 'ice', {}), { status: 404 }); await assert.rejects(a.link.send(r.call, 'outro', {}), { status: 404 });
  await a.link.send(r.call, 'end', { why: 'outro' }); await until('fim', () => b.events.some(e => e.type === 'end')); await assert.rejects(b.link.send(r.call, 'ice', {}), { status: 404 });
});
test('quem não existe, está desligado ou é ele mesmo: a mesma resposta', async (t) => {
  const o = await open(t), a = o.link(), b = o.link(), ida = await a.ready(), idb = await b.ready(); b.link.stop();
  await until('sair', () => true); await new Promise(r => setTimeout(r, 100));
  for (const id of ['999999999', idb, ida, '', 'constructor']) await assert.rejects(a.link.call(id), (e) => e.status === 404 && e.code === 'unavailable', id);
});
test('limites: chamadas demais, corpo grande, texto inválido e sem entrar', async (t) => {
  const o = await open(t), a = o.link(); await a.ready();
  let last; for (let i = 0; i < 11; i++) last = await a.link.call('999999999').catch(e => e.status); assert.strictEqual(last, 429);
  assert.strictEqual(await post(o.url + '/v1/challenge', 'x'.repeat(70000)).then(r => r.status, () => 413), 413); assert.strictEqual((await post(o.url + '/v1/challenge', '{')).status, 400);
  assert.strictEqual((await post(o.url + '/v1/call', { to: 'x' })).status, 401); assert.strictEqual((await fetch(o.url + '/v1/events')).status, 401); assert.strictEqual((await fetch(o.url + '/')).status, 404);
  assert.strictEqual((await fetch(o.url + '/v1/health')).status, 200);
});
test('o servidor caiu e voltou: a ligação se refaz sozinha, com o mesmo ID', async (t) => {
  const o = await open(t), a = o.link(), id = await a.ready(), port = o.server.address().port;
  o.server.stop(); await until('fora', () => a.states.some(s => s[0] === 'fora'));
  o.server = await o.up(port); const n = a.states.length; await until('voltar', () => a.states.slice(n).some(s => s[0] === 'pronto')); assert.strictEqual(a.link.id, id);
});
