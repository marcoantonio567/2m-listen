// O servidor de encontro do acesso remoto do 2M Listen: dá um ID a cada computador, avisa “alguém quer conectar” e leva de um ao outro o que o
// WebRTC precisa para se ligar. A tela, o mouse e o teclado não passam por aqui; quando não há caminho direto, passam cifrados pelo coturn.
// Sem pacotes: só o Node. Fica atrás do nginx, que cuida do HTTPS. Testado em test/remote-server.test.js; como instalar, em server/LEIAME.md.
//   POST /v1/challenge            → { nonce }
//   POST /v1/enter  { key, nonce, sig, code } → { id, token }     a chave do computador assina o nonce; code é o código de ativação
//   GET  /v1/events               → eventos, um por linha “data:” (fica aberto: é o que diz quem está ligado)
//   POST /v1/call   { to }        → { call, ice }
//   POST /v1/send   { call, type: sdp|ice|end, data }
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_BODY = 64 * 1024, MAX_DEVICES = 2000;
const NONCE_MS = 60000, IDLE_MS = 30000, CALL_MS = 12 * 3600000, BEAT_MS = 25000;
const TYPES = new Set(['sdp', 'ice', 'end']);
const LOGIN = (nonce) => Buffer.from('2m-listen acesso remoto v1\nentrar\n' + nonce); // o mesmo em assistant/remote-auth.js
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest();

// Os computadores que já entraram: só o ID e a chave pública de cada um
class Devices {
  constructor(file) {
    this.file = file; this.ids = new Map(); this.keys = new Map();
    let list = {};
    if (fs.existsSync(file)) list = JSON.parse(fs.readFileSync(file, 'utf8')); // estragado: melhor não abrir do que dar os IDs de novo a outros
    for (const [id, d] of Object.entries(list)) { this.ids.set(id, d); this.keys.set(d.key, id); }
  }
  idOf(key) {
    const known = this.keys.get(key);
    if (known) return known;
    if (this.ids.size >= MAX_DEVICES) return null;
    let id; do id = String(crypto.randomInt(100000000, 1000000000)); while (this.ids.has(id));
    this.ids.set(id, { key, since: new Date().toISOString() }); this.keys.set(key, id);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(Object.fromEntries(this.ids), null, 1), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
    return id;
  }
}

// no máximo n vezes por minuto para cada chave
class Limit {
  constructor() { this.seen = new Map(); }
  ok(key, n, now) {
    const s = this.seen.get(key);
    if (!s || s.until <= now) { this.seen.set(key, { n: 1, until: now + 60000 }); return true; }
    return ++s.n <= n;
  }
  sweep(now) { for (const [k, s] of this.seen) if (s.until <= now) this.seen.delete(k); }
}

