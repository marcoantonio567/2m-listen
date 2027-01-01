// Dois computadores de mentira (sem Electron, sem WebRTC) com a regra e o servidor de verdade: o canal entre as páginas é simulado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createServer } = require('../server/server');
const { Link } = require('../assistant/remote-link');
const { Settings, Log } = require('../assistant/remote-store');
const { Remote, servers } = require('../assistant/remote');

const CODE = 'codigo-de-ativacao-de-teste', PASS = 'senha-bem-longa';
const fp = (n) => `a=fingerprint:sha-256 ${Array(32).fill(n.toString(16).padStart(2, '0').toUpperCase()).join(':')}\r\n`;
const until = async (what, fn) => { for (const end = Date.now() + 2000; Date.now() < end; await new Promise(r => setTimeout(r, 5))) { const v = fn(); if (v) return v; } throw new Error('não aconteceu: ' + what); };
const quiet = (ms = 60) => new Promise(r => setTimeout(r, ms));

async function world(t, { tamper } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '2m-remoto-')), server = createServer({ file: path.join(dir, 's.json'), code: CODE }); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/#${CODE}`, wires = {}; let certs = 1; const pcs = [];
  // a página de um lado: troca SDPs de mentira e depois liga o canal
  function page(pc, role, on) {
    const mine = certs++, p = { sent: [], role, closed: false, on, captures: [] };
    const deliver = (text) => setTimeout(() => { const o = p.other; if (o && !o.closed && !p.closed) o.on.do('text', text); });
    p.type = (m) => deliver(JSON.stringify(m)); // o que o usuário faz na janela
    p.send = (ev) => {
      p.sent.push(ev);
      if (ev.type === 'start' && role === 'guest') p.on.do('signal', { sdp: 'v=0\r\n' + fp(mine) });
      if (ev.type === 'signal' && ev.sdp) {
        const key = [...Object.keys(wires)].at(-1) || 'x';
        if (role === 'host') { wires.host = p; p.on.do('signal', { sdp: 'v=0\r\n' + fp(mine) }); } else { wires.guest = p; p.other = wires.host; wires.host.other = p; setTimeout(() => { p.other.on.do('open'); p.on.do('open'); }); }
      }
      if (ev.type === 'message') { let text = ev.text; if (tamper) text = tamper(role, JSON.parse(text)); if (text) deliver(typeof text === 'string' ? text : JSON.stringify(text)); }
    };
    p.capture = (n) => p.captures.push(n); p.close = () => { p.closed = true; };
    pc.pages.push(p); return p;
  }
  function pc(name) {
    const o = { name, pages: [], bars: [], told: [], input: [], inputs: 0, closed: 0, talking: false, awake: false };
    o.settings = new Settings(path.join(dir, name + '.json'), { seal: s => s, open: s => s, name }); o.log = new Log(path.join(dir, name + '.jsonl'));
    o.remote = new Remote({
      settings: o.settings, log: o.log, pid: 77, times: { ask: 400, shake: 3000, connect: 3000, lost: 150 },
      makeLink: (s, key, h) => new Link({ ...s, key, first: 20, ...h }),
      windows: { host: (on) => page(o, 'host', on), view: (on) => page(o, 'guest', on), bar: (on) => { const b = { shown: [], ask: (i) => b.shown.push(['ask', i]), on: (i) => b.shown.push(['on', i]), close: () => { b.closed = true; }, press: (n) => on.do(n), gone: on.gone }; o.bars.push(b); return b; } },
      startInput: async () => { o.inputs++; return { call: async (op, a) => { o.input.push(a || { op }); return o.answer || {}; }, close: () => { o.closed++; } }; },
      area: (n) => (n < 2 ? { x: n * 1000, y: 0, width: 1000, height: 500 } : null), screens: () => ['Monitor 1', 'Monitor 2'],
      busy: () => o.talking, endVoice: () => { o.talking = false; o.ended = true; }, change: () => {}, tell: (k, text) => o.told.push(text), awake: (on) => { o.awake = on; },
    });
    pcs.push(o); return o;
  }
  const on = async (o) => { assert.ok(o.remote.activate(url).ok); assert.ok(o.remote.setOn(true).ok); await until('pronto', () => o.remote.state === 'pronto'); return o; };
  t.after(() => { for (const o of pcs) o.remote.dispose(); server.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const host = pc('Escritório'), guest = pc('Notebook');
  return { host, guest, pc, on, url };
}
async function ready(t, opts) { const w = await world(t, opts); await w.on(w.host); await w.on(w.guest); w.host.remote.setAllow(true); return w; }
const over = (o) => o.pages.at(-1).sent.find(e => e.type === 'over')?.text;
const phase = (o) => o.pages.at(-1)?.sent.filter(e => e.type === 'phase').at(-1);
async function connected(w) {
  await w.guest.remote.dial(w.host.settings.id); await until('pedido', () => w.host.bars[0]?.shown.length);
  w.host.bars[0].press('accept'); await until('ativo', () => w.guest.remote.call?.phase === 'ativo');
}

test('vem desligado: não entra no servidor, não liga sem código e ninguém o encontra', async (t) => {
  const w = await world(t); w.host.remote.start(); assert.strictEqual(w.host.remote.link, null); assert.strictEqual(w.host.remote.setOn(true).ok, false);
  assert.match((await w.guest.remote.dial('123456789')).text, /Ligue primeiro/);
  await w.on(w.host); await w.on(w.guest); // ligado, mas sem permitir que o controlem
  await w.guest.remote.dial(w.host.settings.id); await until('fim', () => over(w.guest)); assert.match(over(w.guest), /não está disponível/); assert.strictEqual(w.host.pages.length, 0); assert.strictEqual(w.host.bars.length, 0);
});
test('com aceite: mesmo código nos dois lados; a tela e o mouse só depois do Aceitar, com o aviso à vista', async (t) => {
  const w = await ready(t); await w.guest.remote.dial(w.host.settings.id); const bar = await until('pedido', () => w.host.bars[0]);
  const ask = bar.shown[0][1]; assert.strictEqual(ask.name, 'Notebook'); await until('código', () => phase(w.guest).code); assert.strictEqual(phase(w.guest).code, ask.code);
  w.guest.pages[0].type({ t: 'down', b: 0, x: .5, y: .5, i: 1 }); w.guest.pages[0].type({ t: 'key', code: 'KeyA', down: true }); await quiet();
  assert.deepStrictEqual([w.host.inputs, w.host.pages[0].captures.length, w.host.remote.controlled], [0, 0, false], 'antes do aceite nada sai nem entra');
  bar.press('accept'); await until('ativo', () => w.guest.remote.call?.phase === 'ativo');
  assert.ok(w.host.remote.controlled); assert.ok(w.host.awake); assert.deepStrictEqual(w.host.pages[0].captures, [0]); assert.strictEqual(bar.shown.at(-1)[0], 'on');
  w.guest.pages[0].type({ t: 'down', b: 0, x: .5, y: .5, i: 2 }); await until('clique', () => w.host.input.length);
  assert.deepStrictEqual(w.host.input[0], { op: 'rmouse', act: 'down', x: 500, y: 250, button: 0, own: 77 });
});
test('Encerrar vale na hora: o mouse para, a captura fecha, o outro lado fica sabendo e os dois registram', async (t) => {
  const w = await ready(t); await connected(w); await quiet();
  w.host.bars[0].press('end'); assert.deepStrictEqual([w.host.closed, w.host.pages[0].closed, w.host.bars[0].closed, w.host.awake, w.host.remote.active], [1, true, true, false, false], 'sem esperar a rede');
  await until('aviso', () => over(w.guest)); assert.match(over(w.guest), /outro lado encerrou/);
  const [h] = w.host.log.list(), [g] = w.guest.log.list();
  assert.deepStrictEqual([h.sentido, h.id, h.nome, h.entrada, h.motivo], ['recebida', w.guest.settings.id, 'Notebook', 'aceite', 'aqui']); assert.deepStrictEqual([g.sentido, g.id, g.nome, g.motivo], ['feita', w.host.settings.id, 'Escritório', 'outro']); assert.ok(h.inicio && h.fim);
  w.guest.pages[0].type({ t: 'down', b: 0, x: 0, y: 0, i: 9 }); await quiet(); assert.ok(!w.host.input.some(c => c.x === 0 && c.act === 'down'));
});
test('recusar, não responder e insistir', async (t) => {
  const w = await ready(t), dial = async () => { await w.guest.remote.dial(w.host.settings.id); };
  await dial(); (await until('pedido', () => w.host.bars[0])).press('refuse'); await until('fim', () => over(w.guest)); assert.match(over(w.guest), /recusou/); assert.strictEqual(w.host.log.list()[0].motivo, 'recusada');
  await dial(); await until('fim', () => over(w.guest)); assert.match(over(w.guest), /Ninguém respondeu/); assert.strictEqual(w.host.bars.length, 2);
  await dial(); (await until('pedido', () => w.host.bars[2])).press('refuse'); await until('fim', () => over(w.guest));
  await dial(); await until('fim', () => over(w.guest)); assert.match(over(w.guest), /recusou/); assert.strictEqual(w.host.bars.length, 3, 'depois de três, os pedidos dele não aparecem mais por um tempo'); assert.strictEqual(w.host.inputs, 0);
});
test('com a senha certa entra sem ninguém aceitar, e o aviso aparece do mesmo jeito', async (t) => {
  const w = await ready(t); await w.host.settings.setPassword(PASS); w.host.talking = true;
  await w.guest.remote.dial(w.host.settings.id, PASS); await until('ativo', () => w.guest.remote.call?.phase === 'ativo');
  assert.deepStrictEqual(w.host.bars[0].shown.map(s => s[0]), ['on']); assert.ok(w.host.ended, 'a sessão de voz acaba'); assert.strictEqual(w.host.log.list()[0].entrada, 'senha');
  for (const p of [...w.host.pages, ...w.guest.pages]) assert.ok(!JSON.stringify(p.sent).includes(PASS), 'a senha não passa pelo canal');
});
test('senha errada não entra, conta para o bloqueio e fica no registro; sem senha configurada, também não', async (t) => {
  const w = await ready(t), go = async (p) => { const n = w.guest.pages.length; await w.guest.remote.dial(w.host.settings.id, p); await until('fim', () => w.guest.pages.length > n && over(w.guest)); return over(w.guest); };
  assert.match(await go(PASS), /não aceita entrar com senha/); await w.host.settings.setPassword(PASS);
  for (let i = 0; i < 5; i++) assert.match(await go('errada-errada'), /Senha incorreta/);
  assert.match(await go(PASS), /bloqueada/); assert.strictEqual(w.host.inputs, 0); assert.strictEqual(w.host.log.list().filter(r => r.motivo === 'senha').length, 5); assert.strictEqual(w.host.bars.length, 0);
});
test('quem está no meio e troca o certificado não passa; nem um host que finge aceitar sem saber a senha', async (t) => {
  const w = await ready(t, { tamper: (role, m) => (role === 'host' && m.t === 'open' ? { ...m, n: Buffer.alloc(32).toString('base64') } : m) });
  await w.guest.remote.dial(w.host.settings.id); await until('fim', () => over(w.guest)); assert.match(over(w.guest), /conferência de segurança/);
  const v = await ready(t, { tamper: (role, m) => (role === 'host' && m.t === 'go' ? { ...m, mac: Buffer.alloc(32).toString('base64') } : m) }); await v.host.settings.setPassword(PASS);
  await v.guest.remote.dial(v.host.settings.id, PASS); await until('fim', () => over(v.guest)); assert.match(over(v.guest), /conferência de segurança/);
});
test('durante a sessão de voz o pedido não aparece (a IA está no mouse), mas o usuário fica sabendo', async (t) => {
  const w = await ready(t); w.host.talking = true; await w.guest.remote.dial(w.host.settings.id); await until('fim', () => over(w.guest));
  assert.match(over(w.guest), /ocupado/); assert.strictEqual(w.host.bars.length, 0); assert.match(w.host.told[0], /Notebook .* tentou controlar/);
  w.guest.talking = true; assert.match((await w.guest.remote.dial(w.host.settings.id)).text, /sessão de voz/);
});
test('uma chamada por vez: o terceiro recebe “ocupado” e a conexão em uso segue', async (t) => {
  const w = await ready(t); await connected(w); const c = await w.on(w.pc('Terceiro'));
  await c.remote.dial(w.host.settings.id); await until('fim', () => over(c)); assert.match(over(c), /ocupado/); assert.ok(w.host.remote.controlled); assert.match((await w.guest.remote.dial(c.settings.id)).text, /Já há uma conexão/);
});
test('durante o controle: outro monitor, movimentos atrasados, teclas soltas ao cair e queda de vez', async (t) => {
  const w = await ready(t); await connected(w); const p = w.guest.pages[0], h = w.host;
  p.type({ t: 'screen', n: 1 }); await until('monitor', () => h.pages[0].captures.length === 2); p.type({ t: 'screen', n: 7 });
  p.type({ t: 'move', x: 1, y: 0, i: 5 }); p.type({ t: 'move', x: 0, y: 0, i: 4 }); await until('mover', () => h.input.some(c => c.act === 'move')); await quiet();
  assert.deepStrictEqual(h.input.filter(c => c.act === 'move').map(c => c.x), [1999]); assert.strictEqual(h.pages[0].captures.length, 2);
  h.answer = { own: true }; p.type({ t: 'down', b: 0, x: 0, y: 0, i: 6 }); await until('recusa', () => phase(w.guest).note); assert.match(phase(w.guest).note, /2M Listen/);
  h.input.length = 0; h.pages[0].on.do('lost'); await until('soltar', () => h.input.some(c => c.op === 'rfree')); h.pages[0].on.do('back'); await quiet(200); assert.ok(h.remote.controlled, 'voltou a tempo');
  h.pages[0].on.do('lost'); await until('cair', () => !h.remote.active); assert.strictEqual(h.log.list()[0].motivo, 'perdida'); assert.strictEqual(h.closed, 1);
});
test('sem o aviso não há controle, e desligar o acesso encerra', async (t) => {
  const w = await ready(t); await connected(w); w.host.bars[0].gone(); assert.strictEqual(w.host.remote.active, false); await until('fim', () => over(w.guest));
  await w.guest.remote.dial(w.host.settings.id); (await until('pedido', () => w.host.bars[1]?.shown.length && w.host.bars[1])).press('accept'); await until('ativo', () => w.guest.remote.call?.phase === 'ativo');
  w.host.remote.setOn(false); assert.deepStrictEqual([w.host.remote.active, w.host.remote.link, w.host.settings.on], [false, null, false]);
});
test('do servidor, só endereços de STUN e TURN chegam ao WebRTC', () => {
  assert.deepStrictEqual(servers([{ urls: ['stun:a:3478', 'http://x', 5] }, { urls: 'turn:a:3478?transport=tcp', username: 'u', credential: 'c' }, { urls: 'javascript:1' }, null]), [{ urls: ['stun:a:3478'] }, { urls: ['turn:a:3478?transport=tcp'], username: 'u', credential: 'c' }]);
  assert.deepStrictEqual(servers('x'), []);
});