// turn: { stun: [urls], urls: [urls], secret } — secret é o static-auth-secret do coturn
function createServer({ file, code, turn = {}, now = Date.now }) {
  if (String(code || '').length < 16) throw new Error('Defina um código de ativação com pelo menos 16 caracteres.');
  const devices = new Devices(file), limit = new Limit(), nonces = new Map(), tokens = new Map(), online = new Map(), calls = new Map();
  const secret = hash(code);

  // senha temporária do coturn: ele confere pela mesma conta, sem falar com este servidor
  function ice(id) {
    const list = (turn.stun || []).length ? [{ urls: turn.stun }] : [];
    if (turn.secret && turn.urls?.length) {
      const username = `${Math.floor(now() / 1000) + CALL_MS / 1000}:${id}`;
      list.push({ urls: turn.urls, username, credential: crypto.createHmac('sha1', turn.secret).update(username).digest('base64') });
    }
    return list;
  }
  function verify(key, nonce, sig) {
    try {
      const k = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });
      return k.asymmetricKeyType === 'ed25519' && crypto.verify(null, LOGIN(nonce), k, Buffer.from(sig, 'base64'));
    } catch { return false; }
  }
  function drop(id) {
    const d = online.get(id);
    if (!d) return;
    online.delete(id); tokens.delete(d.token); clearTimeout(d.timer);
    if (d.res) d.res.end();
  }
  const tell = (id, ev) => { const d = online.get(id); if (!d?.res) return false; d.res.write(`data: ${JSON.stringify(ev)}\n\n`); return true; };

  const routes = {
    'POST /v1/challenge': (_b, { ip }) => {
      if (!limit.ok('c' + ip, 30, now())) return [429];
      const nonce = crypto.randomBytes(24).toString('base64url');
      nonces.set(nonce, now() + NONCE_MS);
      return [200, { nonce }];
    },
    'POST /v1/enter': (b, { ip }) => {
      if (!limit.ok('e' + ip, 20, now())) return [429];
      const fresh = (nonces.get(b.nonce) || 0) > now();
      nonces.delete(b.nonce); // vale uma vez
      if (!crypto.timingSafeEqual(hash(b.code), secret)) return [403, { error: 'code' }];
      if (!fresh || typeof b.key !== 'string' || b.key.length > 200 || !verify(b.key, b.nonce, String(b.sig))) return [401, { error: 'key' }];
      const key = crypto.createPublicKey({ key: Buffer.from(b.key, 'base64'), format: 'der', type: 'spki' }).export({ format: 'der', type: 'spki' }).toString('base64'); // uma escrita só para cada chave
      const id = devices.idOf(key);
      if (!id) return [503, { error: 'full' }];
      drop(id); // o mesmo computador entrou de novo: vale a ligação mais nova
      const d = { token: crypto.randomBytes(32).toString('base64url'), res: null };
      d.timer = setTimeout(() => { if (online.get(id) === d && !d.res) drop(id); }, IDLE_MS); d.timer.unref();
      online.set(id, d); tokens.set(d.token, id);
      return [200, { id, token: d.token }];
    },
    'POST /v1/call': (b, { id }) => {
      if (!limit.ok('l' + id, 10, now())) return [429];
      const to = String(b.to);
      // desligado, inexistente ou ele mesmo: a mesma resposta, para não servir de lista de quem existe
      if (to === id || !online.get(to)?.res || !limit.ok('r' + to, 20, now())) return [404, { error: 'unavailable' }];
      const call = crypto.randomUUID();
      calls.set(call, { a: id, b: to, until: now() + CALL_MS });
      tell(to, { type: 'call', call, from: id, ice: ice(to) });
      return [200, { call, ice: ice(id) }];
    },
    'POST /v1/send': (b, { id }) => {
      const c = calls.get(b.call);
      if (!c || (c.a !== id && c.b !== id) || !TYPES.has(b.type)) return [404, { error: 'unavailable' }];
      if (!limit.ok('s' + id, 300, now())) return [429];
      const ok = tell(c.a === id ? c.b : c.a, { type: b.type, call: b.call, data: b.data });
      if (b.type === 'end') calls.delete(b.call);
      return ok ? [200, {}] : [404, { error: 'unavailable' }];
    },
  };

  const read = (req) => new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', (d) => { size += d.length; if (size > MAX_BODY) { reject(Object.assign(new Error('grande'), { status: 413 })); req.destroy(); } else parts.push(d); });
    req.on('end', () => { try { const b = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); resolve(b && typeof b === 'object' ? b : {}); } catch { reject(Object.assign(new Error('json'), { status: 400 })); } });
    req.on('error', reject);
  });
  const reply = (res, status, body = {}) => { if (res.headersSent || res.destroyed) return; res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

  const server = http.createServer(async (req, res) => {
    try {
      // atrás do nginx, o endereço de verdade é o último que ele anotou
      const direct = req.socket.remoteAddress || '', ip = (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || direct;
      const route = `${req.method} ${req.url.split('?')[0]}`, id = tokens.get((req.headers.authorization || '').replace(/^Bearer /, ''));
      if (route === 'GET /v1/health') return reply(res, 200, { ok: true });
      if (route === 'GET /v1/events') {
        if (!id) return reply(res, 401);
        const d = online.get(id);
        if (d.res) d.res.end();
        d.res = res; clearTimeout(d.timer);
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
        res.write(':\n\n');
        res.on('close', () => { if (online.get(id) === d && d.res === res) drop(id); });
        return;
      }
      const run = Object.hasOwn(routes, route) && routes[route];
      if (!run) return reply(res, 404);
      if (!id && !/challenge$|enter$/.test(route)) return reply(res, 401);
      reply(res, ...run(await read(req), { id, ip }));
    } catch (e) { reply(res, e.status || 500); if (!e.status) console.error('erro:', e.message); }
  });
  server.requestTimeout = 15000; // dos pedidos; a resposta de /v1/events continua aberta
  const beat = setInterval(() => {
    for (const d of online.values()) if (d.res) d.res.write(':\n\n'); // mantém a ligação aberta e mostra quem caiu
    const t = now();
    limit.sweep(t);
    for (const [n, until] of nonces) if (until <= t) nonces.delete(n);
    for (const [c, x] of calls) if (x.until <= t) calls.delete(c);
  }, BEAT_MS);
  beat.unref();
  server.stop = () => { clearInterval(beat); for (const id of [...online.keys()]) drop(id); server.close(); server.closeAllConnections(); };
  return server;
}

if (require.main === module) {
  const list = (v) => String(v || '').split(/[\s,]+/).filter(Boolean), env = process.env;
  const server = createServer({ file: env.DATA_FILE || path.join(__dirname, 'data', 'computadores.json'), code: env.ACTIVATION_CODE, turn: { stun: list(env.STUN_URLS), urls: list(env.TURN_URLS), secret: env.TURN_SECRET } });
  server.listen(Number(env.PORT) || 8090, env.HOST || '127.0.0.1', () => console.log('servidor de encontro no ar'));
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.stop(); process.exit(0); });
}
module.exports = { createServer };
